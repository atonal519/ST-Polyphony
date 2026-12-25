import {unboundUser} from '../domain/source-people';
import type { SourcePerson } from '../domain/source-people';
import type { NpcWorldState } from '../domain/world-state';
import type {StoryTurn} from '../application/contracts';
import {savedStoryClock} from './trajectory';
import { storyClockFrame,normalizeStoryTime } from '../host/story-clock';

export interface LifeRoutine { personId: string; activeHours: Array<[number, number]>; basis?: string; tentative?: boolean }
export interface LifeArrangement { personId: string; kind: 'active' | 'rest'; from: string; to: string; sourceSeqs?:number[] }
export const validActiveHours = (value: unknown): value is Array<[number, number]> => Array.isArray(value) && value.length > 0 && value.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(Number.isInteger) && pair[0] >= 0 && pair[0] < 24 && pair[1] >= 0 && pair[1] <= 24 && pair[0] !== pair[1]);
type Span=[number,number];

// Clip to the allowed intervals first, then merge shifts to count each minute once.
export function awakePeriods(free:Span[],hours:Span[]|undefined,active:{from:number;to:number}[]):Span[]{
  if(!validActiveHours(hours))return free;
  const result:Span[]=[];
  for(const [start,end] of free){
    const shifts=active.map(({from,to}):Span=>[from,to]);
    for(let day=Math.floor(start/1440)*1440-1440;day<end;day+=1440){
      for(const [h,k] of hours)shifts.push([day+h*60,day+k*60+(k<h?1440:0)]);
    }
    for(const [a,b] of shifts.sort((x,y)=>x[0]-y[0])){
      const from=Math.max(a,start),to=Math.min(b,end);
      if(to<=from)continue;
      const last=result.at(-1);
      if(last&&from<=last[1])last[1]=Math.max(last[1],to);
      else result.push([from,to]);
    }
  }
  return result;
}
type RoutineWindow={hours:Span[]|undefined;active:{from:number;to:number}[]};
const dayMinutes=1440;

// The scheduler needs the time earned and the earliest / latest shared window.
// Between temporary changes the pattern repeats daily, even across a time skip.
export function awakeSummary(free:Span[],people:RoutineWindow[]){
  let duration=0,first:Span|undefined,last:Span|undefined;
  function add(from:number,to:number){
    if(last&&last[1]===from)last[1]=to;
    else last=[from,to];
    first??=last;
  }
  function measure(start:number,end:number){
    // Keep both ends plus one full day to measure the skipped repetitions.
    const skipped=Math.max(0,Math.floor((end-start)/dayMinutes)-3);
    const shift=skipped*dayMinutes;
    const sampleEnd=end-shift;
    let spans:Span[]=[[start,sampleEnd]];
    for(const {hours,active} of people)spans=awakePeriods(spans,hours,active);
    const midnight=Math.ceil(start/dayMinutes)*dayMinutes;
    for(const [a,b] of spans){
      duration+=b-a;
      if(skipped)duration+=skipped*Math.max(0,Math.min(b,midnight+dayMinutes)-Math.max(a,midnight));
    }
    if(!spans.length)return;
    if(spans.length===1){add(spans[0][0],spans[0][1]+shift);return;}
    add(...spans[0]);
    const [a,b]=spans.at(-1)!;
    add(a+shift,b+shift);
  }
  for(const [start,end] of free){
    if(end-start<4*dayMinutes){measure(start,end);continue;}
    const changes=people.flatMap(p=>p.active.flatMap(a=>[a.from,a.to])).filter(t=>start<t&&t<end);
    let cursor=start;
    for(const next of [...new Set(changes)].sort((a,b)=>a-b)){
      measure(cursor,next);
      cursor=next;
    }
    measure(cursor,end);
  }
  return {duration,first,last};
}

