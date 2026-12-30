import type {Person,WorldSnapshot} from '../domain/world';
import {decodeQQJPersonId} from '../sources/qqj-person-id';

const distinct=(values:Array<string|undefined>)=>[...new Set(values.filter((s):s is string=>!!s?.trim()))];
const combine=(values:Array<string|undefined>)=>distinct(values).join('\n')||undefined;
function combinePerson(rows:Person[]){
  if(rows.length===1)return rows[0];
  const local=rows.find(p=>!decodeQQJPersonId(p.id));
  const anchor=local?.hasSavedAvatar?local:rows.find(p=>p.hasSavedAvatar)??local??rows[0];
  const facts=rows.map(p=>p.identityCaption||p.identitySummary);
  return {...anchor,name:anchor.name.trim(),
    description:combine(rows.map(p=>p.description))??'',
    aliases:distinct(rows.flatMap(p=>p.aliases??[])),
    identityDescription:combine(rows.map(p=>p.identityDescription)),
    identityCaption:combine(facts),identitySummary:combine(rows.map(p=>p.identitySummary)),
    relationsPending:rows.some(p=>p.relationsPending),
    sources:rows.flatMap(p=>p.sources),
  };
}

/** One directory per visible chat. This map never resolves a simulation actor,
 * a knowledge owner or a saved edit. Explicit bindings precede display names. */
export function sightPeople(world:WorldSnapshot){
  const index=new Map<string,string>();
  const names=new Map(world.people.map(person=>[person.id,person.name.trim()]));
  // A direct relationship establishes two different endpoints even when
  // their main display names are identical. Keep that whole name ambiguous.
  const distinctNames=new Set<string>();
  function separateEnds(fromPersonId:string,toPersonId:string){
    const name=names.get(fromPersonId);
    if(fromPersonId!==toPersonId&&name&&name===names.get(toPersonId))distinctNames.add(name);
  }
  for(const edge of world.profileRelations??[])separateEnds(edge.fromPersonId,edge.toPersonId);
  for(const edge of world.foundation?.relations??[])separateEnds(edge.fromPersonId,edge.toPersonId);
  const groups=new Map<string,Person[]>();
  for(const person of world.people){
    const name=person.name.trim(),remote=decodeQQJPersonId(person.id);
    const separate=!name||distinctNames.has(name)||person.nonPersonProfile||person.id.startsWith('persona:')||
      person.specialRole&&person.specialRole!=='none'||remote&&remote.qqjChatId!==world.id;
    const key=separate?'id:'+person.id:'name:'+name;
    const group=groups.get(key)??[];
    group.push(person);
    groups.set(key,group);
  }
  const people=Array.from(groups.values(),group=>{
    const person=combinePerson(group);
    for(const row of group)index.set(row.id,person.id);
    return person;
  });
  for(const seed of world.foundation?.people??[]){
    if(seed.qqjPersonId&&!index.has(seed.qqjPersonId)&&index.has(seed.id))index.set(seed.qqjPersonId,index.get(seed.id)!);
  }
  const resolve=(id:string)=>index.get(id)??id;
  const profileRelations=(world.profileRelations??[]).flatMap(edge=>{
    const fromPersonId=resolve(edge.fromPersonId),toPersonId=resolve(edge.toPersonId);
    return fromPersonId===toPersonId?[]:[{...edge,fromPersonId,toPersonId}];
  });
  return {people,profileRelations,resolve};
}
