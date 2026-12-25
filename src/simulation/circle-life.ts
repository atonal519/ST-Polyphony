import {isTone,toneNames,type Climate,type CircleSignal,type Routine} from '../domain/circle-climate';
import {socialContexts,type SocialContext} from '../domain/social-circles';
import type {SocialGroup,WorldFoundation} from '../domain/world-foundation';
import type {NpcWorldState} from '../domain/world-state';
import type {SourcePerson} from '../domain/source-people';
import type {ModelRequester,StoryTurn} from '../application/contracts';
import {storyClockFrame} from '../host/story-clock';
import {asObject,list,responseObject} from './trajectory';
import {hasPublicQuote,narrativeEvidence,privateProse,readPublicCue,mentionsName,normalizedMention,uniqueStoryNames} from './story-evidence';
import type {SceneStage} from './stage-boundary';

export const climateInstructions=`climate:{tone,basis,routines:[{personIds:[两人ID],kind,basis}]}。tone 选${toneNames}之一。只根据本群 description 中成员平日能感受到的相处方式与共同处境判断，basis 逐字摘录其中一段，缺依据用“不明”。不能从私事、秘密、职位高低或眼前一次冲突推断长期基调。
routines 仅列有明确固定接触条件的搭档。kind 选同岗、同住、交接、议事、通话。basis 逐字摘录本群 description 明写两人共同值班、同住、定期交接、开会或实时通话的依据，固定日期时刻的约定留给日程，三人以上的团体须在同一句中点明这两个人。不同驻地、只靠书信、同属一家或上下级本身都不算。无依据给 []。`;
export const sceneCircleInstructions=`circleProfiles 是真实成员范围。仅对有 description 的旧群补 circleClimates:[{circle,climate}]。circle 用输入中的圈号。${climateInstructions}
正文出现仅限圈内的可见互动时可给 circleCues:[{circle,seq,quote,personIds,tone}]，quote 逐字摘同一楼中点名至少两位实际在场成员、体现相处气氛的原句，personIds 仅含这些人。私信、秘密、私下交谈、内心和转述均不得使用。一对一或内部交流不能进入 publicQuotes。没有则省略。`;
export const cueInstructions=`圈内可见和全社会公开分开。若 events 某条有圈内可观察的态度，可给 circleCue:{circle,quote,tone}，circle 选 circles 中一个圈号，tone 选${toneNames}。quote 须逐字出自 description，不改写。共同互动默认只有亲历者感受到。独处时仅向整个具名团体明确公开的公告可用，必须含输入的完整圈名和公开动作。私信、传话、秘密、私下交流、内心不能给。圈内线索不得同时给 publicCue。只对本次已在场的人写行动。`;

const hidden=/仅自己|只有自己|当事人以外|私信|密信|密谈|密令|低声|耳语|偷偷|秘密|私密|机密|暗号|保密|隐瞒|仅限两人|未公开|心声|悄声|转述|口信|捎话/u;
function exact(text:string,part:unknown):part is string{
 if(typeof part!=='string'||part.trim().length<4||part.length>120||/[{}<>\r\n]/u.test(part)||!hasPublicQuote(text,part))return false;
 const start=text.indexOf(part),before=text.slice(0,start).match(/[^。！？!?\n]*$/u)?.[0]??'';
 const after=/[。！？!?]$/u.test(part)?'':text.slice(start+part.length).match(/^[^。！？!?\n]*/u)?.[0]??'';
 return !hidden.test(before+part+after)&&!privateProse.test(part);
}
export function overlapsInternalQuote(text:string,quote:string,cues:unknown,seq:number){
 return list(cues).some(c=>c.seq===seq&&typeof c.quote==='string'&&c.quote.trim()&&text.includes(c.quote)&&
   (quote.includes(c.quote)||c.quote.includes(quote)||text.split(/[。！？!?\n]+/u).some(line=>
     line.includes(quote.replace(/[。！？!?]$/u,''))&&line.includes(c.quote.replace(/[。！？!?]$/u,'')))));
}
const routineTerms={
 同岗:/同岗|一起值|共同值|同班|一起当班|共同当班|一同值|搭班|共事|共同执勤|一起上班|一同当班|一起工作/,
 同住:/同住|住在一起|住在同|合住|共同居住|一起生活|共用一间/,
 交接:/交班|换班|交接|接班|碰头|当面汇报/,
 议事:/例会|晨会|早会|碰头会|开会|定期议事|共同议事|一同议事|定期会面/,
 通话:/通话|通电话|电话会|视频会|语音会/,
};
const excludedRoutine=/取消|不再|从未|曾经|过去|原本|不能|无法|没有|从不|未能|计划|准备|打算|约定|改为|暂停|异地|分别|并非|不会|不在|离职|调离|搬离|分居|不再同住|分开|偶尔|临时|一次性|不同驻地|不常/u;
const timedRoutine=/每周|每月|星期|周[一二三四五六日天]|[一二三四五六七八九十两0-9]点|[0-9][:：][0-9]|早晨|傍晚|清晨|夜里|夜间|午间|夜班|早班/u;

