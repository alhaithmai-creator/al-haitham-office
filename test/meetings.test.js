import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'office-'));
delete process.env.DATABASE_URL;
const state={ceo:'ok',failFor:new Set(),prompts:[]};
const mock=http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d);q.on('end',()=>{
  const j=JSON.parse(b),sys=j.messages[0].content,usr=j.messages.at(-1).content;state.prompts.push({sys,usr});
  const isCeo=sys.includes('ورئيس هذا الاجتماع');
  const who=(sys.match(/أنت ([^،]+)،/)||[])[1];
  if(!isCeo&&state.failFor.has(who)){r.writeHead(500,{'Content-Type':'application/json'});return r.end('{"error":{"message":"boom"}}');}
  let content;
  if(isCeo){
    if(state.ceo==='bad')content='هذا ليس JSON إطلاقًا';
    else if(state.ceo==='fail'){r.writeHead(500,{'Content-Type':'application/json'});return r.end('{"error":{"message":"ceo down"}}');}
    else content=JSON.stringify({minutes:'تم الاتفاق على البدء بخدمتين.',decisions:[{text:'نبدأ بخدمتين فقط',needsOwnerApproval:true}],actionItems:[{title:'إعداد صفحة الخدمات',description:'جهّز نصوص الصفحة',employeeId:'reem'},{title:'مهمة بموظف وهمي',description:'x',employeeId:'ghost'},{title:'مراجعة تقنية',description:'راجع المتطلبات',employeeId:'omar'}]});
  }else content=`مداخلة ${who} رقم ${state.prompts.length}`;
  r.writeHead(200,{'Content-Type':'application/json'});r.end(JSON.stringify({choices:[{message:{content}}]}));});});
await new Promise(r=>mock.listen(0,r));
process.env.AI_API_KEY='AIzaTEST';process.env.AI_BASE_URL=`http://127.0.0.1:${mock.address().port}`;process.env.AI_MODEL='m';process.env.AI_FALLBACK_MODELS='';

const core=await import('../src/core.js');
const M=await import('../src/meetings.js');
await core.initStore();await M.initMeetings();
const user={id:'owner'};
const call=(method,p,body)=>M.handleMeetings(method,p,async()=>body,user);
const names=ids=>ids.map(i=>core.EMPLOYEES.find(e=>e.id===i).name);
test.after(()=>mock.close());

test('validation protects quota and data',async()=>{
  assert.equal((await call('POST','/api/meetings',{title:'اجتماع',agenda:'جدول أعمال طويل بما يكفي',participantIds:['omar']})).status,400);
  assert.equal((await call('POST','/api/meetings',{title:'اجتماع',agenda:'جدول أعمال طويل بما يكفي',participantIds:['omar','ghost']})).status,400);
  assert.equal((await call('POST','/api/meetings',{title:'اجتماع',agenda:'قصير',participantIds:['omar','reem']})).status,400);
  assert.equal((await call('POST','/api/meetings',{title:'اجتماع',agenda:'جدول أعمال طويل بما يكفي',participantIds:['omar','reem'],scheduledAt:'2020-01-01T00:00:00Z'})).status,400);
  assert.equal((await call('POST','/api/meetings',{title:'اجتماع',agenda:'جدول أعمال طويل بما يكفي',participantIds:core.EMPLOYEES.slice(0,7).map(e=>e.id)})).status,400);
});

