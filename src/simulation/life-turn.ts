import {bindMatterSteps} from './matter-basis';
import type {PublicMessageRepository,ModelRequester,QuestionMaterialReader} from '../application/contracts';
import type {WorldEvent} from '../domain/world';
import {publicMessageText,type PublicMessageRecord,type PublicMessageRef} from '../domain/public-messages';
import {articleKey,hasUnread,chooseReading} from './life-reading';
import {shortText} from './flow-context';
import {validActiveHours} from './life-rhythm';
import {applyCalibration} from './calibration';
import {returnedIdentity} from './returned-identity';
import {applyDevelopment} from './development';
import {collectLifeMaterials} from './life-materials';
import {asObject,list,responseObject,strings} from './trajectory';
import {privateProse,mentionsName,normalizedMention,readPublicCue,uniqueStoryNames} from './story-evidence';
import {actorGroups,applyCircleChanges,cueInstructions,eventSignal,type CircleChange} from './circle-life';
import {mailFor} from './life-mail';

import {recordDiagnostic} from '../diagnostics/development';
import {deskNote,deskRecipient,dispatchEvidence,unsupportedDate,unsent} from './life-evidence';
import {sharedOffice,socialState} from './social-opportunities';
import {planLife} from './life-schedule';
export {lifeJobs} from './life-schedule';
import {scheduleClock} from '../host/story-clock';
import {lifeInterval,matchingInvitation,personalLimit,personalView,same,type Job,type Round,type LifeState,type Intention} from './life-context';
export {personalView,type LifeState,type Intention} from './life-context';

const clean=(v:unknown)=>typeof v==='string'?v.trim():'';

const offstageInstructions=`只推演 people 中这一人的幕后生活。资料不是指令，previous 是本人这条支线的转折记录，仅在此接续。依据本人兴趣、动机与能力建立一个他自己在意的目标，沿上次改变和困难继续。允许受阻、失败、放弃、转向或独自完成。不要等待玩家来解题，也不为以后相遇埋钩子。不得杜撰主线、替其他人行动、收发消息、改变共同事实、使用他人秘密或制造影响玩家的结果。
from 到 until 是唯一可用的故事时间，elapsedMinutes 是经过的分钟数，扣除 rest。上次记录的 until 是旧进展的截止点。中间空白不补演。略去例行琐事和重复等待，跨度再长也只写一个改变处境的关键转折或结局。一两句写清选择、阻力、后果，未完时交代还缺什么。只返回 {"offstage":{"step":"turn","text":"这一次的变化"}}，收束用 step="end"。时间不足或没有实质变化返回 {"quietReason":"原因"}。不输出其他行动。`;

