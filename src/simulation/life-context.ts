import {planStamp} from '../domain/stopped-activities';
import {groupFeeling} from '../domain/circle-climate';
import {combineEmotions,emotionGuidance} from '../domain/emotion';
import {isDraftLetter,unsent} from './life-evidence';
import {socialState,variation} from './social-opportunities';
import {contactOpportunity} from './life-opportunities';
import {scheduleClock} from '../host/story-clock';
import {materialClocks,materialOrigins} from '../application/contracts';
import {hasNonPersonIdentity,unboundUser,type SourcePerson} from '../domain/source-people';
import {recordBody,type Activity,type Knowledge} from '../domain/world';
import {classifyKnowledge} from '../domain/world-facts';
import {socialContexts} from '../domain/social-circles';
import {storyClockFrame,readStoryStart} from '../host/story-clock';
import {seededRandom} from '../vendor/gouhua-vectors/draw';
import {circleEmotionContext,focusAtmospheres} from './flow-context';
import type {DevelopmentInput,DevelopmentPreparation} from './development';
import {list} from './trajectory';
import {readPublicCue,normalizedMention,uniqueStoryNames,mentionsName} from './story-evidence';
import type {SceneReview} from './scene-review';

export interface Intention {text:string;activityId?:string; at?:string; until?:string; passing?:boolean; place?:string; toPersonId?:string; invitationId?:string; review?:'considered'|'pending'}
export interface Impression {personId:string; basisEventId:string; effect:string; approach?:'主动'|'照常'|'避开'}
interface ContactHistory {meetings:number;sent:number;received:number}
export interface LifeState {
  offstage?:import('../domain/world').OffstageLine[];
  /** The last solo slot used privately, including a wait without a turn. */
  offstageAttempt?:Record<string,number>;
  lastConsidered:Record<string,number>;
  opportunityMinutes?:Record<string,number>;
  ordinaryCarry?:number;
  socialAttempts?:Record<string,string>;
  quietStreak?:Record<string,number>;
  rotation?:string[];
  nextSolo?:string[];
  reviewEvent?:Record<string,string>;
  sharedRotation?:string[];
  impressions?:Record<string,Impression[]>;
  intentions:Record<string,Intention[]>;
  seenMedia:Record<string,string[]>;
  pending?:Record<string,string[]>;
  inTransit?:Letter[];
}
export interface Letter {
  fromPersonId:string;toPersonId:string;eventId:string;claim:string;
  route:'mail'|'drop';remaining:number;as:'direct'|'report';dispatchEventId?:string;
}
export interface Job {actors:SourcePerson[]; bilateral?:boolean; groupId?:string; proposal?:{groupId:string;topic:string}; routine?:boolean; inferred?:boolean; outcome?:string; selfDirected?:boolean; interval?:{from:string;until:string}; shared?:Activity; encounter?:string; invitationId?:string; plans?:Map<string,Intention>}
export type Round=DevelopmentInput & {matterEvidence?:import("../domain/stopped-activities").MatterEvidence[];temporaryIds?:string[];prepared:DevelopmentPreparation; scene:SceneReview; scheduled:Set<string>};
export const same=(a:string[],b:string[])=>a.length===b.length&&a.every(id=>b.includes(id))&&b.every(id=>a.includes(id));

// Preserve the person's history. Only an explicit personal status stops new actions.
export function canAct(person:SourcePerson){
  const life=person.foundationFields?.life?.trim()??'';
  if(person.nonPersonProfile||hasNonPersonIdentity(person.foundationFields?.identity)||hasNonPersonIdentity(person.identityCaption??person.identityDescription))return false;
  return !unboundUser(person)&&!/^(?:已故|已死亡|已身亡)(?:$|[，。;；、：])/u.test(life);
}

export function matchingInvitation(reports:ReturnType<typeof knowledgeFor>['reports'],plan:Intention){
  if(!plan.place||!plan.toPersonId)return;
  for(const report of [...reports].reverse()){
    if(report.fromPersonId!==plan.toPersonId||report.retained||report.relayed)continue;
    if(/别来|不用来|不要来|不必来|取消|改天|改期|改到|推迟|不在|别去|没空|不方便|暂缓|作废|不用去/.test(report.claim))return;
    if(!report.claim.includes(plan.place))continue;
    if(!/请.{0,12}[去到来]|[来去到].{0,20}(?:取|领|拿|见|碰头|找我|一趟|吧|集合)|等你|见面|碰头|不见不散|[点时].{0,15}见|meet (?:me |us )?(?:at|in)|come (?:over |to )/iu.test(report.claim))continue;
    return !plan.invitationId||plan.invitationId===report.id?report:undefined;
  }
}

