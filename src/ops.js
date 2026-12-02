// Operations layer: notifications (driven by real audit events), AI usage tracking, and performance metrics.
import {db,persist,id,audit,auditListeners,EMPLOYEES} from './core.js';
import {hooks,askModel,callContext} from './agents.js';

const iso=()=>new Date().toISOString(),today=()=>iso().slice(0,10);
const emp=i=>EMPLOYEES.find(e=>e.id===i);
export const NOTIFY_TYPES={approval_needed:'اعتمادات مطلوبة منك',meeting:'الاجتماعات',deliverable:'تقارير وتسليمات جديدة',problem:'مشكلات وتعثّر',quote:'عروض الأسعار',usage:'الاستهلاك والحدود'};
const alertLimit=()=>Number(process.env.AI_DAILY_CALL_ALERT||150);

// ---------- notifications
export function notify(type,title,body='',view=null){
 const d=db();d.notifications||=[];d.notifyPrefs||={};
 if(d.notifyPrefs[type]===false)return null;
 const dup=d.notifications.find(n=>n.type===type&&n.title===title&&Date.now()-Date.parse(n.createdAt)<60000);if(dup)return null;
 const n={id:id(),type,title,body:String(body).slice(0,300),view,read:false,createdAt:iso()};
 d.notifications.unshift(n);d.notifications=d.notifications.slice(0,300);return n;
}
const taskTitle=i=>db().tasks.find(t=>t.id===i)?.title||'مهمة';
const meetTitle=i=>(db().meetings||[]).find(m=>m.id===i)?.title||'اجتماع';
const RULES={
 'task.completed':e=>e.details?.status==='awaiting_approval'?['approval_needed','مهمة تنتظر اعتمادك',taskTitle(e.entity),'tasks']:null,
 'task.failed':e=>['problem','تعثّر تنفيذ مهمة',`${taskTitle(e.entity)} — ${String(e.details?.error||'').slice(0,120)}`,'tasks'],
 'meeting.started':e=>['meeting','بدأ اجتماع',meetTitle(e.entity),'meetings'],
 'meeting.completed':e=>['meeting','اكتمل اجتماع وصدر محضره',meetTitle(e.entity),'meetings'],
 'meeting.failed':e=>['problem','تعذّر اجتماع',`${meetTitle(e.entity)} — ${String(e.details?.error||'').slice(0,120)}`,'meetings'],
 'deliverable.saved':e=>['deliverable','تقرير جديد من الفريق',e.details?.title||'','documents'],
 'quote.submit':e=>['quote','عرض سعر بانتظار اعتمادك',db().quotes?.find(q=>q.id===e.entity)?.number||'','quotes'],
 'schedule.skipped_daily_cap':()=>['usage','تخطّي تشغيل مجدول','بلغت الحد اليومي لتشغيلات الجداول حمايةً للحصة المجانية.','usage']
};
const onAudit=e=>{const r=RULES[e.action];const v=r&&r(e);if(v)notify(...v);};
if(!auditListeners.includes(onAudit))auditListeners.push(onAudit);

// ---------- AI usage tracking (counts and characters; free providers return no cost data)
let t=null;const later=()=>{if(t)return;t=setTimeout(()=>{t=null;persist().catch(()=>{});},5000);t.unref?.();};
function record(r){
 const d=db();const u=d.usage||(d.usage={days:{},recentErrors:[]});const k=today();
 const day=u.days[k]||(u.days[k]={calls:0,failures:0,inChars:0,outChars:0,byProvider:{},byEmployee:{},byKind:{},alerted:false});
 const bump=(o,key,ok)=>{const x=o[key]||(o[key]={calls:0,failures:0});x.calls++;if(!ok)x.failures++;};
 day.calls++;if(!r.ok)day.failures++;day.inChars+=r.inChars||0;day.outChars+=r.outChars||0;
 bump(day.byProvider,r.provider||'?',r.ok);bump(day.byEmployee,r.employeeId||'system',r.ok);bump(day.byKind,r.kind||'other',r.ok);
 if(!r.ok){u.recentErrors.unshift({at:iso(),provider:r.provider,model:r.model,status:r.status,message:r.message||'',employeeId:r.employeeId||null});u.recentErrors=u.recentErrors.slice(0,20);}
 for(const old of Object.keys(u.days).sort().slice(0,Math.max(0,Object.keys(u.days).length-30)))delete u.days[old];
 if(!day.alerted&&day.calls>=alertLimit()){day.alerted=true;notify('usage','اقتراب من حد الاستهلاك اليومي',`وصل عدد استدعاءات الذكاء الاصطناعي اليوم إلى ${day.calls}. راجع صفحة الاستهلاك.`,'usage');}
 later();
}
hooks.onCall=record;