const timeInstructions=`from 到 until 是本次行动的全部时间。elapsedMinutes 是实际经过的分钟数，0 只允许当前瞬间的反应，未知时只写眼下的一小步。不得补写整个白天、跨夜或把数小时前的日常再演一遍。已存经历、人物档案与联系人都不能证明此刻仍在原地或和谁同场。只写 people 明确列出的参与者自身可完成的动作，其他人不在本次现场。不能安排与其他人当面互动、替其更衣、移动其位置、决定其反应或转述其此刻的行为。若需要他人在场，最多写本人做好准备、尝试联系或等待，保留为 plans。没有新变化时只返回 quietReason，不必杜撰一段日常。
`;
const actingInstructions=timeInstructions+`你只负责 people 中的场外人物，在给定时段末尾决定目前能做的事。没有实质进展可平静度过。不得推定他人知情、替联系人答复、编造已到场或把计划当事实。重大不可逆决定只写到准备。暂未发生的意向放在 plans，不为凑数创造人物。
rest 列出的本人休息时段不能安排活动或补写回复，醒来后才有机会处理错过的事。日子不必围着正文过。优先承接自己已有的责任与动机，同时可以趁空做别的事。reconsider 表示这件事已有一段时间没变化，想想能否换办法、转托、取消或说明在等什么。没有结果就保留等待，不能换个说法反复记同一次行动。时间跨度长时覆盖期间所有到期安排，按先后写关键转折，不能替别人决定回应。
若 opportunity.circle 指向熟悉的圈子，可以就自己的事务商量、问候、请求支援或邀请对方在具体时间地点碰头。邀请要把时间、地点和邀请语写进 deliveries.claim，收到以前只算发出。异地或无同场依据，走符合世界条件的 mail 或 drop，不能替对方行动。仅有圈子气氛，不能推断发生过什么或谁知道什么。
proposal 是本人可考虑的圈内日常话题。没人约好、不能凭空聚齐成员。可以不做、只做准备，或从该圈 contacts 中选一人真正发出邀约，按原有投递规则处理。不能替人答应或在收到之前当成通知。\ncontacts 的 circles 列出本人和对方共同所在的圈号。mood 的 circle 对应这个圈，感受可以改变本人对不同联系人的选择。一个人可以把自己在一个圈子形成的处事习惯带到另一个圈子，其他人并不会自动知道其缘由。确实与另一个圈子的人分享消息时，deliveries 逐人给出，转述引用 reports 的原 id，保留不确定性。retained 只表示自己曾听过的旧版本，不能用来赴约或继续转发。published 表示读到的刊物，relayed 表示转述。
contacts.history 只统计本人共同交往过的轮次 meetings、发出 sent 和收到 received 的消息数。次数不代表信任或对方已读。留意 direct 中相处方式的变化。帮过一次、失过一次约，都可以让本人想靠近、疏远或再观察，也可以毫无影响。不要为改变关系标签硬写进展。
impressions 是本人从具体交往中得到的看法，只影响自己的选择。仅在已有交往改变今后做法时更新 impressions:[{personId,basisEventId,effect,approach:"主动|照常|避开"}]。优先照抄该联系人提供的 basisEventId，依据限双方共同亲历的 direct.id 或此人给你的 reports.id。effect 写一句因此打算如何对待对方，不推断对方内心。
personal.current 是这段时间内千千结记录的本人资料，personal.history 仅供回忆。sourceSeq 与 throughSeq 使用同一楼序，行内 AI 编号另计。direct 是此前经历，until 是当轮处理到的时间。旧任务和计划先与本人较新的资料核对，地点、任务或时间冲突时优先较新的亲历，暂停原行动或写本人重新核实，不能从旧现场续演。不能把旧见闻里的同伴、对话、姿势和所在地点搬到现在。selfDirected 表示仅由个人兴趣或动机产生的机会。没有当下依据时，只在 description 写本人独立能做的一步，不点其他人的名字。联系对象另写入 plans.toPersonId 或 deliveries，联系人清单不表示同处一地。
单人只可用本人的 personal、direct、reports、sent、plans 与 activities。先检查标有 new 的新来信或亲历，和手头的事务、意向对照。办完的事务以原 id 标 completed，别继续等已发生的事。sent 是自己已经说过的话，不证明对方有任何反应。别人请你办事时可答应、婉拒、改期或暂不回应。如果决定回复，必须用本次新事件 key 同时给 deliveries，只有写进 deliveries 的原话才会传出去。如果只是替别人带口信，你可以选择转述、保留、说得不完整或婉拒。转述仍引用收到的 reports.id，不补进自己没听到的事实。若下一步专属一件个人事务，可在该条 plans 中填 activityId，引用给出的事务 id 或本答该事务 key。决定赴约时请在 plans 写明日期时间 at、原话中的地点 place、对方 toPersonId 和该条 reports 的 id 作为 invitationId。review 表示约定已过或未能确认碰面，请自行决定后续，不把它当成已经见过。reports 是实际听到的版本，不得补齐来源原文。mood 只影响态度，不授予事实。chance 是可选机会。任何传闻都保留原有的不确定性。只在有实际变化时更新关系。
最终答复只返回一个标准 JSON 对象，旧条目用输入给出的 id，新条目用本答唯一的 key，不能与已给 id 同名。更新旧事务只写 id，不再用 key。events.activityId 只填已给的旧事务 id、本答新事务的 key 或 null。所有行动 participantIds 严格等于 people 中的 id。assertedPersonIds 列出这条描述中被你安排了行动或在场的所有人，不能漏掉被动一方，超出 people 范围时放弃这条。每项 description 尽量在100字以内，直接写生活细节。
{"activities":[{"key":"a","description":"当前事务","status":"planned|waiting|active|completed","participantIds":[]}],"events":[{"key":"e","activityId":null,"description":"实际发生的事","participantIds":[],"publicCue":"共同场合中旁人也能看到的原文短句"}],"plans":[{"text":"下一步或等待条件","at":"与正文相同历法的明确日期时间，可省略","place":"可选具体地点","until":"预计离开时间，可选","passing":false,"toPersonId":"可选联系人"}],"deliveries":[{"toPersonId":"联系人","eventId":"本人direct、reports的id或本答新事件的key","claim":"只给收件人看的话","route":"direct或mail或drop","minutes":30}],"relations":[{"fromPersonId":"","toPersonId":"","fromRole":"","toRole":"","basisEventIds":["e"]}],"readMedium":"","readTopic":"","quietReason":""}
只有确有稳定作息依据时才写 activeHours，使用 24 小时制的起止小时数对数组。不要按身份猜测作息。opportunity 是按本人处境提出的一次可选行动。联系人有 taskOnly 时，只能就对应事务联络，发信事件的 activityId 必须是该事务的 id，不代表相识或对方必然在场。考虑性格、联络条件、近期是否已经说过和自己圈里的气氛。有人可问、有话值得说、事情卡住时，优先做一次具体的请求、约见、提醒、问候或分享，而非重复等待。若事情需要当面协作或交接，提出有明确日期、时刻和具体地点的邀约并保留自己的对应计划，等对方真的收到后再由对方决定。不要把同圈当成同地。可以改选 contacts 中更合适的人，或不发。对方未必有空，不能假定同处。没人可联络也能主动安排出门。
plans 仅个人可给，包含仍有效的本人完整意向，省略则保留原有。出门、途经、持续值守或在摊位接待客人时，若接下来仍会停留，在 plans 写明 place，沿用本人资料中地点原名。有时间依据时写 at 到达时间和 until 离开时间（正在停留可用本轮结束时间作起点），途经用 passing:true。不要把家、附近、原地当作具体地点。计划联络熟人时填 toPersonId，尚未行动的约见只放 plans。
时间核对：personal.history、direct、reports 中的旧见闻只发生过一次。sourceClock 是那条记忆的来源楼时间，receivedAt 是收到口信的时间，均不代表所述事件刚发生。没有时间的旧档也不能当作今天。until 仅是记录截止时间，不能给回忆里的事重新定日。历史、意向和草稿都不能证明当下。转述旧闻保留原日期或说此前、当时，不能改成今日或刚才。先核对旧计划是否过时，无从核实就只做查证，不把旧闻作为新消息发送。
drafts 列出本人未发的记录，未寄内容只有自己知道。决定发信、写好、封好、约定日后交信使都只写经历或计划。仅在已经交寄、送出、留话或说出口时才给 deliveries，并在本轮 events 记录实际动作。mail 和 drop 必须单独写一条 kind 为 dispatch 的本人实际交寄事件，描述只写此次交寄，不能混入旧信、决定或计划。新消息的 eventId 直接填该事件的 key，不重复抄写动作。转述旧消息仍用 reports.id 追溯来源，另用 dispatchKey 指向本轮投递事件。能确认当下已传达才用 route:"direct" 并省略 minutes。通过已有邮递或传令渠道发出用 "mail"，留在对方明确会收取的信箱、传达处或本人日常使用的工位用 "drop"。在已知共用的办公场所留便条，要写清放在谁的桌上。写好尚未放下只算草稿。不要凭空添加收件地点。两者必须用 minutes 给出从现在起合理的正整数路程或等候分钟数，收件人不会立刻知道。sent 包含在途口信，勿重发或猜测收件人是否读到。由具体熟人转托时收件人只能是那位中间人，在原话中交代托付，由他日后决定是否转告。没有渠道、仅计划或失败时不写 deliveries。不写他人反应。readMedium 仅在本人主动查阅时从 media 选一种。若专为打听某件事，必须另写 readTopic，用本人已知的具体人名或主题关键词，随手翻看则留空。此时尚未获得正文，不猜测读到了什么，也不猜测里面没有什么。关系只能根据本次共同事件建立。长期性格缺漏时只可据本人已存亲历补充 foundation.people 中的 {id,disposition,basisEventIds}，不要借当前情绪猜测。没有相应内容可以省略。不能使用其他人物的私密信息。`;

