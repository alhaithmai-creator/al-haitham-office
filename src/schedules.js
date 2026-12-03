// Scheduled employee work: recurring jobs that run on the server (not in the browser),
// save a dated deliverable to the shared documents library, and hand it to colleagues.
import {db,persist,id,audit,EMPLOYEES} from './core.js';
import {createTask,hooks} from './agents.js';
import {profileBrief} from './profiles.js';
import {snapshotFor} from './snapshots.js';

const offsetMin=()=>Number(process.env.TZ_OFFSET_MIN??180); // Saudi Arabia = UTC+3
const dailyCap=()=>Number(process.env.SCHEDULE_DAILY_CAP||6);
const FREQ=['daily','weekly','monthly'];
const RULES='هذه مهمة مجدولة تعمل تلقائيًا. أنتج مسودة داخلية فقط للمالك. لا تدّعِ أنك بحثت في الإنترنت أو استخدمت أداة غير متصلة. لا تخترع أرقامًا أو أسعارًا أو أسماء عملاء أو إحصاءات. ضع بجانب كل ادعاء مهم أحد الوسوم: (معلومة من الشركة) أو (معرفة عامة) أو (افتراض). لا تتواصل مع أحد ولا تنشر شيئًا.';

export const TEMPLATES=[
 {key:'yousef-weekly-market',employeeId:'yousef',title:'متابعة السوق والمنافسين الأسبوعية',frequency:'weekly',weekday:0,hour:9,minute:0,readsFrom:[],folder:'البحث والتحليل',deliverableTitle:'تقرير السوق والمنافسين الأسبوعي',
  instructions:'أعدّ تقريرًا أسبوعيًا للمالك عن فرص السوق السعودي لنشاطي الشركة: (1) الحلول التقنية والذكاء الاصطناعي، (2) الإعلان والتسويق الرقمي والمحتوى. ليس لديك وصول إلى الإنترنت في هذه المهمة، فاعتمد على ذاكرة الشركة ومستنداتها ومعرفتك العامة فقط. ثم اكتب 5 أسئلة بحث محددة يتحقق منها المالك يدويًا هذا الأسبوع، وفرصتين مقترحتين مع سبب كل واحدة. قارن بتقريرك السابق إن وُجد، وبيّن ما تغيّر، ولا تكرر ما كتبته من قبل.'},
 {key:'reem-weekly-content',employeeId:'reem',title:'خطة المحتوى الأسبوعية',frequency:'weekly',weekday:1,hour:9,minute:0,readsFrom:['yousef-weekly-market'],folder:'المحتوى',deliverableTitle:'خطة المحتوى الأسبوعية',
  instructions:'اقرأ تقرير البحث والتحليل الأخير المرفق، واستخرج منه 3 أفكار محتوى مناسبة لحسابات الشركة. اكتب لكل فكرة مسودة منشور كاملة بالعربية مع وصف نصي للصورة أو الفيديو المقترح. كل ما تكتبه مسودة للمراجعة ولن يُنشر قبل اعتماد المالك. لا تضع نتائج أو وعودًا لا دليل عليها.'},
 {key:'mona-weekly-prospects',employeeId:'mona',title:'استهداف العملاء الأسبوعي',frequency:'weekly',weekday:2,hour:10,minute:0,readsFrom:['yousef-weekly-market'],folder:'المبيعات',deliverableTitle:'استهداف العملاء الأسبوعي',
  instructions:'اقرأ تقرير البحث الأخير المرفق، وحدد 3 فئات عملاء محتملين يناسبهم أحد خدمات الشركة. اذكر لكل فئة المشكلة الشائعة والخدمة المناسبة وصياغة رسالة تواصل قصيرة بالعربية يرسلها المالك بنفسه. لا تذكر أسماء شركات حقيقية ولا أرقام هواتف؛ المالك هو من يجد الأسماء الفعلية.'}
];