export const personalLimit=12;
export function knowledgeFor(input:Round,id:string,forVisit=false,forDispatch=false,history?:Map<string,ContactHistory>) {
  // Count only this person's effective evidence, before trimming the prompt.
  // A conversation split into several events in one window counts once.
  const seen=new Set<string>();
  function count(other:string,kind:keyof ContactHistory,window?:string){
    if(!history||other===id)return;
    if(window){
      const key=JSON.stringify([other,window]);
      if(seen.has(key))return;
      seen.add(key);
    }
    const row=history.get(other)??{meetings:0,sent:0,received:0};
    row[kind]++;
    history.set(other,row);
  }
  const {events,knowledge}=input.state,byId=new Map(events.map(e=>[e.id,e]));
  const claims=knowledge.filter(k=>k.personId===id);
  const revoked=new Set(list(input.scene.calibration?.knowledgeCorrections).filter(k=>k.personId===id).map(k=>k.eventId));
  const corrected=new Set(list(input.scene.calibration?.eventCorrections).map(k=>k.eventId));
  const delivered=new Map(knowledge.flatMap(k=>k.viaEventId?[[k.viaEventId,k] as const]:[]));
  const revokedTransfers=list(input.scene.calibration?.knowledgeCorrections);
  // Walk upstream only inside the simulator. The recipient never receives the chain or the source text.
  function validTransfer(claim:Knowledge){
    const original=byId.get(claim.eventId);
    if(!original||corrected.has(claim.eventId))return false;
    const visited=new Set<string>();
    let k:Knowledge|undefined=claim;
    while(k){
      const via=k.viaEventId&&byId.get(k.viaEventId);
      if(!via||via.correction||corrected.has(via.id)||visited.has(via.id)||!k.fromPersonId||!k.reason||
        !via.participantIds.includes(k.personId)||!via.participantIds.includes(k.fromPersonId)||!recordBody(via).includes(k.reason)||
        classifyKnowledge(k,original)==='invalidated'||revokedTransfers.some(r=>r.personId===k!.personId&&(r.eventId===via.id||r.eventId===original.id)))return false;
      if(!k.previousViaEventId)return true;
      visited.add(via.id);
      const previous:Knowledge|undefined=delivered.get(k.previousViaEventId);
      if(!previous||previous.personId!==k.fromPersonId||previous.eventId!==original.id)return false;
      k=previous;
    }
    return false;
  }
  const queue=input.state.life?.pending?.[id]??[];
  const pending=new Set(queue.slice(0,personalLimit)),later=new Set(queue.slice(personalLimit));
  // Don't silently drop an older unread exchange when more than one screenful arrives.
  function select<T extends {new?:boolean}>(rows:T[]){
    const fresh=rows.filter(r=>r.new),remaining=personalLimit-fresh.length;
    return remaining>0?[...rows.filter(r=>!r.new).slice(-remaining),...fresh]:fresh;
  }
  const sent=knowledge.flatMap(k=>{
    if(k.fromPersonId!==id||!k.viaEventId||!k.reason||corrected.has(k.eventId)||revoked.has(k.eventId))return [];
    if(revoked.has(k.viaEventId)||!validTransfer(k))return [];
    if(!k.correction)count(k.personId,'sent');
    return [{toPersonId:k.personId,claim:k.reason}];
  }).slice(-8);
  if(history)for(const letter of input.state.life?.inTransit??[]){
    if(letter.fromPersonId===id&&!isDraftLetter(input.state,letter)&&!revoked.has(letter.eventId)&&!corrected.has(letter.eventId))count(letter.toPersonId,'sent');
  }
  const byEvent=new Map(claims.map(k=>[k.eventId,k]));
  const windows=new Map(input.state.simulationRanges?.map(w=>[w.id,w]));
  const observed=events.flatMap(e=>{
    if(e.correction||delivered.has(e.id)||later.has(e.id)||!e.participantIds.includes(id)||revoked.has(e.id)||
       corrected.has(e.id)||e.sources.some(s=>s.kind==='chat'))return [];
    const witness=byEvent.get(e.id);
    if(witness&&(witness.viaEventId||classifyKnowledge(witness,e)!=='fact'))return [];
    // Older group records sometimes include the thoughts of only one participant.
    const body=recordBody(e);
    const literal=witness?.reason&&body.includes(witness.reason)?witness.reason:'';
    const description=e.participantIds.length===1||witness?.reason==='本人参与此次交流。'?
      body:readPublicCue(e)||literal;
    if(history&&description&&!e.sighting&&!e.publication&&witness?.reason==='本人参与此次交流。'){
      for(const other of e.participantIds)count(other,'meetings',e.simulationWindowId||e.id);
    }
    const previous=windows.get(e.simulationWindowId??'');
    return description?[{id:e.id,description,...(previous?{throughSeq:previous.throughSeq,until:previous.to?.text}:{}),...(e.publication?{published:true}:{}),...(pending.has(e.id)?{new:true}:{})}]:[];
  });
  const received=claims.flatMap(k=>{
    if(!k.fromPersonId||!k.viaEventId||later.has(k.viaEventId)||!validTransfer(k))return [];
    if(forVisit&&(!byId.get(k.eventId)?.participantIds.includes(k.fromPersonId)||
      revokedTransfers.some(r=>r.personId===k.fromPersonId&&(r.eventId===k.eventId||r.eventId===k.viaEventId))))return [];
    const retained=k.correction?.treatment==='retained-report';
    if(!retained)count(k.fromPersonId,'received');
    const relayed=Boolean(k.previousViaEventId||byId.get(k.eventId)?.publication);
    const receivedAt=windows.get(byId.get(k.viaEventId)?.simulationWindowId??'')?.to?.text;
    return [{id:k.eventId,fromPersonId:k.fromPersonId,claim:k.reason,...(receivedAt?{receivedAt}:{}),...(retained?{retained:true}:{}),
      ...(relayed?{relayed:true}:{}),...(pending.has(k.viaEventId)?{new:true}:{})}];
  });
  const impressions=(input.state.life?.impressions?.[id]??[]).filter(item=>
    observed.some(e=>e.id===item.basisEventId&&!byId.get(e.id)?.sighting&&byId.get(e.id)?.participantIds.includes(item.personId))||
    received.some(r=>r.id===item.basisEventId&&!r.retained&&r.fromPersonId===item.personId));
  const plans=(input.state.life?.intentions[id]??[]).filter(plan=>!plan.invitationId||received.some(
    r=>r.id===plan.invitationId&&!r.retained&&!r.relayed&&r.fromPersonId===plan.toPersonId));
  return {direct:forDispatch?observed:select(observed),reports:forVisit||forDispatch?received:select(received),sent,impressions,plans};
}