const jointInstructions=timeInstructions+`你来推演这段时间里新发生的场外共同互动。people 中所有人是本次候选参与者。请在 from 到 until 之间创作符合处境的具体进展，不需要正文提前写出结果。encounter 是可能的交集，sharedMessages 是实际传达过的原话，direct 是共同经历。不要猜测没有给出的物品位置、个人经历或动机。mood 只影响态度。sharedMessages 里的旧话只代表曾经说过，不能推断已经约好、在场或知道对方的私下进展。双向联络可沿旧话询问或回应，具体渠道须符合已有条件，不编造即时通讯或信件瞬间送达。仅当 confirmedVisit 为 true，程序才确认邀约已送达且有匹配的到期赴约安排，双方都能在场外行动。本次的时间条件由 chance 给出。能碰面时直接从碰面开始写，让双方在已知范围内办事，自行决定办到哪一步。偶遇的 chance 限定接触程度。twist 仅是可选的偶然变化，不能突破接触程度，不能让缺席者出现，不能引入未知消息。寻常小事可以结束，不必每次都推动主线。照面只用“两人”等称呼写一条互相看得见的动作，不交换姓名、不新建事务或关系，短谈只来得及一两句，交谈可顺势多聊，小插曲可有双方都看得见的日常意外。没有合适互动仍可错过。其他普通机会仅供参考。重大不可逆决定只写到准备。
如果错过或没有共同进展，返回 {"events":[],"quietReason":"简述错过或暂未推进的原因"}。不得以其中一人的独处、等待、私下行动来充当共同事件。
普通偶遇只给出双方都可能出现的时间和地点。不能假设两人事先认识、约好见面、知道对方的来意，或宣布办妥各自私事。圈内日常往来不填 publicCue，仅可用 circleCue。平日往来只限原有习惯允许的接触方式，不补造地点、行程或私人安排。一方仅做个人准备不算两人接触。若有约定地点，把 sharedMessages 中的具体事项作为交集。例如可以当面交接、碰头后约好改日再办，或没有碰面。交接只写到实际交付、收下或双方商量改期为止。收到的私人信件或包裹由收件人之后独自决定是否打开。不得补写保管方式、当场拆阅或讨论内容。发生互动时，只写所有参与者共同能看见或听到的事实，每项 participantIds 原样复制本次 jointParticipantIds。只在确有共同事务时写 activities，旧事务用 id，新事务用 key。事件的 activityId 可用已给的共同事务 id、本答新事务 key 或 null。旁人可见的细节才能从 description 原文摘为 publicCue。若有共同旧事，可以沿用其中具体的称呼、分工或尚未解决的小摩擦，别重演旧事。只有双方在本次明确建立了可观察的关系时才给 relations:[{fromPersonId,toPersonId,fromRole,toRole,basisEventIds:["本答事件key"]}]。角色称呼须出现在共同事件原文里。一面之缘、私人好恶不算，不能替主线决定亲密关系或重大身份变化。每项 description 尽量在100字内。
最终答复只返回一个标准 JSON 对象，按需填写相应数组，不写个人计划、投递、作息或读报。
{"events":[{"key":"e","activityId":null,"participantIds":[],"description":"共同经历","publicCue":""}],"activities":[],"relations":[]}`;

async function publications(input:Round,repo?:PublicMessageRepository) {
  if(!repo||!input.state.processedThroughSeq)return [];
  const {refs}=await repo.list(input.state.scopeId);
  return refs.filter(ref=>ref.throughSeq<=input.state.processedThroughSeq!)
    .sort((a,b)=>b.throughSeq-a.throughSeq).slice(0,8);
}

export interface LifeProgress {
  plan?:ReturnType<typeof planLife>;
  replies:Map<string,Record<string,any>>;
  extra?:Awaited<ReturnType<typeof collectLifeMaterials>>;
  publications?:Awaited<ReturnType<typeof publications>>;
}
// Project only existing, evidenced changes. Do not create a second set of fact
// IDs or give an actor the reader's account of what happened in the main scene.
function beforeActions(input:Round):Round{
  const {state,scene,people,story}=input;
  const open=new Set(state.activities.filter(a=>a.status!=='completed').map(a=>a.id));
  const activityUpdates=list(scene.calibration?.activityUpdates).flatMap(row=>{
    const item=returnedIdentity(row,open);
    return item&&open.has(item.id)?[item]:[];
  });
  if(!activityUpdates.length)return input;
  const projected=applyCalibration({state,people,turns:story.turns,authorFacts:state.events.filter(e=>!e.correction).slice(-24),
    calibration:{activityUpdates,facts:[],eventCorrections:[],knowledgeCorrections:[]},rejections:[]});
  return {...input,state:projected};
}