const T=(key,employeeId,title,weekday,hour,minute,readsFrom,folder,deliverableTitle,instructions,extra={})=>({key,employeeId,title,frequency:'weekly',weekday,hour,minute,readsFrom,folder,deliverableTitle,instructions,auto:true,publicFacing:false,snapshot:null,...extra});
for(const t of TEMPLATES)Object.assign(t,{auto:true,publicFacing:['reem-weekly-content','mona-weekly-prospects'].includes(t.key),snapshot:null});
TEMPLATES.push(
 T('omar-weekly-tech','omar','المراجعة التقنية الأسبوعية',0,10,30,['yousef-weekly-market'],'الهندسة والتقنية','المراجعة التقنية الأسبوعية','راجع الخدمات التقنية المعتمدة للشركة (المواقع، تطبيقات الويب، الأنظمة، النماذج الأولية، حلول الذكاء الاصطناعي، الأتمتة) في ضوء تقرير البحث الأخير المرفق. لكل خدمة حدد: ما يمكن للفريق إنتاجه فعلًا كنص أو كود بأدوات مجانية، وما يحتاج إنسانًا (حساب، رفع، نشر)، وأكبر مخاطرة. ثم قدّم 3 توصيات تقنية عملية لهذا الأسبوع.'),
 T('adam-weekly-video','adam','سيناريو الفيديو الأسبوعي',1,11,0,['reem-weekly-content'],'الفيديو','سيناريو الفيديو الأسبوعي','اقرأ خطة المحتوى الأخيرة المرفقة واختر منها فكرة واحدة، ثم اكتب سيناريو فيديو قصير (أقل من دقيقتين) بالعربية: المشاهد، التعليق الصوتي، قائمة اللقطات، ومدة تقديرية موسومة (افتراض). المخرج نص ومخطط فقط ولا تدّعِ إنتاج فيديو فعلي.',{publicFacing:true}),
 T('karim-weekly-ads','karim','مسودات الإعلانات الأسبوعية',1,11,30,['reem-weekly-content','yousef-weekly-market'],'الإعلانات','مسودات الإعلانات الأسبوعية','اعتمادًا على خطة المحتوى وتقرير البحث المرفقين، اكتب مسودتين إعلانيتين بالعربية لخدمتين معتمدتين. لكل مسودة: النص، الجمهور المقترح، الهدف، وملاحظة (افتراض). لا تقترح مبالغ إنفاق؛ اكتب (يحدد المالك). لا تطلق ولا تدير أي حملة.',{publicFacing:true,weekday:2}),
 T('sara-weekly-product','sara','بطاقة المنتج الأسبوعية',3,9,0,['yousef-weekly-market'],'المنتجات','بطاقة المنتج الأسبوعية','اقترح فكرة منتج رقمي واحد يُباع بنظام الاشتراك أو الترخيص يناسب نشاطي الشركة، اعتمادًا على تقرير البحث الأخير المرفق. اكتب بطاقة منتج: المشكلة، المستخدم، أبرز 5 متطلبات، المخاطر، وسؤالًا واحدًا يتحقق منه المالك. لا وعود بمواعيد أو إيرادات.'),
 T('khaled-weekly-finance','khaled','الملخص المالي الأسبوعي',3,10,30,[],'المالية','الملخص المالي الأسبوعي','لخّص الوضع المالي التشغيلي اعتمادًا على بيانات النظام الفعلية المرفقة فقط (العروض والفرص التي أدخلها المالك). اعرضها في جدول، ثم اكتب ملاحظات، ثم ما ينقص من بيانات لتقييم أدق. إن لم توجد بيانات فقل ذلك صراحة ولا تقدّر أي رقم.',{snapshot:'finance'}),
 T('layla-weekly-team','layla','مراجعة الفريق الأسبوعية',4,9,0,[],'الموارد البشرية','مراجعة الفريق الأسبوعية','راجع أداء الفريق اعتمادًا على أرقام النظام المرفقة فقط. لكل ملاحظة اكتب: الملاحظة، دليلها الرقمي، اقتراحك. حدّد أي أوصاف وظيفية تحتاج وضوحًا أكبر. وإن كانت بيانات موظف قليلة فقل إن التقييم غير كافٍ ولا تحكم عليه.',{snapshot:'performance'}),
 T('noor-weekly-training','noor','خطة التطوير الأسبوعية',4,10,30,['layla-weekly-team'],'التدريب','خطة التطوير الأسبوعية','اقرأ مراجعة الموارد البشرية الأخيرة المرفقة، واقترح خطة تطوير من 3 بنود: المهارة، ولماذا (اربطها بملاحظة موجودة في المراجعة)، وتمرينًا عمليًا من 20 دقيقة بمصادر مجانية فقط.')
);

// Pure function: next run time (UTC ms) strictly after `from`, for a schedule expressed in local time.
export function computeNext(s,from=Date.now(),off=offsetMin()){
 const l=new Date(from+off*60000),Y=l.getUTCFullYear(),M=l.getUTCMonth(),D=l.getUTCDate();
 const at=(y,m,d)=>Date.UTC(y,m,d,s.hour,s.minute)-off*60000;
 if(s.frequency==='daily'){let c=at(Y,M,D);if(c<=from)c+=86400000;return c;}
 if(s.frequency==='weekly'){let c=at(Y,M,D)+((s.weekday-l.getUTCDay()+7)%7)*86400000;if(c<=from)c+=7*86400000;return c;}
 let c=at(Y,M,s.day||1);if(c<=from)c=at(Y,M+1,s.day||1);return c;
}