// A save made before the card's calendar was understood may have no timestamp.
export function lifeInterval(input:Round,job?:Job){
  const until=job?.interval?.until??input.scene.currentClock;
  const frame=storyClockFrame(until);
  const {minutes}=frame;
  const saved=input.state.storyTime?.text;
  const from=job?.interval?.from??(saved&&minutes(saved)!==null?saved:readStoryStart(input.story.turns));
  const start=minutes(from),end=minutes(until);
  const elapsedMinutes=start!==null&&end!==null?Math.max(0,end-start):null;
  return {...frame,from,until,start,end,elapsedMinutes};
}

// Floor numbers here use the same sequence as throughSeq. Never treat a QQJ AI ordinal as a chat index.
export function uniqueReader(people:SourcePerson[],id:string){
  const owners=people.filter(p=>p.id===id);
  const actor=owners[0];
  if(!actor||owners.length!==1||actor.inferredProvider)return false;
  const binding=actor.qqjPersonId??id;
  return !people.some(p=>p.id!==id&&(p.qqjPersonId??p.id)===binding);
}

function personalEvidence(input:Round,id:string,selfDirected:boolean){
  const fresh=new Set(input.story.turns.filter(t=>!t.isUser&&!t.continuation&&t.calibrationEligible!==false&&
    t.seq>(input.state.processedThroughSeq??0)).map(t=>t.seq));
  const current=new Map<number,string[]>(),past=new Map<number,string[]>(),clocks=new Map<number,string>();
  if(!uniqueReader(input.people,id))return {current:[],history:[]};
  const binding=input.people.find(p=>p.id===id)?.qqjPersonId??id;
  const stopped=input.state.stopped;
  const invalid=stopped?input.state.matterLinks?.filter(link=>link.origin.personId===binding&&link.origin.scopeId===input.state.scopeId&&
   (link.activityIds.some(a=>stopped.activities.some(row=>row.id===a))||link.eventIds.some(e=>stopped.events.some(row=>row.id===e)))):undefined;
  for(const batch of input.prepared.materials)for(const m of batch.materials){
    if(m.personId!==id||batch.materials.filter(row=>row.personId===id).length!==1)continue;
    for(const line of [...m.stateText.split('\n').filter(s=>!s.includes('作者塑造参考')),...m.memoryText.split('\n')]){
      const text=line.trim();
      if(!text)continue;
      const key=invalid?.length&&planStamp(text);
      if(key&&invalid?.some(link=>link.intentFingerprints?.includes(key)&&m.refs.some(ref=>
       ref.floorIds.length===1&&ref.floorIds[0]===link.origin.sourceFloorId&&text.includes('；记忆 '+ref.memoryId+'）：'))))continue;
      const seq=m[materialOrigins]?.get(text)??0;
      const bucket=fresh.has(seq)?current:past;
      // A free moment prompted only by interests does not need an old scene to continue.
      if(selfDirected&&bucket===past)continue;
      const clock=m[materialClocks]?.get(seq);
      if(clock)clocks.set(seq,clock);
      const rows=bucket.get(seq)??[];
      rows.push(text);
      bucket.set(seq,rows);
    }
  }
  const rows=(values:Map<number,string[]>)=>[...values].map(([seq,lines])=>({sourceSeq:seq||null,...(clocks.has(seq)?{sourceClock:clocks.get(seq)}:{}),lines}));
  return {current:rows(current),history:rows(past)};
}

