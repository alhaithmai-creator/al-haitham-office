import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'office-'));
delete process.env.DATABASE_URL;
process.env.AUTONOMY_MAX_PER_EMPLOYEE='2';process.env.AUTONOMY_FAILURE_LIMIT='3';
const prompts=[];
const mock=http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d);q.on('end',()=>{
  const j=JSON.parse(b),sys=j.messages[0].content;prompts.push(sys+'\n'+j.messages.at(-1).content);
  let c='نص تجريبي من محمد.';
  if(sys.includes('خطط للأسبوع'))c=JSON.stringify({summary:'ملخص التخطيط',proposals:[
    {employeeId:'adam',title:'مراجعة أسبوعية لقوالب السيناريو',instructions:'راجع قوالب السيناريو الحالية واقترح تحسينًا واحدًا واضحًا لكل قالب بالعربية.',frequency:'weekly',weekday:2,hour:12,minute:0,publicFacing:false},
    {employeeId:'reem',title:'مهمة يومية مرفوضة',instructions:'مهمة يومية لا يجوز لمحمد إنشاؤها بنفسه، يجب رفضها آليًا.',frequency:'daily',hour:9},
    {employeeId:'noor',title:'متابعة مهارات أسبوعية',instructions:'اقترح متابعة أسبوعية لمهارات الفريق بتمارين قصيرة ومجانية فقط.',frequency:'weekly',weekday:3,hour:13,minute:30},
    {employeeId:'karim',title:'اقتراح ثالث يتجاوز الحد',instructions:'هذا الاقتراح الثالث يتجاوز حد الإنشاء لكل تشغيل ويجب رفضه.',frequency:'weekly',weekday:1,hour:14,minute:0}]});
  r.writeHead(200,{'Content-Type':'application/json'});r.end(JSON.stringify({choices:[{message:{content:c}}]}));});});
await new Promise(r=>mock.listen(0,r));
process.env.AI_API_KEY='AIzaTEST';process.env.AI_BASE_URL=`http://127.0.0.1:${mock.address().port}`;process.env.AI_MODEL='m';process.env.AI_FALLBACK_MODELS='';
const core=await import('../src/core.js');
const A=await import('../src/autonomy.js');
const S=await import('../src/schedules.js');
await core.initStore();await S.initSchedules();await A.initAutonomy();
const user={id:'owner'};
const call=(m,p,b)=>A.handleAutonomy(m,p,async()=>b,user);
const run=k=>{core.db().autonomy.jobs.find(j=>j.key===k).manual=true;return A.runCeoJob(k);}; // manual run ignores the Friday/Saturday skip, so tests do not depend on today's date
test.after(()=>mock.close());

test('everything starts off; one switch turns the whole company on and off',async()=>{
  assert.equal(core.db().autonomy.enabled,false);
  assert.equal(core.db().autonomy.jobs.length,4);
  assert.ok(core.db().schedules.every(s=>!s.enabled));
  await call('POST','/api/autonomy',{enabled:true});
  assert.ok(core.db().schedules.every(s=>s.enabled&&s.nextRunAt>Date.now()));
  assert.ok(core.db().autonomy.jobs.every(j=>j.enabled&&j.nextRunAt>Date.now()));
  await call('POST','/api/autonomy',{enabled:false});
  assert.ok(core.db().schedules.every(s=>!s.enabled&&!s.nextRunAt));
  const key=process.env.AI_API_KEY;delete process.env.AI_API_KEY;
  assert.equal((await call('POST','/api/autonomy',{enabled:true})).status,409,'cannot switch on without an AI provider');
  process.env.AI_API_KEY=key;
});