// ---------- performance (only numbers the system really has)
export function metrics(){
 const d=db();return EMPLOYEES.map(e=>{
  const ts=d.tasks.filter(x=>x.employeeId===e.id),n=s=>ts.filter(x=>x.status===s).length;
  const done=n('completed')+n('approved'),bad=n('failed')+n('rejected');
  const fin=ts.filter(x=>x.startedAt&&x.finishedAt&&['completed','approved','rejected','awaiting_approval'].includes(x.status));
  const avg=fin.length?Math.round(fin.reduce((s,x)=>s+(Date.parse(x.finishedAt)-Date.parse(x.startedAt))/1000,0)/fin.length):null;
  const decided=n('approved')+n('rejected');
  const contrib=(d.meetings||[]).flatMap(m=>m.contributions).filter(c=>c.employeeId===e.id);
  return {id:e.id,name:e.name,title:e.title,assigned:ts.length,completed:done,awaitingApproval:n('awaiting_approval'),queued:n('queued'),running:n('running'),failed:n('failed'),rejected:n('rejected'),
   successRate:done+bad?Math.round(done/(done+bad)*100):null,
   ownerRejectionRate:decided?Math.round(n('rejected')/decided*100):null,
   avgSeconds:avg,deliverables:d.documents.filter(x=>x.employeeId===e.id||x.createdBy===`agent:${e.id}`).length,
   meetingContributions:contrib.filter(c=>c.status==='done').length,meetingFailures:contrib.filter(c=>c.status==='failed').length,
   activeSchedules:(d.schedules||[]).filter(s=>s.employeeId===e.id&&s.enabled&&!s.archived).length};
 });
}
const total=m=>m.reduce((s,x)=>s+x.assigned+x.meetingContributions,0);

export async function handleOps(method,p,readBody,user){
 const d=db();
 if(method==='GET'&&p==='/api/notifications/unread')return {status:200,body:{unread:(d.notifications||[]).filter(n=>!n.read).length}};
 if(method==='GET'&&p==='/api/notifications'){const l=d.notifications||[];return {status:200,body:{notifications:l.slice(0,60),unread:l.filter(n=>!n.read).length,prefs:Object.fromEntries(Object.keys(NOTIFY_TYPES).map(k=>[k,d.notifyPrefs?.[k]!==false])),types:NOTIFY_TYPES}};}
 if(method==='POST'&&p==='/api/notifications/read'){const b=await readBody();const ids=new Set(Array.isArray(b.ids)?b.ids:[]);for(const n of d.notifications||[])if(b.all||ids.has(n.id))n.read=true;await persist();return {status:200,body:{unread:(d.notifications||[]).filter(n=>!n.read).length}};}
 if(method==='PATCH'&&p==='/api/notifications/prefs'){const b=await readBody();d.notifyPrefs||={};for(const k of Object.keys(NOTIFY_TYPES))if(k in b)d.notifyPrefs[k]=Boolean(b[k]);await persist();return {status:200,body:{prefs:d.notifyPrefs}};}
 if(method==='GET'&&p==='/api/usage'){
  const u=d.usage||{days:{},recentErrors:[]};const k=today(),day=u.days[k]||{calls:0,failures:0,inChars:0,outChars:0,byProvider:{},byEmployee:{},byKind:{}};
  const last=[...Array(7)].map((_,i)=>{const dt=new Date(Date.now()-(6-i)*86400000).toISOString().slice(0,10);return {date:dt,calls:u.days[dt]?.calls||0,failures:u.days[dt]?.failures||0};});
  const byEmployee=Object.entries(day.byEmployee).map(([id,v])=>({id,name:id==='ceo'?'محمد':id==='system'?'النظام (غير منسوب)':emp(id)?.name||id,...v})).sort((a,b)=>b.calls-a.calls);
  return {status:200,body:{today:{date:k,calls:day.calls,failures:day.failures,inChars:day.inChars,outChars:day.outChars},threshold:alertLimit(),last7:last,byProvider:day.byProvider,byKind:day.byKind,byEmployee,recentErrors:u.recentErrors,costNote:'التكلفة المالية غير متاحة: المزودون الحاليون مجانيون ولا يُرجعون بيانات تكلفة. المعروض هو عدد الاستدعاءات وحجم النص.'}};}
 if(method==='GET'&&p==='/api/performance')return {status:200,body:{employees:metrics(),notComputed:'التأخر عن المواعيد غير محسوب لأنه لا توجد مواعيد نهائية معرّفة للمهام بعد. ولا تُحتسب الرسائل ولا زمن الظهور كإنتاجية.'}};
 if(method==='POST'&&p==='/api/performance/review'){
  const m=metrics();if(total(m)<3)return {status:409,body:{error:'البيانات غير كافية لتقييم موثوق. يلزم تنفيذ عدد أكبر من المهام أو الاجتماعات أولًا.'}};
  const text=await callContext.run({employeeId:'ceo',kind:'review'},()=>askModel([{role:'system',content:'أنت محمد، المدير التنفيذي. اكتب تقييم أداء دوريًا للفريق للمالك بالعربية اعتمادًا على الأرقام المعطاة فقط. لكل موظف فقرة قصيرة: ما تدل عليه أرقامه، نقطة قوة واحدة ونقطة تحسين واحدة إن وُجد ما يدعمها. لا تخترع أرقامًا أو وقائع أو أسبابًا غير موجودة. إن كانت بيانات موظف قليلة جدًا فقل إن التقييم غير كافٍ. أرقام نسبة الرفض هي رفض المالك لمخرجاته. لا تقيّم بحسب عدد الرسائل أو الظهور.'},{role:'user',content:JSON.stringify(m)}],{temperature:0.2}));
  const doc={id:id(),title:`تقييم أداء الفريق — ${today()}`,content:`${text}\n\n---\nالأرقام المعتمدة:\n${m.map(x=>`- ${x.name}: مهام ${x.assigned}، ناجحة ${x.completed}، فاشلة ${x.failed}، مرفوضة ${x.rejected}، مداخلات اجتماعات ${x.meetingContributions}`).join('\n')}`,category:'تقارير',createdAt:iso(),createdBy:'agent:ceo',reviewStatus:'pending'};
  d.documents.unshift(doc);audit(user.id,'performance.review_created',doc.id,{});notify('deliverable','تقييم أداء جديد من محمد',doc.title,'documents');await persist();return {status:201,body:{document:doc}};
 }
 return null;
}
