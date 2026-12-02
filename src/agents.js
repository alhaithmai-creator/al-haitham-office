import {EMPLOYEES,db,id,persist,audit} from './core.js';
const isGeminiKey=()=>String(process.env.AI_API_KEY||'').startsWith('AIza');
const GEMINI_URL='https://generativelanguage.googleapis.com/v1beta/openai';
const list=v=>String(v||'').split(',').map(x=>x.trim()).filter(Boolean);
// Builds the ordered provider pool from environment variables. Order = priority.
export function providerPool(first){
 const pool=[];
 if(process.env.AI_API_KEY){
  const base=(process.env.AI_BASE_URL||(isGeminiKey()?GEMINI_URL:'https://api.openai.com/v1')).replace(/\/$/,'');
  const main=first||process.env.AI_MODEL||(isGeminiKey()?'gemini-flash-latest':'gpt-4.1-mini');
  const extra=list(process.env.AI_FALLBACK_MODELS??(isGeminiKey()?'gemini-2.5-flash-lite,gemini-flash-latest':''));
  for(const m of new Set([main,...extra]))pool.push({name:isGeminiKey()?'Gemini':'Main',base,key:process.env.AI_API_KEY,model:m});
 }
 if(process.env.GROQ_API_KEY)for(const m of list(process.env.GROQ_MODEL||'llama-3.3-70b-versatile'))pool.push({name:'Groq',base:'https://api.groq.com/openai/v1',key:process.env.GROQ_API_KEY,model:m});
 if(process.env.OPENROUTER_API_KEY)for(const m of list(process.env.OPENROUTER_MODEL||'meta-llama/llama-3.3-70b-instruct:free'))pool.push({name:'OpenRouter',base:'https://openrouter.ai/api/v1',key:process.env.OPENROUTER_API_KEY,model:m});
 if(process.env.EXTRA_AI_BASE_URL&&process.env.EXTRA_AI_API_KEY&&process.env.EXTRA_AI_MODEL)for(const m of list(process.env.EXTRA_AI_MODEL))pool.push({name:'Extra',base:process.env.EXTRA_AI_BASE_URL.replace(/\/$/,''),key:process.env.EXTRA_AI_API_KEY,model:m});
 return pool;
}
export const providerNames=()=>[...new Set(providerPool().map(x=>x.name))];
export function aiReady(){return providerPool().length>0;}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// Circuit breaker: a provider/model that just failed is skipped for a short time so the next request is answered fast.
const cooldown=new Map();
const keyOf=e=>`${e.base}|${e.model}`;
const isCooling=e=>(cooldown.get(keyOf(e))||0)>Date.now();
const cool=(e,status)=>cooldown.set(keyOf(e),Date.now()+(status===429?60000:status===503?30000:20000));
async function rawCall(entry,messages,temperature){
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),Number(process.env.AI_TIMEOUT_MS||60000));
 try{
  const res=await fetch(entry.base+'/chat/completions',{method:'POST',headers:{'Authorization':`Bearer ${entry.key}`,'Content-Type':'application/json'},body:JSON.stringify({model:entry.model,messages,temperature}),signal:controller.signal});
  const data=await res.json().catch(()=>({}));
  if(!res.ok){const err=new Error((Array.isArray(data)?data[0]?.error?.message:data.error?.message)||`HTTP ${res.status}`);err.status=res.status;throw err;}
  const text=data.choices?.[0]?.message?.content;
  if(!text)throw Object.assign(new Error('empty response'),{status:502});
  return text;
 }finally{clearTimeout(timer);}
}
async function callOnce(entry,messages,temperature){
 const t0=Date.now(),inChars=messages.reduce((s,m)=>s+String(m.content||'').length,0),meta=callContext.getStore()||{};
 try{const out=await rawCall(entry,messages,temperature);if(hooks.onCall)hooks.onCall({...meta,provider:entry.name,model:entry.model,ok:true,status:200,ms:Date.now()-t0,inChars,outChars:out.length});return out;}
 catch(e){if(hooks.onCall)hooks.onCall({...meta,provider:entry.name,model:entry.model,ok:false,status:e.status||e.name,message:String(e.message).slice(0,160),ms:Date.now()-t0,inChars,outChars:0});throw e;}
}
// Provider model names change often. If a provider says the model is gone (404), ask the provider which models
// this key can really use, pick the best chat model, remember it and retry. No manual renaming needed.
const discovered=new Map();
const PREFER=[/gpt-oss-120b/i,/llama-3\.3-70b/i,/llama-4/i,/gpt-oss-20b/i,/qwen.*(235|72|32)b/i,/deepseek/i,/gemma.*(27|12)b/i,/mistral/i,/llama-3\.1-8b/i];
const SKIP=/whisper|tts|speech|guard|embed|moderation|orpheus|playai|vision|image|audio|rerank|safeguard/i;
async function discoverModel(entry){
 const hit=discovered.get(entry.base);if(hit&&hit.until>Date.now())return hit.model;
 try{
  const res=await fetch(entry.base+'/models',{headers:{'Authorization':`Bearer ${entry.key}`},signal:AbortSignal.timeout(10000)});
  const data=await res.json().catch(()=>({}));
  let ids=(data.data||[]).filter(m=>m&&m.id&&(m.active!==false)).filter(m=>!entry.base.includes('openrouter')||(m.id.endsWith(':free')&&String(m.pricing?.prompt)==='0')).map(m=>m.id).filter(id=>!SKIP.test(id));
  const rank=id=>{const i=PREFER.findIndex(r=>r.test(id));return i<0?99:i;};
  ids.sort((a,b)=>rank(a)-rank(b));
  const model=ids[0]||null;
  discovered.set(entry.base,{model,until:Date.now()+(model?3600000:120000)});
  return model;
 }catch{discovered.set(entry.base,{model:null,until:Date.now()+120000});return null;}
}
export async function askModel(messages,{model,temperature=0.35}={}){
 const pool=providerPool(model);
 if(!pool.length) throw new Error('لم يتم ربط مزود الذكاء الاصطناعي بعد. أضف AI_API_KEY في متغيرات Railway.');
 const failures=[];
 for(let round=0;round<2;round++){
  if(round)await sleep(2000);
  const ready=pool.filter(e=>round||!isCooling(e));
  for(const entry of (ready.length?ready:pool)){
   const known=discovered.get(entry.base);
   const first=(known?.model&&entry.name!=='Main'&&entry.name!=='Gemini')?{...entry,model:known.model}:entry;
   try{const out=await callOnce(first,messages,temperature);cooldown.delete(keyOf(entry));return out;}
   catch(e){
    if((e.status===404||e.status===400)&&entry.name!=='Main'&&entry.name!=='Gemini'){
     const alt=await discoverModel(entry);
     if(alt&&alt!==first.model){try{const out=await callOnce({...entry,model:alt},messages,temperature);cooldown.delete(keyOf(entry));return out;}catch(e2){e=e2;}}
    }
    cool(entry,e.status);failures.push(`${entry.name}/${entry.model}: ${e.status||e.name} ${String(e.message).slice(0,80)}`);
   }
  }
 }
 throw new Error('تعذّر الوصول إلى مزودي الذكاء الاصطناعي حاليًا. أعد المحاولة بعد لحظات. ('+failures.slice(-4).join(' | ')+')');
}
let diagCache={at:0,data:null};
export async function testProviders(){
 if(diagCache.data&&Date.now()-diagCache.at<60000)return diagCache.data;
 const seen=new Set();const entries=providerPool().filter(e=>{const k=keyOf(e);if(seen.has(k))return false;seen.add(k);return true;}).slice(0,8);
 const data=await Promise.all(entries.map(async entry=>{
  const t=Date.now();const msgs=[{role:'user',content:'قل كلمة واحدة: مرحبا'}];
  const rec=(ok,model,e)=>({provider:entry.name,model,ok,status:ok?200:(e?.status||e?.name||'error'),message:ok?'يعمل':String(e?.message||'').slice(0,160),ms:Date.now()-t});
  try{await callOnce(entry,msgs,0);return rec(true,entry.model);}
  catch(e){
   if((e.status===404||e.status===400)&&entry.name!=='Main'&&entry.name!=='Gemini'){
    const alt=await discoverModel(entry);
    if(alt){try{await callOnce({...entry,model:alt},msgs,0);return {...rec(true,alt),message:`يعمل بعد اكتشاف النموذج تلقائيًا (بدل ${entry.model})`};}catch(e2){return rec(false,alt,e2);}}
    return rec(false,entry.model,e);
   }
   return rec(false,entry.model,e);
  }
 }));
 diagCache={at:Date.now(),data};return data;
}
function terms(value){return String(value||'').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu,' ').split(/\s+/).filter(x=>x.length>2);}
export function rankKnowledgeEntries(entries,query='',limit=8){const q=terms(query);if(!q.length)return entries.slice(0,limit).map(x=>({...x,score:0}));return entries.map(x=>{const hay=terms(x.title+' '+x.content);let score=0;for(const t of q){const count=hay.filter(w=>w===t).length;if(count)score+=1+Math.min(count-1,3)*.25;}if(x.kind==='memory')score*=1.15;return {...x,score};}).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||String(b.at).localeCompare(String(a.at))).slice(0,limit);}
export function retrieveKnowledge(query='',limit=8){const entries=[...(db().memory||[]).map(x=>({kind:'memory',title:'ذاكرة مؤسسية',content:x.value,at:x.createdAt})),...(db().documents||[]).map(x=>({kind:'document',title:x.title,content:x.content,at:x.createdAt}))];return rankKnowledgeEntries(entries,query,limit);}
const context=(query='')=>{const knowledge=retrieveKnowledge(query,8).map(x=>`[${x.kind==='document'?'مستند':'ذاكرة'}: ${x.title}]\n${x.content.slice(0,2200)}`).join('\n\n');const projects=(db().projects||[]).filter(x=>x.status!=='completed').slice(0,10).map(x=>`${x.name} [${x.status}]: ${x.description}`).join('\n');const tasks=(db().tasks||[]).slice(0,18).map(t=>`${t.title} | ${t.employeeName} | ${t.status}`).join('\n');return `أنت تعمل ضمن ${db().settings.companyName}، المكتب ${db().settings.officeName}. المالك وصاحب القرار النهائي: ${db().settings.ownerName}. الرئيس التنفيذي: محمد. أجب بالعربية الواضحة وباختصار مفيد. لا تدّع تنفيذ إجراء خارجي أو إرسال رسالة أو دفع مال أو تعديل نظام ما لم تنفذه أداة حقيقية. القرارات المالية أو القانونية أو التعاقدية أو النشر الخارجي تتطلب موافقة المالك.\n\nمعرفة الشركة ذات الصلة بطلب المستخدم (استرجاع بالكلمات المفتاحية؛ قد لا تكون شاملة):\n${knowledge||'لم يُعثر على معرفة مطابقة.'}\n\nالمشاريع الجارية:\n${projects||'لا توجد مشاريع مسجلة بعد.'}\n\nآخر المهام المسجلة (بيانات فعلية من النظام):\n${tasks||'لا توجد مهام مسجلة.'}\n\nتعليمات الدقة: عند السؤال عن المهام أو المشاريع، أجب فقط مما ورد أعلاه. إذا لم تكفِ البيانات فصرّح بذلك ولا تخمّن.`;};
export async function ceoReply(text,history=[]){const team=EMPLOYEES.map(e=>`${e.name} (${e.title}): ${e.specialty}`).join('؛ ');return askModel([{role:'system',content:context(text)+` فريق الشركة الفعلي الموجود في النظام (${EMPLOYEES.length}): ${team}. اعتمد على هذا الفريق ولا تقل إنه غير موجود. ولا تخترع أرقامًا أو بيانات سوق؛ ميّز بين المعروف والتقدير، وإن لم تعرف فقل ذلك.`+' أنت محمد، المدير التنفيذي الذكي. افهم توجيه المالك، حلله، اقترح خطة، وحدد الموظفين المناسبين. لا تعتمد قرارًا حساسًا نيابة عن المالك.'},...history.slice(-12),{role:'user',content:text}]);}
export async function employeeWork(employeeId,task){const employee=EMPLOYEES.find(e=>e.id===employeeId);if(!employee)throw new Error('الموظف غير معروف');return askModel([{role:'system',content:context(`${task.title} ${task.description}`)+` أنت ${employee.name}، ${employee.title}. تخصصك: ${employee.specialty}. نفّذ المهمة ضمن تخصصك، وقدم مخرجًا منظمًا يتضمن: فهم المهمة، العمل المنجز، الافتراضات، المخاطر، والتوصية التالية. لا تخترع بيانات أو تدّعي الوصول إلى أنظمة غير متصلة.`},{role:'user',content:task}]);}

