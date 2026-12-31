import {planStamp} from '../domain/stopped-activities';
import type {Round} from './life-context';
import type {NpcWorldState} from '../domain/world-state';
import type {MatterEvidence,MatterLink} from '../domain/stopped-activities';
import {recordBody} from '../domain/world';
import {uniqueReader} from './life-context';

// A calendar only wakes an actor. Attribute a saved step only if its own
// evidence was in that reader's bounded material AND is quoted by this step.
// No calendar payload, assignment or source metadata enters a model request.
export function bindMatterSteps(input:Round,next:NpcWorldState,only:ReadonlyMap<string,string[]>){
 const records=input.matterEvidence;
 if(!records?.length)return;
 const old=new Set([...input.state.events,...input.state.activities].map(row=>row.id));
 const links:MatterLink[]=[];
 const grouped=new Map<string,MatterEvidence[]>();
 for(const record of records){
  const rows=grouped.get(record.sourceFloorMemoryId)??[];
  rows.push(record);
  grouped.set(record.sourceFloorMemoryId,rows);
 }
 for(const [id,lines] of only){
  const person=input.people.find(p=>p.id===id);
  if(!person||!uniqueReader(input.people,id))continue;
  const binding=person.qqjPersonId??id;
  const readers=input.prepared.materials.flatMap(batch=>batch.materials.filter(m=>m.personId===id));
  const possible=new Set(readers.flatMap(m=>(m.refs??[]).flatMap(ref=>grouped.get(ref.memoryId)??[])));
  const proofs=[...possible].flatMap(({description,title,object,...origin})=>{
   if(origin.scopeId!==next.scopeId||origin.personId!==binding)return [];
   const anchors=[object,title,description].filter((part):part is string=>!!part&&[...part].length>=4&&
    !/^(?:本人|个人|手头|相关|其他|日常|当前|后续|这项|那项|临时|该项|未定|本次|待办|一些)(?:事务|工作|安排|资料|事项|任务|计划|文件|活动|材料|事件|情况|事情)$/u.test(part)&&
    !/^[0-9\s:：年月日时分]+$/u.test(part)&&![person.displayName,...person.aliases].includes(part)&&
    grouped.get(origin.sourceFloorMemoryId)!.filter(r=>[r.object,r.title,r.description].some(v=>v?.includes(part))).length===1);
   const grounded=lines.filter(line=>readers.some(m=>
    m.refs?.some(ref=>ref.memoryId===origin.sourceFloorMemoryId&&ref.floorIds.length===1&&ref.floorIds[0]===origin.sourceFloorId)&&
    line.includes('；记忆 '+origin.sourceFloorMemoryId+'）：')&&(m.memoryText.includes(line)||m.stateText.includes(line))));
   const matched=anchors.filter(text=>grounded.some(line=>line.includes(text)));
   return matched.length?[{origin,matched,grounded}]:[];
  });
  const mine=(row:{id:string;participantIds:string[];description:string})=>!old.has(row.id)&&
    row.participantIds.length===1&&row.participantIds[0]===id;
  for(const proof of proofs){
   const applies=(row:{id:string;participantIds:string[];description:string})=>mine(row)&&
     proof.matched.some(part=>recordBody(row).includes(part))&&
     !proofs.some(other=>other!==proof&&other.matched.some(part=>recordBody(row).includes(part)));
   const activityIds=next.activities.filter(applies).map(a=>a.id);
   const eventIds=next.events.filter(e=>applies(e)&&!e.sources.some(s=>s.kind==='chat')&&!e.publication).map(e=>e.id);
   for(const e of next.events)if(eventIds.includes(e.id)&&e.activityId&&!old.has(e.activityId)&&
     next.activities.some(a=>a.id===e.activityId&&mine(a))&&!activityIds.includes(e.activityId))activityIds.push(e.activityId);
   if(!activityIds.length&&!eventIds.length)continue;
   const quotes=proof.matched.filter(part=>[...next.activities,...next.events].some(row=>applies(row)&&recordBody(row).includes(part)));
   const intentFingerprints=proof.grounded.flatMap(line=>{
    const key=planStamp(line);
    return key&&quotes.some(text=>line.includes(text))?[key]:[];
   });
   links.push({origin:proof.origin,activityIds,eventIds,...(intentFingerprints.length?{intentFingerprints}:{})});
  }
 }
 if(links.length)next.matterLinks=[...next.matterLinks??[],...links];
}
