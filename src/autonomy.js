// Autonomy layer: a master switch, the CEO's own routine (daily brief, weekly planning, weekly report),
// automatic creation of employee schedules proposed by the CEO (within hard limits), and the weekly approvals batch.
import {db,persist,id,audit,auditListeners,EMPLOYEES} from './core.js';
import {askModel,callContext,aiReady} from './agents.js';
import {computeNext} from './schedules.js';
import {notify} from './ops.js';
import {companySnapshot} from './snapshots.js';
import {JOB_PROFILES} from './profiles.js';

const iso=()=>new Date().toISOString(),emp=i=>EMPLOYEES.find(e=>e.id===i);
const offsetMin=()=>Number(process.env.TZ_OFFSET_MIN??180);
const L=()=>({maxActive:Number(process.env.AUTONOMY_MAX_SCHEDULES||14),maxPerEmployee:Number(process.env.AUTONOMY_MAX_PER_EMPLOYEE||3),maxPerRun:2,failureLimit:Number(process.env.AUTONOMY_FAILURE_LIMIT||5)});
export const CEO_JOBS=[
 {key:'daily-brief',title:'إحاطة محمد اليومية',frequency:'daily',hour:8,minute:0,skipWeekdays:[5,6]},
 {key:'weekly-planning',title:'تخطيط الأسبوع',frequency:'weekly',weekday:0,hour:7,minute:0},
 {key:'weekly-report',title:'التقرير التنفيذي الأسبوعي',frequency:'weekly',weekday:4,hour:16,minute:0},
 {key:'monthly-report',title:'التقرير الشهري',frequency:'monthly',day:1,hour:9,minute:0}
];
const st=()=>{const d=db();return d.autonomy||(d.autonomy={enabled:false,enabledAt:null,jobs:[],log:[],failures:0});};
const log=(type,text)=>{const a=st();a.log.unshift({at:iso(),type,text:String(text).slice(0,300)});a.log=a.log.slice(0,60);};

export async function initAutonomy(){
 const a=st();
 for(const j of CEO_JOBS)if(!a.jobs.some(x=>x.key===j.key))a.jobs.push({...j,enabled:false,nextRunAt:null,lastRunAt:null,lastStatus:null,running:false});
 for(const j of a.jobs)j.running=false; // a restarted process cannot still be running it
 await persist();
}

// ---------- the approvals batch: everything that truly needs the owner, in one place
export function batch(){
 const d=db(),name=i=>emp(i)?.name||i;
 return {
  tasks:d.tasks.filter(t=>t.status==='awaiting_approval').map(t=>({id:t.id,title:t.title,employee:name(t.employeeId),excerpt:String(t.result||'').slice(0,700)})),
  documents:d.documents.filter(x=>x.reviewStatus==='pending').map(x=>({id:x.id,title:x.title,category:x.category,employee:name(x.employeeId||String(x.createdBy||'').replace('agent:','')),excerpt:String(x.content||'').slice(0,700)})),
  quotes:(d.quotes||[]).filter(q=>q.status==='awaiting_owner').map(q=>({id:q.id,number:q.number,title:q.title,total:Math.round((q.items||[]).reduce((s,i)=>s+i.qty*i.unitPrice,0)*100)/100})),
  ready:d.documents.filter(x=>x.publicFacing&&x.reviewStatus==='approved'&&!x.publishedAt).map(x=>({id:x.id,title:x.title,employee:name(x.employeeId||String(x.createdBy||'').replace('agent:','')),content:String(x.content||'').slice(0,4000)})),
  decisions:(d.meetings||[]).flatMap(m=>m.decisions.map((x,i)=>({key:`${m.id}:${i}`,meeting:m.title,text:x.text,needs:x.needsOwnerApproval,status:x.status||null}))).filter(x=>x.needs&&!x.status).slice(0,30),
  schedules:(d.schedules||[]).filter(s=>s.createdBy==='ceo'&&!s.archived&&!s.ackedAt).map(s=>({id:s.id,title:s.title,employee:name(s.employeeId),when:`${s.frequency}/${s.weekday??''}/${s.hour}:${String(s.minute).padStart(2,'0')}`,instructions:s.instructions.slice(0,300)}))
 };
}
export const batchCount=()=>{const b=batch();return b.tasks.length+b.documents.length+b.quotes.length+b.decisions.length+b.schedules.length;};
function batchMarkdown(){
 const b=batch(),out=['## دفعة الموافقات (تنتظر قرارك)'];
 const sec=(t,arr,f)=>{if(arr.length){out.push('',`### ${t} (${arr.length})`,...arr.map(f));}};
 sec('مهام تنتظر اعتمادك',b.tasks,x=>`- ${x.title} — ${x.employee}`);
 sec('مسودات للنشر أو الإرسال',b.documents,x=>`- ${x.title} — ${x.employee}`);
 sec('عروض أسعار',b.quotes,x=>`- ${x.number}: ${x.title} (${x.total} ر.س)`);
 sec('قرارات اجتماعات تحتاج اعتمادك',b.decisions,x=>`- ${x.text} (اجتماع: ${x.meeting})`);
 sec('جداول أنشأها محمد',b.schedules,x=>`- ${x.employee}: ${x.title}`);
 if(out.length===1)out.push('','لا شيء ينتظر قرارك. ممتاز.');
 return out.join('\n');
}

