import {uniqueReader} from './life-context';
import {overlapsInternalQuote,circleProfiles,readCircleReview,sceneCircleInstructions,type CircleChange} from './circle-life';
import type {DueMatter} from '../sources/qqj-world';
import {sceneRoster,type ModelRequester,type StoryInput,type StoryTurn} from '../application/contracts';
import type {NpcWorldState} from '../domain/world-state';
import {presentationRequests} from '../domain/presentation';
import {foundationPersonalityPendingPersonIds} from './foundation';
import type {DevelopmentInput,DevelopmentPreparation} from './development';
import {developmentBoundary,sceneCast,type SceneStage} from './stage-boundary';
import {modelReferenceContract} from './calibration';
import type {LifeArrangement} from './life-rhythm';
import {hasPublicQuote,narrativeEvidence,privateProse,uniqueStoryNames,normalizedMention,mentionsName} from './story-evidence';
import {list,responseObject,asObject} from './trajectory';
import {readStoryClock,storyClockFrame,isStoryClock,normalizeStoryTime,scheduleClock} from '../host/story-clock';

export interface SceneReview {
  stages:SceneStage[];
  circleChanges?:CircleChange[];
  unresolvedPersonIds?:string[];
  publicTurns:StoryTurn[];
  calibration?:Record<string,unknown>;
  currentClock:string|null;
  brief?:boolean;
  duePersonIds?:string[];
  contactTasks?:{activityId:string;toPersonId:string;quote:string}[];
  dueMeetings?:{personIds:string[];place:string;at:string}[];
  arrangements?:LifeArrangement[];
  presentationUpdates?:Record<string,any>[];
  traits?:Record<string,any>[];
}

// The only routine request allowed to see the whole story is a reader. It cannot author any acts.
const instructions=`你是正文校对员，不续写，不替任何人物作决定。只返回 JSON。
{"stages":[{"key":"s1","sourceSeqs":[1],"onstagePersonIds":[],"offstagePersonIds":[]}],"publicQuotes":[{"seq":1,"quote":"逐字公开证据","visibility":"public"}],"endClock":null,"brief":false,"calibration":{"facts":[],"activityUpdates":[],"eventCorrections":[],"knowledgeCorrections":[]}}
castByFloor 是该楼场景名单中身份明确的人物。逐楼检查出镜者，包括化身、变形、隐身随行、没有发言和由正文直接描写行动的人。名单可能不全，不能因不在名单中就判为离场。仅在被提到的往事、计划、见闻里出现的人不算出镜。
checkAppearances 列出场景名单以外的点名，逐人逐楼核对。正文切换镜头直接描写的动作、说话、值守也归该段 onstagePersonIds。仅被谈到、回忆或计划涉及的，在 mentionedOnly:[{"personId":"人物编号","sourceSeqs":[楼号]}] 说明。离场只能解除其后的在场限制。尤其核对同一人的地点和当前任务是否推翻早先的场外活动，新的行动优先于旧推演，旧任务不再适用时用 activityUpdates 修正。
按原顺序分段，覆盖每个新 AI 楼；每段必填两个数组。承接 previousOnstagePersonIds，镜头内由正文直接控制的人写 onstagePersonIds，明确离开镜头才写 offstagePersonIds。第一人称代入指定人设。提及、回忆、计划不等于在场，user 与其他人同等判断。末段必须给出当前在场者。只用 people 的 id。
sourceSeqs 和 publicQuotes.seq 均原样使用 story 中对应的 seq，不按本批序号重新编号。publicQuotes 每楼至多三条，每条逐字摘录一处确实对公众公开的言行或公告，含义不完整则省略。发布消息和公众回应分别摘录，优先保留明确的群体反应。公告保留原句中公开出处，不能只摘通知内容。私人谈话、心声、私信、一对一传递、推测绝不摘录。endClock 只填正文已经到达的明确日期时间（架空纪年保留原历法，如星历326年4月7日 14:30）、简短时段（如次日清晨）或 null，不拿约定时间或回忆当现在。没有明确时间时，若只是同一瞬、几句对话或短暂动作，brief 填 true。
若正文明确写出某人实际休息或临时活动的起止时间，在 arrangements 中按 {personId,kind:"rest"或"active",from,to,sourceSeq,quote} 摘录，quote 是同楼含该人姓名与时间依据的逐字原句。from 和 to 用与正文相同历法的明确日期时间。不要按职业猜作息，愿望和相约不算。此项仅用于本人何时有空，不属于公开原句。
dueMatters 是千千结的多人日程候选。endClock 只依据 story，不从候选推断时间。逐项返回 dueActors:[{key,personIds:[]}]，只选此时应当亲自行动的当事人，不能超出本项 personIds。被提及者、被服务者、另一个时点才行动的人不选。无法确定就留空。不得把事项当成已经发生的事实。仅当事项明确是这些人都知道的同一场碰面、同一时间到场，才在该项 dueActors 另填 meetingPlace，逐字摘取双方约好的具体地点，不能附带目的或私情。分头行动、单方面想去、提及其他地点或时间已变更时省略。
若某项仍有效的个人 activities 明确要求本人通知、询问或交接给具名对象，可给 contactTasks:[{activityId,toPersonId,quote}]。quote 逐字摘录该项 description 中同时包含联络职责和对象姓名的原句。仅提及、想监视某人、别人私下安排、任务已变化、没有联络依据的都不填。这不表示已联系或对方知情。
逐项核对 activities。正文已推进、取消、办完或改变条件的，按 calibrationContract 给 activityUpdates，使用原 id、sourceSeqs 和 change（description 写最新现况，status 用 planned、active、waiting 或 completed）。如等候的人已到达，就不能再写仍在等人。确已发生的结果同时给 facts，使用 key、description、participantIds、sourceSeqs 和对应的 activityId。仅关联同一件事，不能按同楼或同人合并。意向不算已发生。若正文推翻了某条既有推演，给出 eventCorrections 和必要的 knowledgeCorrections。校正不新增知情。没有变化给空数组。
附带核对静态人物资料。仅限 pendingProfiles 中已有性格的逐字摘录，可给 traits:[{id,disposition}]，当前情绪不能替代长期性格。只根据 presentationRequests 的明确关系可给 presentationUpdates:[{personId,profileRelations:[{fromPersonId,toPersonId,fromRole,toRole,directed}]}]。`;

