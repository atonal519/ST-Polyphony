import type {NpcWorldState} from './world-state';
import type {Activity,Knowledge,WorldEvent} from './world';
import {recordBody} from './world';

export interface MatterOrigin {
 scopeId:string;
 eventId:string;
 matterId:string;
 sourceFloorId:string;
 sourceFloorMemoryId:string;
 personId:string;
}
export interface MatterEvidence extends MatterOrigin {description:string;object?:string;title?:string}
export interface MatterLink {origin:MatterOrigin;intentFingerprints?:string[];activityIds:string[];eventIds:string[]}

export interface StoppedHistory {
 activities:Activity[];
 events:WorldEvent[];
 knowledge:Knowledge[];
}

function filterRows<T>(rows:T[],remove:(row:T)=>boolean){
 return rows.filter(row=>!remove(row));
}

// Keep the original rows in the same chat. Only Hearing can project this archive.
// Follow actual dependencies, never participant names, topics or a shared window.
export function stopFollowing(state:NpcWorldState,activityIds:readonly string[],eventIds:readonly string[]=[]):NpcWorldState {
 const activities=new Set(activityIds),events=new Set(eventIds);
 const protectedBody=(e:WorldEvent)=>e.sources.some(s=>s.kind==='manual'||s.kind==='chat'&&s.id.startsWith('history-floor:'));
 for(const e of state.events)if(protectedBody(e))events.delete(e.id);
 const references=(id?:string|null)=>!!id&&events.has(id);
 const linked=(row:Knowledge)=>references(row.eventId)||references(row.viaEventId)||references(row.previousViaEventId);
 let changed=true;
 while(changed){
  changed=false;
  for(const e of state.events){
   if(events.has(e.id)||protectedBody(e))continue;
   if(e.activityId&&activities.has(e.activityId)||e.eventLinks?.some(link=>references(link.eventId))||
      references(e.publication?.basisEventId)||state.knowledge.some(k=>k.viaEventId===e.id&&linked(k))){
    events.add(e.id);
    changed=true;
   }
  }
 }
 // An attached step of another matter may be cited; its own earlier facts
 // stay live. Roll the current summary back only to an independent checkpoint.
 const selected=state.activities.filter(a=>activities.has(a.id));
 const removed=state.events.filter(e=>events.has(e.id));
 if(!selected.length&&!removed.length)return state;
 const archive=state.stopped;
 const next:NpcWorldState={...state,
  stopped:{activities:[...archive?.activities??[],...selected],events:[...archive?.events??[],...removed],
   knowledge:[...archive?.knowledge??[],...state.knowledge.filter(linked)]},
  activities:filterRows(state.activities,a=>activities.has(a.id)).map(a=>{
   const steps=state.events.filter(e=>e.activityId===a.id&&!e.correction);
   const last=steps.at(-1);
   if(!last||!references(last.id)||last.simulationWindowId!==a.currentStateWindowId)return a;
   const prior=steps.findLast(e=>!references(e.id));
   return prior?{...a,description:prior.activityChange?.description||recordBody(prior),status:prior.activityChange?.status??a.status,
    currentStateWindowId:prior.simulationWindowId}:a;
  }),
  events:filterRows(state.events,e=>events.has(e.id)).map(e=>e.activityId&&activities.has(e.activityId)?{...e,activityId:null}:e),
  knowledge:filterRows(state.knowledge,linked),
 };
 function withEvidence<T extends {basisEventIds?:string[];sources:Activity['sources']}>(item:T){
  if(!item.basisEventIds?.some(references))return [item];
  const basisEventIds=item.basisEventIds.filter(id=>!references(id));
  if(!basisEventIds.length&&!item.sources.some(s=>s.kind!=='simulation'))return [];
  return [{...item,basisEventIds}];
 }
 if(state.developmentAtmospheres)next.developmentAtmospheres=state.developmentAtmospheres.filter(row=>!row.basisEventIds.some(references));
 const foundation=state.foundation;
 if(foundation)next.foundation={...foundation,relations:foundation.relations.flatMap(withEvidence),
  groups:foundation.groups.map(group=>({...group,signals:group.signals?.filter(s=>!references(s.eventId))})),
  context:foundation.context?.flatMap(withEvidence)};
 const life=state.life;
 if(life){
  const ownedPlan=(owner:string,text:string)=>{
   const rows=state.activities.filter(a=>a.participantIds.includes(owner)&&recordBody(a).trim()===text.trim());
   return rows.length===1&&activities.has(rows[0]!.id);
  };
  const clean={...life,intentions:{...life.intentions}};
  for(const [id,plans] of Object.entries(life.intentions))
   clean.intentions[id]=plans.filter(p=>!references(p.invitationId)&&!(p.activityId?activities.has(p.activityId):ownedPlan(id,p.text)));
  if(life.reviewEvent)clean.reviewEvent=Object.fromEntries(Object.entries(life.reviewEvent).filter(([,id])=>!references(id)));
  if(life.inTransit)clean.inTransit=life.inTransit.filter(m=>!references(m.eventId)&&!references(m.dispatchEventId));
  if(life.pending)clean.pending=Object.fromEntries(Object.entries(life.pending).map(([id,ids])=>[id,ids.filter(key=>!references(key))]));
  if(life.impressions)clean.impressions=Object.fromEntries(Object.entries(life.impressions).map(([id,rows])=>[id,rows.filter(row=>!references(row.basisEventId))]));
  if(life.sharedRotation)clean.sharedRotation=life.sharedRotation.filter(id=>!activities.has(id));
  next.life=clean;
 }
 return next;
}

// Missing, partial or unrelated snapshots and ordinary progression to a new
// event do not revoke a participant's history.
export function reconcileMatters(state:NpcWorldState,snapshot:readonly MatterEvidence[]){
 if(!state.matterLinks?.length||!snapshot.length)return state;
 const ids:string[]=[],events:string[]=[];
 for(const link of state.matterLinks){
  const before=link.origin;
  if(before.scopeId!==state.scopeId||!before.eventId||!before.matterId||!before.sourceFloorId||
     !before.sourceFloorMemoryId||!before.personId)continue;
  const rows=snapshot.filter(row=>row.scopeId===state.scopeId&&row.eventId===before.eventId);
  const after=rows[0];
  if(rows.length!==1||!after||before.matterId!==after.matterId||before.sourceFloorId!==after.sourceFloorId||
     !after.sourceFloorMemoryId||!after.personId||before.personId===after.personId)continue;
  ids.push(...link.activityIds);
  events.push(...link.eventIds);
 }
 return ids.length||events.length?stopFollowing(state,ids,events):state;
}

// Keep only a small fingerprint of an attributed intention, never the private line.
// The actor and stable floor are checked separately; a replacement memory has a new id.
export function planStamp(line:string){
 const action=/^(?:-\s*)?本人行动（[^）]+；记忆 [^）]+）：打算「(.+)」(?:；结果：.*)?$/u.exec(line)?.[1];
 if(!action)return;
 let a=0x811c9dc5,b=0x9e3779b9;
 for(const letter of action){
  const point=letter.codePointAt(0)!;
  a=Math.imul(a^point,16777619);
  b=Math.imul(b+point,0x85ebca6b);
 }
 return [action.length,a>>>0,b>>>0].join('.');
}