// ---------- master switch
export async function setAutonomy(on){
 const a=st(),d=db();
 if(on&&!aiReady())throw new Error('اربط مزود الذكاء الاصطناعي أولًا');
 a.enabled=on;a.enabledAt=on?iso():null;a.failures=0;
 for(const s of d.schedules||[]){if(s.archived)continue;s.enabled=on;s.nextRunAt=on?computeNext(s):null;}
 for(const j of a.jobs){j.enabled=on;j.nextRunAt=on?computeNext(j):null;}
 log('switch',on?'تشغيل الوضع الذاتي':'إيقاف الوضع الذاتي');audit('owner',on?'autonomy.on':'autonomy.off','autonomy');await persist();
}

// circuit breaker: repeated failures of scheduled work switch autonomy off so it can never burn quota silently
const onAudit=e=>{
 const a=db().autonomy;if(!a?.enabled)return;
 if(e.action==='deliverable.saved')a.failures=0;
 if(e.action==='task.failed'&&db().tasks.find(t=>t.id===e.entity)?.source==='schedule'){
  a.failures=(a.failures||0)+1;
  if(a.failures>=L().failureLimit){a.enabled=false;for(const s of db().schedules||[]){s.enabled=false;s.nextRunAt=null;}for(const j of a.jobs){j.enabled=false;j.nextRunAt=null;}
   log('breaker',`أُوقف الوضع الذاتي بعد ${a.failures} إخفاقات متتالية`);notify('problem','أُوقف الوضع الذاتي تلقائيًا',`تعثّر ${a.failures} تشغيلات مجدولة متتالية. راجع صفحة الاستهلاك ثم شغّله من جديد.`,'autonomy');}
 }
};
if(!auditListeners.includes(onAudit))auditListeners.push(onAudit);

