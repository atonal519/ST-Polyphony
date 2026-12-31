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

const {sightPeople}=await import('../ui/sight-people.ts');
const {canAct}=await import('../simulation/life-context.ts');
const player={id:'persona:fixed',specialRole:'user',displayName:'青岚',aliases:[],description:'当班教师',
 source:{kind:'character',id:'persona:fixed',label:'人设'}};
const ledger={kind:'simulation',id:'construction-reference:w',label:'同轮构建'};
const host=local(player.id,{specialRole:'user',identity:'教师',sources:[player.source,ledger]});
const clone=local('alias',{identity:'教师',sources:[ledger]});
test('the live seat suppresses only a retired player and a corroborated duplicate on each read, never their memories',()=>{
 const old=local('old',{specialRole:'user',qqjPersonId:remote('x').id,identity:'旧角色',name:'以前的人设'});
 const npc=local('actual',{identity:'渔民'});
 const state=baseline([host,old,clone,npc]),live=[player];
 state.events=[{id:'old-action',description:'旧事只有前任知晓',participantIds:[old.id]}];
 state.knowledge=[{personId:'old',eventId:'old-action'}];
 const saved=structuredClone(state);
 const rows=currentPeople(live,state);
 assert.deepEqual(rows.map(r=>r.id),[player.id,npc.id]);
 assert.deepEqual(currentPeople(rows,state),rows);
 assert.equal(canAct(rows[0]),true);
 assert.equal(canAct(rows[1]),true);
 const projected=projectWorldState('s',live.map(projectSourcePerson),state);
 assert.deepEqual(sightPeople(projected).people.map(r=>r.id),[player.id,npc.id]);
 assert.equal(projected.knowledge[0].personId,old.id);
 assert.deepEqual(state,saved);
 const matching=remote('user');
 const directory=currentPeople([{...matching,specialRole:'user'}],baseline([local('bound',{qqjPersonId:matching.id,specialRole:'user'}),old]));
 assert.deepEqual(directory.map(p=>p.id),['bound']);
 assert.equal(canAct(directory[0]),false);
});

test('a role-free underspecified record, independent history and explicit endpoints cannot establish the player identity',()=>{
 const names=state=>currentPeople([player],state).map(p=>p.id);
 assert.deepEqual(names(baseline([host,{...clone,identity:''}])),[player.id,clone.id]);
 const related=baseline([host,clone]);
 related.foundation.relations=[{fromPersonId:clone.id,toPersonId:host.id}];
 assert.deepEqual(names(related),[player.id,clone.id]);
 assert.deepEqual(names({...baseline([host,clone]),events:[{participantIds:[clone.id]}]}),[player.id,clone.id]);
});

test('a duplicate local key resolves to the player across groups and edges, with either answer order or a later update',()=>{
 const teacher={id:player.id,identity:'教师',sourceIds:[player.id]};
 const duplicate={key:'N1',name:'青岚',identity:'教师',sourceIds:[player.id]};
 const peer=remote('shop');
 peer.displayName='书店老板';
 const refs=[player.id],construction={...window,referenceSources:[player.source]};
 function build(people,state=createEmptyState('s'),options={construction:true}){
  return applyFoundation(input(state,[player,peer]),{people,
   groups:[{key:'G1',name:'教研组',members:[{personId:'N1'}],sourceIds:refs}],
   relations:[{key:'R1',fromPersonId:'N1',toPersonId:peer.id,fromRole:'来客',toRole:'店主',sourceIds:refs}]
  },construction,options);
 }
 for(const rows of [[teacher,duplicate],[duplicate,teacher],[duplicate]]){
  const output=build(rows);
  assert.deepEqual(output.foundation.people.map(row=>[row.id,row.identity]),[[player.id,'教师']]);
  assert.equal(output.refs.get('N1'),player.id);
  assert.equal(output.foundation.groups[0].members[0].personId,player.id);
  assert.equal(output.foundation.relations[0].fromPersonId,player.id);
  const state={...baseline([]),foundation:output.foundation};
  const extra=build([duplicate],state,{static:true});
  assert.deepEqual(extra.foundation.people.map(p=>p.id),[player.id]);
  assert.equal(extra.refs.get('N1'),player.id);
 }
 const other=build([teacher,{...duplicate,identity:'卖书的旅人'}]);
 assert.equal(other.foundation.people.length,2);
 assert.notEqual(other.refs.get('N1'),player.id);
});

test('the unique generated persona copy stays out of the directory after acting, with its private history archived',()=>{
 const actual={...player,description:'教师'};
 const old=local('shadow',{identity:'教师',sources:[actual.source]});
 const state=baseline([old,local('peer',{identity:'教师'})]);
 state.events=[{id:'event',participantIds:[old.id],description:'个人经历'}];
 state.knowledge=[{eventId:'event',personId:old.id}];
 state.activities=[{id:'a',participantIds:[old.id],description:'旧计划'}];
 const saved=structuredClone(state);
 for(const source of [state,JSON.parse(JSON.stringify(state))]){
  const people=currentPeople([actual],source);
  assert.deepEqual(people.map(p=>p.id),[actual.id,'peer']);
  const view=projectWorldState('s',[projectSourcePerson(actual)],source);
  assert.deepEqual(sightPeople(view).people.map(p=>p.id),[actual.id,'peer']);
  assert.equal(view.knowledge[0].personId,old.id);
  assert.equal(view.activities.length,0);
  assert.deepEqual(source,saved);
 }
 const related=structuredClone(state);
 related.foundation.relations.push({fromPersonId:old.id,toPersonId:actual.id});
 assert.equal(currentPeople([actual],related).length,3);
 assert.equal(currentPeople([player],state).length,3);
});

test('the character card reference must match both identities and their construction window',()=>{
 const card={kind:'character',id:'character:current',label:'当前角色设定'};
 const owner={...host,sources:[player.source,card]};
 const copy={...clone,sources:[card,player.source]};
 const history={events:[{participantIds:[copy.id]}]};
 const names=rows=>currentPeople([player],{...baseline(rows),...history}).map(p=>p.id);
 assert.deepEqual(names([owner,{...copy,establishedWindowId:'other',sources:[player.source]}]),[player.id]);
 assert.deepEqual(names([owner,copy]),[player.id]);
 for(const patch of [{identity:'校工'},{sources:[card]},{establishedWindowId:'later'},{sources:[card,ledger]}])
  assert.deepEqual(names([owner,{...copy,...patch}]),[player.id,copy.id]);
});
