// Services catalog, clients (CRM), opportunities and price quotes.
// Prices are only ever entered by the owner; nothing here invents a price.
import {db,persist,id,audit,EMPLOYEES} from './core.js';
import {createTask} from './agents.js';

const iso=()=>new Date().toISOString();
const emp=i=>EMPLOYEES.find(e=>e.id===i);
const S=(key,name,business,employeeIds,extra={})=>({key,name,business,employeeIds,description:'',tools:'',phases:[],pricingModel:'',active:true,clientFacing:false,toolsReady:false,deferred:false,...extra});
export const SERVICE_SEED=[
 S('web-design','تصميم وتطوير المواقع الإلكترونية','digital',['omar','sara','reem']),
 S('web-apps','تطوير تطبيقات الويب','digital',['omar']),
 S('business-systems','تطوير الأنظمة الإدارية والتجارية','digital',['omar','sara']),
 S('prototypes','بناء النماذج الأولية للمنتجات الرقمية','digital',['sara','omar']),
 S('ai-solutions','تطوير حلول الذكاء الاصطناعي','digital',['omar','yousef']),
 S('automation','أتمتة العمليات والأعمال','digital',['omar']),
 S('ai-integration','دمج تقنيات الذكاء الاصطناعي في الأنظمة القائمة','digital',['omar']),
 S('custom-tech','تطوير حلول تقنية مخصصة للشركات والأفراد','digital',['omar','sara']),
 S('social-management','إدارة حسابات التواصل الاجتماعي','marketing',['reem','karim','mona']),
 S('content-strategy','إعداد خطط واستراتيجيات المحتوى','marketing',['reem','mona']),
 S('copywriting','كتابة المحتوى التسويقي والإعلاني','marketing',['reem']),
 S('ad-design','تصميم المنشورات والمواد الإعلانية','marketing',['karim','reem']),
 S('short-video','إنتاج وتحرير الفيديوهات القصيرة','marketing',['adam']),
 S('promo-content','إعداد المحتوى الترويجي للمنتجات والخدمات','marketing',['reem','adam']),
 S('social-analytics','تحليل أداء حسابات التواصل الاجتماعي','marketing',['yousef','karim']),
 S('performance-reports','إعداد تقارير الأداء والتوصيات التسويقية','marketing',['yousef','karim']),
 ...[['feasibility','دراسات الجدوى الاقتصادية'],['research','الأبحاث والدراسات التجارية المتخصصة'],['seo','تحسين محركات البحث المتقدم SEO'],['paid-ads','إدارة الحملات الإعلانية المدفوعة المتقدمة'],['email-marketing','التسويق بالبريد الإلكتروني المتقدم'],['pr','العلاقات العامة وإدارة السمعة'],['consulting','الاستشارات المؤسسية المتخصصة']].map(([k,n])=>S(k,n,'future',[],{active:false,deferred:true}))
];

export async function initBusiness(){
 const d=db();d.services||=[];d.clients||=[];d.deals||=[];d.quotes||=[];
 for(const s of SERVICE_SEED)if(!d.services.some(x=>x.key===s.key))d.services.push({id:id(),...s,createdAt:iso()});
 await persist();
}

const str=(v,max,label,req=false)=>{const s=String(v??'').trim();if(req&&!s)throw new Error(`${label} مطلوب`);if(s.length>max)throw new Error(`${label} أطول من ${max} حرفًا`);return s;};
const num=(v,label)=>{if(v===null||v===''||v===undefined)return null;const n=Number(v);if(!Number.isFinite(n)||n<0)throw new Error(`${label} يجب أن يكون رقمًا صفرًا أو أكبر`);return Math.round(n*100)/100;};
const oneOf=(v,list,label)=>{if(!list.includes(v))throw new Error(`${label} غير صالح`);return v;};
const err=(status,message)=>({status,body:{error:message}});
const CLIENT_STATUS=['lead','contacted','negotiating','won','lost'],CLIENT_TYPE=['individual','company'];
const DEAL_STAGE=['new','qualified','proposal','negotiation','won','lost'];