export function personalView(input:Round,job:Job){
  const {actors,shared,encounter}=job,{state,people,scene}=input;
  const ids=actors.map(p=>p.id),solo=actors.length===1?actors[0]:undefined;
  const current=socialState(input);
  const memberships=socialContexts(people,current,'membership').filter(c=>ids.every(id=>c.personIds.includes(id)));
  const shown=new Set(socialContexts(people,current).filter(c=>!c.taste?.personIds).map(c=>c.id));
  const circles=memberships.filter(c=>shown.has(c.id));
  const contacts=new Set(solo?memberships.flatMap(c=>c.personIds):ids);

  const history=new Map<string,ContactHistory>();
  const perspectives=ids.map(id=>knowledgeFor(input,id,Boolean(job.invitationId||job.bilateral),false,solo?history:undefined));
  // Only a receipt that survives both people's corrections can supply joint context.
  // Match on the delivery itself, never a private event description or an unsent plan.
  const sharedMessages=ids.length===2&&(job.invitationId||job.bilateral)?perspectives.flatMap((reader,i)=>{
    if(job.invitationId&&i!==0)return [];
    const fromPersonId=ids[1-i]!,toPersonId=ids[i]!;
    return reader.reports.filter(r=>!r.retained&&!r.relayed&&r.fromPersonId===fromPersonId&&
      (!job.invitationId||r.id===job.invitationId))
      .slice(-2).map(({claim})=>({fromPersonId,toPersonId,claim}));
  }):[];
  const direct=solo?perspectives[0]!:{
    direct:perspectives[0]!.direct.filter(e=>perspectives.every(view=>view.direct.some(row=>row.id===e.id&&row.description===e.description)))
      .slice(-6).map(({id,description,throughSeq,until})=>({id,description,throughSeq,until})),reports:[]};
  if(solo){
    for(const [other,h] of history)if(h.meetings||h.received)contacts.add(other);
    const witnessed=new Set(direct.direct.map(e=>e.id));
    for(const e of state.events)if(!e.sighting&&witnessed.has(e.id))for(const id of e.participantIds)contacts.add(id);
    for(const report of direct.reports)contacts.add(report.fromPersonId);
    for(const receipt of perspectives[0]!.sent)contacts.add(receipt.toPersonId);
    for(const impression of perspectives[0]!.impressions)contacts.add(impression.personId);
  }
  // A named assignment permits an approach for that job only. No reciprocal
  // relationship or address is created before an actual exchange.
  const tasks=new Map<string,string>();
  if(solo)for(const task of scene.contactTasks??[]){
    const activity=state.activities.find(a=>a.id===task.activityId&&a.status!=='completed'&&same(a.participantIds,ids)&&
      !a.sources.some(s=>s.kind==='chat')&&a.description.includes(task.quote));
    if(activity&&!contacts.has(task.toPersonId))tasks.set(task.toPersonId,task.activityId);
  }
  // Local numbers connect a person's actual contacts to the atmosphere they share.
  // An edited taste circle by itself never authorizes a new contact.
  const groupIndex=new Map(memberships.map((c,i)=>[c.id,i+1]));
  // Give a model a concrete reference for each name. Only references in this
  // person's bounded view may be used to update an impression.
  const basis=new Map<string,string>();
  if(solo){
    const visible=new Set(direct.direct.map(row=>row.id));
    for(const e of state.events)if(!e.sighting&&visible.has(e.id)){
      for(const other of e.participantIds)if(history.get(other)?.meetings)basis.set(other,e.id);
    }
    for(const r of direct.reports)if(!r.retained&&(!basis.has(r.fromPersonId)||r.new))basis.set(r.fromPersonId,r.id);
  }
  const relations=people.filter(p=>canAct(p)&&(contacts.has(p.id)||tasks.has(p.id))&&!ids.includes(p.id)).map(p=>{
    const circles=memberships.flatMap((c,i)=>c.personIds.includes(p.id)?[i+1]:[]);
    return {personId:p.id,name:p.displayName,...(history.has(p.id)?{history:history.get(p.id)}:{}),...(basis.has(p.id)?{basisEventId:basis.get(p.id)}:{}),...(tasks.has(p.id)?{taskOnly:tasks.get(p.id)}:{}),...(circles.length?{circles}:{})};
  });
  const recentWindows=(state.simulationRanges??[]).filter(w=>!w.referenceSources&&!w.purpose).slice(-3);
  const recent=new Set(recentWindows.map(w=>w.id));
  const personal=solo?personalEvidence(input,solo.id,!!job.selfDirected):undefined;
  const windowSeqs=new Map(state.simulationRanges?.map(w=>[w.id,w.throughSeq]));
  const progressed=new Set(state.events.filter(e=>!e.correction&&e.simulationWindowId&&recent.has(e.simulationWindowId)).map(e=>e.activityId));
  // Old group summaries can contain the private rationale of just one participant.
  const activities=state.activities.filter(a=>a.status!=='completed'&&same(a.participantIds,ids)&&(!shared||a.id===shared.id))
    .map(a=>{
      const checkpoint=windowSeqs.get(a.currentStateWindowId??'');
      const latest=direct.direct.findLast(e=>state.events.some(row=>row.id===e.id&&row.activityId===a.id));
      const throughSeq=Math.max(checkpoint??0,latest?.throughSeq??0);
      const reconsider=recent.size===3&&!progressed.has(a.id)&&a.currentStateWindowId&&!recent.has(a.currentStateWindowId);
      return {id:a.id,status:a.status,...(throughSeq?{throughSeq}:{}),...(reconsider?{reconsider:true}:{}),
        description:solo&&!a.sources.some(s=>s.kind==='chat')?a.description:latest?.description};
    });
  const revoked=new Set(list(scene.calibration?.eventCorrections).map(r=>r.eventId));
  for(const k of list(scene.calibration?.knowledgeCorrections))if(ids.includes(k.personId))revoked.add(k.eventId);
  for(const k of state.knowledge)if(k.correction&&ids.includes(k.personId))revoked.add(k.eventId);
  const winds=focusAtmospheres(people,state,circles).filter(row=>ids.every(id=>row.personIds.includes(id))&&
    !row.basisEventIds.some(id=>revoked.has(id)));
  const visible=new Map(circleEmotionContext(winds).map(row=>[row.circleRef,row.values]));
  const localGroups=circles.filter(c=>c.kind==='group');
  const mood=circles.flatMap(c=>{
    const group=c.kind==='group'?state.foundation?.groups.find(g=>g.id===c.entityId):undefined;
    const local=group&&groupFeeling(group,state.events,scene.currentClock??state.storyTime?.text,ids,revoked);
    const values=combineEmotions([visible.get(c.id),local?.values]);
    if(!values)return [];
    return [{values,guidance:emotionGuidance({values}),circle:groupIndex.get(c.id)}];
  });
  // Keep the stable id, evidence, roles and the other members outside the request.
  const groups=localGroups.map(c=>({circle:groupIndex.get(c.id)!,name:c.name}));
  const seed=JSON.stringify([state.scopeId,scene.currentClock??input.story.throughSeq,...ids]);
  const draw=seededRandom(seed);
  // A delivered invitation and a matching due plan establish an opportunity, not a past fact.
  const visitChances=['能准时碰面，有时间办约好的事','能准时碰面，有时间办约好的事','能碰面，但只来得及作简短交接',
    '稍有耽搁，仍有机会当面谈妥','能碰面，办理时可能需要另约下一步','这次时间错开，未能碰面'];
  const sharedGroup=job.groupId&&localGroups.find(c=>c.entityId===job.groupId);
  const proposal=job.proposal&&localGroups.find(c=>c.entityId===job.proposal!.groupId);
  const encounterText=sharedGroup?'圈号'+groupIndex.get(sharedGroup.id)+'，'+encounter:encounter;
  const twist=job.outcome?variation(seed+'插曲',job.outcome,job.outcome==='短谈'):undefined;
  const chance=job.outcome??(job.invitationId&&sharedMessages.length?visitChances[Math.floor(draw()*visitChances.length)]:['照常','照常','照常','可能出现小小耽搁','有意外收获的机会','可能需要换一种办法'][Math.floor(draw()*6)]);
  const {from,until,elapsedMinutes,minutes,end}=lifeInterval(input,job);
  const plans=solo?perspectives[0]!.plans:[];
  const drafts=solo?direct.direct.filter(e=>unsent(e.description)).map(e=>e.id):[];
  const inTransit=solo?state.life?.inTransit?.filter(m=>m.fromPersonId===solo.id&&!isDraftLetter(state,m))
    .map(({toPersonId,claim})=>({toPersonId,claim})):undefined;
  const recentMeetings=new Set(direct.direct.slice(-3).map(e=>e.id));
  const livePlans=plans.filter(p=>!p.review&&!p.invitationId&&(!p.at||end!==null&&(minutes(scheduleClock(p.at))??Infinity)<=end));
  const preferred=new Set<string>();
  if(solo&&(livePlans.length||activities.length)&&relations.length){
    const names=uniqueStoryNames(people.map(p=>({id:p.id,names:[p.displayName,...p.aliases]})),1);
    let text=normalizedMention([...livePlans.map(p=>p.text),...activities.map(a=>a.description??'')].join('\n'));
    for(const [name,id] of [...names].sort(([a],[b])=>b.length-a.length)){
      if(!mentionsName(text,name))continue;
      if(id&&contacts.has(id)&&id!==solo.id)preferred.add(id);
      text=text.replaceAll(name,' ');
    }
  }
  const opportunity=solo&&elapsedMinutes?contactOpportunity({
    seed:'联络'+seed,contacts:relations.map(c=>({...c,approach:perspectives[0]!.impressions.find(i=>i.personId===c.personId)?.approach,familiar:memberships.some(m=>m.kind==='relation'&&m.personIds.includes(c.personId))})),
    plans:livePlans,preferred,groups:groups.map(g=>g.circle),
    mood,sent:[...perspectives[0]!.sent,...inTransit??[]],
    recent:new Set(state.events.filter(e=>recentMeetings.has(e.id)).flatMap(e=>e.participantIds)),
    working:activities.length>0,waiting:activities.some(a=>a.status==='waiting'||a.reconsider),
    personal:!!job.selfDirected,newReport:direct.reports.find(r=>r.new&&!r.retained&&relations.some(c=>c.personId===r.fromPersonId))?.fromPersonId,
  }):undefined;
  return {initial:input.initial,throughSeq:input.story.throughSeq,people:actors.map(p=>({id:p.id,name:p.displayName,...(solo?{
      personality:p.presentationSource?.personality||p.foundationFields?.disposition,
      life:p.foundationFields?.life,interests:p.foundationFields?.interests,identity:p.foundationFields?.identity,motivations:p.foundationFields?.motivations}:{} )})),
    ...(groups.length?{circles:groups}:{}),contacts:relations,activities,personal,...(job.selfDirected?{selfDirected:true}:{}),...direct,mood,encounter:encounterText,chance,...(twist?{twist}:{}),
    ...(proposal?{proposal:{circle:groupIndex.get(proposal.id),topic:job.proposal!.topic}}:{}),...(sharedMessages.length?{sharedMessages}:{}),
    plans,...(drafts.length?{drafts}:{}),...(opportunity?{opportunity}:{}),
    // A sender knows what was sent. Queue status and the recipient's availability are not read receipts.
    ...(inTransit?.length?{sent:[...perspectives[0]!.sent,...inTransit].slice(-8)}:{}),
    ...(solo?{rest:[...state.developmentArrangements??[],...scene.arrangements??[]]
      .filter(a=>a.personId===solo.id&&a.kind==='rest').map(({from,to})=>({from,to}))}:{}),
    from,until,elapsedMinutes};
}