// Only public identity/relationship fields from the current QQJ directory may establish
// a routine. Nothing from a private memory, calendar or the profile text goes to the pair.
export function profileRoutines(people:SourcePerson[],state:NpcWorldState,names:Map<string,string|null>){
 const groups=actorGroups(people,state,[]).map(c=>state.foundation!.groups.find(g=>g.id===c.entityId)!);
 const relations=socialContexts(people,state).filter(c=>c.kind==='relation'&&!c.taste?.personIds);
 const candidates=new Map<string,{pair:Pick<Routine,'personIds'|'kind'>;group?:SocialGroup}>();
 const blocked=new Set<string>();
 const ordered=[...names].sort(([a],[b])=>b.length-a.length);
 for(const person of people){
   const fields=[person.profilePresentationSource?.relations??person.presentationSource?.relations,
     person.profileMaterialProvided?person.identityCaption:undefined];
   for(const line of fields.filter(Boolean).join('\n').split(/[。！？；!?;\n]+/u)){
     if(!line.trim())continue;
     const ids=new Set([person.id]);
     let text=normalizedMention(line),ambiguous=false;
     for(const [name,id] of ordered){
       if(!mentionsName(text,name))continue;
       if(!id){ambiguous=true;break;}
       ids.add(id);text=text.replaceAll(name,id===person.id?'本人':'对方');
     }
     if(ambiguous||ids.size!==2)continue;
     const personIds=[...ids].sort(),key=JSON.stringify(personIds);
     if(excludedRoutine.test(line)||timedRoutine.test(line)){blocked.add(key);continue;}
     if(!/(?:与|和|跟|同|向|给)\s*对方|对方\s*(?:与|和|跟|同)\s*本人|对方.{0,6}(?:是其|两人|双方|共同|一起|搭档|室友)/u.test(text))continue;
     if(hidden.test(line)||privateProse.test(line)||!/(?:每天|每日|日常|平日|长期|经常|固定|定期|例行|轮流|同住|合住|搭班|同岗)/u.test(line))continue;
     const kind=(Object.keys(routineTerms) as Routine['kind'][]).find(k=>routineTerms[k].test(line));
     if(!kind)continue;
     const group=groups.find(g=>personIds.every(id=>g.members.some(m=>m.personId===id&&!m.toWindowId)));
     if(!group&&!relations.some(r=>personIds.every(id=>r.personIds.includes(id))))continue;
     if(candidates.has(key)&&candidates.get(key)!.pair.kind!==kind)blocked.add(key);
     candidates.set(key,{pair:{personIds,kind},group});
   }
 }
 return {pairs:[...candidates].flatMap(([key,item])=>blocked.has(key)?[]:[item]),blocked};
}