function cleanService(b,partial){
 const o={};const has=k=>!partial||k in b;
 if(has('name'))o.name=str(b.name,140,'اسم الخدمة',true);
 if('description' in b)o.description=str(b.description,1500,'الوصف');
 if('tools' in b)o.tools=str(b.tools,500,'الأدوات');
 if('pricingModel' in b)o.pricingModel=str(b.pricingModel,300,'طريقة التسعير');
 if('phases' in b)o.phases=(Array.isArray(b.phases)?b.phases:String(b.phases||'').split('\n')).map(x=>String(x).trim()).filter(Boolean).slice(0,12);
 if('employeeIds' in b){const ids=[...new Set(Array.isArray(b.employeeIds)?b.employeeIds:[])];if(ids.some(x=>!emp(x)))throw new Error('موظف غير معروف');o.employeeIds=ids;}
 for(const k of ['active','clientFacing','toolsReady','internalOnly'])if(k in b)o[k]=Boolean(b[k]);
 return o;
}
function cleanClient(b,partial){
 const o={};const has=k=>!partial||k in b;
 if(has('name'))o.name=str(b.name,120,'اسم العميل',true);
 if(has('type'))o.type=oneOf(b.type||'individual',CLIENT_TYPE,'نوع العميل');
 if('status' in b)o.status=oneOf(b.status,CLIENT_STATUS,'حالة العميل');
 for(const [k,max,l] of [['phone',30,'الهاتف'],['email',120,'البريد'],['source',120,'المصدر'],['notes',2000,'الملاحظات'],['city',80,'المدينة']])if(k in b)o[k]=str(b[k],max,l);
 if('serviceIds' in b){const ids=[...new Set(Array.isArray(b.serviceIds)?b.serviceIds:[])];if(ids.some(x=>!db().services.some(s=>s.id===x)))throw new Error('خدمة غير معروفة');o.serviceIds=ids;}
 if('ownerEmployeeId' in b){if(b.ownerEmployeeId&&!emp(b.ownerEmployeeId))throw new Error('موظف غير معروف');o.ownerEmployeeId=b.ownerEmployeeId||'mona';}
 return o;
}
function cleanDeal(b,partial){
 const o={};const d=db();
 if(!partial||'clientId' in b){if(!d.clients.some(c=>c.id===b.clientId&&!c.archived))throw new Error('عميل غير موجود');o.clientId=b.clientId;}
 if('serviceId' in b){if(b.serviceId&&!d.services.some(s=>s.id===b.serviceId))throw new Error('خدمة غير معروفة');o.serviceId=b.serviceId||null;}
 if(!partial||'title' in b)o.title=str(b.title,160,'عنوان الفرصة',true);
 if('stage' in b)o.stage=oneOf(b.stage,DEAL_STAGE,'مرحلة الفرصة');
 if('valueEstimate' in b)o.valueEstimate=num(b.valueEstimate,'القيمة التقديرية');
 if('nextStep' in b)o.nextStep=str(b.nextStep,300,'الخطوة التالية');
 if('ownerEmployeeId' in b){if(b.ownerEmployeeId&&!emp(b.ownerEmployeeId))throw new Error('موظف غير معروف');o.ownerEmployeeId=b.ownerEmployeeId||'mona';}
 return o;
}
function cleanQuote(b,partial){
 const o={};const d=db();
 if(!partial||'clientId' in b){if(!d.clients.some(c=>c.id===b.clientId&&!c.archived))throw new Error('عميل غير موجود');o.clientId=b.clientId;}
 if('serviceId' in b){if(b.serviceId&&!d.services.some(s=>s.id===b.serviceId))throw new Error('خدمة غير معروفة');o.serviceId=b.serviceId||null;}
 if('dealId' in b){if(b.dealId&&!d.deals.some(x=>x.id===b.dealId))throw new Error('فرصة غير معروفة');o.dealId=b.dealId||null;}
 if(!partial||'title' in b)o.title=str(b.title,160,'عنوان العرض',true);
 if('scope' in b)o.scope=str(b.scope,4000,'نطاق العمل');
 if('deliverables' in b)o.deliverables=(Array.isArray(b.deliverables)?b.deliverables:String(b.deliverables||'').split('\n')).map(x=>String(x).trim()).filter(Boolean).slice(0,20);
 if('durationDays' in b)o.durationDays=b.durationDays===''||b.durationDays==null?null:Math.round(num(b.durationDays,'المدة'));
 if('terms' in b)o.terms=str(b.terms,3000,'الشروط');
 if('validUntil' in b){if(b.validUntil){if(Number.isNaN(Date.parse(b.validUntil)))throw new Error('تاريخ صلاحية العرض غير صالح');o.validUntil=new Date(b.validUntil).toISOString().slice(0,10);}else o.validUntil=null;}
 if('items' in b){
  if(!Array.isArray(b.items)||b.items.length>30)throw new Error('بنود العرض غير صالحة');
  o.items=b.items.filter(i=>String(i.description||'').trim()).map(i=>({description:str(i.description,200,'وصف البند',true),qty:Math.max(num(i.qty??1,'الكمية')||0,0),unitPrice:num(i.unitPrice??0,'سعر الوحدة')||0}));
 }
 return o;
}
const total=q=>Math.round((q.items||[]).reduce((s,i)=>s+i.qty*i.unitPrice,0)*100)/100;

const TRANSITIONS={ // action -> [from statuses, to status]
 submit:[['draft'],'awaiting_owner'],approve:[['awaiting_owner'],'approved'],reject:[['awaiting_owner'],'draft'],
 send:[['approved'],'sent'],reopen:[['approved'],'draft'],accept:[['sent'],'accepted'],decline:[['sent'],'rejected'],expire:[['sent'],'expired']
};

