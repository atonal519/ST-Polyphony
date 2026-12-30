import test from 'node:test';
import '../../scripts/source-loader.mjs';
import assert from 'node:assert/strict';
const {runLifeTurn,personalView}=await import('./life-turn.ts');
const {planLife}=await import('./life-schedule.ts');
const {createEmptyState}=await import('../domain/world-state.ts');
function group(id,name,ids,description='成员共用一间工作室，每天一起工作，轮值交接。'){
 return {id,name,description,members:ids.map(personId=>({personId,fromWindowId:'init'})),basisEventIds:[],sources:[],establishedWindowId:'init',currentStateWindowId:'init'};
}
function fixture(n=2){
 const people=Array.from({length:n},(_,i)=>{
  const id='person'+i;
  const identity='南风编辑部校对员，'+(30+i)+'岁';
  return {id,displayName:['沈桐','许棠','齐悦','秦禾'][i]??'同事'+i+'号',aliases:[],description:'',identityCaption:identity,
    foundationFields:{identity,disposition:i%2?'不爱寒暄，喜欢直说，做事细致。':'乐于合作，容易忘事，喜欢用纸笔。'},
    source:{kind:'plugin',id,label:''}};
 });
 const state={...createEmptyState('fiction'),storyTime:{text:'2026-10-01T08:00'},processedThroughSeq:3,
   foundation:{windowId:'init',throughSeq:3,people:[],relations:[],groups:[group('x','南风编辑部',people.map(p=>p.id))]}};
 const f={people,state,initial:false,scheduled:new Set()};
 step(f,'2026-10-01T15:00');
 return f;
}
function step(f,clock,out){
 if(out)f.state=JSON.parse(JSON.stringify(out.state));
 const seq=(f.story?.throughSeq??3)+1;
 f.story={status:'ready',source:{kind:'chat',id:'fiction',label:''},turns:[{seq,isUser:false,text:'日光落在城外的湖面上。'}],throughSeq:seq};
 f.scene={stages:[{key:'s',sourceSeqs:[seq],onstagePersonIds:[],offstagePersonIds:[]}],currentClock:clock,publicTurns:[]};
 f.prepared={materials:[],currentClock:clock,materialPersonIds:f.people.map(p=>p.id)};
}
const opts=request=>({model:{request},materials:{readForQuestion:()=>assert.fail()},progress:{replies:new Map()}});
function choose(f,predicate){
 for(let i=0;i<100;i++){
  f.state.scopeId='fiction'+i;
  const plan=planLife(f);
  if(predicate(plan))return plan;
 }
 assert.fail('no suitable opportunity');
}
const conversation=p=>p.jobs.some(j=>j.inferred&&j.outcome==='交谈');
const {contactOpportunity}=await import('./life-opportunities.ts');
const view=(f,...idx)=>personalView(f,{actors:idx.map(i=>f.people[i])});
test('a grounded venue offers a chance, not a home address, appointment or private briefing',async()=>{
 const f=fixture(3);
 f.state.foundation.groups=[];
 f.people[0].identityCaption='南风便利店老板';
 f.people[1].identityCaption='住在南风便利店楼上，31岁';
 f.people[2].identityCaption='北风便利店常客';
 f.people[1].foundationFields.motivations='想秘密离开';
 const plan=choose(f,conversation);
 assert.deepEqual(planLife(f).jobs,plan.jobs);
 const out=await runLifeTurn(f,opts(async({input})=>{
   assert.deepEqual(input.jointParticipantIds,['person0','person1']);
   assert.match(input.encounter,/南风便利店/);
   assert.doesNotMatch(JSON.stringify(input),/楼上|想秘密离开|北风|齐悦|校对员|contacts|plans|impressions/);
   return {events:['齐悦站在旁边。','沈桐心里想快点走。','两人一起扶正了柜台旁的纸箱。'].map((description,i)=>
    ({key:'e'+i,description,participantIds:input.jointParticipantIds,publicCue:description}))};
 }));
 assert.equal(out.state.events.length,1);
 assert.equal(out.state.events[0].visibility,'private');
 step(f,'2026-10-01T15:10',out);
 assert.doesNotMatch(JSON.stringify(view(f,2)),/纸箱/);
 assert.deepEqual(view(f,0).contacts,[]);
 assert.deepEqual(view(f,1).contacts,[]);
 assert.equal(planLife(f).stats.socialCandidates,0);
 for(const title of ['北风便利店常客','在南风便利店秘密卧底','原任南风便利店店员','不再住在南风便利店楼上']){
  f.people[1].identityCaption=title;
  f.state.life.socialAttempts={};
  step(f,'2026-10-02T15:00');
  delete f.state.life.nextSolo;
  assert.equal(planLife(f).stats.socialCandidates,0);
 }
});
test('co-membership without proximity can only motivate one private proposal',async()=>{
 const f=fixture();
 const g=f.state.foundation.groups[0];
 g.name='许氏家族';
 for(const text of ['亲人散居各地，仅靠书信联系。','同城，但从未一起生活。','没有一起工作，只是远亲。']){
  g.description=text;
  const plan=choose(f,p=>p.stats.proposals);
  assert.equal(plan.jobs.length,1);
  assert.equal(plan.jobs[0].actors.length,1);
  assert.ok(personalView(f,plan.jobs[0]).proposal.topic);
 }
 const out=await runLifeTurn(f,opts(async()=>({quietReason:'这次不联络。'})));
 assert.equal(out.state.events.length+out.state.knowledge.length,0);
 step(f,'2026-10-02T12:00',out);
 assert.equal(planLife(f).stats.socialCandidates,0);
 for(const taste of [{hidden:true},{personIds:['person0','person1']}]){
  f.state.foundation.groups[0].taste=taste;
  f.state.life.socialAttempts={};
  assert.equal(planLife(f).stats.socialCandidates,0);
 }
});
test('no inferred meeting during occupied time, before time advances, after a miss or between incompatible shifts',async()=>{
 for(const block of [f=>f.scene.stages[0].onstagePersonIds=['person0'],f=>f.scheduled.add('person0'),
    f=>f.scene.currentClock=f.state.storyTime.text,f=>f.scene.currentClock=null,
    f=>f.state.developmentArrangements=[{kind:'rest',personId:'person0',from:'2026-10-01T07:00',to:'2026-10-01T17:00'}],
    f=>f.state.developmentRoutines=f.people.map((p,i)=>({personId:p.id,activeHours:[i?[12,20]:[5,11]]}))]){
   const f=fixture();choose(f,conversation);block(f);assert.equal(planLife(f).stats.socialCandidates,0);
 }
 const f=fixture();choose(f,p=>p.stats.socialMisses);
 const out=await runLifeTurn(f,opts(()=>assert.fail()));
 step(f,'2026-10-01T19:00',out);
 assert.equal(planLife(f).stats.socialCandidates,0);
 assert.equal(out.state.events.length,0);
});
test('only witnesses feel a group incident, private conclusions stay asymmetric and disappear with the evidence',async()=>{
 const f=fixture(3);f.scene.stages[0].onstagePersonIds=['person2'];choose(f,conversation);
 const quote='沈桐和许棠为校样的次序争论了几句。';
 const out=await runLifeTurn(f,opts(async({input:i})=>({events:[{key:'e',participantIds:i.jointParticipantIds,
   description:quote,circleCue:{circle:1,quote,tone:'不和'}},{key:'other',participantIds:i.jointParticipantIds,description:'两人重新排好纸页。'}]})));
 assert.deepEqual(out.state.foundation.groups[0].signals[0].personIds,['person0','person1']);
 step(f,'2026-10-01T22:00',out);
 const basisEventId=f.state.events[0].id;
 assert.equal(view(f,0).contacts[0].history.meetings,1);
 assert.equal(view(f,0).contacts[0].basisEventId,f.state.events.at(-1).id);
 assert.equal(view(f,2).mood.length,0);
 assert.doesNotMatch(JSON.stringify(view(f,2)),/争论|纸页|meetings/);
 const next=await runLifeTurn(f,opts(async({input:i})=>{
   assert.equal(i.people.length,1);
   return i.people[0].id==='person0'?{impressions:[{personId:'person1',basisEventId,effect:'暂时少找他',approach:'避开'}]}:{quietReason:'照常'};
 }));
 step(f,'2026-10-02T10:00',next);
 assert.equal(view(f,0).impressions[0].approach,'避开');
 assert.doesNotMatch(JSON.stringify([view(f,1),view(f,2),view(f,0,1)]),/暂时少找他|避开/);
 f.scene.calibration={eventCorrections:f.state.events.map(e=>({eventId:e.id}))};
 assert.deepEqual(view(f,0).impressions,[]);
 assert.equal(view(f,0).contacts[0].history,undefined);
 assert.equal(view(f,0).contacts[0].basisEventId,undefined);
 assert.equal(view(f,0).mood.length,0);
 const order={seed:'x',contacts:[{personId:'x',approach:'避开'}],plans:[],preferred:new Set(),mood:[],sent:[],recent:new Set()};
 assert.equal(contactOpportunity(order),undefined);
 assert.equal(contactOpportunity({...order,newReport:'x'}).toPersonId,'x');
});
test('30 adults over 12 days, across save reloads, share bounded opportunities without cross-circle disclosure',async()=>{
 const f=fixture(30);
 f.state.foundation.groups=Array.from({length:10},(_,i)=>group('g'+i,'第'+i+'编辑部',f.people.slice(i*3,i*3+3).map(p=>p.id)));
 const actors=new Set(),kinds=new Set();
 let calls=0,misses=0,joints=0,quiets=0,triples=0,peak=0;
 for(let day=1;day<=12;day++){
  const plan=planLife(f),assigned=plan.jobs.flatMap(j=>j.actors.map(p=>p.id));
  assert.equal(new Set(assigned).size,assigned.length);
  assert.ok(plan.jobs.length<=6);
  peak=Math.max(peak,plan.jobs.length);
  misses+=plan.stats.socialMisses;
  const out=await runLifeTurn(f,opts(async({input:i})=>{
   calls++;
   const ids=i.jointParticipantIds;
   if(!ids)return {quietReason:'暂不跟进'};
   const peers=ids.map(id=>Math.floor(Number(id.slice(6))/3));
   assert.equal(new Set(peers).size,1);
   assert.ok(i.direct.every(e=>e.description.includes('第'+peers[0]+'组')));
   assert.ok(!i.contacts&&!i.impressions&&!i.personal);
   kinds.add(i.chance);
   if(ids.length===3)triples++;
   if(++joints%7===0){quiets++;return {quietReason:'错开了'};}
   for(const id of ids)actors.add(id);
   return {events:[{key:'e',description:'第'+peers[0]+'组在桌边一起对过纸页。',participantIds:ids}]};
  }));
  step(f,'2026-10-'+String(day+1).padStart(2,'0')+'T15:00',out);
 }
 assert.equal(f.state.events.length,joints-quiets);
 assert.ok(actors.size>=24&&triples&&misses&&quiets&&kinds.size>=3);
 console.log({calls,peak,misses,joints,quiets,triples,participants:actors.size,outcomes:[...kinds]});
});