export async function initSchedules(){
 const d=db();d.schedules||=[];
 for(const t of TEMPLATES){const ex=d.schedules.find(s=>s.key===t.key);if(ex){for(const k of ['auto','publicFacing','snapshot'])if(!(k in ex))ex[k]=t[k];}}
 for(const t of TEMPLATES)if(!d.schedules.some(s=>s.key===t.key))d.schedules.push({id:id(),...t,enabled:false,archived:false,needsApproval:false,nextRunAt:null,lastRunAt:null,lastTaskId:null,createdAt:new Date().toISOString()});
 await persist();
}

function buildDescription(s){
 const d=db();const parts=[s.instructions,'',RULES,'',profileBrief(s.employeeId)];
 const own=d.documents.find(x=>x.scheduleKey===s.key);
 parts.push('',own?`عملك السابق (لا تكرره):\n${own.content.slice(0,2500)}`:'لا يوجد عمل سابق لك في هذه المهمة بعد.');
 for(const k of s.readsFrom||[]){const dep=d.documents.find(x=>x.scheduleKey===k);const src=d.schedules.find(x=>x.key===k);parts.push('',dep?`مدخل من زميلك (${src?.deliverableTitle||k})، بتاريخ ${dep.createdAt.slice(0,10)}:\n${dep.content.slice(0,5000)}`:`لم يصل بعد تقرير (${src?.deliverableTitle||k}) من زميلك؛ اذكر أنك تعمل بدونه ولا تختلق محتواه.`);}
 if(s.snapshot){const data=snapshotFor(s.snapshot);if(data)parts.push('',`بيانات النظام الفعلية (لا تعتمد على غيرها في الأرقام):\n${JSON.stringify(data)}`);}
 return parts.join('\n');
}

function capReached(now){return db().tasks.filter(t=>t.source==='schedule'&&now-new Date(t.createdAt).getTime()<86400000).length>=dailyCap();}

async function launch(s,dueAt,actor){
 const d=db();const runKey=`${s.id}:${dueAt}`;
 if(d.tasks.some(t=>t.runKey===runKey))return null;                       // never run the same occurrence twice
 if(d.tasks.some(t=>t.scheduleId===s.id&&['queued','running'].includes(t.status)))return null; // previous run still busy
 const task=await createTask({title:`${s.title} (مجدولة)`,description:buildDescription(s),employeeId:s.employeeId,createdBy:actor,needsApproval:Boolean(s.needsApproval)});
 Object.assign(task,{scheduleId:s.id,runKey,source:'schedule',runRequested:true});
 s.lastRunAt=new Date().toISOString();s.lastTaskId=task.id;
 audit(actor,'schedule.launched',s.id,{taskId:task.id});await persist();return task;
}

export async function scheduleTick(now=Date.now()){
 const d=db();if(!d.schedules)return [];const launched=[];let dirty=false;
 for(const s of d.schedules){
  if(!s.enabled||s.archived||!s.nextRunAt||s.nextRunAt>now)continue;
  const due=s.nextRunAt;s.nextRunAt=computeNext(s,now);dirty=true;        // advance first: missed runs collapse into one
  if(capReached(now)){audit('scheduler','schedule.skipped_daily_cap',s.id,{});continue;}
  const t=await launch(s,due,'scheduler');if(t)launched.push(t);else audit('scheduler','schedule.skipped_busy',s.id,{});
 }
 if(dirty)await persist();return launched;
}

// Called by runTask after a scheduled task produced a result: save it as a dated, searchable document.
async function saveDeliverable(task){
 if(!task.scheduleId||!task.result)return;
 const d=db();const s=d.schedules?.find(x=>x.id===task.scheduleId);if(!s)return;
 const date=new Date().toISOString().slice(0,10),title=`${s.deliverableTitle} — ${date}`;
 const ex=d.documents.find(x=>x.title===title&&x.scheduleKey===s.key);
 if(ex){ex.content=task.result;ex.updatedAt=new Date().toISOString();ex.taskId=task.id;}
 else d.documents.unshift({id:id(),title,content:task.result,category:s.folder||'عام',createdAt:new Date().toISOString(),createdBy:`agent:${s.employeeId}`,employeeId:s.employeeId,scheduleKey:s.key,taskId:task.id,reviewStatus:s.publicFacing?'pending':'internal',publicFacing:Boolean(s.publicFacing)});
 task.deliverableTitle=title;audit(`agent:${s.employeeId}`,'deliverable.saved',s.id,{title});
}
hooks.afterTask=saveDeliverable;