export function withoutRests(start:number,end:number,rests:Span[]){
  let cursor=start;
  const free:Span[]=[];
  for(const [a,b] of rests.sort((x,y)=>x[0]-y[0])){
    if(a>=end)break;
    if(cursor<a)free.push([cursor,a]);
    cursor=Math.max(cursor,b);
  }
  if(cursor<end)free.push([cursor,end]);
  return free;
}
const overlaps = (a: number, b: number, c: number, d: number) => Math.max(a, c) < Math.min(b, d);
export function developmentGate(state: NpcWorldState, people: SourcePerson[], endClock: string | null, startClock=savedStoryClock(state)) {
  const {minutes}=storyClockFrame(endClock);
  const start = minutes(startClock), end = minutes(endClock);
  if (start === null || end === null || end <= start) return { generate: true, reason: 'unknown-time' };
  for (const person of people.filter(person => !unboundUser(person))) {
    const rests: Array<[number,number]> = [];
    for (const item of (state.developmentArrangements ?? []).filter(item => item.personId === person.id)) {
      const a = minutes(item.from), b = minutes(item.to);
      if (a === null || b === null || b <= a || !['active','rest'].includes(item.kind)) return {generate:true,reason:'unknown-arrangement'};
      if (item.kind === 'active' && overlaps(start,end,a,b)) return {generate:true,reason:'temporary-active'};
      if (item.kind === 'rest') rests.push([a,b]);
    }
    const free=withoutRests(start,end,rests);
    if (!free.length) continue;
    const routine = state.developmentRoutines?.find(item => item.personId === person.id);
    if (!routine || !validActiveHours(routine.activeHours)) return {generate:true,reason:'unknown-routine'};
    if(awakeSummary(free,[{hours:routine.activeHours,active:[]}]).first)return {generate:true,reason:'active-interval'};
  }
  return {generate:false,reason:'known-rest-throughout'};
}
export function mergeLifeRhythm(state: NpcWorldState, people: SourcePerson[], data: Record<string,unknown>, endClock: string | null,turns:StoryTurn[]=[],{fillMissing=true}={}): Pick<NpcWorldState,'developmentRoutines'|'developmentArrangements'> {
  const ids = new Set(people.filter(person => !unboundUser(person)).map(person => person.id));
  const routines = new Map((state.developmentRoutines ?? []).map(item => [item.personId,item]));
  if(fillMissing)for(const personId of ids)if(!routines.has(personId))routines.set(personId,{personId,activeHours:[]});
  if (Array.isArray(data.routines)) for (const item of data.routines) {
    if (!item || !ids.has(item.personId)) continue;
    const activeHours=validActiveHours([item.activeHours])?[item.activeHours]:item.activeHours;
    if(!validActiveHours(activeHours))continue;
    routines.set(item.personId,{personId:item.personId,activeHours,...(typeof item.basis === 'string' ? {basis:item.basis} : {}),...(typeof item.tentative === 'boolean' ? {tentative:item.tentative} : {})});
  }
  const {minutes}=storyClockFrame(endClock);
  const end = minutes(endClock);
  const arrangements = new Map<string,LifeArrangement>();
  for (const item of state.developmentArrangements ?? []) {
    const expiry=minutes(item.to);if(end!==null&&expiry!==null&&expiry<=end)continue;
    arrangements.set(JSON.stringify([item.personId,minutes(item.from)??item.from,minutes(item.to)??item.to]),item);
  }
  const eligible=new Set(turns.filter(turn=>turn.calibrationEligible!==false).map(turn=>turn.seq));
  for (const item of Array.isArray(data.arrangements) ? data.arrangements : []) {
    if (!item || !ids.has(item.personId) || !['active','rest'].includes(item.kind)) continue;
    // Precise temporary schedules synchronize body facts, unlike tentative broad routines.
    if(!Array.isArray(item.sourceSeqs)||!item.sourceSeqs.length||item.sourceSeqs.some((seq:unknown)=>!Number.isInteger(seq)||!eligible.has(seq as number)))continue;
    const a = minutes(item.from), b = minutes(item.to);
    if (a === null || b === null || b <= a || (end !== null && b <= end)) continue;
    arrangements.set(JSON.stringify([item.personId,minutes(item.from)??item.from,minutes(item.to)??item.to]),{personId:item.personId,kind:item.kind,from:normalizeStoryTime(item.from),to:normalizeStoryTime(item.to),sourceSeqs:[...new Set<number>(item.sourceSeqs)]});
  }
  return {...(state.developmentRoutines || routines.size ? {developmentRoutines:[...routines.values()]} : {}),...(state.developmentArrangements || arrangements.size ? {developmentArrangements:[...arrangements.values()]} : {})};
}
