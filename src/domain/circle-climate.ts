import {combineEmotions,advanceEmotion,EMOTION_RULES,type EmotionValues} from './emotion';
import type {SocialGroup} from './world-foundation';
import type {WorldEvent} from './world';

// Fixed meanings keep the author's evidence and wording out of every actor's context.
const tones={
  融洽:{affinity:38,relaxation:24},轻松:{relaxation:36,satisfaction:18},
  振奋:{excitement:38,anticipation:26},期待:{anticipation:35,affinity:12},
  默契:{affinity:32,satisfaction:20},平稳:{relaxation:18},
  谨慎:{worry:24,anticipation:13},紧绷:{worry:38,fear:17},
  不和:{dissatisfaction:36,aversion:18},疏远:{aversion:27,disappointment:17},
  低落:{sadness:36,disappointment:22},
} satisfies Record<string,EmotionValues>;
export type Tone=keyof typeof tones;
export const toneNames=Object.keys(tones).join('、');
export function isTone(value:unknown):value is Tone{return typeof value==='string'&&Object.hasOwn(tones,value);}
export type Routine={personIds:string[];kind:'同岗'|'同住'|'交接'|'议事'|'通话';basis:string};
export interface Climate {tone?:Tone;basis?:string;routines:Routine[];assessment?:'insufficient'|'unanswered'}
export interface CircleSignal {tone:Tone;clock:string;personIds:string[];throughSeq:number;eventId?:string}

// Only a currently effective source and a shared audience can affect a joint decision.
export function groupFeeling(group:SocialGroup,events:WorldEvent[],clock:string|undefined,ids:string[]=[],revoked?:Set<string>){
 const base=group.climate?.tone;
 const baseline=isTone(base)&&group.climate?.basis&&group.description.includes(group.climate.basis)?base:undefined;
 const signals=(group.signals??[]).flatMap(s=>{
   if(!isTone(s.tone)||!ids.every(id=>s.personIds.includes(id))||
      s.eventId&&(revoked?.has(s.eventId)||!events.some(e=>e.id===s.eventId&&!e.correction)))return [];
   // A passing improvement in rapport is a transient feeling, never a new lasting bond.
   const {affinity,...other}:EmotionValues=tones[s.tone];
   const values=affinity?{...other,satisfaction:Math.max(affinity,other.satisfaction??0)}:other;
   const current=advanceEmotion({values,clock:s.clock,severity:'ordinary'},clock)?.values;
   if(!current||Math.max(...Object.values(current))<EMOTION_RULES.quietThreshold)return [];
   return [{tone:s.tone,values:current,limited:group.members.some(m=>!m.toWindowId&&!s.personIds.includes(m.personId))}];
 });
 const recent=signals.at(-1);
 return {baseline,recent,values:combineEmotions([baseline&&tones[baseline],...signals.map(s=>s.values)])};
}