const view=s=>({...s,employeeName:EMPLOYEES.find(e=>e.id===s.employeeId)?.name,lastTaskStatus:db().tasks.find(t=>t.id===s.lastTaskId)?.status||null});
function clean(b,cur={}){
 const o={};const n=(v,lo,hi)=>Number.isInteger(Number(v))&&Number(v)>=lo&&Number(v)<=hi;
 if('title' in b){o.title=String(b.title).trim().slice(0,120);if(!o.title)throw new Error('العنوان مطلوب');}
 if('instructions' in b){o.instructions=String(b.instructions).trim().slice(0,4000);if(o.instructions.length<20)throw new Error('تعليمات المهمة قصيرة جدًا');}
 if('deliverableTitle' in b)o.deliverableTitle=String(b.deliverableTitle).trim().slice(0,120);
 if('frequency' in b){if(!FREQ.includes(b.frequency))throw new Error('تكرار غير صالح');o.frequency=b.frequency;}
 if('weekday' in b){if(!n(b.weekday,0,6))throw new Error('يوم الأسبوع غير صالح');o.weekday=Number(b.weekday);}
 if('day' in b){if(!n(b.day,1,28))throw new Error('يوم الشهر يجب أن يكون بين 1 و28');o.day=Number(b.day);}
 if('hour' in b){if(!n(b.hour,0,23))throw new Error('الساعة غير صالحة');o.hour=Number(b.hour);}
 if('minute' in b){if(!n(b.minute,0,59))throw new Error('الدقيقة غير صالحة');o.minute=Number(b.minute);}
 if('readsFrom' in b)o.readsFrom=(Array.isArray(b.readsFrom)?b.readsFrom:[]).map(String).slice(0,5);
 if('needsApproval' in b)o.needsApproval=Boolean(b.needsApproval);
 if('enabled' in b)o.enabled=Boolean(b.enabled);
 return o;
}

export async function handleSchedules(method,p,readBody,user){
 const d=db();d.schedules||=[];
 if(method==='GET'&&p==='/api/schedules')return {status:200,body:{schedules:d.schedules.filter(s=>!s.archived).map(view),timezoneOffsetMinutes:offsetMin(),dailyCap:dailyCap()}};
 if(method==='POST'&&p==='/api/schedules'){
  const b=await readBody();if(!EMPLOYEES.some(e=>e.id===b.employeeId))return {status:400,body:{error:'اختر موظفًا صحيحًا'}};
  let o;try{o=clean({frequency:'weekly',weekday:0,day:1,hour:9,minute:0,readsFrom:[],...b});}catch(e){return {status:400,body:{error:e.message}};}
  if(!o.title||!o.instructions)return {status:400,body:{error:'العنوان والتعليمات مطلوبان'}};
  const s={id:id(),key:`custom-${id().slice(0,8)}`,employeeId:b.employeeId,folder:String(b.folder||'عام').slice(0,60),deliverableTitle:o.deliverableTitle||o.title,needsApproval:false,...o,enabled:false,archived:false,nextRunAt:null,lastRunAt:null,lastTaskId:null,createdAt:new Date().toISOString()};
  d.schedules.push(s);audit(user.id,'schedule.created',s.id,{title:s.title});await persist();return {status:201,body:{schedule:view(s)}};
 }
 const m=p.match(/^\/api\/schedules\/([^/]+)(\/run-now)?$/);if(!m)return null;
 const s=d.schedules.find(x=>x.id===m[1]&&!x.archived);if(!s)return {status:404,body:{error:'الجدول غير موجود'}};
 if(method==='POST'&&m[2]){const t=await launch(s,Date.now(),user.id);if(!t)return {status:409,body:{error:'يوجد تنفيذ سابق لهذا الجدول لم ينتهِ بعد'}};return {status:202,body:{task:t,message:'بدأ التنفيذ الآن وسيُحفظ الناتج في مكتبة المستندات'}};}
 if(method==='PATCH'){let o;try{o=clean(await readBody());}catch(e){return {status:400,body:{error:e.message}};}
  Object.assign(s,o);if(s.enabled)s.nextRunAt=computeNext(s);else s.nextRunAt=null;
  audit(user.id,'schedule.updated',s.id,{enabled:s.enabled});await persist();return {status:200,body:{schedule:view(s)}};}
 if(method==='DELETE'){s.archived=true;s.enabled=false;s.nextRunAt=null;audit(user.id,'schedule.archived',s.id);await persist();return {status:200,body:{ok:true}};}
 return null;
}
