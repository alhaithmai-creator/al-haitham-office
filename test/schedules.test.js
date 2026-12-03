import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'office-'));
delete process.env.DATABASE_URL;
const prompts=[];
const mock=http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d);q.on('end',()=>{const j=JSON.parse(b);prompts.push(j.messages.map(m=>m.content).join('\n'));r.writeHead(200,{'Content-Type':'application/json'});r.end(JSON.stringify({choices:[{message:{content:`تقرير تجريبي رقم ${prompts.length}`}}]}));});});
await new Promise(r=>mock.listen(0,r));
process.env.AI_API_KEY='AIzaTEST';process.env.AI_BASE_URL=`http://127.0.0.1:${mock.address().port}`;process.env.AI_MODEL='m';process.env.AI_FALLBACK_MODELS='';

const core=await import('../src/core.js');
const agents=await import('../src/agents.js');
const sch=await import('../src/schedules.js');
await core.initStore();await sch.initSchedules();
const get=k=>core.db().schedules.find(s=>s.key===k);
test.after(()=>mock.close());

test('computeNext: weekly Sunday 09:00 Saudi time, strictly in the future',()=>{
  const from=Date.UTC(2026,11,1,12,0); // Tue 1 Dec 2026 15:00 Riyadh
  const n=sch.computeNext({frequency:'weekly',weekday:0,hour:9,minute:0},from,180);
  assert.equal(new Date(n).toISOString(),'2026-12-06T06:00:00.000Z');
  assert.ok(n>from);
  assert.equal(new Date(sch.computeNext({frequency:'daily',hour:9,minute:0},from,180)).toISOString(),'2026-12-02T06:00:00.000Z');
  assert.equal(new Date(sch.computeNext({frequency:'monthly',day:1,hour:9,minute:0},from,180)).toISOString(),'2027-01-01T06:00:00.000Z');
});

test('templates are seeded disabled and re-seeding does not duplicate them',async()=>{
  assert.equal(core.db().schedules.length,10);
  assert.ok(core.db().schedules.every(s=>s.enabled===false));
  await sch.initSchedules();assert.equal(core.db().schedules.length,10);
});

test('a due schedule starts exactly one task, once, and runs it end to end into a document',async()=>{
  const s=get('yousef-weekly-market');s.enabled=true;s.nextRunAt=Date.now()-1000;
  const first=await sch.scheduleTick();
  assert.equal(first.length,1);
  assert.ok(s.nextRunAt>Date.now(),'next run was advanced');
  assert.equal((await sch.scheduleTick()).length,0,'second tick must not duplicate');
  const done=await agents.processNextQueuedTask();
  assert.equal(done.status,'completed');
  const doc=core.db().documents.find(d=>d.scheduleKey==='yousef-weekly-market');
  assert.ok(doc,'deliverable saved');assert.match(doc.title,/^تقرير السوق والمنافسين الأسبوعي — \d{4}-\d{2}-\d{2}$/);
  assert.equal(doc.reviewStatus,'internal','internal research needs no owner review');assert.match(doc.content,/تقرير تجريبي/);
});

test('a colleague receives the previous report as input without any manual step',async()=>{
  const s=get('reem-weekly-content');s.enabled=true;s.nextRunAt=Date.now()-1000;
  await sch.scheduleTick();await agents.processNextQueuedTask();
  const last=prompts.at(-1);
  assert.match(last,/مدخل من زميلك/);assert.match(last,/تقرير تجريبي رقم 1/);
  assert.match(last,/لا تخترع أرقامًا/);
});

test('a still-running previous task blocks a new run; a missed schedule collapses to one run',async()=>{
  const s=get('mona-weekly-prospects');s.enabled=true;s.nextRunAt=Date.now()-14*86400000;
  const r=await sch.scheduleTick();assert.equal(r.length,1);
  s.nextRunAt=Date.now()-1000;
  assert.equal((await sch.scheduleTick()).length,0,'previous run is still queued');
  await agents.processNextQueuedTask();
});

test('the daily cap stops runaway scheduling',async()=>{
  process.env.SCHEDULE_DAILY_CAP='1';
  const s=get('yousef-weekly-market');s.nextRunAt=Date.now()-1000;
  const r=await sch.scheduleTick();assert.equal(r.length,0);
  delete process.env.SCHEDULE_DAILY_CAP;
});

test('API handler validates input and archives instead of re-seeding',async()=>{
  const user={id:'u1'};
  let r=await sch.handleSchedules('POST','/api/schedules',async()=>({employeeId:'nobody',title:'x',instructions:'y'.repeat(30)}),user);assert.equal(r.status,400);
  r=await sch.handleSchedules('POST','/api/schedules',async()=>({employeeId:'omar',title:'مراجعة تقنية',instructions:'راجع البنية التقنية للمشروع واكتب ثلاث توصيات واضحة.',frequency:'weekly',weekday:9}),user);assert.equal(r.status,400);
  r=await sch.handleSchedules('POST','/api/schedules',async()=>({employeeId:'omar',title:'مراجعة تقنية',instructions:'راجع البنية التقنية للمشروع واكتب ثلاث توصيات واضحة.',frequency:'weekly',weekday:4,hour:20}),user);assert.equal(r.status,201);
  const id=r.body.schedule.id;
  r=await sch.handleSchedules('PATCH',`/api/schedules/${id}`,async()=>({enabled:true}),user);assert.ok(r.body.schedule.nextRunAt>Date.now());
  r=await sch.handleSchedules('DELETE',`/api/schedules/${id}`,async()=>({}),user);assert.equal(r.status,200);
  r=await sch.handleSchedules('GET','/api/schedules',async()=>({}),user);assert.ok(!r.body.schedules.some(s=>s.id===id));
});
