import type {SourcePerson} from '../domain/source-people';
import type {NpcWorldState} from '../domain/world-state';
import {mergeWorldPeople} from '../domain/world-foundation';
import {decodeQQJPersonId} from '../sources/qqj-person-id';
import {hasSeparatePersonRecord} from '../simulation/foundation';

/** Apply only unambiguous local/remote pairs to this directory read. An
 * existing binding or separate history is always stronger than the name. */
export function currentPeople(live:SourcePerson[],state:NpcWorldState,temporaryIds?:string[]):SourcePerson[]{
  const people=mergeWorldPeople(live,state,temporaryIds);
  if(!state.foundation)return people;
  const seeds=new Map(state.foundation.people.map(row=>[row.id,row]));
  const names=new Map<string,SourcePerson[]>();
  for(const person of people){
    const key=person.displayName.trim();
    if(!key)continue;
    const rows=names.get(key)??[];
    rows.push(person);
    names.set(key,rows);
  }
  const matches=new Map<string,string>();
  for(const pair of names.values()){
    if(pair.length!==2||pair.some(p=>p.nonPersonProfile||p.specialRole&&p.specialRole!=='none'))continue;
    const provider=pair.find(p=>p.source.kind==='plugin'&&p.source.id===p.id&&p.qqjPersonId===p.id);
    if(!provider||decodeQQJPersonId(provider.id)?.qqjChatId!==state.scopeId)continue;
    const local=pair.find(p=>p!==provider)!;
    const seed=seeds.get(local.id);
    if(!seed||seed.qqjPersonId||local.qqjPersonId||local.id.startsWith('persona:')||decodeQQJPersonId(local.id))continue;
    if(!seed.sources.some(source=>source.kind==='world-book'||source.kind==='character'))continue;
    if(seed.sources.some(source=>source.kind==='manual'||source.kind==='plugin'&&source.id!==provider.id))continue;
    if(hasSeparatePersonRecord(state,provider.id,local.id)||hasPersonalHistory(state,provider.id))continue;
    matches.set(local.id,provider.id);
  }
  if(!matches.size)return people;
  const foundation={...state.foundation,people:state.foundation.people.map(row=>{
    const provider=matches.get(row.id);
    return provider?{...row,qqjPersonId:provider}:row;
  })};
  return mergeWorldPeople(live,{...state,foundation},temporaryIds).map(person=>matches.has(person.id)?{...person,inferredProvider:true}:person);
}

// A generated avatar is cosmetic. Private plans, correspondence and the
// other end of a knowledge transfer represent an independent life instead.
function hasPersonalHistory(state:NpcWorldState,id:string){
  const life=state.life;
  return life?.offstage?.some(line=>line.personId===id)||state.knowledge.some(k=>k.fromPersonId===id)
    ||state.foundation?.groups.some(group=>group.taste?.personIds?.includes(id))
    ||state.foundation?.relations.some(relation=>relation.taste?.personIds?.includes(id))
    ||life?.intentions[id]?.length||life?.pending?.[id]?.length||life?.seenMedia[id]?.length
    ||life?.impressions?.[id]?.length||life?.reviewEvent?.[id]
    ||Object.values(life?.intentions??{}).some(rows=>rows.some(plan=>plan.toPersonId===id))
    ||Object.values(life?.impressions??{}).some(rows=>rows.some(item=>item.personId===id))
    ||life?.inTransit?.some(row=>row.fromPersonId===id||row.toPersonId===id);
}