// ---------- CEO routine
const parse=raw=>{const t=String(raw).replace(/^```(?:json)?\s*/i,'').replace(/```\s*$/,'').trim();try{return JSON.parse(t);}catch{}const a=t.indexOf('{'),b=t.lastIndexOf('}');if(a>=0&&b>a){try{return JSON.parse(t.slice(a,b+1));}catch{}}return null;};
const SYS='أنت محمد، المدير التنفيذي. اعتمد على بيانات النظام المعطاة فقط ولا تخترع أرقامًا أو وقائع. إن لم يحدث شيء فقل ذلك. اكتب بالعربية، قصيرًا ومنظمًا.';
const ask=(kind,sys,data)=>callContext.run({employeeId:'ceo',kind},()=>askModel([{role:'system',content:`${SYS}\n${sys}`},{role:'user',content:JSON.stringify(data)}],{temperature:0.2}));
function saveReport(job,text){
 const d=db(),date=iso().slice(0,10),title=`${job.title} — ${date}`;
 const ex=d.documents.find(x=>x.title===title&&x.ceoJob===job.key);
 if(ex){ex.content=text;ex.updatedAt=iso();return ex;}
 const doc={id:id(),title,content:text,category:'تقارير',createdAt:iso(),createdBy:'agent:ceo',ceoJob:job.key,reviewStatus:'internal'};
 d.documents.unshift(doc);audit('agent:ceo','deliverable.saved',doc.id,{title});return doc;
}
export function validateProposal(p,created){
 const d=db(),lim=L(),act=(d.schedules||[]).filter(s=>!s.archived);
 if(!p||!emp(p.employeeId))return 'موظف غير معروف';
 const title=String(p.title||'').trim(),ins=String(p.instructions||'').trim();
 if(title.length<4||title.length>120)return 'عنوان غير صالح';
 if(ins.length<40||ins.length>2500)return 'تعليمات قصيرة جدًا أو طويلة';
 if(!['weekly','monthly'].includes(p.frequency))return 'يُسمح بالأسبوعي والشهري فقط للجداول التي ينشئها محمد';
 if(!(Number.isInteger(+p.hour)&&+p.hour>=6&&+p.hour<=20))return 'الساعة يجب أن تكون بين 6 و20';
 const mi=p.minute==null?0:+p.minute;if(!(Number.isInteger(mi)&&mi>=0&&mi<=59))return 'دقيقة غير صالحة';
 if(p.frequency==='weekly'&&!(Number.isInteger(+p.weekday)&&+p.weekday>=0&&+p.weekday<=4))return 'يوم العمل يجب أن يكون من الأحد إلى الخميس';
 if(p.frequency==='monthly'&&!(Number.isInteger(+p.day)&&+p.day>=1&&+p.day<=28))return 'يوم الشهر بين 1 و28';
 if(act.length>=lim.maxActive)return `بلغ العدد الأقصى للجداول (${lim.maxActive})`;
 if(act.filter(s=>s.employeeId===p.employeeId).length>=lim.maxPerEmployee)return `بلغ الموظف حده الأقصى (${lim.maxPerEmployee})`;
 if(act.some(s=>s.employeeId===p.employeeId&&s.title===title))return 'جدول مكرر لنفس الموظف';
 if(created>=lim.maxPerRun)return 'تجاوز حد الإنشاء في التشغيل الواحد';
 return null;
}
async function planning(job){
 const d=db(),snap=companySnapshot();
 const raw=await ask('ceo-planning','خطط للأسبوع: راجع أداء الفريق وجداوله الحالية، واقترح من 0 إلى 2 جدولًا إضافيًا فقط إن كان هناك فراغ واضح تدعمه البيانات. الأفضل ألا تقترح شيئًا إن لم تكن هناك حاجة. أعد JSON صالحًا فقط: {"summary":"ملخص من سطرين","proposals":[{"employeeId":"معرّف","title":"...","instructions":"تعليمات محددة لا تقل عن 40 حرفًا، مسودات داخلية فقط","frequency":"weekly|monthly","weekday":0,"day":1,"hour":9,"minute":0,"publicFacing":false}]}. المعرّفات: '+EMPLOYEES.map(e=>`${e.id}=${e.name}(${e.role})`).join('، ')+'. لا تعتمد على الإنترنت ولا تقترح إنفاقًا أو تواصلًا خارجيًا.',{snapshot:snap,existingSchedules:(d.schedules||[]).filter(s=>!s.archived).map(s=>({employee:s.employeeId,title:s.title,frequency:s.frequency}))});
 const j=parse(raw);const created=[],rejected=[];
 if(j&&Array.isArray(j.proposals))for(const p of j.proposals.slice(0,5)){
  const why=validateProposal(p,created.length);
  if(why){rejected.push(`${p?.title||'؟'}: ${why}`);continue;}
  const s={id:id(),key:`ceo-${id().slice(0,8)}`,employeeId:p.employeeId,title:String(p.title).trim(),instructions:String(p.instructions).trim(),frequency:p.frequency,weekday:+p.weekday||0,day:+p.day||1,hour:+p.hour,minute:p.minute==null?0:+p.minute,readsFrom:[],folder:'مقترحات محمد',deliverableTitle:String(p.title).trim(),auto:true,publicFacing:Boolean(p.publicFacing),snapshot:null,needsApproval:false,createdBy:'ceo',ackedAt:null,enabled:st().enabled,archived:false,nextRunAt:null,lastRunAt:null,lastTaskId:null,createdAt:iso()};
  if(s.enabled)s.nextRunAt=computeNext(s);
  d.schedules.push(s);created.push(s);audit('agent:ceo','schedule.auto_created',s.id,{title:s.title,employee:s.employeeId});
  notify('deliverable','أنشأ محمد جدولًا جديدًا',`${emp(s.employeeId).name}: ${s.title}`,'batch');log('schedule',`جدول جديد: ${emp(s.employeeId).name} — ${s.title}`);
 }
 const text=`${j?.summary||String(raw).slice(0,600)}\n\n## جداول أُنشئت تلقائيًا (${created.length})\n${created.map(s=>`- ${emp(s.employeeId).name}: ${s.title}`).join('\n')||'- لا شيء.'}${rejected.length?`\n\n## مقترحات رُفضت آليًا\n${rejected.map(r=>`- ${r}`).join('\n')}`:''}\n\nملاحظة: يمكنك إيقاف أي جدول أو التراجع عنه من دفعة الموافقات.`;
 return text;
}
export async function runCeoJob(key){
 const a=st(),job=a.jobs.find(x=>x.key===key);if(!job)throw new Error('مهمة غير معروفة');
 if(job.running)throw new Error('المهمة قيد التنفيذ');
 const wd=new Date(Date.now()+offsetMin()*60000).getUTCDay();
 if(job.skipWeekdays?.includes(wd)&&!job.manual){job.lastStatus='skipped';job.lastRunAt=iso();await persist();return null;}
 job.running=true;await persist();
 try{
  let text;
  if(key==='daily-brief')text=await ask('ceo-daily','اكتب إحاطة يومية قصيرة (لا تزيد عن 150 كلمة): ما حدث آخر 24 ساعة، ما المتعثر، وما الذي يحتاج قرار المالك اليوم إن وُجد.',companySnapshot());
  else if(key==='weekly-report')text=await ask('ceo-weekly','اكتب التقرير التنفيذي الأسبوعي (لا يزيد عن 450 كلمة) بالأقسام: ملخص حالة الشركة، ما أنجزته الأقسام، أداء الفريق (بالأرقام المعطاة فقط)، المشاريع والعملاء والفرص، المتأخر والمشكلات، التوصيات والخطوات التالية. لا تذكر قسم الموافقات فسيضيفه النظام.',companySnapshot())+`\n\n${batchMarkdown()}`;
  else if(key==='monthly-report')text=await ask('ceo-monthly','اكتب التقرير الشهري للمالك (لا يزيد عن 600 كلمة): حالة الشركة، إنجازات كل قسم بحسب التقارير المحفوظة، أداء الفريق بالأرقام المعطاة، العملاء والفرص والعروض، الاستهلاك والمخاطر، أهم 5 توصيات للشهر القادم. اعتمد على البيانات فقط.',{...companySnapshot(),deliverablesThisMonth:db().documents.filter(x=>x.createdBy?.startsWith('agent:')&&Date.parse(x.createdAt)>Date.now()-31*864e5).slice(0,60).map(x=>({title:x.title,by:x.createdBy.slice(6)}))})+`\n\n${batchMarkdown()}`;
  else text=await planning(job);
  const doc=saveReport(job,text);job.lastStatus='ok';job.lastDocumentId=doc.id;
  log('job',`${job.title}: تم`);
 }catch(e){job.lastStatus='failed';job.lastError=String(e.message).slice(0,160);log('job',`${job.title}: تعذّر — ${job.lastError}`);notify('problem','تعذّر عمل دوري لمحمد',`${job.title}: ${job.lastError}`,'autonomy');}
 finally{job.running=false;job.lastRunAt=iso();job.manual=false;await persist();}
 return job;
}
export async function autonomyTick(now=Date.now()){
 const a=st();if(!a.enabled)return [];const due=[];
 for(const j of a.jobs){if(!j.enabled||!j.nextRunAt||j.nextRunAt>now||j.running)continue;j.nextRunAt=computeNext(j,now);due.push(j.key);}
 if(due.length)await persist();
 for(const k of due)await runCeoJob(k).catch(()=>{});
 return due;
}

