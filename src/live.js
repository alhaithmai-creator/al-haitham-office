// Live office state: every state shown in the office comes from a real record (task or meeting).
import {db,EMPLOYEES} from './core.js';
import {activeMeeting} from './meetings.js';
import {providerNames} from './agents.js';

const DAY=86400000;
export function liveState(e,tasks=db().tasks,meeting=activeMeeting()){
 const mine=tasks.filter(t=>t.employeeId===e.id);
 const running=mine.find(t=>t.status==='running');
 const waiting=mine.filter(t=>['queued','awaiting_approval'].includes(t.status)).length;
 const completed=mine.filter(t=>['completed','approved'].includes(t.status)).length;
 const lastFail=mine.filter(t=>t.status==='failed').sort((a,b)=>new Date(b.updatedAt)-new Date(a.updatedAt))[0];
 const inMeeting=meeting?.status==='running'&&meeting.participantIds.includes(e.id);
 let state='available',reason=null;
 if(inMeeting){state='meeting';reason={type:'meeting',id:meeting.id,title:meeting.title};}
 else if(running){state='working';reason={type:'task',id:running.id,title:running.title};}
 else if(lastFail&&Date.now()-new Date(lastFail.updatedAt)<DAY&&!waiting){state='failed';reason={type:'task',id:lastFail.id,title:lastFail.title};}
 else if(waiting){state='waiting';}
 return {...e,state,reason,currentTask:running?.title||null,waiting,completed};
}
export const liveTeam=()=>{const tasks=db().tasks,m=activeMeeting();return {team:EMPLOYEES.map(e=>liveState(e,tasks,m)),meeting:m};};

const lite=t=>({id:t.id,title:t.title,status:t.status,updatedAt:t.updatedAt,source:t.source||null});
export function employeeDetail(id){
 const e=EMPLOYEES.find(x=>x.id===id);if(!e)return null;
 const d=db(),tasks=d.tasks.filter(t=>t.employeeId===id);
 const running=tasks.find(t=>t.status==='running');
 const docs=d.documents.filter(x=>x.employeeId===id||x.createdBy===`agent:${id}`);
 const meetings=(d.meetings||[]).filter(m=>m.participantIds.includes(id));
 const collab=new Set();
 for(const m of meetings.slice(0,3))m.participantIds.forEach(p=>p!==id&&collab.add(p));
 const scheds=(d.schedules||[]).filter(s=>!s.archived);
 for(const s of scheds.filter(x=>x.employeeId===id))for(const k of s.readsFrom||[]){const src=scheds.find(x=>x.key===k);if(src)collab.add(src.employeeId);}
 for(const s of scheds.filter(x=>(x.readsFrom||[]).some(k=>scheds.find(y=>y.key===k)?.employeeId===id)))collab.add(s.employeeId);
 const live=liveState(e);
 return {
  employee:{id:e.id,name:e.name,title:e.title,role:e.role,specialty:e.specialty,color:e.color},
  state:live.state,reason:live.reason,
  currentTask:running?{id:running.id,title:running.title,description:String(running.description||'').slice(0,400),startedAt:running.startedAt,elapsedSeconds:running.startedAt?Math.max(0,Math.round((Date.now()-new Date(running.startedAt))/1000)):null}:null,
  openTasks:tasks.filter(t=>['queued','awaiting_approval'].includes(t.status)).map(lite),
  recentTasks:[...tasks].sort((a,b)=>new Date(b.updatedAt)-new Date(a.updatedAt)).slice(0,8).map(lite),
  lastReport:docs[0]?{id:docs[0].id,title:docs[0].title,createdAt:docs[0].createdAt,reviewStatus:docs[0].reviewStatus||null}:null,
  documents:docs.slice(0,5).map(x=>({id:x.id,title:x.title,createdAt:x.createdAt,category:x.category})),
  collaborators:[...collab].map(p=>EMPLOYEES.find(x=>x.id===p)).filter(Boolean).map(x=>({id:x.id,name:x.name,title:x.title})),
  meetings:meetings.slice(0,3).map(m=>({id:m.id,title:m.title,status:m.status})),
  schedules:scheds.filter(s=>s.employeeId===id).map(s=>({id:s.id,title:s.title,enabled:s.enabled,nextRunAt:s.nextRunAt})),
  tools:[`نموذج الذكاء الاصطناعي (${providerNames().join('، ')||'غير مربوط'})`,'مكتبة المستندات المشتركة','الذاكرة المؤسسية'],
  overdue:{supported:false,note:'لا توجد مواعيد نهائية معرّفة للمهام بعد، لذلك لا يُحتسب تأخير.'}
 };
}
