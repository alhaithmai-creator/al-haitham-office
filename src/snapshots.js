// Real data snapshots handed to employees and to the CEO so reports are built on facts, not on imagination.
import {db,EMPLOYEES} from './core.js';
import {metrics} from './ops.js';

const by=(arr,k)=>arr.reduce((a,x)=>(a[x[k]]=(a[x[k]]||0)+1,a),{});
const total=q=>Math.round((q.items||[]).reduce((s,i)=>s+i.qty*i.unitPrice,0)*100)/100;
const name=i=>EMPLOYEES.find(e=>e.id===i)?.name||i;

export function financeSnapshot(){
 const d=db(),quotes=d.quotes||[],deals=d.deals||[],open=deals.filter(x=>!['won','lost'].includes(x.stage));
 return {currency:'SAR',note:'كل الأرقام أدخلها المالك يدويًا؛ ما ليس هنا غير معروف.',
  quotesByStatus:by(quotes,'status'),
  quotesOpenTotal:quotes.filter(q=>['awaiting_owner','approved','sent'].includes(q.status)).reduce((s,q)=>s+total(q),0),
  acceptedTotal:quotes.filter(q=>q.status==='accepted').reduce((s,q)=>s+total(q),0),
  dealsByStage:by(deals,'stage'),openPipelineEstimate:open.reduce((s,x)=>s+(x.valueEstimate||0),0),openDealsWithoutValue:open.filter(x=>x.valueEstimate==null).length,
  clientsByStatus:by((d.clients||[]).filter(c=>!c.archived),'status')};
}
export const performanceSnapshot=()=>metrics().map(m=>({name:m.name,assigned:m.assigned,completed:m.completed,failed:m.failed,successRate:m.successRate,ownerRejectionRate:m.ownerRejectionRate,deliverables:m.deliverables,meetingContributions:m.meetingContributions}));

export function companySnapshot(){
 const d=db(),week=Date.now()-7*864e5,day=Date.now()-864e5,t=x=>Date.parse(x||0);
 const usage=d.usage?.days||{};const last7=Object.entries(usage).sort().slice(-7).map(([date,v])=>({date,calls:v.calls,failures:v.failures}));
 return {
  generatedAt:new Date().toISOString(),
  tasks:{byStatus:by(d.tasks,'status'),awaitingOwner:d.tasks.filter(x=>x.status==='awaiting_approval').slice(0,10).map(x=>({title:x.title,by:name(x.employeeId)})),failedLast7d:d.tasks.filter(x=>x.status==='failed'&&t(x.updatedAt)>week).slice(0,10).map(x=>({title:x.title,by:name(x.employeeId),error:String(x.error||'').slice(0,100)})),completedLast24h:d.tasks.filter(x=>['completed','approved'].includes(x.status)&&t(x.updatedAt)>day).length},
  deliverablesLast7d:d.documents.filter(x=>x.createdBy?.startsWith('agent:')&&t(x.createdAt)>week).slice(0,25).map(x=>({title:x.title,by:x.createdBy.slice(6),category:x.category})),
  meetingsLast7d:(d.meetings||[]).filter(m=>t(m.createdAt)>week).map(m=>({title:m.title,status:m.status,decisions:m.decisions.length,tasks:m.actionItemTaskIds.length})),
  pendingDecisionsFromMeetings:(d.meetings||[]).flatMap(m=>m.decisions.filter(x=>x.needsOwnerApproval&&!x.status).map(x=>({meeting:m.title,decision:x.text}))).slice(0,10),
  finance:financeSnapshot(),
  schedules:{active:(d.schedules||[]).filter(s=>s.enabled&&!s.archived).length,recent:(d.schedules||[]).filter(s=>s.lastRunAt&&!s.archived).sort((a,b)=>t(b.lastRunAt)-t(a.lastRunAt)).slice(0,8).map(s=>({title:s.title,by:name(s.employeeId),lastRunAt:s.lastRunAt,lastTaskStatus:d.tasks.find(x=>x.id===s.lastTaskId)?.status||null}))},
  aiUsageLast7d:last7,
  performance:performanceSnapshot()
 };
}
export const snapshotFor=k=>k==='finance'?financeSnapshot():k==='performance'?performanceSnapshot():k==='company'?companySnapshot():null;
