import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export const EMPLOYEES = [
  {id:'layla',name:'ليلى',role:'الموارد البشرية',title:'مديرة الموارد البشرية',specialty:'التوظيف، توصيف الوظائف، تقييم الأداء، تنظيم شؤون الفريق',color:'#d6a66b'},
  {id:'noor',name:'نور',role:'التدريب والتطوير',title:'مديرة التدريب والتطوير',specialty:'التعلم، بناء المهارات، خطط التدريب وقياس التطور',color:'#83b6c9'},
  {id:'karim',name:'كريم',role:'الإعلانات',title:'مدير الإعلانات',specialty:'الحملات الإعلانية، إعداد الإعلانات، تحليل الأداء والميزانيات المقترحة',color:'#d78b82'},
  {id:'mona',name:'مونا',role:'التسويق والمبيعات',title:'مديرة التسويق والمبيعات',specialty:'استراتيجية التسويق، العملاء، المبيعات، التسعير والعروض',color:'#b59bd8'},
  {id:'yousef',name:'يوسف',role:'البحث والتحليل',title:'مدير البحث والتحليل',specialty:'البحث، جمع المعلومات، المقارنة، التحقق وتحليل المنافسين',color:'#8dbd9a'},
  {id:'sara',name:'سارة',role:'المنتجات',title:'مديرة المنتجات',specialty:'أفكار المنتجات، المتطلبات، تجربة المستخدم، خارطة المنتج',color:'#d9b66f'},
  {id:'omar',name:'عمر',role:'الهندسة والتقنية',title:'مدير الهندسة والتقنية',specialty:'هندسة البرمجيات، البنية التقنية، مراجعة الكود والاختبارات',color:'#7da7dc'},
  {id:'reem',name:'ريم',role:'المحتوى',title:'مديرة المحتوى',specialty:'الكتابة والتحرير، الخطط التحريرية، النصوص والهوية اللغوية',color:'#d58eb0'},
  {id:'adam',name:'آدم',role:'إنتاج الفيديو',title:'مدير إنتاج الفيديو',specialty:'السيناريو، المونتاج التخطيطي، القصص المصورة وخطط الفيديو',color:'#9f9bd6'},
  {id:'khaled',name:'خالد',role:'المالية',title:'المدير المالي',specialty:'الميزانيات، التكاليف، التدفقات النقدية، التقارير المالية',color:'#8eb9b1'}
];
export const PHASES = [
 {n:1,title:'الأساس والبنية التشغيلية',version:'0.1.0',status:'مكتملة في هذا البناء',items:['هوية المجموعة والمكتب','لوحة المالك وملفات الموظفين','تسجيل دخول آمن','قاعدة البيانات وسجل التدقيق','إعداد Railway وPWA']},
 {n:2,title:'تشغيل محمد المدير التنفيذي',version:'0.2.0',status:'مفعّلة عند ربط مزود الذكاء الاصطناعي',items:['محادثة عربية مع محمد','تحليل الطلبات وتحويلها إلى خطط','توزيع المهام على الموظفين','تقارير تنفيذية وموافقات المالك']},
 {n:3,title:'تشغيل الموظفين العشرة',version:'0.3.0',status:'مفعّلة عند ربط مزود الذكاء الاصطناعي',items:['وكلاء متخصصون بأدوار واضحة','تنفيذ المهام وتسليم المخرجات','متابعة حالة كل مهمة','إشراف محمد على سير العمل']},
 {n:4,title:'الذاكرة والتدريب المؤسسي',version:'0.4.0–0.9.0',status:'استرجاع معرفي بالكلمات المفتاحية وتصحيحات المالك؛ البحث الدلالي المتقدم وفهرسة الملفات لاحقًا',items:['ذاكرة مؤسسية يضيفها المالك ويديرها','استرجاع المستندات والذاكرة حسب صلة السؤال','تمرير المشاريع والمهام الفعلية إلى محمد','حفظ تصحيحات المالك ضمن المعرفة المعتمدة','المتبقي: فهرسة متجهية ورفع PDF/Word واستخراج النص']},
 {n:5,title:'أدوات التنفيذ والتكاملات',version:'0.5.0–0.9.0',status:'GitHub وGoogle OAuth وGmail/Calendar APIs مهيأة برمجيًا؛ Redis اتصال مفحوص فقط، والطابور الموزع ما زال متبقيًا',items:['مكتبة مستندات ومعرفة مسترجعة حسب الطلب','طابور تنفيذ محفوظ يستأنف المهام بعد إعادة تشغيل الخدمة','تقارير تنفيذية ونسخ احتياطية مع استعادة محكومة','مراجعة واعتماد المخرجات الحساسة وسجل الحوكمة','المتبقي: تفعيل OAuth بحساب المالك، وطابور Redis موزع مع ضمان التسليم وتعدد النسخ']},
 {n:6,title:'الاختبارات والإطلاق والتوسع',version:'0.5.0–0.9.0',status:'اختبارات آلية محلية وفحوصات تكامل؛ اعتماد الإنتاج متبقٍ؛ يلزم اختبار الضغط والاستعادة والمراقبة',items:['اختبارات وحدات وواجهة واسترجاع معرفة','فحص صحة الخدمة ومؤشرات طابور المهام','استعادة نسخة احتياطية مع تأكيد صريح وحماية حسابات الدخول','ترويسات أمنية وسجل تدقيق ومهام خلفية قابلة للاستئناف','المتبقي: اختبار ضغط متعدد النسخ واختبار استعادة PostgreSQL ومراقبة وتنبيهات خارجية']}
];
const fresh = () => ({users:[],sessions:[],projects:[],tasks:[],messages:[],approvals:[],documents:[],audit:[],settings:{companyName:'AL HAITHAM AI GROUP',officeName:'AL HAITHAM AI OFFICE',ownerName:process.env.OWNER_NAME||'هيثم القاضي',ceoName:'محمد',aiConfigured:!!process.env.AI_API_KEY},memory:[],createdAt:new Date().toISOString()});
const dataDir = process.env.DATA_DIR || path.resolve('.data');
const file = path.join(dataDir,'office.json');
let state;
let pgPool;
async function pg(){ if(!pgPool){const {Pool}=await import('pg');pgPool=new Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.DATABASE_URL?.includes('localhost')?false:{rejectUnauthorized:false}});} return pgPool; }
export async function initStore(){
 if(process.env.DATABASE_URL){const p=await pg();await p.query(`CREATE TABLE IF NOT EXISTS office_state (id integer PRIMARY KEY CHECK(id=1), payload jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`);const r=await p.query('SELECT payload FROM office_state WHERE id=1');state=r.rows[0]?.payload||fresh();if(!r.rows[0])await p.query('INSERT INTO office_state(id,payload) VALUES(1,$1)',[state]);}
 else {await fs.mkdir(dataDir,{recursive:true});try{state=JSON.parse(await fs.readFile(file,'utf8'));}catch{state=fresh();await persist();}}
 const email=(process.env.OWNER_EMAIL||'').trim().toLowerCase();
 if(email && !state.users.some(u=>u.email===email)){if(String(process.env.OWNER_PASSWORD||'').length<12)throw new Error('Set OWNER_PASSWORD to a unique password of at least 12 characters before first startup.');state.users.push({id:crypto.randomUUID(),name:process.env.OWNER_NAME||'هيثم القاضي',email,role:'owner',salt:crypto.randomBytes(16).toString('hex'),passwordHash:'',createdAt:new Date().toISOString(),mustChangePassword:false});const u=state.users.at(-1);u.passwordHash=hashPassword(process.env.OWNER_PASSWORD,u.salt);await persist();}
 state.sessions ||= []; state.projects ||= []; state.queueMeta ||= {worker:'single-instance',lastRunAt:null}; state.documents ||= []; state.memory ||= []; state.tasks ||= []; state.messages ||= []; state.audit ||= [];
 state.sessions = state.sessions.filter(x=>x.expiresAt>Date.now());
 await persist();
 return state;
}
export async function persist(){if(process.env.DATABASE_URL){const p=await pg();await p.query(`INSERT INTO office_state(id,payload,updated_at) VALUES(1,$1,now()) ON CONFLICT(id) DO UPDATE SET payload=EXCLUDED.payload,updated_at=now()`,[JSON.stringify(state)]);}else{await fs.mkdir(dataDir,{recursive:true});const tmp=file+'.tmp';await fs.writeFile(tmp,JSON.stringify(state,null,2),{mode:0o600});await fs.rename(tmp,file);}}
export const db=()=>state;
export function hashPassword(password,salt){return crypto.scryptSync(String(password),salt,64).toString('hex');}
export function verifyPassword(password,user){const a=Buffer.from(hashPassword(password,user.salt),'hex'),b=Buffer.from(user.passwordHash,'hex');return a.length===b.length&&crypto.timingSafeEqual(a,b);}
export function id(){return crypto.randomUUID();}
export const auditListeners=[];
export function audit(actor,action,entity,details={}){const entry={id:id(),actor,action,entity,details,at:new Date().toISOString()};state.audit.unshift(entry);state.audit=state.audit.slice(0,1000);for(const fn of auditListeners){try{fn(entry);}catch{}}}
export function publicUser(u){return {id:u.id,name:u.name,email:u.email,role:u.role,createdAt:u.createdAt};}