export async function reviewScene(input:DevelopmentInput&{prepared?:DevelopmentPreparation;dueMatters?:DueMatter[]},model:ModelRequester,signal?:AbortSignal):Promise<SceneReview>{
  const {story,state,people}=input;
  const memory={events:state.events.filter(e=>!e.correction).slice(-24),activities:state.activities.filter(a=>a.status!=='completed')};
  const focused=input.prepared?.focus?.personIds;
  const selected=people.filter(p=>!focused||focused.includes(p.id));
  const pending=foundationPersonalityPendingPersonIds(selected,state);
  const pendingProfiles=selected.filter(p=>pending.includes(p.id)).map(p=>({id:p.id,
    text:p.presentationSource?.personality||input.prepared?.materials.flatMap(b=>b.materials).find(m=>m.personId===p.id)?.profileText||''}));
  const example=story.turns.find(t=>!t.isUser&&t.calibrationEligible!==false)?.seq??story.throughSeq;
  const castByFloor=sceneCast(story,people);
  const freshAI=new Set(story.turns.filter(t=>!t.isUser&&t.calibrationEligible!==false).map(t=>t.seq));
  const checkAppearances=(input.prepared?.focus?.mentions??[]).flatMap(({personId,sourceSeqs})=>{
    const unchecked=sourceSeqs.filter(seq=>freshAI.has(seq)&&!castByFloor.some(row=>row.seq===seq&&row.personIds.includes(personId)));
    return unchecked.length?[{personId,sourceSeqs:unchecked}]:[];
  });
  const bindings=new Map(people.filter(p=>uniqueReader(people,p.id)).map(p=>[p.qqjPersonId??p.id,p.id]));
  const candidates=(input.dueMatters??[]).map((row,i)=>({
    key:'m'+i,at:row.at,description:row.description,needsClock:row.needsClock,
    single:row.personIds.length===1,personIds:row.personIds.flatMap(id=>bindings.get(id)??[]),
  }));
  // A missing binding does not make the remaining mention the sole actor.
  const dueMatters=candidates.filter(m=>!m.single&&m.personIds.length)
    .map(({key,at,description,personIds})=>({key,at,description,personIds}));
  const profiles=circleProfiles(people,state);
  const rules=profiles.length?instructions+'\n'+sceneCircleInstructions:instructions;
  const raw=responseObject(await model.request({task:'scene',instructions:rules.replace('"sourceSeqs":[1]','"sourceSeqs":['+example+']').replace('"seq":1','"seq":'+example),signal,input:{
    people:people.map(p=>({id:p.id,name:p.displayName,role:p.specialRole,aliases:p.aliases})),
    ...(profiles.length?{circleProfiles:profiles.map(({group,...profile})=>profile)}:{}),
    ...(castByFloor.length?{castByFloor}:{}),
    ...(checkAppearances.length?{checkAppearances}:{}),
    ...(dueMatters.length?{dueMatters}:{}),
    presentationRequests:presentationRequests(selected,state.developmentPresentation),
    foundationPersonalityPendingPersonIds:pending,pendingProfiles,
    initial:input.initial,throughSeq:story.throughSeq,previousOnstagePersonIds:state.developmentOnstagePersonIds??[],story:story.turns,
    previousClock:state.storyTime?.text, currentClock:readStoryClock(story.turns), ...modelReferenceContract(memory,story.turns),
    events:memory.events.map(({id,description,participantIds,activityId})=>({id,description,participantIds,activityId})),
    knowledge:state.knowledge.filter(k=>!k.correction&&memory.events.some(e=>e.id===k.eventId))
      .map(({personId,eventId,viaEventId})=>({personId,eventId,viaEventId})),
    activities:memory.activities.map(({id,description,status,participantIds})=>({id,description,status,participantIds})),
  }}));
  signal?.throwIfAborted();
  const stages=developmentBoundary(input,raw).stages;
  if(!stages.length||story.turns.some(t=>!t.isUser&&t.calibrationEligible!==false&&!stages.some(s=>s.sourceSeqs.includes(t.seq)))) {
    throw Error('千千结资料已就绪，但本轮在场范围未能确认，未推演人物行动。');
  }
  // A missing answer is neither an exit nor a claim of presence. Defer only this person's overlapping work.
  const mentionedOnly=list(raw.mentionedOnly);
  const unresolvedPersonIds=checkAppearances.filter(({personId,sourceSeqs})=>sourceSeqs.some(seq=>
    !stages.some(s=>s.sourceSeqs.includes(seq)&&s.onstagePersonIds.includes(personId))&&
    !mentionedOnly.some(m=>m.personId===personId&&Array.isArray(m.sourceSeqs)&&m.sourceSeqs.includes(seq))
  )).map(m=>m.personId);
  const eligible=story.turns.filter(t=>t.calibrationEligible!==false);
  const quotes=new Map<number,Set<string>>();
  for(const q of list(raw.publicQuotes)){
    if(q.visibility!=='public'||typeof q.quote!=='string'||!q.quote.trim()||q.quote.length>300||privateProse.test(q.quote))continue;
    const match=story.turns.find(t=>t.seq===q.seq);
    // A wrong example number is recoverable only for one unambiguous, current assistant floor.
    const turn=match??(eligible.length===1&&!eligible[0]!.isUser?eligible[0]:undefined);
    if(!turn||turn.calibrationEligible===false||!hasPublicQuote(narrativeEvidence(turn.text),q.quote))continue;
    if(overlapsInternalQuote(narrativeEvidence(turn.text),q.quote,raw.circleCues,turn.seq))continue;
    const items=quotes.get(turn.seq)??new Set<string>();
    if(items.size<3)items.add(q.quote);
    quotes.set(turn.seq,items);
  }
  const publicTurns=story.turns.map(({[sceneRoster]:_roster,...t})=>({...t,text:[...quotes.get(t.seq)??[]].join('\n')}));
  const clock=typeof raw.endClock==='string'?scheduleClock(raw.endClock)??raw.endClock.trim():'';
  const currentClock=readStoryClock(story.turns)??(isStoryClock(clock)||/^(?:当日|同日|次日|当天|第二天|隔日|翌日)?(?:清晨|早晨|上午|正午|中午|下午|傍晚|晚上|夜间|深夜|凌晨)$/.test(clock)?clock:null);
  const {minutes}=storyClockFrame(currentClock);
  const names=uniqueStoryNames(people.map(p=>({id:p.id,names:[p.displayName,...p.aliases]})));
  const arrangements:LifeArrangement[]=list(raw.arrangements).flatMap(a=>{
    const turn=eligible.find(t=>t.seq===a.sourceSeq);
    if(!turn||!['active','rest'].includes(a.kind)||typeof a.quote!=='string'||!a.quote.trim()||
      !narrativeEvidence(turn.text).includes(a.quote)||!/[点时分刻钟早晚午夜晨]|\d[:：]\d/u.test(a.quote))return [];
    const named=[...names].some(([name,id])=>id&&id===a.personId&&mentionsName(normalizedMention(a.quote),name));
    const from=minutes(a.from),to=minutes(a.to);
    if(!named||from===null||to===null||from>=to)return [];
    return [{personId:a.personId,kind:a.kind,from:normalizeStoryTime(a.from),to:normalizeStoryTime(a.to),sourceSeqs:[a.sourceSeq]}];
  });
  const traits=list(raw.traits).flatMap(row=>{
    const profile=pendingProfiles.find(p=>p.id===row.id),person=selected.find(p=>p.id===row.id);
    if(!person||!profile||typeof row.disposition!=='string'||!row.disposition.trim()||!profile.text.includes(row.disposition))return [];
    return [{id:person.id,disposition:row.disposition,sourceIds:[person.source.id]}];
  });
  const contactTasks=list(raw.contactTasks).flatMap(row=>{
    const activity=memory.activities.find(a=>a.id===row.activityId&&a.participantIds.length===1&&!a.sources.some(s=>s.kind==='chat'));
    const quote=typeof row.quote==='string'?row.quote.trim():'';
    if(!activity||!quote||!activity.description.includes(quote)||activity.participantIds.includes(row.toPersonId)||
        list(raw.calibration?.activityUpdates).some(a=>a.id===activity.id||a.key===activity.id))return [];
    const body=normalizedMention(quote);
    if(![...names].some(([name,id])=>id&&id===row.toPersonId&&body!==name&&mentionsName(body,name)))return [];
    return [{activityId:activity.id,toPersonId:row.toPersonId,quote}];
  });
  const due=new Set<string>(),end=minutes(currentClock);
  const calendars=new Map<string,number>();
  const responses=list(raw.dueActors);
  const dueMeetings:NonNullable<SceneReview['dueMeetings']>=[];
  for(const matter of candidates){
    const at=minutes(matter.at);
    if(matter.needsClock&&(end===null||at===null||at>end))continue;
    const response=responses.find(row=>row.key===matter.key),actors=response?.personIds;
    const ids=matter.personIds.filter(id=>matter.single||Array.isArray(actors)&&actors.includes(id));
    for(const id of ids){due.add(id);calendars.set(id,(calendars.get(id)??0)+1);}
    const place=typeof response?.meetingPlace==='string'?response.meetingPlace.trim():'';
    if(ids.length===2&&new Set(ids).size===2&&at!==null&&end!==null&&at<=end&&
      place&&place.length<=40&&!/[，。；！？\n]/u.test(place)&&matter.description.includes(place))
      dueMeetings.push({personIds:ids,place,at:matter.at});
  }
  const circleChanges=readCircleReview(profiles,raw,people,story.turns,stages,currentClock);
  return {stages,...(circleChanges.length?{circleChanges}:{}),...(unresolvedPersonIds.length?{unresolvedPersonIds}:{}),publicTurns,currentClock,duePersonIds:[...due],...(contactTasks.length?{contactTasks}:{}),
    ...(dueMeetings.length?{dueMeetings:dueMeetings.filter(m=>m.personIds.every(id=>calendars.get(id)===1))}:{}),arrangements,brief:raw.brief===true,traits,presentationUpdates:list(raw.presentationUpdates),calibration:asObject(raw.calibration)??undefined};
}