test('a desk drop needs a current named handoff, common workspace and delayed delivery, never an automatic read receipt',async()=>{
 const f=fixture(3);
 f.scheduled.add('person0');f.scheduled.add('person1');f.scheduled.add('person2');
 const sent='沈桐把写好的便笺折好，趁路过许棠常用工位时压在其桌角，等她下次来时自会看到。';
 const reply='十月二日如常到编辑部做校对，手头是一批待清样的稿子。午间趁空把上次和沈桐核对出的文具缺口单子又理了一遍，在沈桐桌上留了张便条，约她明天上午一起去补货。';
 const trial=()=>runLifeTurn(f,opts(async({input:i})=>{
   const [actor]=i.people;
   if(actor.id==='person2')return {quietReason:'照常'};
   const rows=actor.id==='person0'?[sent,'准备在许棠桌上留了张便条。','在齐悦桌上留了张便条。','昨天在许棠桌上留了张便条。','在许棠桌上留了张便条。','写好了给许棠的便笺。','在许棠桌上留了张便条。','在许棠桌上留了张便条，随即又拿回。']:[reply];
   return {events:rows.map((description,index)=>({key:'e'+index,description,participantIds:[actor.id]})),
     deliveries:rows.map((_,index)=>({eventId:'e'+index,claim:'补货邀约'+index,toPersonId:actor.id==='person0'?'person1':'person0',
       route:index===4?'direct':'drop',minutes:index===6?0:15}))};
 }));
 const out=await trial();
 assert.equal(out.state.life.inTransit?.length,2);
 assert.equal(out.state.knowledge.length,0);
 const remote=fixture(3);remote.state.foundation.groups[0].description='同事们只远程工作。';
 f.state=remote.state;
 assert.equal((await trial()).state.life.inTransit,undefined);
 step(f,'2026-10-01T16:00',out);f.scheduled.clear();
 assert.deepEqual(view(f,0).contacts[0].history,{meetings:0,sent:1,received:0});
 assert.equal(view(f,1).reports.length,0);
 const receipt=await runLifeTurn(f,opts(async()=>({quietReason:'照常'})));
 step(f,'2026-10-01T17:00',receipt);
 assert.deepEqual(view(f,0).contacts[0].history,{meetings:0,sent:1,received:1});
 assert.equal(view(f,1).reports[0].claim,'补货邀约0');
 assert.doesNotMatch(JSON.stringify([view(f,2),view(f,0,1)]),/补货邀约|常用工位|待清样|meetings/);
});