// ---------- API
export async function handleAutonomy(method,p,readBody,user){
 const d=db(),a=st();
 if(method==='GET'&&p==='/api/counts')return {status:200,body:{unread:(d.notifications||[]).filter(n=>!n.read).length,batch:batchCount()}};
 if(method==='GET'&&p==='/api/autonomy')return {status:200,body:{enabled:a.enabled,enabledAt:a.enabledAt,failures:a.failures,limits:L(),jobs:a.jobs.map(({key,title,frequency,weekday,hour,minute,enabled,nextRunAt,lastRunAt,lastStatus,lastError,running,lastDocumentId})=>({key,title,frequency,weekday,hour,minute,enabled,nextRunAt,lastRunAt,lastStatus,lastError,running,lastDocumentId})),log:a.log.slice(0,20),profiles:EMPLOYEES.map(e=>({id:e.id,name:e.name,title:e.title,...JOB_PROFILES[e.id]})),schedules:(d.schedules||[]).filter(s=>!s.archived).length,activeSchedules:(d.schedules||[]).filter(s=>s.enabled&&!s.archived).length}};
 if(method==='POST'&&p==='/api/autonomy'){const b=await readBody();try{await setAutonomy(Boolean(b.enabled));}catch(e){return {status:409,body:{error:e.message}};}return {status:200,body:{enabled:st().enabled}};}
 const m=p.match(/^\/api\/autonomy\/jobs\/([^/]+)\/run$/);
 if(method==='POST'&&m){const j=a.jobs.find(x=>x.key===m[1]);if(!j)return {status:404,body:{error:'مهمة غير موجودة'}};if(j.running)return {status:409,body:{error:'المهمة قيد التنفيذ'}};if(!aiReady())return {status:409,body:{error:'اربط مزود الذكاء الاصطناعي أولًا'}};j.manual=true;runCeoJob(j.key).catch(()=>{});return {status:202,body:{message:'بدأ التنفيذ وسيصلك إشعار عند الانتهاء'}};}
 if(method==='GET'&&p==='/api/batch')return {status:200,body:batch()};
 if(method==='POST'&&p==='/api/batch/decide'){
  const b=await readBody();const items=(Array.isArray(b.items)?b.items:[]).slice(0,100);const res={done:0,errors:[]};
  for(const it of items){
   const ok=it.decision==='approve'?true:it.decision==='reject'?false:it.decision==='published'?true:null;if(ok===null){res.errors.push('قرار غير معروف');continue;}
   if(it.type==='task'){const t=d.tasks.find(x=>x.id===it.id);if(!t||t.status!=='awaiting_approval'){res.errors.push('مهمة غير متاحة');continue;}t.status=ok?'approved':'rejected';t.updatedAt=iso();audit(user.id,ok?'task.approved':'task.rejected',t.id);}
   else if(it.type==='document'&&it.decision==='published'){const x=d.documents.find(v=>v.id===it.id);if(!x||x.reviewStatus!=='approved'||x.publishedAt){res.errors.push('مستند غير جاهز');continue;}x.publishedAt=iso();audit(user.id,'document.published',x.id,{title:x.title});}
   else if(it.type==='document'){const x=d.documents.find(v=>v.id===it.id);if(!x||x.reviewStatus!=='pending'){res.errors.push('مستند غير متاح');continue;}x.reviewStatus=ok?'approved':'rejected';audit(user.id,ok?'document.approved':'document.rejected',x.id);}
   else if(it.type==='decision'){const [mid,i]=String(it.id).split(':');const m2=(d.meetings||[]).find(v=>v.id===mid),dec=m2?.decisions[+i];if(!dec||dec.status){res.errors.push('قرار غير متاح');continue;}dec.status=ok?'approved':'rejected';audit(user.id,ok?'decision.approved':'decision.rejected',mid,{text:dec.text});}
   else if(it.type==='schedule'){const s=(d.schedules||[]).find(v=>v.id===it.id&&!v.archived);if(!s){res.errors.push('جدول غير متاح');continue;}if(ok)s.ackedAt=iso();else{s.archived=true;s.enabled=false;s.nextRunAt=null;}audit(user.id,ok?'schedule.acknowledged':'schedule.vetoed',s.id);}
   else{res.errors.push('نوع غير معروف');continue;}
   res.done++;
  }
  await persist();return {status:200,body:{...res,remaining:batchCount()}};
 }
 return null;
}
