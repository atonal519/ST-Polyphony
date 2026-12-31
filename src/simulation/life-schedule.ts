import {normalizedMention,uniqueStoryNames,mentionsName} from './story-evidence';
import {actorGroups,profileRoutines} from './circle-life';
import {groupFeeling} from '../domain/circle-climate';
import type {SourcePerson} from '../domain/source-people';
import {seededRandom} from '../vendor/gouhua-vectors/draw';
import {list} from './trajectory';
import {scheduleSocial,socialSettings,socialState} from './social-opportunities';
import {placeKeys,overlap,encounterRoll,type Stop} from './life-opportunities';
import {scheduleClock} from '../host/story-clock';
import {mergeLifeRhythm,awakeSummary,withoutRests} from './life-rhythm';
import {developmentBoundary} from './stage-boundary';
import {canAct,knowledgeFor,lifeInterval,matchingInvitation,type Job,type Round,type Intention} from './life-context';

const nonnegative=(n=0)=>Number.isFinite(n)&&n>0?n:0;
const hasDetail=(value?:string)=>!!value?.trim()&&!/^(?:暂无|无|未知|不详|未提及|未说明)[。.]?$/.test(value.trim());

export function lifeJobs(input:Round){return planLife(input).jobs;}

export function planLife(input:Round){
  const {people,scene,scheduled}=input;
  const state=scene.arrangements?.length?{...input.state,...mergeLifeRhythm(input.state,people,
    {arrangements:scene.arrangements},null,input.story.turns,{fillMissing:false})}:input.state;
  const boundary=developmentBoundary(input,{stages:scene.stages});
  const onstage=new Set([...boundary.onstagePersonIds,...scene.unresolvedPersonIds??[]]);
  // A job spans the whole interval. Never replay its earlier part after a same-batch camera exit.
  const fresh=new Set(input.story.turns.filter(t=>t.calibrationEligible!==false).map(t=>t.seq));
  for(const stage of boundary.stages)if(stage.sourceSeqs.every(seq=>fresh.has(seq))){
    for(const id of stage.onstagePersonIds)onstage.add(id);
  }
  const {minutes,format,start,end,elapsedMinutes}=lifeInterval(input);
  const last=(p:SourcePerson)=>state.life?.lastConsidered[p.id]??-1;
  const rank=new Map(state.life?.rotation?.map((id,i)=>[id,i]));
  const soloNext=new Set(state.life?.nextSolo);
  const restingAt=(id:string,minute:number|null)=>minute!==null&&state.developmentArrangements?.some(a=>
    a.personId===id&&a.kind==='rest'&&(minutes(a.from)??Infinity)<=minute&&minute<(minutes(a.to)??-Infinity));
  const rest=(state.developmentArrangements??[]).flatMap(row=>{
    const from=minutes(row.from),to=minutes(row.to);
    return row.kind==='rest'&&from!==null&&to!==null&&to>from?[{id:row.personId,from,to}]:[];
  });
  const planMinute=(plan:Intention)=>minutes(scheduleClock(plan.at));
  // Only the common time is shared. The reason another person is unavailable stays private.
  function freeSpans(ids:string[]){
    if(end===null||start===null||end<=start)return [];
    return withoutRests(start,end,rest.filter(row=>ids.includes(row.id)).map(row=>[row.from,row.to]));
  }
  const active=(state.developmentArrangements??[]).flatMap(row=>{
    const from=minutes(row.from),to=minutes(row.to);
    return row.kind==='active'&&from!==null&&to!==null&&to>from?[{id:row.personId,from,to}]:[];
  });
  function awake(ids:string[],spans=freeSpans(ids),daytime=false){
    const windows=ids.map(id=>({
      hours:state.developmentRoutines?.find(row=>row.personId===id)?.activeHours,
      active:active.filter(row=>row.id===id),
    }));
    if(daytime&&windows.some(w=>!w.hours?.length))windows.push({hours:[[8,20]],active:[]});
    return awakeSummary(spans,windows);
  }
  function available(ids:string[],appointment:number|null=null){
    if(!elapsedMinutes)return !ids.some(id=>restingAt(id,end??start));
    const spans=freeSpans(ids);
    // An explicit meeting can override broad routine hours, never an evidenced rest.
    const interval=appointment!==null?spans.find(([a,b])=>a<=appointment&&appointment<=b)
      :ids.length>1?awake(ids,spans).last:spans.at(-1);
    if(!interval)return false;
    return interval[0]===start&&interval[1]===end?true:{from:format(interval[0]),until:format(interval[1])};
  }
  const open=state.activities.filter(a=>a.status!=='completed');
  const latest=state.events.filter(e=>!!state.lastHearingWindow&&!e.correction&&e.simulationWindowId===state.lastHearingWindow.id);
  const soloDue=new Map<string,string>();
  const obligations=new Set<string>();
  const contacts=new Map<string,Map<string,Intention>>();
  const places=new Map<string,Stop[]>(),placeKey=placeKeys(input);
  const current=socialState(input);
  const groups=actorGroups(people,current,[]);
  const actualGroups=new Set(groups.map(c=>c.entityId));
  const members=new Set(people.map(p=>p.id));
  const names=uniqueStoryNames(people.map(p=>({id:p.id,names:[p.displayName,...p.aliases]})));
  const {pairs:routines,blocked}=profileRoutines(people,current,names);
  for(const group of state.foundation?.groups??[]){
    if(!actualGroups.has(group.id))continue;
    for(const pair of group.climate?.routines??[]){
      if(blocked.has(JSON.stringify([...pair.personIds].sort()))||routines.some(r=>r.pair.personIds.every(id=>pair.personIds.includes(id))))continue;
      const active=group.members.filter(m=>!m.toWindowId);
      if(pair.personIds.length!==2||!group.description.includes(pair.basis)||
        !pair.personIds.every(id=>members.has(id)&&active.some(m=>m.personId===id)))continue;
      // A third member cannot substitute for an absent regular.
      const body=normalizedMention(pair.basis);
      if(active.length>2&&!pair.personIds.every(id=>[...names].some(([name,owner])=>owner===id&&mentionsName(body,name))))continue;
      routines.push({group,pair});
    }
  }
  const social=socialSettings(people.filter(canAct),groups,placeKey);
  const regulars=new Set([...routines.flatMap(({pair})=>pair.personIds),...social.flatMap(s=>s.members)]);
  const stats={routineCandidates:0,routineMatches:0,places:0,withoutPeer:0,unavailable:0,privateTarget:0,separateTime:0,notReady:0,noBudget:0,
    overlaps:0,missed:0,matched:0,calendar:0,bilateral:0,shared:0};
  const rolls:{actorIds:string[];roll:number;limit:number;outcome:string}[]=[];
  for(const p of people){
    if(scheduled.has(p.id)||scheduled.has(p.qqjPersonId??p.id))soloDue.set(p.id,'千千结日程');
    for(const plan of state.life?.intentions[p.id]??[]){
      const at=planMinute(plan);
      if(plan.at&&(at===null||end===null||at>end))continue;
      const until=minutes(scheduleClock(plan.until));
      const staying=at!==null&&until!==null&&until>at&&start!==null&&until>start&&!plan.invitationId;
      // An expired appointment belongs to the owner for reassessment. It cannot summon the other party.
      if(plan.review||at!==null&&start!==null&&at<=start&&!staying){
        if(!plan.review)soloDue.set(p.id,'逾期计划');
        continue;
      }
      const continuing=staying&&at<=start;
      if(at!==null&&!continuing){
        if(obligations.has(p.id))soloDue.set(p.id,'多项计划到期');
        obligations.add(p.id);
        if(restingAt(p.id,at))continue;
      }
      // A bound visit must pass the invitation check, including any later cancellation.
      if(plan.invitationId)continue;
      const key=plan.place&&placeKey(plan.place);
      if(key&&plan.place){
        const stops=places.get(key)??[];
        stops.push({personId:p.id,place:plan.place,at,until:staying?until:null,passing:plan.passing===true,target:plan.toPersonId});
        places.set(key,stops);
        stats.places++;
      }
      if(plan.toPersonId&&!continuing){
        const peers=contacts.get(p.id)??new Map<string,Intention>();
        if(!peers.has(plan.toPersonId)||at!==null)peers.set(plan.toPersonId,plan);
        contacts.set(p.id,peers);
      }
    }
    if(start!==null&&end!==null&&active.some(a=>a.id===p.id&&start<a.from&&a.from<=end))soloDue.set(p.id,'临时活动开始');
  }
  const pending=new Set(people.filter(p=>state.life?.pending?.[p.id]?.length||state.life?.intentions[p.id]?.some(plan=>plan.review==='pending')).map(p=>p.id));
  const opportunityMinutes:Record<string,number>={};
  const ready=new Set<string>(),personalBasis=new Map<string,{reason:string;selfDirected:boolean}>();
  const quietStreak:Record<string,number>={};
  const priority=new Map<string,number>();
  // A substantive exchange may be considered privately in an ordinary slot.
  // Don't create a pending task or trigger a request for a glance or a miss.
  const revokedEvents=new Set(list(scene.calibration?.eventCorrections).map(c=>c.eventId));
  const revokedClaims=list(scene.calibration?.knowledgeCorrections);
  const exchanges=new Set(state.events.filter(e=>!e.correction&&!e.sighting&&e.participantIds.length>1&&
    !revokedEvents.has(e.id)).map(e=>e.id));
  const reflect=new Set(state.knowledge.filter(k=>!k.correction&&!k.viaEventId&&k.reason==='本人参与此次交流。'&&
    state.life?.reviewEvent?.[k.personId]===k.eventId&&exchanges.has(k.eventId)&&!revokedClaims.some(r=>r.eventId===k.eventId&&r.personId===k.personId))
    .map(k=>k.personId));
  const eligible=people.filter(p=>{
    if(!canAct(p))return false;
    const id=p.id,fields=p.foundationFields;
    const work=open.filter(row=>row.participantIds.includes(id));
    const plans=state.life?.intentions[id]??[];
    // A file, a name in a paragraph or membership in a group does not imply work.
    const intention=plans.some(plan=>!plan.at&&!plan.review&&!plan.invitationId);
    const revisit=plans.some(plan=>plan.review==='considered');
    const continuing=state.life?.offstage?.some(row=>row.personId===id&&!row.settled);
    const initiative=continuing||hasDetail(fields?.interests)||hasDetail(fields?.motivations);
    const personal=work.some(a=>a.participantIds.length===1);
    const followUp=soloNext.has(id)&&reflect.has(id);
    if(personal||intention||revisit||initiative||followUp){
      personalBasis.set(id,{
        reason:personal?'未结事务':intention?'个人意向':revisit?'回顾待办':followUp?'回顾交往':'兴趣或动机',
        selfDirected:!personal&&!intention&&!revisit&&!followUp,
      });
    }else soloNext.delete(id);
    const cadence=work.some(a=>a.status==='active')?45:intention?90:work.length||revisit||followUp?180:initiative?240:regulars.has(id)?180:0;
    const quiet=Math.min(2,nonnegative(state.life?.quietStreak?.[id]));
    if(cadence&&quiet)quietStreak[id]=quiet;
    const previous=nonnegative(state.life?.opportunityMinutes?.[id]);
    if(cadence&&previous)opportunityMinutes[id]=previous;
    if(onstage.has(id)||input.cameraPersonIds?.includes(id)||!available([id]))return false;
    const duration=awake([id]).duration;
    const draw=seededRandom(JSON.stringify([state.scopeId,id,last(p)]));
    priority.set(id,draw());
    if(cadence&&duration>0){
      const age=previous+duration;
      opportunityMinutes[id]=age;
      if(age>=cadence*(1+draw())*2**quiet)ready.add(id);
    }
    return soloDue.has(id)||obligations.has(id)||!elapsedMinutes||duration>0;
  }).sort((a,b)=>last(a)-last(b)||(rank.get(a.id)??-1)-(rank.get(b.id)??-1)||priority.get(a.id)!-priority.get(b.id)!);
  const byId=new Map(eligible.map(p=>[p.id,p]));
  const jobs:Array<Job&{reason:string}>=[];
  const assigned=new Set<string>();
  function take(job:Job,reason:string,when:number|null=null){
    if(!job.actors.length||new Set(job.actors.map(p=>p.id)).size!==job.actors.length||job.actors.some(p=>assigned.has(p.id)))return false;
    if(job.actors.length>1){
      const plan=job.plans?.get(job.actors[0]!.id);
      if(plan)when=planMinute(plan);
      const interval=available(job.actors.map(p=>p.id),when);
      if(!interval)return false;
      if(interval!==true&&!job.interval)job.interval=interval;
    }
    jobs.push({...job,reason});
    for(const p of job.actors)assigned.add(p.id);
    return true;
  }
  if(!state.life?.pending){
    // Older saves only recorded the most recent delivery window.
    const ids=new Set(latest.map(e=>e.id));
    for(const k of state.knowledge)if(!k.correction&&k.viaEventId&&ids.has(k.viaEventId))pending.add(k.personId);
  }
  // A confirmed common QQJ appointment replaces only its own two calendar jobs.
  for(const meeting of scene.dueMeetings??[]){
    const at=minutes(meeting.at),actors=meeting.personIds.flatMap(id=>byId.get(id)??[]);
    if(actors.length!==2||start===null||end===null||at===null||at<=start||at>end||!placeKey(meeting.place)||
      actors.some(({id})=>soloDue.get(id)!=='千千结日程'||pending.has(id)||obligations.has(id)||restingAt(id,at)))continue;
    if(take({actors,encounter:format(at)+' 在'+meeting.place+'有双方已知的会面安排，未必碰面'},'千千结共同日程',at))stats.calendar++;
  }
  // An unrelated shared activity must not keep a private deadline or incoming message alive forever.
  for(const p of eligible){
    const reason=pending.has(p.id)?'未读消息或未决邀约':soloDue.get(p.id);
    if(reason)take({actors:[p]},reason);
  }
  function mutual(p:SourcePerson,ordinary=false){
    for(const [id,plan] of contacts.get(p.id)??[]){
      const other=contacts.get(id)?.get(p.id),peer=byId.get(id);
      if(!other||!peer||id===p.id||assigned.has(id)||planMinute(plan)!==planMinute(other))continue;
      if(ordinary?(!ready.has(id)||soloNext.has(id)||!!plan.at):!plan.at)continue;
      if(plan.place&&other.place&&(!placeKey(plan.place)||placeKey(plan.place)!==placeKey(other.place)))continue;
      stats.bilateral++;
      return take({actors:[p,peer],bilateral:true,encounter:'双方都有联络意向，能否实际联系仍未确定，不预设见面或赴约',
        plans:new Map([[p.id,plan],[id,other]])},'双向联络');
    }
    return false;
  }
  // A recipient can follow up at the place named in a real invitation. A place in a private plan alone carries no information.
  for(const person of eligible){
    if(assigned.has(person.id)||!obligations.has(person.id)||start===null||end===null)continue;
    for(const plan of state.life?.intentions[person.id]??[]){
      const at=planMinute(plan),peer=plan.toPersonId&&byId.get(plan.toPersonId);
      if(!peer||plan.review||assigned.has(peer.id)||obligations.has(peer.id)||at===null||at<=start||at>end||!plan.place||restingAt(person.id,at)||restingAt(peer.id,at))continue;
      const invitation=matchingInvitation(knowledgeFor(input,person.id,true).reports,plan);
      if(!invitation)continue;
      if(take({actors:[person,peer],invitationId:invitation.id,plans:new Map([[person.id,plan]]),encounter:'收信人有机会赴对方提过的地点碰面，也可能错过'},'赴约'))break;
    }
  }
  for(const p of eligible)if(obligations.has(p.id)&&!assigned.has(p.id))mutual(p);
  // Compare only visits to the same evidenced venue. An intention to look for
  // someone cannot place that person there, nor does it reveal the visitor's purpose.
  const ranked=new Map(eligible.map((p,i)=>[p.id,i]));
  const meetings=[...places.values()].map(stops=>stops.filter(s=>{
    if(byId.has(s.personId)&&!assigned.has(s.personId))return true;
    stats.unavailable++;return false;
  }).sort((a,b)=>ranked.get(a.personId)!-ranked.get(b.personId)!));
  stats.withoutPeer=meetings.filter(rows=>rows.length&&rows.every(s=>s.personId===rows[0].personId)).length;
  const tried=new Set<string>();
  function meet(timed:boolean,budget:number){
    for(const stops of meetings)for(const [i,a] of stops.entries()){
      if(assigned.has(a.personId)||tried.has(a.personId))continue;
      for(let j=i+1;j<stops.length;j++){
        const b=stops[j],ids=[a.personId,b.personId];
        if(ids[0]===ids[1]||assigned.has(b.personId)||tried.has(b.personId))continue;
        const bothTimed=a.at!==null&&b.at!==null;
        if(bothTimed!==timed)continue;
        if(a.target&&a.target!==b.personId||b.target&&b.target!==a.personId){stats.privateTarget++;continue;}
        let span=overlap(a,b);
        // A continuing stop creates no new deadline. Reconsider it only when
        // another visitor arrives, or an ordinary errand becomes due.
        if(timed&&(!span||!elapsedMinutes||start===null||span.at<start)){stats.separateTime++;continue;}
        if(!timed){
          if(ids.some(id=>soloNext.has(id))||!ids.some(id=>ready.has(id))){stats.notReady++;continue;}
          const stay=a.at!==null?a:b.at!==null?b:null;
          if(stay){
            if(!elapsedMinutes||start===null||stay.at===null||stay.at>start||stay.until===null||stay.until<=start){stats.separateTime++;continue;}
            const common=awake(ids).first;
            if(!common||common[0]>=stay.until){stats.unavailable++;continue;}
            span={at:common[0],until:Math.min(common[1],stay.until)};
          }
        }
        if(!budget){stats.noBudget++;return budget;}
        const at=span?.at??null;
        const free=available(ids,at);
        if(!free||at!==null&&ids.some(id=>restingAt(id,at))){stats.unavailable++;continue;}
        const passing=a.passing||b.passing;
        const latest=free===true?end:minutes(free.until);
        const duration=span&&latest!==null?Math.min(latest,span.until)-span.at:0;
        const exact=timed&&a.at===b.at;
        const probability=passing?0.4:exact?1:timed?Math.min(0.95,0.65+duration/100):0.5;
        const dice=encounterRoll(input,ids,timed?'停留':'意向',probability,passing||!!duration&&duration<5);
        stats.overlaps++;
        if(rolls.length<10)rolls.push({actorIds:ids,...dice});
        // One draw per visit and person. A miss leaves ordinary errands intact.
        for(const id of ids)tried.add(id);
        if(dice.outcome==='错过'){stats.missed++;break;}
        const actors=ids.map(id=>byId.get(id)!);
        const interval=at===null||latest===null?undefined:{from:format(at),until:format(Math.min(
          latest,at+(duration||(passing?1:5))))};
        if(take({actors,interval,outcome:dice.outcome,encounter:(at===null?'':format(at)+' ')+'在'+a.place+'可能偶遇'},
          timed?'同时同地':'同地意向',at)){budget--;stats.matched++;}
        break;
      }
    }
    return budget;
  }
  meet(true,Infinity);
  for(const p of eligible)if(obligations.has(p.id))take({actors:[p]},'个人计划到期');
  // Brief advances share a remainder. Unused whole slots never become a backlog.
  const budget=nonnegative(state.life?.ordinaryCarry)%30+(elapsedMinutes??0);
  const ordinaryCarry=budget%30;
  let remaining=Math.min(6,Math.floor(budget/30));
  const normal=eligible.filter(p=>!assigned.has(p.id)&&ready.has(p.id))
    .sort((a,b)=>opportunityMinutes[b.id]!-opportunityMinutes[a.id]!);
  const availableForJoint=(id:string)=>ready.has(id)&&!assigned.has(id)&&!soloNext.has(id);
  for(const p of normal)if(remaining&&availableForJoint(p.id)&&mutual(p,true))remaining--;
  const previousShared=new Map(state.life?.sharedRotation?.map((id,i)=>[id,i]));
  const shared=open.filter(a=>a.participantIds.length>1).sort((a,b)=>(previousShared.get(a.id)??-1)-(previousShared.get(b.id)??-1));
  for(const activity of shared){
    if(!remaining)break;
    if(activity.participantIds.every(availableForJoint)&&
      take({actors:activity.participantIds.map(id=>byId.get(id)!),shared:activity},'共同事务')){remaining--;stats.shared++;}
  }
  remaining=meet(false,remaining);
  // A regular contact uses an ordinary slot. Never reroll a visit that failed
  // above or put somebody in two places on the strength of a job title.
  const reserved=new Set(eligible.filter(p=>state.life?.intentions[p.id]?.some(plan=>{
    const at=planMinute(plan);
    return !plan.review&&!!plan.place&&(at===null||end!==null&&at<=end);
  })).map(p=>p.id));
  const corrected=new Set((Array.isArray(scene.calibration?.eventCorrections)?scene.calibration.eventCorrections:[]).map(r=>r?.eventId));
  const order=(ids:string[])=>Math.max(...ids.map(id=>opportunityMinutes[id]??0));
  routines.sort((a,b)=>order(b.pair.personIds)-order(a.pair.personIds));
  for(const {group,pair} of routines){
    if(!remaining||!elapsedMinutes)break;
    const ids=pair.personIds;
    if(!ids.some(id=>ready.has(id))||ids.some(id=>!byId.has(id)||assigned.has(id)||soloNext.has(id)||
       tried.has(id)||reserved.has(id)||contacts.has(id)||obligations.has(id)))continue;
    if(latest.some(e=>ids.every(id=>e.participantIds.includes(id))))continue;
    const free=available(ids);
    if(!free)continue;
    const from=free===true?start:minutes(free.from),until=free===true?end:minutes(free.until);
    if(from===null||until===null||until-from<5)continue;
    stats.routineCandidates++;
    for(const id of ids)tried.add(id);
    const mood=group&&groupFeeling(group,state.events,scene.currentClock??undefined,ids,corrected).values;
    const chance=(pair.kind==='交接'?0.72:0.55)+((mood?.affinity??0)-(mood?.aversion??0))/250;
    const dice=encounterRoll(input,ids,'日常往来',chance,until-from<10);
    if(rolls.length<10)rolls.push({actorIds:ids,...dice});
    if(dice.outcome==='错过'){stats.missed++;continue;}
    const mode=pair.kind==='通话'?'仅有实时通话的机会，不能见面、交付物品或看见对方周围':'有平时'+pair.kind+'时短暂接触的机会';
    const outcome=pair.kind==='通话'&&dice.outcome==='照面'?'短谈':dice.outcome;
    if(take({actors:ids.map(id=>byId.get(id)!),routine:true,outcome,encounter:mode+'，可以错开。只涉及共同日常，不能推测个人处境。'},'圈内日常往来')){
      stats.routineMatches++;remaining--;
    }
  }
  const inferred=scheduleSocial({
    round:input,settings:social,remaining:elapsedMinutes?remaining:0,end,minutes,format,eligible:byId,ready,blocked,tried,take,rolls,
    busy:id=>assigned.has(id)||soloNext.has(id)||reserved.has(id)||contacts.has(id)||obligations.has(id),
    age:id=>opportunityMinutes[id]??0,
    mood:(groupId,ids)=>{
      const group=state.foundation?.groups.find(g=>g.id===groupId);
      const v=group&&groupFeeling(group,state.events,scene.currentClock??undefined,ids,corrected).values;
      return ((v?.affinity??0)-(v?.aversion??0))/400;
    },
    common:ids=>awake(ids,freeSpans(ids),true).last,
    recent:ids=>latest.some(e=>ids.every(id=>e.participantIds.includes(id))),
  });
  remaining-=inferred.used;
  for(const p of normal){
    if(!remaining)break;
    const basis=personalBasis.get(p.id);
    if(basis&&take({actors:[p],selfDirected:basis.selfDirected},basis.reason))remaining--;
  }
  const ordinary=new Set(normal.map(p=>p.id));
  return {jobs,opportunityMinutes,ordinaryCarry,quietStreak,ordinary,rolls,socialAttempts:inferred.clocks,
    stats:{...stats,socialCandidates:inferred.attempts,socialMisses:inferred.missed,
      socialMeetings:inferred.used-inferred.proposals,proposals:inferred.proposals}};
}
