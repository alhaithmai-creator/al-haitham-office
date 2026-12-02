// Real internal meetings: each participant gives a model-backed contribution (seeing earlier ones),
// the CEO writes minutes + decisions + action items, minutes are archived, and action items become tasks.
import {db,persist,id,audit,EMPLOYEES} from './core.js';
import {askModel,createTask,callContext} from './agents.js';
const ask=(meta,...args)=>callContext.run(meta,()=>askModel(...args));

const COMPANY='شركة AL HAITHAM AI GROUP تعمل في نشاطين: (1) الحلول التقنية والذكاء الاصطناعي، (2) الإعلان والتسويق الرقمي وصناعة المحتوى. الميزانية الحالية صفر وكل الأدوات مجانية، والمالك هو صاحب القرار النهائي.';
const emp=i=>EMPLOYEES.find(e=>e.id===i);
const iso=()=>new Date().toISOString();
const meetings=()=>db().meetings||(db().meetings=[]);
const light=m=>({id:m.id,title:m.title,status:m.status,participantIds:m.participantIds,scheduledAt:m.scheduledAt,repeat:m.repeat,startedAt:m.startedAt,finishedAt:m.finishedAt,contributions:m.contributions.length,actionItems:m.actionItemTaskIds.length,error:m.error||null,createdAt:m.createdAt});

export async function initMeetings(){
 for(const m of meetings())if(m.status==='running'){m.status='queued';m.error=null;audit('system','meeting.recovered',m.id);} // a restarted process cannot still be running it
 await persist();
}

export function activeMeeting(){const m=meetings().find(x=>x.status==='running')||meetings().find(x=>x.status==='queued');return m?{id:m.id,title:m.title,status:m.status,participantIds:m.participantIds}:null;}

function parseJson(raw){
 const t=String(raw).replace(/^```(?:json)?\s*/i,'').replace(/```\s*$/,'').trim();
 try{return JSON.parse(t);}catch{}
 const a=t.indexOf('{'),b=t.lastIndexOf('}');
 if(a>=0&&b>a){try{return JSON.parse(t.slice(a,b+1));}catch{}}
 return null;
}

function minutesDoc(m){
 const names=m.participantIds.map(x=>emp(x)?.name).join('، ');
 const parts=[`# محضر اجتماع: ${m.title}`,'',`- التاريخ: ${(m.finishedAt||iso()).slice(0,10)}`,`- الرئيس: محمد (المدير التنفيذي)`,`- المشاركون: ${names}`,'','## جدول الأعمال',m.agenda,'','## مداخلات المشاركين'];
 for(const c of m.contributions)parts.push('',`### ${c.name}${c.status==='failed'?' (تعذّرت المداخلة)':''}`,c.status==='done'?c.text:`سبب التعذّر: ${c.error}`);
 parts.push('','## المحضر',m.minutes||'—','','## القرارات');
 parts.push(...(m.decisions.length?m.decisions.map(d=>`- ${d.text}${d.needsOwnerApproval?' (تحتاج اعتماد المالك)':''}`):['- لا قرارات مسجلة.']));
 parts.push('','## المهام الناتجة');
 parts.push(...(m.actionItems.length?m.actionItems.map(a=>`- ${a.title} — ${emp(a.employeeId)?.name||''}`):['- لا مهام ناتجة.']));
 return parts.join('\n');
}

