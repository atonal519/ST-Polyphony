import type {NpcWorldState} from '../domain/world-state';
import type {Letter} from './life-context';
import {recordBody} from '../domain/world';

// A written draft is a private event. A transport instruction cannot turn it into a dispatch.
export function unsent(text:string){
  return /待(?:寄|发|送)|尚未(?:发|投|寄|交|送)|(?:没(?:有)?|未能|暂不|并未|取消|放弃|拒绝|忘了|不曾|没有来得及).{0,5}(?:发出|投递|送出|寄|托付|交给|发送)|(?:打算|准备|拟于|计划|等到|决定明|留待|明早|明日|明天|稍后|稍晚|改日|择日|下次|晚些).{0,26}(?:交.{0,5}(?:信使|送|寄)|投邮|寄出|寄给|送出|发出|发送|投递|捎话|转交)|草稿|未寄|未发出|未送出|发送失败|退信/u.test(text)||
    /(?:写下|写了|写好|写完|写成|拟好|拟了|起草|封好|封存).{0,12}(?:回信|信件|密信|书信|便笺|信封|短笺|回函|纸条|一封信|火漆)/u.test(text)&&
    !dispatchAction.test(text)&&!/当面|念给|告诉|通知|回话|转告/u.test(text);
}
const dispatchAction=/投邮|寄了|寄出|发出|送出|发给|发去|寄给|寄往|递交|发走|送交|交寄|派人.{0,8}(?:送|带)|托.{0,10}(?:捎|带|转|送)|交(?:给|由|予).{0,10}(?:信使|邮|驿|传令)|放进.{0,8}信箱|投(?:进|入)|留(?:言|话)|捎去|交到.{0,8}手中|投递|送往|投送/u;
export function dispatchEvidence(description:string,quote:unknown){
  if(unsent(description))return false;
  if(quote===undefined)return dispatchAction.test(description);
  return typeof quote==='string'&&description.includes(quote)&&dispatchAction.test(quote);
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