test('the current group evidence, not a stock group name, authorizes an encounter, including night shifts',()=>{
 const f=fixture(),g=f.state.foundation.groups[0];
 g.name='灯火未眠';g.description='成员每天夜里一起工作。';
 g.basisEventIds=['origin'];
 f.state.events.push({id:'origin',description:'一同上夜班。',participantIds:[],sources:[]});
 f.state.developmentRoutines=f.people.map(p=>({personId:p.id,activeHours:[[21,5]]}));
 f.state.storyTime.text='2026-10-01T21:00';
 step(f,'2026-10-02T04:00');
 const job=choose(f,conversation).jobs[0];
 assert.equal(job.interval.from,'2026-10-01T21:00');
 f.scene.calibration={eventCorrections:[{eventId:'origin'}]};
 assert.equal(planLife(f).stats.socialCandidates,0);
 assert.deepEqual(view(f,0).contacts,[]);
});
test('an inferred interaction requires visible evidence before creating a social role',async()=>{
 const f=fixture();choose(f,conversation);
 const out=await runLifeTurn(f,opts(async({input:i})=>{
  const roles=['搭档','挚友','合伙人','搭档'].map(role=>({fromPersonId:'person0',toPersonId:'person1',fromRole:role,toRole:role,basisEventIds:['e']}));
  return {events:[{key:'e',participantIds:i.jointParticipantIds,description:'两人商量好，以后做交接搭档。'}],relations:roles};
 }));
 assert.deepEqual(out.state.foundation.relations.map(r=>r.fromRole),['搭档']);
 assert.deepEqual(out.state.foundation.relations[0].basisEventIds,[out.state.events[0].id]);
});