export async function runMeeting(meetingId){
 const m=meetings().find(x=>x.id===meetingId);if(!m)throw new Error('الاجتماع غير موجود');
 if(m.status!=='queued')throw new Error('الاجتماع ليس في الطابور');
 m.status='running';m.startedAt=m.startedAt||iso();m.error=null;audit('meeting','meeting.started',m.id);await persist();
 try{
  for(const pid of m.participantIds){
   if(m.contributions.some(c=>c.employeeId===pid&&c.status==='done'))continue;
   const e=emp(pid);m.contributions=m.contributions.filter(c=>c.employeeId!==pid);
   const before=m.contributions.filter(c=>c.status==='done').map(c=>`- ${c.name}: ${c.text}`).join('\n')||'لا مداخلات سابقة بعد.';
   try{
    const text=await ask({employeeId:pid,meetingId:m.id,kind:'meeting'},[{role:'system',content:`${COMPANY}\nأنت ${e.name}، ${e.title}. تخصصك: ${e.specialty}. أنت مشارك في اجتماع داخلي. قدّم مداخلة لا تزيد عن 120 كلمة بالعربية: (1) رأيك من منظور تخصصك، (2) أي اعتراض أو مخاطرة، (3) توصية واحدة محددة. لا تخترع أرقامًا أو أسعارًا أو بيانات سوق، ووسم الافتراضات بكلمة (افتراض). لا تدّعِ استخدام أدوات أو الإنترنت.`},{role:'user',content:`موضوع الاجتماع: ${m.title}\nجدول الأعمال:\n${m.agenda}\n\nمداخلات زملائك حتى الآن:\n${before}`}]);
    m.contributions.push({employeeId:pid,name:e.name,status:'done',text:String(text).trim(),at:iso()});
   }catch(err){m.contributions.push({employeeId:pid,name:e.name,status:'failed',error:String(err.message).slice(0,200),at:iso()});}
   await persist();
  }
  const done=m.contributions.filter(c=>c.status==='done');
  if(!done.length)throw new Error('لم تنجح أي مداخلة من المشاركين، تحقق من مزودي الذكاء الاصطناعي ثم أعد المحاولة.');
  const roster=EMPLOYEES.map(x=>`${x.id}=${x.name}(${x.role})`).join('، ');
  const raw=await ask({employeeId:'ceo',meetingId:m.id,kind:'meeting'},[{role:'system',content:`${COMPANY}\nأنت محمد، المدير التنفيذي ورئيس هذا الاجتماع. اكتب محضرًا أمينًا اعتمادًا على المداخلات فقط. أعد JSON صالحًا فقط بهذا الشكل: {"minutes":"محضر منظم لا يزيد عن 250 كلمة","decisions":[{"text":"قرار ظهر فعلًا من النقاش","needsOwnerApproval":true}],"actionItems":[{"title":"عنوان قصير","description":"تعليمات تنفيذ","employeeId":"معرّف من القائمة"}]}. القائمة: ${roster}. لا تخترع قرارات أو اتفاقًا لم يظهر في المداخلات؛ إن لم يحصل اتفاق فاذكر ذلك في المحضر واترك القرارات فارغة. من 0 إلى 4 مهام فقط. أي قرار مالي أو تعاقدي أو نشر خارجي يحتاج اعتماد المالك.`},{role:'user',content:`الموضوع: ${m.title}\nجدول الأعمال: ${m.agenda}\n\nالمداخلات:\n${done.map(c=>`### ${c.name}\n${c.text}`).join('\n\n')}`}],{temperature:0.2});
  const j=parseJson(raw);
  if(j&&typeof j==='object'){
   m.minutes=String(j.minutes||'').slice(0,4000)||'لم يُنتج محضر.';
   m.decisions=(Array.isArray(j.decisions)?j.decisions:[]).slice(0,6).map(d=>({text:String(d.text||'').slice(0,500),needsOwnerApproval:d.needsOwnerApproval!==false})).filter(d=>d.text);
   m.actionItems=(Array.isArray(j.actionItems)?j.actionItems:[]).filter(a=>a&&emp(a.employeeId)&&String(a.title||'').trim()).slice(0,4).map(a=>({title:String(a.title).slice(0,180),description:String(a.description||a.title).slice(0,2000),employeeId:a.employeeId}));
  }else{m.minutes=String(raw).slice(0,3000);m.decisions=[];m.actionItems=[];m.parseWarning=true;}
  if(!m.actionItemTaskIds.length){
   for(const a of m.actionItems){const t=await createTask({title:a.title,description:`${a.description}\n\nمصدر المهمة: اجتماع «${m.title}».`,employeeId:a.employeeId,createdBy:`meeting:${m.id}`,needsApproval:true});t.meetingId=m.id;m.actionItemTaskIds.push(t.id);}
  }
  m.finishedAt=iso();
  const content=minutesDoc(m),title=`محضر اجتماع: ${m.title} — ${m.finishedAt.slice(0,10)}`;
  const ex=db().documents.find(d=>d.id===m.documentId);
  if(ex){ex.content=content;ex.title=title;ex.updatedAt=iso();}
  else{const doc={id:id(),title,content,category:'اجتماعات',createdAt:iso(),createdBy:'agent:ceo',meetingId:m.id,reviewStatus:'pending'};db().documents.unshift(doc);m.documentId=doc.id;}
  m.status='completed';audit('meeting','meeting.completed',m.id,{contributions:done.length,tasks:m.actionItemTaskIds.length});
  if(m.repeat==='weekly'&&!m.nextMeetingId){
   const base=Date.parse(m.scheduledAt||m.startedAt);const next=newMeeting({title:m.title,agenda:m.agenda,participantIds:m.participantIds,repeat:'weekly'},`repeat:${m.id}`,new Date(base+7*86400000).toISOString(),'scheduled');
   m.nextMeetingId=next.id;
  }
 }catch(err){m.status='failed';m.error=String(err.message).slice(0,300);m.finishedAt=iso();audit('meeting','meeting.failed',m.id,{error:m.error});}
 await persist();return m;
}

function newMeeting(b,createdBy,scheduledAt,status){
 const m={id:id(),title:b.title,agenda:b.agenda,participantIds:b.participantIds,scheduledAt:scheduledAt||null,repeat:b.repeat||null,status,contributions:[],minutes:null,decisions:[],actionItems:[],actionItemTaskIds:[],documentId:null,createdBy,createdAt:iso(),startedAt:null,finishedAt:null,error:null};
 meetings().unshift(m);return m;
}

export async function processNextMeeting(){const m=meetings().find(x=>x.status==='queued');return m?runMeeting(m.id):null;}

export async function meetingTick(now=Date.now()){
 let n=0;
 for(const m of meetings())if(m.status==='scheduled'&&m.scheduledAt&&Date.parse(m.scheduledAt)<=now){m.status='queued';audit('scheduler','meeting.due',m.id);n++;}
 if(n)await persist();return n;
}

function validate(b){
 const title=String(b.title||'').trim(),agenda=String(b.agenda||'').trim();
 if(title.length<3||title.length>140)throw new Error('عنوان الاجتماع بين 3 و140 حرفًا');
 if(agenda.length<10||agenda.length>3000)throw new Error('جدول الأعمال بين 10 و3000 حرف');
 const ids=[...new Set(Array.isArray(b.participantIds)?b.participantIds:[])];
 if(ids.some(x=>!emp(x)))throw new Error('يوجد مشارك غير معروف');
 if(ids.length<2||ids.length>6)throw new Error('اختر من 2 إلى 6 مشاركين لحماية حصة الذكاء الاصطناعي المجانية');
 let scheduledAt=null;
 if(b.scheduledAt){const t=Date.parse(b.scheduledAt);if(Number.isNaN(t))throw new Error('موعد الاجتماع غير صالح');if(t<Date.now()-60000)throw new Error('موعد الاجتماع في الماضي');if(t>Date.now()+366*86400000)throw new Error('الموعد بعيد جدًا');scheduledAt=new Date(t).toISOString();}
 if(b.repeat&&b.repeat!=='weekly')throw new Error('التكرار المدعوم هو الأسبوعي فقط');
 return {title,agenda,participantIds:ids,scheduledAt,repeat:b.repeat||null};
}

export async function handleMeetings(method,p,readBody,user){
 if(method==='GET'&&p==='/api/meetings')return {status:200,body:{meetings:meetings().map(light)}};
 if(method==='POST'&&p==='/api/meetings'){
  const b=await readBody();let v;try{v=validate(b);}catch(e){return {status:400,body:{error:e.message}};}
  const m=newMeeting(v,user.id,v.scheduledAt,b.startNow?'queued':'scheduled');audit(user.id,'meeting.created',m.id,{title:m.title});await persist();return {status:201,body:{meeting:m}};
 }
 const r=p.match(/^\/api\/meetings\/([^/]+)(?:\/(start|cancel))?$/);if(!r)return null;
 const m=meetings().find(x=>x.id===r[1]);if(!m)return {status:404,body:{error:'الاجتماع غير موجود'}};
 if(method==='GET'&&!r[2])return {status:200,body:{meeting:m}};
 if(method==='POST'&&r[2]==='start'){if(!['scheduled','failed'].includes(m.status))return {status:409,body:{error:'لا يمكن بدء الاجتماع في حالته الحالية'}};m.status='queued';m.error=null;audit(user.id,'meeting.queued',m.id);await persist();return {status:202,body:{meeting:m,message:'أُدرج الاجتماع في الطابور وسيبدأ خلال لحظات'}};}
 if(method==='POST'&&r[2]==='cancel'){if(!['scheduled','queued','failed'].includes(m.status))return {status:409,body:{error:'لا يمكن إلغاء الاجتماع في حالته الحالية'}};m.status='cancelled';audit(user.id,'meeting.cancelled',m.id);await persist();return {status:200,body:{meeting:m}};}
 return null;
}