// One immutable interval per pass. Never split a user turn away from its assistant reply.
export function boundedStory(story:StoryInput):StoryInput {
  const blocks:StoryTurn[]=[];
  let replies=0,size=0,pending:StoryTurn[]=[];
  for(const turn of story.turns){
    pending.push(turn);
    if(turn.isUser)continue;
    const length=pending.reduce((n,row)=>n+row.text.length,0);
    if(replies&&(size+length>24000||replies>=8))break;
    blocks.push(...pending);pending=[];size+=length;replies++;
  }
  return blocks.length?{...story,turns:blocks,throughSeq:blocks.at(-1)!.seq}:story;
}

function fingerprint(text:string) {
  let hash=2166136261;
  for(let i=0;i<text.length;i++) hash=Math.imul(hash^text.charCodeAt(i),16777619);
  return (hash>>>0).toString(36);
}
export function consumedText(turn:StoryTurn){
  const body=turn.text.replace(/^故事时间参考：[^\n]*\n\n/u,'');
  return {seq:turn.seq,length:body.length,fingerprint:fingerprint(body)};
}
export function unreadTurns(turns:StoryTurn[],saved:NpcWorldState['consumedText']){
  if(!saved)return turns;
  return turns.flatMap(turn=>{
    if(turn.seq!==saved.seq||turn.isUser)return [turn];
    const header=turn.text.match(/^故事时间参考：[^\n]*\n\n/u)?.[0]??'';
    const body=turn.text.slice(header.length);
    if(body.length<=saved.length||fingerprint(body.slice(0,saved.length))!==saved.fingerprint)return [];
    const text=body.slice(saved.length).trim();
    return text?[{...turn,continuation:true,text:header+text}]:[];
  });
}