export async function planTasksFromCEO(request,createdBy='owner'){
 const roster=EMPLOYEES.map(e=>({id:e.id,name:e.name,role:e.role,specialty:e.specialty}));
 const raw=await askModel([{role:'system',content:context(request)+` أنت محمد الرئيس التنفيذي. حوّل طلب المالك إلى خطة مهام قابلة للتنفيذ، واختر الموظفين من هذه القائمة فقط: ${JSON.stringify(roster)}. أعد JSON صالحًا فقط بهذا الشكل: {"summary":"ملخص الخطة","tasks":[{"title":"عنوان قصير","description":"تعليمات تنفيذ مفصلة","employeeId":"id من القائمة","needsApproval":true}]}. أنشئ من 1 إلى 5 مهام فقط. اجعل needsApproval=true للقرارات المالية أو القانونية أو التعاقدية أو أي نشر/تواصل خارجي.`},{role:'user',content:request}],{temperature:0.2});
 let parsed;try{const cleaned=raw.replace(/^```(?:json)?\s*/i,'').replace(/```$/,'').trim();parsed=JSON.parse(cleaned);}catch{throw new Error('لم يتمكن محمد من إخراج خطة منظمة. أعد صياغة الطلب وحاول مرة أخرى.');}
 if(!Array.isArray(parsed.tasks)||!parsed.tasks.length)throw new Error('الخطة لا تحتوي مهام صالحة');
 const created=[];for(const item of parsed.tasks.slice(0,5)){if(!EMPLOYEES.some(e=>e.id===item.employeeId))continue;created.push(await createTask({title:String(item.title||'مهمة جديدة').slice(0,180),description:String(item.description||request).slice(0,12000),employeeId:item.employeeId,createdBy,needsApproval:Boolean(item.needsApproval)}));}
 if(!created.length)throw new Error('لم تتضمن الخطة موظفين معروفين');
 return {summary:String(parsed.summary||'خطة عمل مقترحة'),tasks:created};
}

