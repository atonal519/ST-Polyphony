import {seededRandom} from '../vendor/gouhua-vectors/draw';
import type {Intention, Round} from './life-context';
import type {EmotionValues} from '../domain/emotion';

const label=(s:string)=>s.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();

// Accept an alternate name only when the current public text identifies it explicitly.
// An unqualified room, district or substring is not an address.
export function placeKeys(input:Round){
  const aliases=new Map<string,string|null>();
  const remember=(name:string,key:string)=>{
    const old=aliases.get(name);
    aliases.set(name,old===undefined||old===key?key:null);
  };
  for(const turn of input.scene.publicTurns)for(const line of turn.text.split('\n')){
    const match=/^([^，。；()]{1,40})\((?:又称|又名|别名|简称)[: ]?([^，。；()]{1,40})\)/u.exec(label(line));
    if(!match)continue;
    const full=label(match[1]),alias=label(match[2]);
    remember(full,full);remember(alias,full);
  }
  return (place:string)=>{
    const key=label(place);
    if(!key||/^(?:不详|未定|未知|待定|无|家|家里|自己家|家中|这里|那里|原地|附近|住处|房间|路上|途中|办公室|店里|门口|各自住处)$/u.test(key))return '';
    return aliases.get(key)??key;
  };
}

export type Stop={personId:string;place:string;at:number|null;until:number|null;passing:boolean;target?:string};
export function overlap(a:Stop,b:Stop){
  if(a.at===null||b.at===null)return;
  const at=Math.max(a.at,b.at),until=Math.min(a.until??a.at,b.until??b.at);
  // A visit ends on departure. Two point appointments may coincide exactly.
  if(until<at||a.until===at||b.until===at)return;
  return {at,until};
}

export function encounterRoll(input:Round,ids:string[],kind:string,probability:number,brief=false){
  const draw=seededRandom(JSON.stringify([input.state.scopeId,input.scene.currentClock,kind,...[...ids].sort()]));
  const roll=1+Math.floor(draw()*100);
  const limit=Math.round(probability*100);
  const mode=draw();
  const outcome=roll>limit?'错过':brief||mode<0.25?'照面':mode<0.63?'短谈':mode<0.88?'交谈':'小插曲';
  return {roll,limit,outcome};
}

type KnownContact={personId:string;circles?:number[];familiar?:boolean;taskOnly?:string;approach?:string;history?:{meetings:number;received:number}};
type OpportunityInput={
  seed:string;groups?:number[];contacts:KnownContact[];plans:Intention[];preferred:Set<string>;
  mood:{circle?:number;values:EmotionValues}[];
  sent:{toPersonId:string}[];recent:Set<string>;
  waiting:boolean;working:boolean;newReport?:string;personal:boolean;
};

// Never consult a potential recipient's availability, private motives or plans here.
// The sender can choose to reach out even if nobody is there to answer.
export function contactOpportunity(view:OpportunityInput){
  if(!view.contacts.length)return;
  const draw=seededRandom(view.seed);
  const target=view.plans.find(p=>p.toPersonId&&!p.review&&!p.invitationId&&view.contacts.some(c=>c.personId===p.toPersonId))?.toPersonId;
  const mentioned=view.contacts.filter(c=>view.preferred.has(c.personId));
  const assignment=view.contacts.find(c=>c.taskOnly);
  const priority=view.newReport??target??assignment?.personId??(mentioned.length===1?mentioned[0].personId:undefined);
  // Only consult groups known to this sender. An opportunity can suggest
  // asking or arranging a meeting, never that somebody is already there.
  const recentlyAsked=new Set(view.sent.slice(-2).map(s=>s.toPersonId));
  const peers=new Map<string,number>();
  if(!priority)for(const contact of view.contacts){
    if(contact.approach==='避开'||recentlyAsked.has(contact.personId)||view.recent.has(contact.personId)||contact.taskOnly)continue;
    const group=contact.circles?.find(id=>view.groups?.includes(id)&&(view.working||view.waiting||view.mood.some(m=>m.circle===id)));
    if(group!==undefined)peers.set(contact.personId,group);
  }
  const weights=view.contacts.map(contact=>{
    let weight=view.preferred.has(contact.personId)?4:contact.familiar?2:1;
    // Familiarity affects whom one might ask, never the fact or label of a tie.
    if(contact.history)weight*=1+Math.min(3,contact.history.meetings+contact.history.received)*0.15;
    if(contact.approach==='主动')weight*=1.5;
    if(contact.approach==='避开')weight=0;
    for(const row of view.mood){
      if(!row.circle||!contact.circles?.includes(row.circle))continue;
      const v=row.values;
      const interest=Math.max(v.affinity??0,v.anticipation??0,v.worry??0,v.excitement??0);
      weight*=1+(interest-Math.max(v.aversion??0,v.fear??0))/150;
    }
    if(peers.has(contact.personId))weight*=view.working||view.waiting?2.5:1.6;
    if(view.recent.has(contact.personId))weight*=0.6;
    if(view.sent.slice(-2).some(s=>s.toPersonId===contact.personId))weight*=0.45;
    return {contact,weight};
  });
  const reason=view.newReport?'回应口信':priority?'主动联络':view.waiting?'询问或转托':view.working?'协作或交接':'日常往来';
  const roll=1+Math.floor(draw()*100);
  const limit=priority?100:view.waiting?85:peers.size?(view.working?80:60):view.working?65:view.personal?55:40;
  if(!priority&&!weights.some(c=>c.weight>0))return;
  if(roll>limit)return {reason,roll,limit};
  let cursor=draw()*weights.reduce((sum,c)=>sum+c.weight,0);
  const toPersonId=priority??(weights.find(c=>(cursor-=c.weight)<0)??weights[0]).contact.personId;
  const circle=peers.get(toPersonId);
  return circle?{reason:view.working||view.waiting?'圈内协商':'圈内往来',circle,roll,limit,toPersonId}:{reason,roll,limit,toPersonId};
}
