import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'office-'));
delete process.env.DATABASE_URL;
const core=await import('../src/core.js');
const B=await import('../src/business.js');
await core.initStore();await B.initBusiness();await B.initBusiness();
const user={id:'owner'};
const call=(m,p,body)=>B.handleBusiness(m,p,async()=>body,user);

test('services: the 16 approved services are active, 7 future ones are deferred, nothing is client-facing yet',async()=>{
  const {body}=await call('GET','/api/services');
  assert.equal(body.services.length,23);
  assert.equal(body.services.filter(s=>s.active).length,16);
  assert.equal(body.services.filter(s=>s.deferred&&!s.active).length,7);
  assert.ok(body.services.every(s=>!s.clientFacing&&!s.toolsReady));
});

test('a service cannot be shown to clients until active and its tools are confirmed ready',async()=>{
  const s=core.db().services.find(x=>x.key==='web-design');
  let r=await call('PATCH',`/api/services/${s.id}`,{clientFacing:true});assert.equal(r.status,409);
  r=await call('PATCH',`/api/services/${s.id}`,{toolsReady:true,clientFacing:true});assert.equal(r.status,200);assert.equal(r.body.service.clientFacing,true);
  r=await call('PATCH',`/api/services/${s.id}`,{active:false});assert.equal(r.body.service.clientFacing,false,'deactivating hides it from clients');
  const f=core.db().services.find(x=>x.key==='seo');
  assert.equal((await call('PATCH',`/api/services/${f.id}`,{toolsReady:true,clientFacing:true})).status,409,'deferred service stays hidden');
  r=await call('POST','/api/services',{name:'خدمة جديدة'});assert.equal(r.status,201);assert.equal(r.body.service.active,false);
});

test('clients: validation, interactions and archive protection',async()=>{
  assert.equal((await call('POST','/api/clients',{name:''})).status,400);
  assert.equal((await call('POST','/api/clients',{name:'س',type:'robot'})).status,400);
  const r=await call('POST','/api/clients',{name:'مطعم النخيل',type:'company',phone:'0500000000',city:'جدة'});
  assert.equal(r.status,201);assert.equal(r.body.client.status,'lead');assert.equal(r.body.client.ownerEmployeeId,'mona');
  const id=r.body.client.id;
  const i=await call('POST',`/api/clients/${id}/interactions`,{channel:'whatsapp',summary:'تواصل أول عن إدارة الحسابات'});
  assert.equal(i.body.client.status,'contacted');assert.equal(i.body.client.interactions.length,1);
  assert.equal((await call('POST',`/api/clients/${id}/interactions`,{channel:'sms',summary:'x'})).status,400);
  const p=await call('PATCH',`/api/clients/${id}`,{status:'negotiating'});assert.equal(p.body.client.status,'negotiating');
  assert.equal((await call('PATCH',`/api/clients/${id}`,{status:'weird'})).status,400);
});

test('deals and the full quote lifecycle; prices come only from the owner',async()=>{
  const client=core.db().clients[0];const svc=core.db().services.find(s=>s.key==='social-management');
  assert.equal((await call('POST','/api/deals',{clientId:'nope',title:'x'})).status,400);
  const deal=(await call('POST','/api/deals',{clientId:client.id,serviceId:svc.id,title:'إدارة حسابات المطعم',valueEstimate:'3000'})).body.deal;
  assert.equal(deal.valueEstimate,3000);assert.equal(deal.stage,'new');
  assert.equal((await call('PATCH',`/api/deals/${deal.id}`,{valueEstimate:-5})).status,400);
  assert.equal((await call('PATCH',`/api/deals/${deal.id}`,{stage:'proposal'})).body.deal.stage,'proposal');

  let q=(await call('POST','/api/quotes',{clientId:client.id,serviceId:svc.id,dealId:deal.id,title:'عرض إدارة الحسابات'})).body.quote;
  assert.match(q.number,/^Q-\d{4}-001$/);assert.equal(q.status,'draft');assert.equal(q.total,0);
  const t=(a,note)=>call('POST',`/api/quotes/${q.id}/transition`,{action:a,note});
  assert.equal((await t('submit')).status,409,'no priced items yet');
  assert.equal((await t('approve')).status,409,'wrong state');
  q=(await call('PATCH',`/api/quotes/${q.id}`,{items:[{description:'إدارة حسابين',qty:2,unitPrice:1250.5},{description:'تصميم',qty:1,unitPrice:300},{description:' ',qty:1,unitPrice:5}],deliverables:'تقرير شهري\nخطة محتوى',durationDays:30,validUntil:'2099-01-01'})).body.quote;
  assert.equal(q.items.length,2);assert.equal(q.total,2801);assert.deepEqual(q.deliverables,['تقرير شهري','خطة محتوى']);
  assert.equal((await t('submit')).body.quote.status,'awaiting_owner');
  assert.equal((await call('PATCH',`/api/quotes/${q.id}`,{title:'تغيير'})).status,409,'locked after submit');
  assert.equal((await t('send')).status,409,'cannot send before approval');
  assert.equal((await t('approve')).body.quote.status,'approved');
  assert.equal((await t('send')).body.quote.status,'sent');
  assert.equal((await t('accept')).body.quote.status,'accepted');
  assert.equal(core.db().deals.find(x=>x.id===deal.id).stage,'won');
  assert.equal(core.db().clients.find(x=>x.id===client.id).status,'won');
  assert.ok(q.history.length>=5);
  assert.equal((await t('accept')).status,409);
  const sum=(await call('GET','/api/business/summary')).body;
  assert.equal(sum.wonRevenue,2801);assert.equal(sum.quotes.accepted,1);assert.equal(sum.currency,'SAR');
});

test('an expired quote cannot be approved; rejected goes back to draft; second quote gets next number',async()=>{
  const client=core.db().clients[0];
  const q=(await call('POST','/api/quotes',{clientId:client.id,title:'عرض منتهي'})).body.quote;
  assert.match(q.number,/-002$/);
  await call('PATCH',`/api/quotes/${q.id}`,{items:[{description:'بند',qty:1,unitPrice:100}],validUntil:'2020-01-01'});
  const t=a=>call('POST',`/api/quotes/${q.id}/transition`,{action:a});
  await t('submit');assert.equal((await t('approve')).status,409);
  assert.equal((await t('reject')).body.quote.status,'draft');
});

test('scope draft goes to the sales employee as a task with a no-prices rule; archive blocked by live quotes',async()=>{
  const client=core.db().clients[0];
  const q=(await call('POST','/api/quotes',{clientId:client.id,title:'عرض بمسودة نطاق'})).body.quote;
  const r=await call('POST',`/api/quotes/${q.id}/scope-draft`);
  assert.equal(r.status,202);assert.equal(r.body.task.employeeId,'mona');assert.match(r.body.task.description,/لا تضع أي أسعار/);assert.equal(r.body.task.needsApproval,true);
  await call('PATCH',`/api/quotes/${q.id}`,{items:[{description:'بند',qty:1,unitPrice:50}]});
  await call('POST',`/api/quotes/${q.id}/transition`,{action:'submit'});
  assert.equal((await call('DELETE',`/api/clients/${client.id}`)).status,409);
});