export function readClimate(raw:unknown,group:SocialGroup,resolve:(id:string)=>string=id=>id):Climate|undefined{
 const row=asObject(raw);
 if(!row||!group.description)return;
 const result:Climate={routines:[]};
 if(isTone(row.tone)&&exact(group.description,row.basis)){result.tone=row.tone;result.basis=row.basis;}
 const members=new Set(group.members.filter(m=>!m.toWindowId).map(m=>m.personId));
 for(const pair of list(row.routines)){
   const kind=pair.kind as Routine['kind'];
   if(typeof kind!=='string'||!Object.hasOwn(routineTerms,kind)||!exact(group.description,pair.basis)||!routineTerms[kind].test(pair.basis)||
      excludedRoutine.test(group.description)||timedRoutine.test(pair.basis)||
      !Array.isArray(pair.personIds)||pair.personIds.length!==2||!pair.personIds.every((v:unknown)=>typeof v==='string'))continue;
   const personIds:string[]=pair.personIds.map(resolve);
   if(new Set(personIds).size!==2||personIds.some(id=>!members.has(id)))continue;
   if(result.routines.some(p=>p.personIds.every(id=>personIds.includes(id))))continue;
   result.routines.push({personIds,kind,basis:pair.basis});
 }
 if(!result.tone&&row.tone==='不明')result.assessment='insufficient';
 return result.tone||result.routines.length||result.assessment?result:undefined;
}

export function actorGroups(people:SourcePerson[],state:NpcWorldState,ids:string[]){
 const displayed=new Set(socialContexts(people,state).filter(c=>!c.taste?.personIds).map(c=>c.id));
 return socialContexts(people,state,'membership').filter(c=>c.kind==='group'&&displayed.has(c.id)&&ids.every(id=>c.personIds.includes(id)));
}
export function circleProfiles(people:SourcePerson[],state:NpcWorldState){
 const groups=new Map(state.foundation?.groups.map(g=>[g.id,g]));
 return actorGroups(people,state,[]).filter(c=>c.personIds.length>=2).map((c,i)=>{
   const group=groups.get(c.entityId)!;
   return {circle:i+1,name:c.name,personIds:c.personIds,group,
     ...(!group.climate&&group.description?{description:group.description}:{})};
 });
}
export type CircleChange={groupId:string;climate?:Climate;signal?:CircleSignal};
export function readCircleReview(profiles:ReturnType<typeof circleProfiles>,raw:Record<string,any>,people:SourcePerson[],
  turns:StoryTurn[],stages:SceneStage[],clock:string|null){
 const changes:CircleChange[]=[];
 const names=uniqueStoryNames(people.map(p=>({id:p.id,names:[p.displayName,...p.aliases]})),1);
 for(const profile of profiles){
   const {group,circle}=profile;
   const rows=list(raw.circleClimates).filter(r=>r.circle===circle);
   const climate=profile.description&&rows.length===1?readClimate(rows[0]!.climate,group):undefined;
   if(climate)changes.push({groupId:group.id,climate});
   if(!clock||storyClockFrame(clock).minutes(clock)===null)continue;
   for(const row of list(raw.circleCues)){
     const turn=turns.find(t=>t.seq===row.seq&&!t.isUser&&t.calibrationEligible!==false);
     if(!turn||row.circle!==circle||!isTone(row.tone)||!exact(narrativeEvidence(turn.text),row.quote)||
        !Array.isArray(row.personIds)||row.personIds.length<2||new Set(row.personIds).size!==row.personIds.length)continue;
     const body=normalizedMention(row.quote);
     const ids:string[]=row.personIds;
     if(!stages.some(s=>s.sourceSeqs.includes(turn.seq)&&ids.every(id=>s.onstagePersonIds.includes(id)))||
        !ids.every(id=>profile.personIds.includes(id)&&[...names].some(([name,owner])=>owner===id&&mentionsName(body,name))))continue;
     changes.push({groupId:group.id,signal:{tone:row.tone,clock,personIds:ids,throughSeq:turn.seq}});
   }
 }
 return changes;
}

