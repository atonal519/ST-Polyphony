import {isDraftLetter} from './life-evidence';
import {seededRandom} from '../vendor/gouhua-vectors/draw';
import {canAct,knowledgeFor,lifeInterval,type Round,type Letter} from './life-context';
import {developmentBoundary} from './stage-boundary';

type Message=Omit<Letter,'route'|'remaining'>;
type Row=Record<string,unknown>;
const receipt=(m:Message)=>JSON.stringify([m.toPersonId,m.eventId]);

/** Only the sealed words travel. Dispatch, receipt and the reader's reaction belong to distinct snapshots. */
export function mailFor(input:Round,events:Row[],knowledge:Row[]){
  const {state,scene}=input;
  const stageKey=scene.stages.at(-1)!.key;
  const boundary=developmentBoundary(input,{stages:scene.stages});
  const people=new Map(input.people.filter(canAct).map(p=>[p.id,p.displayName]));
  const {elapsedMinutes,minutes,end}=lifeInterval(input);
  const held=new Set([...(scene.unresolvedPersonIds??[]),...scene.stages.flatMap(s=>s.onstagePersonIds)]);
  const delivered=new Set(state.knowledge.map(k=>JSON.stringify([k.personId,k.eventId])));
  const pending=new Map<string,Letter>();
  const freshKeys=new Set<string>();
  const queuedActions=new Set<string>();
  const attempts=new Map<string,Letter>();
  const stats={offered:0,invalid:0,duplicate:0,protected:0,queued:0,delayed:0,revoked:0,received:0};
  const rolls:{roll:number;delay:number}[]=[];
  function blocked({fromPersonId,toPersonId}:Message){
    const pair=[fromPersonId,toPersonId];
    return pair.some(id=>held.has(id))||boundary.isProtected({stageKey},pair)||end!==null&&
      [...state.developmentArrangements??[],...scene.arrangements??[]].some(a=>a.kind==='rest'&&a.personId===toPersonId&&
        (minutes(a.from)??Infinity)<=end&&end<(minutes(a.to)??-Infinity));
  }
  function duplicate(m:Message){
    const key=receipt(m);
    return delivered.has(key)||pending.has(key)||state.events.some(e=>e.id===m.eventId&&e.participantIds.includes(m.toPersonId));
  }
  function deliver(m:Message,transport=false){
    const {fromPersonId:sender,toPersonId:receiver,eventId,claim,as}=m;
    const via='delivery-'+events.length,pair=[sender,receiver];
    const transfer={stageKey,participantIds:pair,assertedPersonIds:pair,assertsUser:false};
    const channel=transport?' 发给 '+people.get(receiver)+' 的口信已送达':' 告诉 '+people.get(receiver);
    events.push({...transfer,key:via,visibility:'private',activityId:null,description:people.get(sender)+channel+'：“'+claim+'”',
      usesKnowledge:[{personId:sender,eventId,as}]});
    knowledge.push({...transfer,personId:receiver,eventId,fromPersonId:sender,viaEventId:via,reason:claim});
    delivered.add(receipt(m));
    return via;
  }
  const authors=new Map<string,ReturnType<typeof knowledgeFor>>();
  function validSource(m:Message){
    if(!authors.has(m.fromPersonId))authors.set(m.fromPersonId,knowledgeFor(input,m.fromPersonId,false,true));
    const view=authors.get(m.fromPersonId)!;
    if(m.dispatchEventId&&!view.direct.some(e=>e.id===m.dispatchEventId))return false;
    return m.as==='report'?view.reports.some(r=>r.id===m.eventId&&!r.retained):view.direct.some(e=>e.id===m.eventId);
  }
  // A directory classification may change again. Keep valid sealed mail
  // paused for those identities only, including their explicitly bound IDs.
  const temporary=new Set(input.temporaryIds);
  for(const row of state.foundation?.people??[])if(row.qqjPersonId&&temporary.has(row.qqjPersonId))temporary.add(row.id);
  for(const letter of state.life?.inTransit??[]){
    const {fromPersonId:from,toPersonId:to}=letter;
    const missing=(id:string)=>!people.has(id)&&!temporary.has(id);
    if(isDraftLetter(state,letter)||missing(from)||missing(to)||!validSource(letter)){stats.revoked++;continue;}
    if(duplicate(letter)){stats.duplicate++;continue;}
    if(temporary.has(from)||temporary.has(to)){
      pending.set(receipt(letter),letter);
      continue;
    }
    const remaining=Math.max(0,letter.remaining-(elapsedMinutes??0));
    const next={...letter,remaining};
    if(remaining>0||!elapsedMinutes||blocked(letter)){
      if(!remaining&&elapsedMinutes)stats.protected++;
      pending.set(receipt(letter),next);
    }else attempts.set(deliver(letter,true),next);
  }
  function send(m:Message,route:unknown,minutes:unknown,local:boolean,dispatchKey?:string){
    if(duplicate(m)){stats.duplicate++;return;}
    if(route==='mail'||route==='drop'){
      if(end===null||typeof minutes!=='number'||!Number.isSafeInteger(minutes)||minutes<=0){stats.invalid++;return;}
      const roll=1+Math.floor(seededRandom(JSON.stringify([state.scopeId,scene.currentClock,'投递',m.fromPersonId,m.toPersonId,m.eventId]))()*100);
      const delay=roll<=10?minutes:roll<=30?Math.ceil(minutes/2):0;
      if(delay)stats.delayed++;
      if(rolls.length<10)rolls.push({roll,delay});
      if(local)freshKeys.add(m.eventId);
      if(local||dispatchKey)queuedActions.add(local?m.eventId:dispatchKey!);
      pending.set(receipt(m),{...m,route,remaining:minutes+delay,...(dispatchKey?{dispatchEventId:dispatchKey}:{})});
    }else if(route!==undefined&&route!=='direct'||route===undefined&&minutes!==undefined)stats.invalid++;
    else if(blocked(m))stats.protected++;
    else deliver(m);
  }
  function finish(saved:Round['state'],eventIds:Map<string,string>){
    const accepted=new Set(saved.events.filter(e=>!e.correction).map(e=>e.id));
    const via=new Set(saved.knowledge.filter(k=>k.viaEventId&&!k.correction).map(k=>k.viaEventId));
    for(const [key,letter] of attempts)if(!via.has(eventIds.get(key)))pending.set(receipt(letter),letter);
    const queued:Letter[]=[];
    for(const letter of pending.values()){
      const eventId=freshKeys.has(letter.eventId)?eventIds.get(letter.eventId):letter.eventId;
      const dispatch=letter.dispatchEventId;
      const dispatchId=dispatch&&(eventIds.get(dispatch)??dispatch);
      if(!eventId||!accepted.has(eventId)||dispatch&&!accepted.has(dispatchId!)){stats.revoked++;continue;}
      queued.push({...letter,eventId,...(dispatchId?{dispatchEventId:dispatchId}:{})});
    }
    stats.queued=queued.length;
    stats.received=knowledge.filter(k=>k.viaEventId&&via.has(eventIds.get(String(k.viaEventId)))).length;
    return queued;
  }
  return {send,finish,stats,rolls,queuedActions};
}
