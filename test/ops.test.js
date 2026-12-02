import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'office-'));
delete process.env.DATABASE_URL;
process.env.AI_DAILY_CALL_ALERT='4';
let mode='ok';
const mock=http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d);q.on('end',()=>{
  if(mode==='fail'){r.writeHead(500,{'Content-Type':'application/json'});return r.end('{"error":{"message":"down"}}');}
  r.writeHead(200,{'Content-Type':'application/json'});r.end(JSON.stringify({choices:[{message:{content:'نتيجة تجريبية '.repeat(5)}}]}));});});
await new Promise(r=>mock.listen(0,r));
process.env.AI_API_KEY='AIzaTEST';process.env.AI_BASE_URL=`http://127.0.0.1:${mock.address().port}`;process.env.AI_MODEL='m';process.env.AI_FALLBACK_MODELS='';
const core=await import('../src/core.js');
const agents=await import('../src/agents.js');
const ops=await import('../src/ops.js');
await core.initStore();
const user={id:'owner'};
const call=(m,p,b)=>ops.handleOps(m,p,async()=>b,user);
test.after(()=>mock.close());

test('a task that needs approval raises exactly one notification; failures raise a problem notice',async()=>{
  const t=await agents.createTask({title:'مسودة إعلان',description:'اكتب مسودة',employeeId:'reem',createdBy:'owner',needsApproval:true});
  await agents.runTask(t.id);
  let n=(await call('GET','/api/notifications')).body;
  assert.equal(n.notifications.filter(x=>x.type==='approval_needed').length,1);
  assert.match(n.notifications[0].body,/مسودة إعلان/);
  mode='fail';
  const t2=await agents.createTask({title:'مهمة ستفشل',description:'x',employeeId:'omar',createdBy:'owner'});
  await agents.runTask(t2.id);mode='ok';
  n=(await call('GET','/api/notifications')).body;
  const prob=n.notifications.find(x=>x.type==='problem');assert.ok(prob);assert.match(prob.body,/مهمة ستفشل/);
});

test('read state and per-type preferences work',async()=>{
  let n=(await call('GET','/api/notifications')).body;assert.ok(n.unread>=2);
  const one=n.notifications[0].id;
  assert.equal((await call('POST','/api/notifications/read',{ids:[one]})).body.unread,n.unread-1);
  await call('PATCH','/api/notifications/prefs',{problem:false});
  const t3=await agents.createTask({title:'فشل صامت',description:'x',employeeId:'omar',createdBy:'owner'});mode='fail';await agents.runTask(t3.id);mode='ok';
  n=(await call('GET','/api/notifications')).body;
  assert.equal(n.prefs.problem,false);assert.ok(!n.notifications.some(x=>x.body.includes('فشل صامت')),'muted type is not notified');
  assert.equal((await call('POST','/api/notifications/read',{all:true})).body.unread,0);
});

test('AI usage is counted per provider, employee and kind, failures are listed, and the daily alert fires once',async()=>{
  const u=(await call('GET','/api/usage')).body;
  assert.ok(u.today.calls>=3);assert.ok(u.today.failures>=2);
  assert.ok(u.byEmployee.some(e=>e.name==='ريم'&&e.calls>=1));
  assert.ok(u.byEmployee.some(e=>e.name==='عمر'&&e.failures>=1));
  assert.ok(u.recentErrors.length>=1&&u.recentErrors[0].message);
  assert.equal(u.last7.length,7);assert.match(u.costNote,/مجاني/);
  const alerts=(await call('GET','/api/notifications')).body.notifications.filter(x=>x.type==='usage');
  assert.equal(alerts.length,1,'threshold alert is raised once per day');
});

test('performance shows only real numbers; review is refused with too little data and works with enough',async()=>{
  let r=await call('POST','/api/performance/review');
  const m=(await call('GET','/api/performance')).body;
  const reem=m.employees.find(e=>e.id==='reem'),omar=m.employees.find(e=>e.id==='omar');
  assert.equal(reem.assigned,1);assert.equal(reem.awaitingApproval,1);assert.equal(reem.successRate,null,'nothing finished yet -> no invented rate');
  assert.equal(omar.failed,2);assert.equal(omar.successRate,0);
  assert.match(m.notComputed,/مواعيد/);
  assert.equal(r.status,201,'3 tasks exist, review allowed');assert.match(r.body.document.title,/^تقييم أداء الفريق/);
  // owner decisions feed the rejection rate
  const t=core.db().tasks.find(x=>x.employeeId==='reem');t.status='rejected';
  assert.equal((await call('GET','/api/performance')).body.employees.find(e=>e.id==='reem').ownerRejectionRate,100);
});

test('review is refused on an empty company',async()=>{
  core.db().tasks.length=0;core.db().meetings=[];
  assert.equal((await call('POST','/api/performance/review')).status,409);
});