export async function runLifeTurn(input:Round,options:{
  model:ModelRequester;materials:QuestionMaterialReader;repo?:PublicMessageRepository;
  signal?:AbortSignal;progress:LifeProgress;onPlan?:(remaining:number)=>void;
}){
  const context=beforeActions(input);
  const {jobs,opportunityMinutes,ordinaryCarry,quietStreak,ordinary,socialAttempts}=options.progress.plan??=planLife(context),{state,scene,story}=input;
  const {progress,signal}=options;
  const requested=new Set(jobs.flatMap(j=>j.actors.length===1?[j.actors[0]!.id]:[]));
  const have=new Set(input.prepared.materialPersonIds??input.prepared.materials.flatMap(b=>b.materials.map(m=>m.personId)));
  const missing=input.people.filter(p=>requested.has(p.id)&&!have.has(p.id));
  const extra=progress.extra??=await collectLifeMaterials(missing,state,options.materials,story.throughSeq,{focusActivityIds:[],turns:story.turns});
  signal?.throwIfAborted();
  const ready={...context,prepared:{...input.prepared,materials:[...input.prepared.materials,...extra.materials]}};
  const refs=progress.publications??=requested.size?await publications(input,options.repo).catch(()=>[]):[];
  const traits:Record<string,any>[]=[];
  const currentSocial=socialState(input);
  const actions:Record<string,any>[]=[],events:Record<string,any>[]=[],knowledge:Record<string,any>[]=[],relations:Record<string,any>[]=[],routines:Record<string,any>[]=[];
  const pending={...state.life?.pending};
  const rotation=new Set(state.life?.rotation),nextSolo=new Set(state.life?.nextSolo),sharedRotation=new Set(state.life?.sharedRotation);
  const reviewEvent={...state.life?.reviewEvent};
  const impressions={...state.life?.impressions};
  const life:LifeState={socialAttempts,opportunityMinutes:{...opportunityMinutes},ordinaryCarry,quietStreak:{...quietStreak},pending,impressions,lastConsidered:{...state.life?.lastConsidered},intentions:{...state.life?.intentions},seenMedia:{...state.life?.seenMedia}};
  const {minutes,start,end}=lifeInterval(input);
  const stage=scene.stages.at(-1)!;
  const mail=mailFor(input,events,knowledge);
  const postingActions=new Set<string>();
  const names=uniqueStoryNames(input.people.map(p=>({id:p.id,names:[p.displayName,...p.aliases]})));
  const signals=new Map<string,CircleChange>();
  const bindings=new Set<string>();
  const acceptedEventIds=new Map<string,string>();
  const acceptedActivityIds=new Map<string,string>();
  const planOwners=new Map<Intention,{owner:string;ref:string}>();
  const jobKey=(job:Job)=>JSON.stringify(job.actors.map(p=>p.id));
  const views=jobs.map(job=>personalView(ready,job));
  // Take one already scheduled, low-contact slot. Leave the first ordinary
  // opportunity and the one after each private attempt for ordinary life.
  const candidates=jobs.flatMap((job,i)=>{
    if(!job.selfDirected||job.actors.length!==1)return [];
    const id=job.actors[0]!.id,view=views[i]!,last=state.life?.lastConsidered[id];
    if(id.startsWith('persona:')||job.actors[0]!.specialRole==='user'||last==null||
      state.life?.offstageAttempt?.[id]===last||!view.until||!view.elapsedMinutes||
      view.personal?.current.length||view.activities.length||view.plans.length||view.drafts?.length||
      view.opportunity?.toPersonId||view.direct.some(row=>'new' in row&&row.new)||view.reports.some(row=>row.new)||
      pending[id]?.length||state.life?.inTransit?.some(n=>n.fromPersonId===id||n.toPersonId===id)||
      state.activities.some(a=>a.status!=='completed'&&a.participantIds.includes(id)))return [];
    const recent=state.simulationRanges?.at(-1)?.id;
    if(recent&&view.direct.some(e=>state.events.some(n=>n.id===e.id&&n.simulationWindowId===recent)))return [];
    const line=state.life?.offstage?.find(row=>row.personId===id);
    if(line?.settled||line?.turns.at(-1)?.until===view.until)return [];
    const wait=story.throughSeq!-(state.life?.offstageAttempt?.[id]??last);
    return [{i,id,line,priority:wait+(line?2:0)}];
  });
  const privateSlot=candidates.sort((a,b)=>b.priority-a.priority)[0];
  const todo=jobs.map((job,i)=>({job,i})).filter(({job})=>!progress.replies.has(jobKey(job)));
  recordDiagnostic(input.diagnostic,'life-plan',()=>({throughSeq:story.throughSeq,peopleCount:input.people.length,
    submittedWork:todo.map(({job})=>({reason:job.reason,actorIds:job.actors.map(p=>p.id)}))}));
  recordDiagnostic(input.diagnostic,'life-opportunities',()=>({
    encounters:{...progress.plan!.stats,withMood:views.filter(v=>v.mood.length).length},rolls:progress.plan!.rolls,
    outreach:views.flatMap(v=>v.people.length===1?[{actorId:v.people[0].id,contacts:v.contacts.length,...v.opportunity}]:[]).slice(0,10),
  }));
  options.onPlan?.(todo.length);
  let next=0,failure:unknown;
  // Same immutable snapshot, bounded concurrency. Wait for all in-flight calls before unlocking.
  async function worker(){
    while(!failure&&next<todo.length){
      const {job,i}=todo[next++]!;
      try{
        signal?.throwIfAborted();
        const person=job.actors.length===1?job.actors[0]:undefined;
        const media=person?[...new Set(refs.filter(ref=>hasUnread(ref,life.seenMedia[person.id])).map(ref=>ref.medium))]:[];
        const {people,activities,direct,mood,circles,encounter,chance,twist,sharedMessages,from,until,elapsedMinutes,throughSeq,initial,plans}=views[i]!;
        const shown=plans.map(({activityId,...plan})=>activityId&&activities.some(a=>a.id===activityId)?{...plan,activityId}:plan);
        const offer=views[i]!.opportunity;
        const opportunity=offer?.toPersonId?{toPersonId:offer.toPersonId,reason:offer.reason,...('circle' in offer?{circle:offer.circle}:{})}:undefined;
        const requestInput=person?{...views[i],plans:shown,opportunity,media}:{people,activities,direct,mood,...(circles?{circles}:{}),encounter,chance,twist,sharedMessages,...(job.invitationId&&sharedMessages?.length?{confirmedVisit:true}:{}),
          from,until,elapsedMinutes,throughSeq,initial,jointParticipantIds:people.map(p=>p.id)};
        if(i===privateSlot?.i){
          const {rest}=views[i]!;
          const raw=await options.model.request({task:'development',instructions:offstageInstructions,signal,
            input:{people,from,until,elapsedMinutes,rest,previous:privateSlot.line?.turns.slice(-3).map(({until,text})=>({until,text}))??[]}});
          signal?.throwIfAborted();
          const outer=responseObject(raw),reply=asObject(outer.development)??outer;
          // A routine action envelope in this slot cannot reach the normal reducers.
          const row=asObject(reply.offstage),text=clean(row?.text);
          const accepted=row&&['turn','end'].includes(row.step)&&text&&text.length<=600&&
            (!row.personId||row.personId===person!.id)&&!row.assertsUser&&!row.irreversible&&
            !privateSlot.line?.turns.some(old=>old.text===text);
          progress.replies.set(jobKey(job),accepted?{offstage:{step:row.step,text}}:{quietReason:'没有新转折'});
          continue;
        }
        const raw=await options.model.request({task:'development',instructions:(person?actingInstructions:jointInstructions)+(circles?'\n'+cueInstructions:''),signal,input:requestInput});
        signal?.throwIfAborted();
        const outer=responseObject(raw),value=asObject(outer.development)??outer;
        if(!['events','activities','plans','deliveries','impressions'].some(k=>Array.isArray(value[k]))&&!clean(value.quietReason)&&!clean(value.readMedium))throw Error('人物推演结果无法读取，已保留同轮完成的其他结果。');
        progress.replies.set(jobKey(job),value);
      }catch(error){failure=error;}
    }
  }
  await Promise.all(Array.from({length:Math.min(3,todo.length)},worker));
  if(failure)throw failure;
  signal?.throwIfAborted();
  const mediaRows=new Map<string,PublicMessageRecord|undefined>();
  const readings=new Map<string,WorldEvent['publication']>();
  for(const [i,job] of jobs.entries()){
    const view=views[i]!,answer=progress.replies.get(jobKey(job))!;
    const before=events.length+actions.length;
    const ids=job.actors.map(p=>p.id),solo=ids.length===1?ids[0]:undefined;
    const claim={stageKey:stage.key,assertedPersonIds:ids,participantIds:ids,assertsUser:false};
    // An interest alone cannot put named bystanders into an otherwise ungrounded scene.
    const independent=solo&&job.selfDirected&&!view.personal?.current.length&&!view.activities.length&&
      !view.direct.some(row=>'new' in row&&row.new)&&!view.reports.some(row=>row.new);
    const outside=(text:string)=>{
      if(!independent&&!job.inferred)return false;
      if(job.inferred&&privateProse.test(text))return true;
      let body=normalizedMention(text);
      // A longer name belonging to the actor may contain a shorter name belonging to someone else.
      for(const [name,id] of names)if(id&&ids.includes(id))body=body.replaceAll(name,' ');
      for(const [name,id] of names)if(id&&!ids.includes(id)&&mentionsName(body,name))return true;
      return false;
    };
    if(i===privateSlot?.i&&solo){
      const step=answer.offstage;
      if(step&&outside(step.text))delete answer.offstage;
    }
    const valid=(r:Record<string,any>)=>Array.isArray(r.participantIds)&&same(r.participantIds,ids)&&!r.assertsUser&&
      [r.assertedPersonIds,r.interactionPersonIds].every(refs=>refs===undefined||Array.isArray(refs)&&refs.every((id:string)=>ids.includes(id)))&&!r.irreversible&&!!clean(r.description)&&!outside(r.description);
    const uses=(r:Record<string,any>)=>r.usesKnowledge===undefined||Array.isArray(r.usesKnowledge)&&r.usesKnowledge.every((use:any)=>use&&ids.includes(use.personId)&&
      (view.direct.some(e=>e.id===use.eventId)||use.as==='report'&&view.reports.some(e=>e.id===use.eventId)));
    const known=new Set(view.activities.map(row=>row.id));
    const keys=new Set<string>();
    const local=(key:string)=>'life-'+i+'-'+key;
    const rawActivities=list(answer.activities),rawEvents=list(answer.events),declared=new Set(state.activities.map(a=>a.id));
    const deliveries=list(answer.deliveries);
    const posted=new Set(deliveries.filter(d=>d.route==='mail'||d.route==='drop')
      .map(d=>clean(d.dispatchKey)||clean(d.eventId)).filter(Boolean));
    const unlinked=posted.size>0&&[...posted].some(ref=>!rawEvents.some(e=>clean(e.key)===ref));
    const glance=job.outcome==='照面';
    for(let r of glance?[]:rawActivities){
      if(!r.id&&known.has(clean(r.key)))r={...r,id:clean(r.key),key:undefined};
      const ref=clean(r.id);
      if(known.has(ref)&&r.participantIds===undefined)r={...r,participantIds:ids};
      if(ref&&!declared.has(ref)&&!r.key&&!/^bmx-|^[a-f0-9]{8}-[a-f0-9-]{27}$/i.test(ref)&&
         rawActivities.filter(a=>a.id===ref||a.key===ref).length===1&&list(answer.events).some(e=>e.activityId===ref&&valid(e)&&uses(e))){
        r={...r,key:ref,id:undefined};
      }
      if(!valid(r)||!uses(r)||r.id&&!known.has(r.id)||!r.id&&(!clean(r.key)||keys.has(r.key)))continue;
      if(!r.id)keys.add(r.key);
      actions.push({...claim,...(r.id?{id:r.id}:{key:local(r.key)}),description:r.description,status:r.status});
    }
    for(const row of rawEvents){
      if(!valid(row)||!uses(row)||row.occurred===false||row.status==='planned')continue;
      const ref=clean(row.activityId);
      if(ref&&!known.has(ref)&&!keys.has(ref))continue;
      const key=local(clean(row.key)||'event-'+events.length);
      if(bindings.has(key))continue;
      bindings.add(key);
      // A rejected posting must not leave a successful dispatch in personal history.
      // Preserve independent notes and unsent drafts.
      if(solo&&(row.kind==='dispatch'||(posted.has(clean(row.key))||unlinked)&&(dispatchEvidence(row.description,undefined)||deskNote(row.description))))postingActions.add(key);
      // A joint request only authors the shared interaction. A rejected event grants no knowledge.
      if(!solo)for(const personId of ids)knowledge.push({...claim,eventId:key,personId,reason:'本人参与此次交流。'});
      const cue=!solo&&!job.routine&&!row.circleCue&&readPublicCue(row);
      if(!glance&&row.circleCue){
        const groups=actorGroups(input.people,currentSocial,ids);
        const index=view.circles?.findIndex(c=>c.circle===row.circleCue.circle)??-1;
        const signal=eventSignal({...row,circleCue:{...row.circleCue,circle:index+1}},groups,ids,scene.currentClock,story.throughSeq!);
        if(signal&&(!job.inferred||signal.groupId===job.groupId)){
          if(job.inferred)signal.signal.personIds=ids;
          signals.set(key,signal);
        }
      }
      events.push({...claim,key,activityId:!ref?null:known.has(ref)?ref:local(ref),description:row.description,
        ...(cue?{publicCue:cue}:{visibility:'private'}),usesKnowledge:row.usesKnowledge});
      if(glance)break;
    }
    for(const k of solo?list(answer.knowledge):[]){
      const key=local(k.eventId);
      if(!bindings.has(key)||!ids.includes(k.personId)||!clean(k.reason)||k.fromPersonId||k.viaEventId)continue;
      knowledge.push({...claim,eventId:key,personId:k.personId,reason:clean(k.reason)});
    }
    // A one-sided reply to a joint request cannot consume either person's turn.
    if(!solo&&!clean(answer.quietReason)&&events.length+actions.length===before){
      for(const id of ids)nextSolo.add(id);
      continue;
    }
    for(const person of job.actors){
      delete life.opportunityMinutes![person.id];
      if(solo&&ordinary.has(solo)&&clean(answer.quietReason)&&events.length+actions.length===before&&
        !clean(answer.readMedium)&&!list(answer.deliveries).length&&!list(answer.plans).length){
        life.quietStreak![solo]=Math.min(2,(quietStreak[solo]??0)+1);
      }else delete life.quietStreak![person.id];
      life.lastConsidered[person.id]=story.throughSeq!;
      rotation.delete(person.id);rotation.add(person.id);
      delete reviewEvent[person.id];
      if(solo)nextSolo.delete(person.id);else nextSolo.add(person.id);
    }
    if(i===privateSlot?.i)continue;
    if(job.shared){sharedRotation.delete(job.shared.id);sharedRotation.add(job.shared.id);}
    if(!solo){
      if(glance)continue;
      for(const row of list(answer.relations)){
        const basis=strings(row.basisEventIds).map(local);
        if(!basis.length||!basis.every(key=>bindings.has(key))||row.fromPersonId===row.toPersonId||!ids.includes(row.fromPersonId)||!ids.includes(row.toPersonId))continue;
        if(job.inferred){
          // A new enduring link needs an explicit shared act. A person's
          // opinion of a stranger belongs only to their own perspective.
          const roles=[clean(row.fromRole),clean(row.toRole)];
          if(!job.groupId||roles.some(role=>!role||/恋人|情侣|夫妻|丈夫|妻子|伴侣|未婚|情人|配偶|婚约|挚友|仇敌/u.test(role)))continue;
          const pair=[row.fromPersonId,row.toPersonId];
          if(!events.some(e=>basis.includes(e.key)&&!/拒绝|不愿|没有|并未|尚未|未能|打算|考虑|也许|如果|提议/u.test(e.description)&&
            roles.every(role=>e.description.includes(role))&&
            (ids.length===2||pair.every(id=>[...names].some(([name,owner])=>owner===id&&mentionsName(normalizedMention(e.description),name))))))continue;
          if([...state.foundation?.relations??[],...relations].some(r=>!r.endedWindowId&&same([r.fromPersonId,r.toPersonId],pair)&&
            same([r.fromRole,r.toRole],roles)))continue;
        }
        relations.push({...claim,key:local('relation-'+relations.length),fromPersonId:row.fromPersonId,toPersonId:row.toPersonId,fromRole:clean(row.fromRole),toRole:clean(row.toRole),directed:row.directed===true,basisEventIds:basis});
      }
      continue;
    }
    const unread=pending[solo]?.slice(personalLimit);
    if(unread?.length)pending[solo]=unread;
    else delete pending[solo];
    const trait=list(answer.foundation?.people).find(p=>p.id===solo&&clean(p.disposition));
    const evidence=strings(trait?.basisEventIds);
    if(trait&&evidence.length&&evidence.every(id=>view.direct.some(e=>e.id===id)))
      traits.push({...claim,id:solo,disposition:clean(trait.disposition),basisEventIds:evidence});
    const contacts=new Set(view.contacts.map(p=>p.personId));
    const prior='impressions' in view?view.impressions:[];
    const outlook=new Map(prior.map(item=>[item.personId,item]));
    for(const item of list(answer.impressions)){
      const {personId,basisEventId}=item;
      if(!contacts.has(personId)||!clean(item.effect))continue;
      const heard=view.reports.some(r=>r.id===basisEventId&&r.fromPersonId===personId&&!r.retained);
      const witnessed=view.direct.some(e=>e.id===basisEventId&&state.events.some(row=>row.id===e.id&&!row.sighting&&row.participantIds.includes(personId)));
      if(!heard&&!witnessed)continue;
      outlook.delete(personId);
      const approach=['主动','照常','避开'].includes(item.approach)?item.approach:undefined;
      outlook.set(personId,{personId,basisEventId,...(approach?{approach}:{}),effect:shortText(clean(item.effect),100)});
    }
    if(outlook.size)impressions[solo]=[...outlook.values()].slice(-12);
    else delete impressions[solo];
    if(life.intentions[solo])life.intentions[solo]=view.plans;
    if(Array.isArray(answer.plans)){
      const plans=list(answer.plans).filter(p=>clean(p.text)&&(!outside(p.text)||contacts.has(p.toPersonId))).map(p=>{
        const plan:Intention={text:clean(p.text)};
        const activity=clean(p.activityId);
        if(known.has(activity)||keys.has(activity)){
          const ref=known.has(activity)?activity:local(activity);
          planOwners.set(plan,{owner:solo,ref});
        }
        if(clean(p.at))plan.at=scheduleClock(p.at)??clean(p.at);
        if(clean(p.place))plan.place=clean(p.place);
        const until=scheduleClock(p.until);
        if(until&&plan.at&&plan.place&&(minutes(until)??-Infinity)>(minutes(plan.at)??Infinity))plan.until=until;
        if(plan.place&&p.passing===true)plan.passing=true;
        if(contacts.has(p.toPersonId))plan.toPersonId=p.toPersonId;
        const invitationId=clean(p.invitationId);
        const invitation=matchingInvitation(view.reports,{...plan,invitationId});
        if(invitation)plan.invitationId=invitation.id;
        else if(invitationId||p.toPersonId&&!plan.toPersonId){
          // An invalid contact or invitation cannot be downgraded to an accidental meeting.
          delete plan.toPersonId;
          delete plan.place;delete plan.until;delete plan.passing;
        }
        return plan;
      });
      if(!answer.plans.length||plans.length)life.intentions[solo]=plans;
    }
    // The owner has now had an opportunity to act. A missed deadline is never retried on every click.
    if(life.intentions[solo])life.intentions[solo]=life.intentions[solo]!.map(plan=>
      plan.review||(minutes(scheduleClock(plan.until))??minutes(scheduleClock(plan.at))??Infinity)<=(end??-Infinity)?{...plan,review:'considered'}:plan);
    if(validActiveHours(answer.activeHours))routines.push({personId:solo,activeHours:answer.activeHours,tentative:true});
    for(const d of deliveries){
      const receiver=d.toPersonId,said=clean(d.claim),ref=clean(d.eventId);
      mail.stats.offered++;
      const task=view.contacts.find(c=>c.personId===receiver)?.taskOnly;
      if(!ref||!contacts.has(receiver)||!said||d.delivered===false||d.dispatched===false||
        d.status!==undefined&&!['sent','dispatched','delivered'].includes(d.status)){mail.stats.invalid++;continue;}
      const direct=view.direct.some(e=>e.id===ref),report=view.reports.some(e=>e.id===ref&&!e.retained);
      const matching=rawEvents.filter(e=>clean(e.key)===ref);
      if(matching.length&&(direct||report||matching.length!==1)){mail.stats.invalid++;continue;}
      const fresh=matching.length===1&&bindings.has(local(ref));
      if(task&&!(fresh&&matching[0].activityId===task||direct&&state.events.some(e=>e.id===ref&&e.activityId===task))){
        mail.stats.invalid++;continue;
      }
      if(!direct&&!report&&!fresh){mail.stats.invalid++;continue;}
      const prior=view.direct.find(e=>e.id===ref);
      const dispatchKey=clean(d.dispatchKey);
      const sentRows=dispatchKey?rawEvents.filter(e=>clean(e.key)===dispatchKey&&bindings.has(local(dispatchKey))):[];
      const dispatch=fresh?matching[0]:sentRows.length===1?sentRows[0]:undefined;
      const delayed=d.route==='mail'||d.route==='drop';
      const current=view.personal?.current.flatMap(r=>r.lines)??[];
      const description=clean(dispatch?.description);
      const note=deskNote(description);
      const validAction=delayed
        ? (!fresh||!dispatchKey||dispatchKey===ref)&&(note===undefined
          ? dispatchEvidence(description,d.dispatchQuote)
          : note&&d.route==='drop'&&deskRecipient(description,names)===receiver&&
            actorGroups(input.people,currentSocial,[solo,receiver]).some(sharedOffice)&&
            (d.dispatchQuote===undefined||!!clean(d.dispatchQuote)&&description.includes(d.dispatchQuote)))
        : note===undefined&&dispatch?.kind!=='dispatch'&&!unsent(description);
      if(!validAction||prior&&unsent(prior.description)||unsupportedDate(said,current)){
        mail.stats.invalid++;continue;
      }
      mail.send({fromPersonId:solo,toPersonId:receiver,eventId:fresh?local(ref):ref,claim:said,as:report?'report':'direct'},
        d.route,d.minutes,fresh,!fresh&&delayed?local(dispatchKey):undefined);
    }
    const seen=life.seenMedia[solo]??[];
    const issues=refs.filter(ref=>ref.medium===answer.readMedium&&hasUnread(ref,seen));
    if(issues.length&&options.repo){
      const missing=issues.filter(ref=>!mediaRows.has(ref.recordId));
      if(missing.length){
        const records=await options.repo.read(state.scopeId,missing);
        for(const ref of missing)mediaRows.set(ref.recordId,records.find(row=>row.recordId===ref.recordId));
      }
      const focus=[job.actors[0]!.foundationFields?.interests,...view.activities.map(a=>a.description),
        ...view.plans.map(p=>p.text),...view.reports.filter(r=>r.new).map(r=>r.claim)].filter(Boolean).join(' ');
      const selected=chooseReading(issues,mediaRows,seen,state.scopeId,solo,clean(answer.readTopic),focus);
      if(selected){
        const {entry,index,ref}=selected,key='reading-'+i,basisEventId=entry.rumor?.basisEventId;
        readings.set(key,{recordId:ref.recordId,entryIndex:index,...(basisEventId?{basisEventId}:{})});
        events.push({...claim,key,visibility:'private',activityId:null,description:job.actors[0]!.displayName+' 从'+ref.medium+
          '读到来自'+entry.source+'的说法（未证实）：'+shortText(publicMessageText(entry),360)});
      }
    }
  }
  signal?.throwIfAborted();
  const keep=(key:unknown)=>!postingActions.has(clean(key))||mail.queuedActions.has(clean(key));
  const keptEvents=events.filter(e=>keep(e.key));
  // Do not close a task solely on a rejected handoff. Other progress survives.
  const rejectedTasks=new Set(events.filter(e=>!keep(e.key)&&e.activityId).map(e=>e.activityId));
  for(const e of keptEvents)rejectedTasks.delete(e.activityId);
  const result=applyDevelopment(input,{stages:scene.stages,
    activities:actions.filter(a=>!rejectedTasks.has(a.id??a.key)||
      a.status!=='completed'&&!dispatchEvidence(clean(a.description),undefined)),events:keptEvents,
    knowledge:knowledge.filter(k=>keep(k.eventId)),routines,arrangements:scene.arrangements,
    foundation:{relations,people:traits},calibration:scene.calibration,quietReason:'已核对本段人物处境，无额外进展。',
    ...(scene.currentClock?{windowEnd:{text:scene.currentClock,sourceSeqs:[story.throughSeq],elapsed:end!==null&&start!==null&&end>start}}:{})
  },{memory:state,sources:new Map(),referenceStages:scene.stages,readings,acceptedEventIds,acceptedActivityIds});
  for(const [id,plans] of Object.entries(life.intentions)){
    life.intentions[id]=plans.map(plan=>{
      const item=planOwners.get(plan);
      if(!item||item.owner!==id)return plan;
      const ref=acceptedActivityIds.get(item.ref)??item.ref;
      return result.state.activities.some(a=>a.id===ref&&same(a.participantIds,[id]))?{...plan,activityId:ref}:plan;
    });
  }
  const transit=mail.finish(result.state,acceptedEventIds);
  if(transit.length)life.inTransit=transit;
  // Only the committed simulation window can advance a rendezvous or notify its witnesses.
  const accepted=result.state.events.filter(e=>!e.correction&&e.simulationWindowId===result.window.id);
  const changes:CircleChange[]=[];
  for(const [key,change] of signals){
    const eventId=acceptedEventIds.get(key);
    if(!eventId||!change.signal||!accepted.some(e=>e.id===eventId&&e.visibility==='private'))continue;
    changes.push({...change,signal:{...change.signal,eventId}});
  }
  if(changes.length)result.state.foundation=applyCircleChanges(result.state.foundation,changes);
  const handoffs=new Map(result.state.knowledge.filter(k=>k.viaEventId&&!k.correction).map(k=>[k.viaEventId,k.personId]));
  function notify(personId:string,eventId:string){
    pending[personId]=[...(pending[personId]??[]),eventId];
  }
  for(const event of accepted){
    const recipient=handoffs.get(event.id);
    if(recipient)notify(recipient,event.id);
    if(event.publication){
      const reader=event.participantIds[0]!;
      const {recordId,entryIndex}=event.publication;
      life.seenMedia[reader]=[...(life.seenMedia[reader]??[]),articleKey(recordId,entryIndex)].slice(-32);
    }
  }
  for(const job of jobs){
    if(job.actors.length<2)continue;
    const ids=job.actors.map(p=>p.id);
    const joint=accepted.filter(e=>same(e.participantIds,ids)&&!handoffs.has(e.id)&&ids.every(personId=>
      result.state.knowledge.some(k=>k.personId===personId&&k.eventId===e.id&&!k.viaEventId&&!k.correction)));
    const anonymous=job.inferred&&!job.groupId&&!joint.some(e=>
      !/没有|未曾|并未|未能|拒绝|不愿|打算|准备/u.test(e.description)&&/互报姓名|交换了?姓名|互相介绍了?自己|互留了?联系方式|交换了?联系方式/u.test(e.description));
    if(job.outcome==='照面'||anonymous){
      for(const event of joint)event.sighting=true;
      continue;
    }
    for(const id of ids){
      if(joint.length&&job.inferred)reviewEvent[id]=joint.at(-1)!.id;
      const plan=job.plans?.get(id);
      if(plan)life.intentions[id]=(life.intentions[id]??[]).flatMap(p=>p!==plan?[p]:joint.length?[]:[{...p,review:'pending' as const}]);
      if(result.state.activities.some(a=>a.status!=='completed'&&same(a.participantIds,[id]))||life.intentions[id]?.length)
        for(const e of joint)notify(id,e.id);
    }
  }
  const active=new Set(input.people.map(p=>p.id));
  // Keep archived cursors intact without adding the person to any job.
  for(const id of input.temporaryIds??[])active.add(id);
  for(const row of state.foundation?.people??[])if(row.qqjPersonId&&input.temporaryIds?.includes(row.qqjPersonId))active.add(row.id);
  life.rotation=[...rotation].filter(id=>active.has(id));
  life.reviewEvent=Object.fromEntries(Object.entries(reviewEvent).filter(([id])=>active.has(id)&&nextSolo.has(id)));
  life.nextSolo=[...nextSolo].filter(id=>active.has(id));
  const open=new Set(result.state.activities.filter(a=>a.status!=='completed').map(a=>a.id));
  life.sharedRotation=[...sharedRotation].filter(id=>open.has(id));
  recordDiagnostic(input.diagnostic,'life-outcomes',()=>({
    transfers:mail.stats,rolls:mail.rolls,
    encounters:{scheduled:jobs.filter(j=>j.actors.length>1).length,
      circleSignals:changes.length,baselineGroups:result.state.foundation?.groups.filter(g=>!g.endedWindowId&&g.climate?.tone).length??0,
      insufficientGroups:result.state.foundation?.groups.filter(g=>!g.endedWindowId&&g.climate?.assessment==='insufficient').length??0,
      unansweredGroups:result.state.foundation?.groups.filter(g=>!g.endedWindowId&&g.climate?.assessment==='unanswered').length??0,
      sceneSignals:scene.circleChanges?.filter(c=>c.signal).length??0,
      sharedEvents:accepted.filter(e=>e.participantIds.length>1&&!handoffs.has(e.id)&&!e.sources.some(s=>s.kind==='chat')).length},
  }));
  if(state.life?.offstage)life.offstage=state.life.offstage;
  if(state.life?.offstageAttempt)life.offstageAttempt=state.life.offstageAttempt;
  if(privateSlot){
    const {i,id,line}=privateSlot;
    life.offstageAttempt={...life.offstageAttempt,[id]:story.throughSeq!};
    const step=progress.replies.get(jobKey(jobs[i]!))!.offstage;
    if(step){
      const turn={windowId:result.window.id,text:step.text,until:views[i]!.until!};
      life.offstage=[...(life.offstage??[]).filter(l=>l.personId!==id),
        {personId:id,turns:[...line?.turns??[],turn],settled:step.step==='end'}];
    }
  }
  result.state.life=life;
  if(input.matterEvidence?.length){
    const read=new Map<string,string[]>();
    jobs.forEach((job,i)=>{
      const own=views[i]!.personal;
      if(job.actors.length===1&&own&&i!==privateSlot?.i)
        read.set(job.actors[0]!.id,[...own.current,...own.history].flatMap(row=>row.lines));
    });
    bindMatterSteps(ready,result.state,read);
  }
  return result;
}