test('CEO daily brief and weekly report are written without anyone asking; the report ends with the approvals batch',async()=>{
  await run('daily-brief');
  let doc=core.db().documents.find(d=>d.ceoJob==='daily-brief');
  assert.ok(doc);assert.match(doc.title,/^إحاطة محمد اليومية — \d{4}-\d{2}-\d{2}$/);assert.equal(doc.reviewStatus,'internal');
  assert.match(prompts.at(-1),/generatedAt/,'the brief is built from a real data snapshot');
  const n=core.db().documents.length;await run('daily-brief');assert.equal(core.db().documents.length,n,'same day updates the same report');
  await run('weekly-report');doc=core.db().documents.find(d=>d.ceoJob==='weekly-report');
  assert.match(doc.content,/## دفعة الموافقات/);
  await run('monthly-report');assert.ok(core.db().documents.find(d=>d.ceoJob==='monthly-report'));
  assert.equal(core.db().autonomy.jobs.find(j=>j.key==='weekly-report').lastStatus,'ok');
});

test('the CEO creates schedules automatically, but only inside hard limits, and the owner can veto',async()=>{
  await call('POST','/api/autonomy',{enabled:true});
  const before=core.db().schedules.length;
  await run('weekly-planning');
  const added=core.db().schedules.slice(before);
  assert.equal(added.length,2,'two valid proposals created; daily and over-limit ones rejected');
  assert.ok(added.every(s=>s.createdBy==='ceo'&&s.enabled&&s.nextRunAt>Date.now()&&['weekly','monthly'].includes(s.frequency)));
  const doc=core.db().documents.find(d=>d.ceoJob==='weekly-planning');
  assert.match(doc.content,/مقترحات رُفضت آليًا/);assert.match(doc.content,/يُسمح بالأسبوعي/);assert.match(doc.content,/تجاوز حد الإنشاء/);
  assert.ok(core.db().notifications.some(n=>n.title==='أنشأ محمد جدولًا جديدًا'));
  const b=(await call('GET','/api/batch')).body;assert.equal(b.schedules.length,2);
  const r=await call('POST','/api/batch/decide',{items:[{type:'schedule',id:added[0].id,decision:'approve'},{type:'schedule',id:added[1].id,decision:'reject'}]});
  assert.equal(r.body.done,2);assert.equal(added[0].ackedAt!=null,true);assert.equal(added[1].archived,true);assert.equal(added[1].enabled,false);
  // per-employee limit
  assert.match(A.validateProposal({employeeId:'adam',title:'ثالث لآدم',instructions:'x'.repeat(50),frequency:'weekly',weekday:1,hour:10},0)||'',/الأقصى/);
  assert.equal(A.validateProposal({employeeId:'ghost',title:'عنوان صالح',instructions:'x'.repeat(50),frequency:'weekly',weekday:1,hour:10},0),'موظف غير معروف');
  assert.match(A.validateProposal({employeeId:'khaled',title:'ليلية',instructions:'x'.repeat(50),frequency:'weekly',weekday:1,hour:2},0),/الساعة/);
});

test('a due CEO job runs by itself on the tick',async()=>{
  const j=core.db().autonomy.jobs.find(x=>x.key==='daily-brief');j.enabled=true;j.nextRunAt=Date.now()-1000;j.lastStatus=null;
  const due=await A.autonomyTick();assert.deepEqual(due,['daily-brief']);assert.ok(j.nextRunAt>Date.now());
  assert.equal((await A.autonomyTick()).length,0,'not run twice');
});

test('approvals batch: tasks, drafts for publishing, decisions; approved drafts become a ready-to-publish outbox',async()=>{
  const d=core.db();
  const t=await (await import('../src/agents.js')).createTask({title:'مهمة بانتظار الاعتماد',description:'x',employeeId:'reem',createdBy:'owner',needsApproval:true});t.status='awaiting_approval';t.result='نتيجة';
  d.documents.unshift({id:'doc1',title:'مسودة منشور',content:'نص المنشور',category:'المحتوى',createdAt:new Date().toISOString(),createdBy:'agent:reem',employeeId:'reem',reviewStatus:'pending',publicFacing:true});
  d.meetings=[{id:'m1',title:'اجتماع',decisions:[{text:'قرار مهم',needsOwnerApproval:true}],contributions:[],actionItemTaskIds:[],participantIds:[]}];
  let b=(await call('GET','/api/batch')).body;
  assert.equal(b.tasks.length,1);assert.equal(b.documents.length,1);assert.equal(b.decisions.length,1);
  const r=await call('POST','/api/batch/decide',{items:[{type:'task',id:t.id,decision:'approve'},{type:'document',id:'doc1',decision:'approve'},{type:'decision',id:'m1:0',decision:'approve'},{type:'task',id:'nope',decision:'approve'}]});
  assert.equal(r.body.done,3);assert.equal(r.body.errors.length,1);assert.equal(t.status,'approved');
  b=(await call('GET','/api/batch')).body;assert.equal(b.ready.length,1,'approved public draft waits to be published');
  await call('POST','/api/batch/decide',{items:[{type:'document',id:'doc1',decision:'published'}]});
  assert.equal((await call('GET','/api/batch')).body.ready.length,0);assert.ok(d.documents.find(x=>x.id==='doc1').publishedAt);
  assert.equal(A.batchCount(),(await call('GET','/api/counts')).body.batch);
});

test('circuit breaker switches autonomy off after repeated scheduled failures, and a success resets the count',async()=>{
  await call('POST','/api/autonomy',{enabled:true});const d=core.db();
  const mk=()=>{const t={id:core.id(),source:'schedule',status:'failed',employeeId:'omar',title:'x',description:'',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};d.tasks.unshift(t);return t;};
  core.audit('system','task.failed',mk().id);core.audit('system','task.failed',mk().id);
  core.audit('system','deliverable.saved','x',{title:'t'});assert.equal(d.autonomy.failures,0);
  for(let i=0;i<3;i++)core.audit('system','task.failed',mk().id);
  assert.equal(d.autonomy.enabled,false);assert.ok(d.schedules.every(s=>!s.enabled));
  assert.ok(d.notifications.some(n=>n.title==='أُوقف الوضع الذاتي تلقائيًا'));
});

test('the daily brief skips Friday and Saturday on its own schedule but runs when asked manually',async()=>{
  const j=core.db().autonomy.jobs.find(x=>x.key==='daily-brief');const d=new Date(Date.now()+3*3600000).getUTCDay();
  j.manual=false;j.lastStatus=null;const before=core.db().documents.length;await A.runCeoJob('daily-brief');
  if([5,6].includes(d)){assert.equal(j.lastStatus,'skipped');assert.equal(core.db().documents.length,before);}else assert.equal(j.lastStatus,'ok');
});