// The reader can leave old circles blank. One bounded supplement uses only these groups'
// descriptions and member names. It cannot author a signal, event or personal knowledge.
export async function completeCircleReview(people:SourcePerson[],state:NpcWorldState,changes:CircleChange[],
    model:ModelRequester,signal?:AbortSignal){
 const missing=circleProfiles(people,state).filter(p=>p.description&&!changes.some(c=>c.groupId===p.group.id&&c.climate));
 if(!missing.length)return changes;
 const profiles=missing.map(({circle,name,description,personIds})=>({circle,name,personIds,
   description:description!.split(/(?<=[。！？!?])|[\r\n]+/u).filter(line=>!hidden.test(line)&&!privateProse.test(line)).join('')}));
 const usable=profiles.filter(p=>p.description.trim());
 const ids=new Set(usable.flatMap(p=>p.personIds));
 const answer=usable.length?responseObject(await model.request({task:'atmosphere',signal,
   instructions:`只对所给团体逐一判定长期相处基调与固定交往。每个圈号恰好一项，不能遗漏。各圈独立，只读各自 description，不把一个圈的情况搬到另一圈。仅有组织职能时明确填不明。\n${climateInstructions}
只返回 JSON {"circleClimates":[{"circle":1,"climate":{"tone":"不明","basis":"","routines":[]}}]}。有证据就用实际基调与原文。不得输出正文、人物经历、公开消息或内部信号。`,
   input:{circleProfiles:usable,people:people.filter(p=>ids.has(p.id)).map(p=>({id:p.id,name:p.displayName}))}
 })): {};
 signal?.throwIfAborted();
 const rows=list(answer.circleClimates);
 const additions=missing.map(({circle,group},i):CircleChange=>{
   const matching=rows.filter(row=>row.circle===circle);
   const description=profiles[i]!.description;
   const climate=matching.length===1&&description?readClimate(matching[0]!.climate??matching[0],{...group,description}):undefined;
   // No synthetic mood or repeated paid call for an unchanged group with no usable answer.
   return {groupId:group.id,climate:climate??{routines:[],assessment:description?'unanswered':'insufficient'}};
 });
 return [...changes,...additions];
}

export function eventSignal(row:Record<string,any>,circles:SocialContext[],ids:string[],clock:string|null,throughSeq:number){
 const cue=asObject(row.circleCue);
 if(!cue||!clock||storyClockFrame(clock).minutes(clock)===null||!Number.isInteger(cue.circle)||
    !isTone(cue.tone)||row.publicCue||row.visibility==='private'||hidden.test(row.description)||
    !readPublicCue({...row,publicCue:cue.quote})||!exact(row.description,cue.quote))return;
 const circle=circles[cue.circle-1];
 if(!circle||!ids.every(id=>circle.personIds.includes(id)))return;
 const addressed=!!circle.name&&cue.quote.includes(circle.name)&&
   !/准备|计划|打算|尚未|并未|没有|取消|撤回|不曾|未能|拒绝|只向|仅对/u.test(row.description)&&
   /公告栏.{0,8}(贴|公示|发布)|张贴.{0,12}公告栏|(?:全体|全员|全组|全团).{0,8}(宣布|通报|公布|公示)|(?:宣布|通报|公布|公示).{0,8}(全体|全员|全组|全团)/u.test(cue.quote);
 if(ids.length===1&&!addressed)return;
 const signal:CircleSignal={tone:cue.tone,clock,throughSeq,personIds:addressed?circle.personIds:ids};
 return {groupId:circle.entityId,signal};
}

export function applyCircleChanges(foundation:WorldFoundation|undefined,changes:CircleChange[]){
 if(!foundation||!changes.length)return foundation;
 let changed=false;
 const groups=foundation.groups.map(group=>{
   if(group.endedWindowId||group.taste?.hidden||group.taste?.personIds)return group;
   let next=group;
   for(const change of changes){
     if(change.groupId!==group.id)continue;
     if(change.climate&&!next.climate)next={...next,climate:change.climate};
     const signal=change.signal;
     if(!signal||!signal.personIds.every(id=>group.members.some(m=>m.personId===id&&!m.toWindowId)))continue;
     const earlier=(next.signals??[]).filter(s=>s.personIds.length!==signal.personIds.length||!s.personIds.every(id=>signal.personIds.includes(id)));
     next={...next,signals:[...earlier,signal].slice(-16)};
   }
   if(next!==group)changed=true;
   return next;
 });
 return changed?{...foundation,groups}:foundation;
}