export async function handleBusiness(method,p,readBody,user){
 const d=db();
 // ---- services
 if(method==='GET'&&p==='/api/services')return {status:200,body:{services:d.services}};
 if(method==='POST'&&p==='/api/services'){try{const b=await readBody();const o=cleanService(b,false);const s={id:id(),key:`custom-${id().slice(0,8)}`,business:['digital','marketing','future'].includes(b.business)?b.business:'digital',employeeIds:[],description:'',tools:'',phases:[],pricingModel:'',active:false,clientFacing:false,toolsReady:false,deferred:false,...o,createdAt:iso()};d.services.push(s);audit(user.id,'service.created',s.id,{name:s.name});await persist();return {status:201,body:{service:s}};}catch(e){return err(400,e.message);}}
 let m=p.match(/^\/api\/services\/([^/]+)$/);
 if(m&&method==='PATCH'){const s=d.services.find(x=>x.id===m[1]);if(!s)return err(404,'الخدمة غير موجودة');try{const o=cleanService(await readBody(),true);const next={...s,...o};
  if(o.clientFacing&&!next.active)return err(409,'فعّل الخدمة أولًا قبل عرضها للعملاء');
  if(!next.active)next.clientFacing=false; // deactivating always hides the service from clients
  if(next.clientFacing&&!next.toolsReady)return err(409,'لا يمكن عرض الخدمة للعملاء قبل تأكيد جاهزية أدوات تنفيذها');
  Object.assign(s,next);audit(user.id,'service.updated',s.id,{});await persist();return {status:200,body:{service:s}};}catch(e){return err(400,e.message);}}
 // ---- clients
 if(method==='GET'&&p==='/api/clients')return {status:200,body:{clients:d.clients.filter(c=>!c.archived),deals:d.deals,quotes:d.quotes.map(q=>({...q,total:total(q)}))}};
 if(method==='POST'&&p==='/api/clients'){try{const o=cleanClient(await readBody(),false);const c={id:id(),type:'individual',status:'lead',phone:'',email:'',source:'',notes:'',city:'',serviceIds:[],ownerEmployeeId:'mona',...o,interactions:[],archived:false,createdAt:iso()};d.clients.unshift(c);audit(user.id,'client.created',c.id,{name:c.name});await persist();return {status:201,body:{client:c}};}catch(e){return err(400,e.message);}}
 m=p.match(/^\/api\/clients\/([^/]+)(\/interactions)?$/);
 if(m){const c=d.clients.find(x=>x.id===m[1]&&!x.archived);if(!c)return err(404,'العميل غير موجود');
  if(method==='POST'&&m[2]){try{const b=await readBody();const it={id:id(),at:iso(),channel:oneOf(b.channel||'other',['call','whatsapp','email','meeting','other'],'قناة التواصل'),summary:str(b.summary,1000,'ملخص التواصل',true)};c.interactions.unshift(it);if(c.status==='lead')c.status='contacted';audit(user.id,'client.interaction',c.id,{});await persist();return {status:201,body:{client:c}};}catch(e){return err(400,e.message);}}
  if(method==='PATCH'&&!m[2]){try{Object.assign(c,cleanClient(await readBody(),true));audit(user.id,'client.updated',c.id,{});await persist();return {status:200,body:{client:c}};}catch(e){return err(400,e.message);}}
  if(method==='DELETE'&&!m[2]){if(d.quotes.some(q=>q.clientId===c.id&&['awaiting_owner','approved','sent'].includes(q.status)))return err(409,'لدى العميل عروض قائمة، أغلقها أولًا');c.archived=true;audit(user.id,'client.archived',c.id,{});await persist();return {status:200,body:{ok:true}};}
 }
 // ---- deals
 if(method==='POST'&&p==='/api/deals'){try{const o=cleanDeal(await readBody(),false);const x={id:id(),stage:'new',valueEstimate:null,nextStep:'',ownerEmployeeId:'mona',serviceId:null,...o,createdAt:iso(),updatedAt:iso()};d.deals.unshift(x);audit(user.id,'deal.created',x.id,{});await persist();return {status:201,body:{deal:x}};}catch(e){return err(400,e.message);}}
 m=p.match(/^\/api\/deals\/([^/]+)$/);
 if(m&&method==='PATCH'){const x=d.deals.find(v=>v.id===m[1]);if(!x)return err(404,'الفرصة غير موجودة');try{const o=cleanDeal(await readBody(),true);delete o.clientId;Object.assign(x,o,{updatedAt:iso()});audit(user.id,'deal.updated',x.id,{stage:x.stage});await persist();return {status:200,body:{deal:x}};}catch(e){return err(400,e.message);}}
 // ---- quotes
 if(method==='POST'&&p==='/api/quotes'){try{const o=cleanQuote(await readBody(),false);const year=new Date().getFullYear();const seq=d.quotes.filter(q=>q.number.startsWith(`Q-${year}-`)).length+1;
  const q={id:id(),number:`Q-${year}-${String(seq).padStart(3,'0')}`,serviceId:null,dealId:null,scope:'',deliverables:[],durationDays:null,terms:'',validUntil:null,items:[],...o,currency:'SAR',status:'draft',history:[{at:iso(),by:user.id,action:'created'}],createdAt:iso(),updatedAt:iso()};
  d.quotes.unshift(q);audit(user.id,'quote.created',q.id,{number:q.number});await persist();return {status:201,body:{quote:{...q,total:total(q)}}};}catch(e){return err(400,e.message);}}
 m=p.match(/^\/api\/quotes\/([^/]+)(?:\/(transition|scope-draft))?$/);
 if(m){const q=d.quotes.find(x=>x.id===m[1]);if(!q)return err(404,'العرض غير موجود');
  if(method==='PATCH'&&!m[2]){if(q.status!=='draft')return err(409,'لا يمكن تعديل عرض خرج من حالة المسودة');try{const o=cleanQuote(await readBody(),true);delete o.clientId;Object.assign(q,o,{updatedAt:iso()});audit(user.id,'quote.updated',q.id,{});await persist();return {status:200,body:{quote:{...q,total:total(q)}}};}catch(e){return err(400,e.message);}}
  if(method==='POST'&&m[2]==='transition'){const b=await readBody();const t=TRANSITIONS[b.action];if(!t)return err(400,'إجراء غير معروف');if(!t[0].includes(q.status))return err(409,'هذا الإجراء غير متاح في حالة العرض الحالية');
   if(b.action==='approve'){if(!q.items.length||total(q)<=0)return err(409,'لا يمكن اعتماد عرض بلا بنود وسعر');if(q.validUntil&&q.validUntil<iso().slice(0,10))return err(409,'انتهت صلاحية العرض، عدّل التاريخ أولًا');}
   if(b.action==='submit'&&!q.items.length)return err(409,'أضف بنود التسعير قبل الإرسال للاعتماد');
   q.status=t[1];q.updatedAt=iso();q.history.push({at:iso(),by:user.id,action:b.action,note:str(b.note||'',300,'الملاحظة')});
   if(b.action==='accept'){const deal=d.deals.find(x=>x.id===q.dealId);if(deal){deal.stage='won';deal.updatedAt=iso();}const c=d.clients.find(x=>x.id===q.clientId);if(c)c.status='won';}
   audit(user.id,`quote.${b.action}`,q.id,{number:q.number});await persist();return {status:200,body:{quote:{...q,total:total(q)}}};}
  if(method==='POST'&&m[2]==='scope-draft'){if(q.status!=='draft')return err(409,'مسودة النطاق متاحة للعروض في حالة المسودة فقط');
   const c=d.clients.find(x=>x.id===q.clientId),s=d.services.find(x=>x.id===q.serviceId);
   const task=await createTask({title:`مسودة نطاق العمل — ${q.number}`,employeeId:'mona',createdBy:user.id,needsApproval:true,description:`اكتب مسودة نطاق عمل ومخرجات ومراحل تنفيذ لعرض سعر لعميل. العميل: ${c?.name} (${c?.type==='company'?'شركة':'فرد'}). الخدمة: ${s?.name||'غير محددة'}. عنوان العرض: ${q.title}. ملاحظات العميل: ${c?.notes||'لا توجد'}.\nقواعد صارمة: لا تضع أي أسعار أو تكاليف، ولا مدة ملزمة؛ اكتب (يحدد المالك) مكان السعر. لا تختلق معلومات عن العميل. وسم الافتراضات. هذه مسودة داخلية فقط.`});
   task.quoteId=q.id;task.runRequested=true;audit(user.id,'quote.scope_requested',q.id,{taskId:task.id});await persist();return {status:202,body:{task}};}
 }
 if(method==='GET'&&p==='/api/business/summary'){
  const open=d.deals.filter(x=>!['won','lost'].includes(x.stage));const by=(arr,k)=>arr.reduce((a,x)=>(a[x[k]]=(a[x[k]]||0)+1,a),{});
  return {status:200,body:{clients:by(d.clients.filter(c=>!c.archived),'status'),deals:by(d.deals,'stage'),openPipelineValue:open.reduce((s,x)=>s+(x.valueEstimate||0),0),openDealsWithoutValue:open.filter(x=>x.valueEstimate==null).length,quotes:by(d.quotes,'status'),wonRevenue:d.quotes.filter(q=>q.status==='accepted').reduce((s,q)=>s+total(q),0),currency:'SAR'}};
 }
 return null;
}