export async function createTask({title,description,employeeId,createdBy='owner',needsApproval=false,projectId=null}){const employee=EMPLOYEES.find(e=>e.id===employeeId);if(!employee)throw new Error('اختر موظفًا صحيحًا');const task={id:id(),title,description,employeeId,employeeName:employee.name,projectId:projectId||null,status:'queued',createdBy,needsApproval,result:null,error:null,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};db().tasks.unshift(task);audit(createdBy,'task.created',task.id,{employeeId,title});await persist();return task;}
import {AsyncLocalStorage} from 'node:async_hooks';
export const callContext=new AsyncLocalStorage();
export const hooks={afterTask:null,onCall:null};
export async function runTask(taskId){const task=db().tasks.find(t=>t.id===taskId);if(!task)throw new Error('المهمة غير موجودة');if(task.status==='running')throw new Error('المهمة قيد التنفيذ');task.status='running';task.runRequested=false;delete task.finishedAt;task.startedAt=new Date().toISOString();task.updatedAt=new Date().toISOString();await persist();try{task.result=await callContext.run({employeeId:task.employeeId,taskId:task.id,kind:task.source==='schedule'?'schedule':'task'},()=>employeeWork(task.employeeId,`${task.title}\n\n${task.description}`));if(hooks.afterTask)await hooks.afterTask(task);task.status=task.needsApproval?'awaiting_approval':'completed';task.finishedAt=new Date().toISOString();task.updatedAt=new Date().toISOString();audit('agent','task.completed',task.id,{status:task.status});}catch(e){task.status='failed';task.error=e.message;task.finishedAt=new Date().toISOString();task.updatedAt=new Date().toISOString();audit('agent','task.failed',task.id,{error:e.message});}await persist();return task;}

export async function processNextQueuedTask(){
 const task=db().tasks.find(t=>t.status==='queued'&&t.runRequested===true);
 if(!task)return null;
 return runTask(task.id);
}
