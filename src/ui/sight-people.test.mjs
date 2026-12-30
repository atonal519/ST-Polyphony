import '../../scripts/source-loader.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
const {sightPeople}=await import('./sight-people.ts');
const {localNeighbors}=await import('./local-neighborhood.ts');
const {createEmptyWorld}=await import('../domain/world.ts');

const person=(id,name,fields={})=>({id,name,status:'',description:id,sources:[{kind:'chat',id}],...fields});
const remote=(entity,scope='one')=>'qqj:'+JSON.stringify([scope,entity]);
const edge=(fromPersonId,toPersonId,role)=>({fromPersonId,toPersonId,directed:true,fromRole:'朋友',toRole:role});

test('same primary name joins multiple live IDs in sight, preserving local portrait, evidence and navigation',()=>{
  const a=remote('a'),b=remote('b'),bound=remote('bound');
  const input={...createEmptyWorld(),id:'one',people:[
    person(a,' 夏青 ',{identityCaption:'医生',hasSavedAvatar:true,temperament:'A'}),
    person('local','夏青',{identitySummary:'店主',hasSavedAvatar:true,temperament:'B'}),
    person(b,'夏青',{aliases:['阿青'],identityCaption:'作者资料'}),person('other','某甲')],
    foundation:{people:[{id:'local',qqjPersonId:bound}],relations:[]},
    activities:[{id:'task',participantIds:['local',a]}],knowledge:[{personId:a,eventId:'private'}],
    profileRelations:[edge(a,'other','邻居'),edge('other',b,'旧识'),edge('local','other','邻居')]};
  const saved=structuredClone(input),view=sightPeople(input);
  assert.equal(view.people.length,2);
  assert.equal(view.people[0].id,'local');
  assert.equal(view.people[0].temperament,'B');
  assert.deepEqual(view.people[0].aliases,['阿青']);
  assert.deepEqual(view.people[0].sources.map(s=>s.id),[a,'local',b]);
  assert.equal(view.people[0].identityCaption,'医生\n店主\n作者资料');
  for(const id of ['local',a,b,bound])assert.equal(view.resolve(id),'local');
  assert.equal(localNeighbors(view,'other').length,1);
  assert.equal(localNeighbors(view,'local')[0].relations.length,2);
  assert.equal(view.knowledge,undefined);
  assert.deepEqual(input,saved);
});

test('same-source same names collapse, explicit relationships and special roles remain, aliases are not names',()=>{
  const a=person(remote('a'),'江青',{aliases:['小青']}),b=person(remote('b'),'江青');
  const input={...createEmptyWorld(),id:'one',people:[a,b,person('side','小青'),person('case','jiang'),
    person('other-case','Jiang'),person('role','江青',{specialRole:'char'}),person('persona:me','江青'),
    person('npc','江青',{nonPersonProfile:true}),person(remote('wrong','other'),'江青')]};
  assert.equal(sightPeople(input).people.length,input.people.length-1);
  const split=sightPeople({...input,profileRelations:[edge(a.id,b.id,'兄弟')]});
  assert.equal(split.people.length,input.people.length);
  assert.equal(localNeighbors(split,a.id)[0].person.id,b.id);
  assert.equal(sightPeople({...input,id:'elsewhere',people:[person('p','江青')]}).resolve(a.id),a.id);
});
