import type {NpcWorldState} from '../domain/world-state';
import type {Letter} from './life-context';
import {recordBody} from '../domain/world';

// A desk drop must name the addressee's desk and describe a completed
// placement. A note left there is never an immediate conversation.
export function deskNote(text:string){
  const body=text.replace(/“[^”]*”|「[^」]*」|"[^"]*"/gu,'');
  if(!/便条|便笺|纸条|字条/u.test(body)||!/(?:工位|桌上|桌面|桌角|案头|桌边)/u.test(body))return;
  if(/打算|决定|准备|计划|想要|考虑|如果|是否|未曾|没有|还没|未能|尚未|没能|不曾|未放|未留|不放|没放|收回|拿回|取回|撤回|收起|据说|听说|看到.{0,8}(?:留|放|压)|看见.{0,8}(?:留|放|压)|发现|仍在|仍压|(?:昨天|先前|上次|此前|曾经)[^，。；]{0,24}(?:留了|留下|放在|压在)|草稿|待发/u.test(body))return false;
  return /(?:在.{1,16}(?:工位|桌上|桌面|桌角|案头|桌边).{0,4}留(?:下|了)?.{0,4}(?:便条|便笺|纸条|字条)|(?:便条|便笺|纸条|字条).{0,28}(?:压|放|搁|留|贴)(?:在|到|于|进|了).{0,12}(?:工位|桌上|桌面|桌角|案头|桌边))/u.test(body);
}

export function deskRecipient(text:string,names:Map<string,string|null>){
  const body=text.normalize('NFKC').toLowerCase().replace(/“[^”]*”|「[^」]*」|"[^"]*"/gu,'');
  const owners=new Set<string|null>();
  for(const match of body.matchAll(/(?:工位|桌上|桌面|桌角|案头|桌边)/gu)){
    const before=body.slice(0,match.index).replace(/的?(?:常用|惯用)?(?:办公|书)?$/u,'').trimEnd();
    const owner=[...names].filter(([name])=>before.endsWith(name)).sort(([a],[b])=>b.length-a.length)[0];
    if(owner)owners.add(owner[1]);
    else if(!before.endsWith('其'))return;
  }
  return owners.size===1?[...owners][0]:undefined;
}

// A written draft is a private event. A transport instruction cannot turn it into a dispatch.
export function unsent(text:string){
  if(/(?:决定|打算|准备|计划|考虑|想要|拟于|尚未|并未|没有|未曾).{0,8}(?:回信|复信|寄信|发信|交信使|投邮|转交|寄出|发出|投递)/u.test(text)&&!handoffs(text).length)return true;
  return /待(?:寄|发|送)|尚未(?:发|投|寄|交|送)|(?:没(?:有)?|未能|暂不|并未|取消|放弃|拒绝|忘了|不曾|没有来得及).{0,5}(?:发出|投递|送出|寄|托付|交给|发送)|(?:打算|准备|拟于|计划|等到|决定明|留待|明早|明日|明天|稍后|稍晚|改日|择日|下次|晚些).{0,26}(?:交.{0,5}(?:信使|送|寄)|投邮|寄出|寄给|送出|发出|发送|投递|捎话|转交)|草稿|未寄|未发出|未送出|发送失败|退信/u.test(text)||
    /(?:写下|写了|写好|写完|写成|拟好|拟了|起草|封好|封存).{0,12}(?:回信|信件|密信|书信|便笺|信封|短笺|回函|便条|纸条|一封信|火漆)/u.test(text)&&
    !handoffs(text).length&&!deskNote(text)&&!/当面|念给|告诉|通知|回话|转告/u.test(text);
}
const dispatchAction=/投邮|寄了|寄出|发出|送出|发给|发去|寄给|寄往|递交|发走|送交|交寄|派人.{0,8}(?:送|带)|托.{0,10}(?:捎|带|转|送)|交(?:给|由|予).{0,10}(?:信使|邮|驿|传令)|交(?:信使|传令兵|驿卒)(?:出发|带回|带走|送|转|递)|交代驿站转递|交(?:仆从|随从|侍从)(?:放到|送至|送往)|放进.{0,8}信箱|投(?:进|入)|留(?:言|话)|捎去|交到.{0,8}手中|投递|送往|投送/u;
// An incoming letter can describe somebody else's dispatch. Only the current
// handoff counts, and a legacy quote must still match that action literally.
function handoffs(text:string){
  return text.replace(/“[^”]*”|「[^」]*」|"[^"]*"/gu,'').split(/[，,。！？；;：:\n]/u)
    .map(s=>s.trim()).filter(s=>dispatchAction.test(s)&&
      !/收到|收悉|得知|听闻|听说|据说|读到|提及|此前|上次|昨天|昨日|曾经|发出的|寄出的|送来的|尚未|还没|未发|并非|不再|不打算|不想|别再|没寄|未寄|拒绝|取消|不要|未交|不愿|尚无|等到|等候|等待|想要|拟于|并未|没有|没能|未曾|未能|未敢|不曾|正要|决定|打算|准备|计划|考虑|明日|明天|稍后|拟将|请求对方|能否|如果|假如|是否/u.test(s));
}
export function dispatchEvidence(description:string,quote:unknown){
  if(unsent(description))return false;
  const actions=handoffs(description);
  if(quote===undefined)return actions.length>0;
  if(typeof quote!=='string'||unsent(quote))return false;
  const quoted=handoffs(quote);
  if(description.includes(quote))return quoted.some(q=>actions.some(a=>a.includes(q)));
  // Some models trim the sentence before or after the actual handoff.
  // Never infer a missing reference, destination or action from similar prose.
  const [action]=actions,[excerpt]=quoted;
  if(actions.length!==1||quoted.length!==1||!action||!excerpt)return false;
  return action.length>=4&&excerpt.startsWith(action)||excerpt.length>=4&&action.endsWith(excerpt);
}
export function isDraftLetter(state:NpcWorldState,letter:Letter){
  const event=state.events.find(e=>e.id===(letter.dispatchEventId??letter.eventId));
  if(letter.dispatchEventId&&(!event||event.correction||!event.participantIds.includes(letter.fromPersonId)))return true;
  return (letter.as==='direct'||!!letter.dispatchEventId)&&!!event&&event.participantIds.includes(letter.fromPersonId)&&unsent(recordBody(event));
}

// An assertion about "today" needs a dated first-hand source. Questions and future plans aren't claims.
export function unsupportedDate(claim:string,current:string[]){
  return claim.split(/(?<=[。！？!?；;])/u).some(sentence=>{
    const asserted=sentence.match(/(?:今[天日晨早晚夜]|刚刚|方才|刚才|今儿)(?:[上下午前后凌晨傍晚早间时分许点零一二三四五六七八九十两\d:：]*)([^，。？！；,“”\n]{2,})/u);
    if(!asserted||/[?？]$/u.test(sentence)||/^(?:会|将|打算|准备|计划|想|要|请|能否|是否|有空|何时|几点)/u.test(asserted[1]!))return false;
    const fact=asserted[1]!.replace(/^(?:已经|已|刚刚|刚)/u,'');
    return fact.length>=2&&!current.some(line=>line.includes(fact));
  });
}
