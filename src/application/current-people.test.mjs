import '../../scripts/source-loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const {createEmptyState,projectWorldState}=await import('../domain/world-state.ts');
const {currentPeople}=await import('./current-people.ts');
const {applyFoundation}=await import('../simulation/foundation.ts');
const {projectSourcePerson}=await import('../domain/source-people.ts');
const remote=(entity,scope='s')=>{
  const id='qqj:'+JSON.stringify([scope,entity]);
  return {id,qqjPersonId:id,displayName:'青岚',aliases:['青儿'],description:'兼修水利',profileMaterialProvided:true,identityCaption:'桥工',source:{kind:'plugin',id,label:'档案'}};
};
const local=(id,patch={})=>({id,name:'青岚',aliases:['青姐'],identity:'旧书匠人',motivations:'',disposition:'',interests:'',life:'',
  sources:[{kind:'world-book',id:'book',label:'手册'}],establishedWindowId:'w',currentStateWindowId:'w',...patch});
const baseline=people=>({...createEmptyState('s'),foundation:{throughSeq:2,windowId:'w',people,groups:[],relations:[]}});
const input=(state,people)=>({state,people,story:{throughSeq:4,turns:[]}});
const window={id:'x',throughSeq:4,from:{sourceSeqs:[]},to:{sourceSeqs:[]}};

test('one unbound world-book row and one matching external person reuse the local ID on read only',()=>{
  const provider=remote('a'),other={...remote('b'),displayName:'云白'};
  const state=baseline([local('local')]);
  state.avatarTemperaments={[provider.id]:'saved',local:'saved'};
  const original=structuredClone(state);
  const rows=currentPeople([provider,other],state);
  const match=rows.find(p=>p.id==='local');
  assert.equal(rows.length,2);
  assert.equal(match.qqjPersonId,provider.id);
  assert.equal(match.inferredProvider,true);
  assert.equal(rows.find(p=>p.id===other.id).inferredProvider,undefined);
  assert.match(match.description,/旧书匠人/);
  assert.match(match.description,/兼修水利/);
  assert.deepEqual(currentPeople(rows,state),rows);
  const update=applyFoundation(input(state,rows),{people:[{id:'local',identity:'旧书匠人',sourceIds:['book']}]},window);
  assert.equal(update.foundation.people[0].qqjPersonId,undefined);
  assert.equal(update.people.length,2);
  assert.deepEqual(state,original);
  assert.equal(currentPeople([provider],baseline([local('other',{name:'青儿'})])).length,2);
  assert.equal(currentPeople([remote('a','another')],state).length,2);
  assert.equal(currentPeople([provider,remote('b')],state).length,3);
});

test('separate history, private life, roles or pre-existing provider records never share one background identity',()=>{
  const provider=remote('a'),id=provider.id;
  for(const patch of [
    {knowledge:[{personId:'local',fromPersonId:id}]},
    {events:[{participantIds:[id]}]},
    {activities:[{participantIds:[id]}]},
    {life:{intentions:{local:[{toPersonId:id}]},seenMedia:{}}},
    {life:{intentions:{},seenMedia:{},inTransit:[{fromPersonId:id,toPersonId:'local'}]}},
  ]){
    const state={...baseline([local('local')]),...patch};
    assert.equal(currentPeople([provider],state).length,2);
  }
  assert.equal(currentPeople([provider],baseline([local('local'),local(id)])).length,2);
  const org=currentPeople([provider],baseline([local('local',{identity:'组织（非人物）'})]));
  assert.equal(org.length,2);
  assert.equal(org.find(row=>row.id==='local').nonPersonProfile,true);
  assert.equal(currentPeople([{...provider,specialRole:'char'}],baseline([local('local')])).length,2);
});

test('temporary direct and bound seeds remain archived through refresh and foundation reprojection',()=>{
  const a=remote('a'),b=remote('b');
  const state=baseline([local(a.id),local('bound',{qqjPersonId:b.id}),local('resident',{name:'青河'})]);
  const original=structuredClone(state);
  const ids=[a.id,b.id];
  const active=currentPeople([],state,ids);
  assert.deepEqual(active.map(p=>p.id),['resident']);
  const snapshot=projectWorldState('s',active.map(projectSourcePerson),state,new Map(),true);
  assert.deepEqual(snapshot.people.map(p=>p.id),['resident']);
  const update=applyFoundation(input(state,active),{people:[]},window);
  assert.deepEqual(update.people.map(p=>p.id),['resident']);
  assert.deepEqual(update.foundation.people,state.foundation.people);
  assert.deepEqual(currentPeople(active,state,ids),active);
  assert.deepEqual(state,original);
  assert.deepEqual(currentPeople([a,b],state).map(p=>p.id),[a.id,'bound','resident']);
});