test('a real meeting: contributions see each other, minutes archived, action items become tasks awaiting the owner',async()=>{
  const ids=['omar','reem','mona'];
  const r=await call('POST','/api/meetings',{title:'اعتماد الخدمتين الأوليين',agenda:'نناقش أي خدمتين نبدأ ببيعهما وما المخاطر.',participantIds:ids,startNow:true});
  assert.equal(r.status,201);assert.equal(r.body.meeting.status,'queued');
  state.prompts.length=0;
  const m=await M.processNextMeeting();
  assert.equal(m.status,'completed');
  assert.equal(m.contributions.filter(c=>c.status==='done').length,3);
  const second=state.prompts[1].usr;
  assert.match(second,new RegExp(`${names(['omar'])[0]}:`),'second speaker saw the first contribution');
  assert.match(state.prompts.at(-1).sys,/لا تخترع قرارات/);
  assert.equal(m.decisions.length,1);
  assert.equal(m.actionItemTaskIds.length,2,'unknown employee action item was dropped');
  const tasks=core.db().tasks.filter(t=>t.meetingId===m.id);
  assert.equal(tasks.length,2);
  assert.ok(tasks.every(t=>t.status==='queued'&&t.needsApproval&&!t.runRequested&&t.createdBy===`meeting:${m.id}`));
  const doc=core.db().documents.find(d=>d.id===m.documentId);
  assert.match(doc.title,/^محضر اجتماع: اعتماد الخدمتين الأوليين — \d{4}-\d{2}-\d{2}$/);
  assert.match(doc.content,/## المحضر/);assert.match(doc.content,/نبدأ بخدمتين فقط/);
  assert.equal((await M.processNextMeeting()),null,'nothing else queued');
});

test('one failed participant does not kill the meeting; all failing marks it failed and a retry resumes',async()=>{
  state.failFor=new Set([names(['omar'])[0]]);
  let r=await call('POST','/api/meetings',{title:'مراجعة جزئية',agenda:'نراجع الوضع التقني والتسويقي هذا الأسبوع.',participantIds:['omar','reem'],startNow:true});
  let m=await M.processNextMeeting();
  assert.equal(m.status,'completed');
  assert.equal(m.contributions.find(c=>c.employeeId==='omar').status,'failed');
  assert.match(core.db().documents.find(d=>d.id===m.documentId).content,/تعذّرت المداخلة/);

  state.failFor=new Set(names(['omar','reem']));
  r=await call('POST','/api/meetings',{title:'فشل كامل',agenda:'اجتماع سيفشل بسبب تعطل المزود بالكامل.',participantIds:['omar','reem'],startNow:true});
  m=await M.processNextMeeting();
  assert.equal(m.status,'failed');assert.match(m.error,/لم تنجح أي مداخلة/);
  state.failFor=new Set();
  assert.equal((await call('POST',`/api/meetings/${m.id}/start`)).status,202);
  m=await M.processNextMeeting();assert.equal(m.status,'completed');
});

test('CEO synthesis failure keeps contributions and resumes without repeating them',async()=>{
  state.ceo='fail';
  const r=await call('POST','/api/meetings',{title:'تعطل المدير',agenda:'اجتماع يفشل عند كتابة المحضر النهائي.',participantIds:['omar','reem'],startNow:true});
  let m=await M.processNextMeeting();assert.equal(m.status,'failed');assert.equal(m.contributions.length,2);
  state.ceo='ok';state.prompts.length=0;
  await call('POST',`/api/meetings/${m.id}/start`);m=await M.processNextMeeting();
  assert.equal(m.status,'completed');assert.equal(state.prompts.filter(p=>!p.sys.includes('ورئيس هذا الاجتماع')).length,0,'no participant was re-asked');
});

test('non-JSON minutes are kept honestly and create no invented tasks',async()=>{
  state.ceo='bad';
  await call('POST','/api/meetings',{title:'محضر غير منسق',agenda:'اجتماع يرجع فيه المدير نصًا غير منظم.',participantIds:['omar','reem'],startNow:true});
  const m=await M.processNextMeeting();state.ceo='ok';
  assert.equal(m.status,'completed');assert.equal(m.parseWarning,true);assert.equal(m.actionItemTaskIds.length,0);assert.match(m.minutes,/ليس JSON/);
});

test('scheduled meetings start only when due; weekly repeat schedules the next one; restart recovers running ones',async()=>{
  const when=new Date(Date.now()+3600000).toISOString();
  const r=await call('POST','/api/meetings',{title:'اجتماع أسبوعي',agenda:'مراجعة أسبوعية للأعمال والمخاطر والأولويات.',participantIds:['omar','reem'],scheduledAt:when,repeat:'weekly'});
  const m=core.db().meetings.find(x=>x.id===r.body.meeting.id);
  assert.equal(m.status,'scheduled');assert.equal(await M.meetingTick(Date.now()),0);
  assert.equal(await M.meetingTick(Date.now()+2*3600000),1);assert.equal(m.status,'queued');
  await M.processNextMeeting();
  assert.equal(m.status,'completed');assert.ok(m.nextMeetingId);
  const next=core.db().meetings.find(x=>x.id===m.nextMeetingId);
  assert.equal(next.status,'scheduled');assert.equal(Date.parse(next.scheduledAt)-Date.parse(when),7*86400000);
  m.status='running';await M.initMeetings();assert.equal(m.status,'queued');
  m.status='cancelled';
});

test('cancel and illegal transitions are rejected',async()=>{
  const r=await call('POST','/api/meetings',{title:'للإلغاء',agenda:'اجتماع سيُلغى قبل أن يبدأ فعليًا.',participantIds:['omar','reem']});
  const id=r.body.meeting.id;
  assert.equal((await call('POST',`/api/meetings/${id}/cancel`)).status,200);
  assert.equal((await call('POST',`/api/meetings/${id}/start`)).status,409);
  assert.equal((await call('GET','/api/meetings/nope')).status,404);
});
