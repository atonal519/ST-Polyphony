import '../../scripts/source-loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const {reviewScene}=await import('./scene-review.ts');
const {generateAtmosphere}=await import('./atmosphere.ts');
const {applyWorldConstruction}=await import('./world-construction.ts');
const {runLifeTurn,personalView}=await import('./life-turn.ts');
const {planLife}=await import('./life-schedule.ts');
const {readClimate,applyCircleChanges}=await import('./circle-life.ts');
const {tasteCircles}=await import('../domain/social-circles.ts');
const {projectWorldState,createEmptyState}=await import('../domain/world-state.ts');
const {readPublicCue}=await import('./story-evidence.ts');
const {foundationForInput}=await import('../domain/world-foundation.ts');

const description='青禾与小雨每天在前台交接。队员们相处融洽。';
const basis='队员们相处融洽';
const climate={tone:'融洽',basis,routines:[{personIds:['a','b'],kind:'交接',basis:'青禾与小雨每天在前台交接'}]};
function example(){
 const people=['青禾','小雨','若水','小山'].map((displayName,i)=>({displayName,aliases:[],description:'',id:'abcd'[i],source:{kind:'plugin',id:'src'+i,label:''}}));
 const group=(id,name,ids,description)=>({id,name,description,members:ids.map(personId=>({personId,fromWindowId:'init'})),basisEventIds:[],sources:[],establishedWindowId:'init',currentStateWindowId:'init'});
 const state={...createEmptyState('shop'),storyTime:{text:'2026-10-01T09:00'},processedThroughSeq:3,
   foundation:{windowId:'init',throughSeq:3,people:[],relations:[],groups:[group('x','林间书店',['a','b','c'],description),group('y','棋社',['b','d'],'棋社每晚有对局。')]}};
 const story={status:'ready',source:{kind:'chat',id:'shop',label:''},turns:[{seq:4,isUser:false,text:'院里风声渐小。'}],throughSeq:4};
 const scene={stages:[{key:'s',sourceSeqs:[4],onstagePersonIds:[],offstagePersonIds:[]}],currentClock:'2026-10-01T12:00',publicTurns:[]};
 return {people,state,story,initial:false,scene,scheduled:new Set(),prepared:{materials:[],currentClock:scene.currentClock,materialPersonIds:people.map(p=>p.id)}};
}
const cards=f=>tasteCircles(projectWorldState('shop',f.people.map(p=>({...p,name:p.displayName,sources:[p.source]})),f.state));
const view=(f,...indices)=>personalView(f,{actors:indices.map(i=>f.people[i])});
const opts=request=>({model:{request},materials:{readForQuestion:()=>assert.fail()},progress:{replies:new Map()}});
test('construction accepts a grounded baseline on a real group without inventing a happening',()=>{
 const f=example();f.state=createEmptyState('shop');
 const original=example().state.foundation.groups[0];
 const out=applyWorldConstruction({...f,initial:true},{foundation:{people:[],relations:[],groups:[
   {key:'crew',name:original.name,description,members:original.members,climate}
 ]}});
 f.state=out.state;
 assert.equal(f.state.foundation.groups[0]?.climate?.tone,'融洽');
 assert.equal(f.state.events.length,0);assert.equal(f.state.knowledge.length,0);
 assert.ok(cards(f)[0].emotionValues.affinity);
 assert.doesNotMatch(JSON.stringify(foundationForInput(f.state.foundation,f.people)),/"climate"/);
});
test('an old world acquires a grounded tone on a quiet scene without a second model request',async()=>{
 const f=example();
 const review=await reviewScene(f,{request:async({input})=>{
   assert.equal(input.circleProfiles[0].description,description);
   return {stages:f.scene.stages,endClock:f.scene.currentClock,circleClimates:[
     {circle:1,climate},{circle:2,climate},{circle:49,climate}]};
 }});
 assert.equal(review.circleChanges.length,1);
 const result=await generateAtmosphere({...f,review,story:{...f.story,turns:review.publicTurns},publicStages:review.stages,
   dependencies:{model:{request:()=>assert.fail('没有公开内容')}}});
 assert.ok(result.changed);f.state=JSON.parse(JSON.stringify(result.state));
 assert.ok(cards(f)[0].emotionValues.affinity);
 assert.equal(cards(f)[1].emotionValues,undefined);
 assert.equal(view(f,3).mood.length,0);assert.ok(view(f,0).mood[0].values.affinity);
 assert.doesNotMatch(JSON.stringify(view(f,0)),/队员们|棋社|前台/);
 assert.equal(view(f,1,3).mood.length,0);
 await reviewScene(f,{request:async({input})=>{
   assert.equal(input.circleProfiles[0].description,undefined);
   return {stages:f.scene.stages,endClock:f.scene.currentClock};
 }});
});
test('only co-present named members feel an internal scene and the feeling fades',async()=>{
 const f=example(),text='青禾和小雨在柜台前相互埋怨。';
 f.story.turns[0].text=text+'青禾和小雨私下交谈。';
 f.scene.stages[0].onstagePersonIds=['a','b','c'];
 const cue={circle:1,seq:4,personIds:['a','b'],tone:'不和',quote:text};
 const review=await reviewScene(f,{request:async()=>({stages:f.scene.stages,endClock:f.scene.currentClock,publicQuotes:[{seq:4,visibility:'public',quote:'在柜台前相互埋怨。'}],circleCues:[
    cue,{...cue,circle:2},{...cue,personIds:['a','c']},{...cue,quote:'青禾和小雨私下交谈。'},{...cue,seq:3}]})});
 assert.equal(review.circleChanges.length,1);
 f.state.foundation=applyCircleChanges(f.state.foundation,review.circleChanges);
 assert.equal(review.publicTurns[0].text,'');
 assert.ok(view(f,0,1).mood[0].values.dissatisfaction>20);
 assert.deepEqual(view(f,1,2).mood,[]);assert.deepEqual(view(f,2).mood,[]);
 assert.doesNotMatch(JSON.stringify(view(f,0)),/相互埋怨/);
 f.scene.currentClock='2026-10-02T14:00';
 assert.deepEqual(view(f,0).mood,[]);
});
test('circle-only postings change attitudes without publishing facts, correspondence or the source',async()=>{
 const f=example();f.scheduled.add('a');
 const quote='在林间书店公告栏公开张贴值班表。';
 const out=await runLifeTurn(f,opts(async({input})=>{
   assert.deepEqual(input.circles,[{circle:1,name:'林间书店'}]);
   return {events:[{key:'post',participantIds:['a'],description:quote,circleCue:{circle:1,quote,tone:'期待'}}]};
 }));
 f.state=out.state;
 const e=f.state.events.at(-1);
 assert.equal(e.visibility,'private');assert.equal(readPublicCue(e),'');assert.equal(f.state.knowledge.length,0);
 assert.ok(view(f,1).mood[0].values.anticipation);assert.deepEqual(view(f,3).mood,[]);
 assert.doesNotMatch(JSON.stringify(view(f,1)),/值班表|公告栏/);
 f.state.foundation.groups[0].taste={personIds:['a','d']};
 assert.deepEqual(view(f,3).mood,[]);assert.deepEqual(view(f,3).circles,[{circle:1,name:'棋社'}]);
 delete f.state.foundation.groups[0].taste;
 e.correction={byEventId:'real',reason:'实际没有发布'};
 assert.deepEqual(view(f,1).mood,[]);assert.equal(cards(f)[0].emotionValues,undefined);
});
test('one person cannot turn private thoughts, a paraphrase, a forged destination or a rejected event into shared mood',async()=>{
 const f=example();f.scheduled.add('a');
 const quote='林间书店公告栏新贴了一张通知。';
 const cue={circle:1,quote,tone:'期待'};
 const event={participantIds:['a'],description:quote,circleCue:cue};
 const out=await runLifeTurn(f,opts(async()=>({events:[
   {...event,description:'计划'+quote},
   {...event,description:'青禾打开私信。'+quote},{...event,description:'她贴了一张通知。'},
   {...event,circleCue:{...cue,circle:2}},{...event,activityId:'unknown'},
   {...event,usesKnowledge:[{eventId:'forged',personId:'a'}]},{...event,publicCue:quote},
   {...event,circleCue:{...cue,tone:'在柜子下面'}},{...event,visibility:'private'},
   {...event,description:'她打开柜子取出笔。',circleCue:{...cue,quote:'她打开柜子取出笔。'}}
 ]})));
 assert.ok(out.state.events.length>0);
 assert.ok(out.state.events.every(e=>!readPublicCue(e)));
 assert.deepEqual(view({...f,state:out.state},1).mood,[]);
});
function routine(){
 const f=example(),g=f.state.foundation.groups[0];
 g.climate=readClimate(climate,g);
 f.state.life={lastConsidered:{},opportunityMinutes:{a:400,b:400},intentions:{},seenMedia:{}};
 return f;
}
test('a verified ongoing handoff can meet without duplicate private location plans, including misses',async()=>{
 const f=routine(),seen=new Set();
 let hit;
 for(let i=0;i<50;i++){
   f.state.scopeId='shop'+i;
   const plan=planLife(f);
   assert.equal(plan.stats.routineCandidates,1);assert.deepEqual(plan,planLife(f));
   seen.add(plan.rolls[0].outcome);
   if(plan.jobs.some(j=>j.outcome==='交谈'))hit=f.state.scopeId;
 }
 assert.ok(seen.has('错过'));assert.ok(hit);
 f.state.scopeId=hit;
 f.state.events=[{id:'note',participantIds:['a'],description:'青禾把钱放在抽屉里。',sources:[],visibility:'private'}];
 const quote='两人在交班时为排班起了争执。';
 const out=await runLifeTurn(f,opts(async({input})=>{
   assert.equal(input.people.length,2);
   assert.doesNotMatch(JSON.stringify(input),/抽屉|队员们|前台|个人日程/);
   return {events:[{key:'exchange',participantIds:['a','b'],description:quote,circleCue:{circle:1,quote,tone:'不和'}},
      {key:'leak',participantIds:['a','b'],description:'两人在柜台交换值班本。',publicCue:'两人在柜台交换值班本。'}]};
 }));
 assert.equal(out.state.events.at(-1).visibility,'private');
 assert.equal(out.state.events.at(-1).publicCue,undefined);
 assert.ok(view({...f,state:out.state},0).mood[0].values.dissatisfaction);
 const other=view({...f,state:out.state},2);
 assert.equal(other.mood[0].values.dissatisfaction,undefined);
 assert.doesNotMatch(JSON.stringify(other),/排班|起了争执|抽屉/);
 assert.deepEqual(planLife({...f,state:out.state}).jobs,[]);
});
test('routine contact cannot override stage, inbox, rest, a personal appointment, conflicting stops or a manual display edit',()=>{
 for(const block of [
   f=>f.scene.stages[0].onstagePersonIds.push('b'),f=>f.scene.unresolvedPersonIds=['b'],
   f=>f.scheduled.add('a'),f=>f.state.life.pending={b:['unread']},
   f=>f.state.developmentArrangements=[{personId:'b',kind:'rest',from:'2026-10-01T08:00',to:'2026-10-01T13:00'}],
   f=>f.state.life.intentions.a=[{place:'外地仓库',text:'盘点'}],
   f=>f.state.life.intentions.a=[{at:'2026-10-01T11:00',text:'去医院'}],
   f=>f.state.foundation.groups[0].climate.routines[0].personIds=['b','c'],
   f=>f.state.foundation.groups[0].taste={personIds:['a','b']},
   f=>f.state.foundation.groups[0].members[1].toWindowId='ended',
   f=>f.state.foundation.groups[0].climate=readClimate({...climate,routines:[{...climate.routines[0],basis:'队员们相处融洽'}]},f.state.foundation.groups[0]),
   f=>{f.people[0].foundationFields={interests:'下棋'};f.state.life.nextSolo=['a'];},f=>f.people[1].foundationFields={life:'已故；原职'}
 ]){const f=routine();block(f);assert.equal(planLife(f).stats.routineCandidates,0,String(block));}
});

test('a circle can prompt correspondence across different locations without disclosing the other schedule',async()=>{
 const f=routine();
 f.scheduled.add('a');
 f.state.life.intentions={a:[{text:'补充库存',place:'北城门'}],b:[{text:'私约',place:'南城外'}]};
 f.state.activities=[{id:'a1',participantIds:['a'],status:'active',description:'补货',sources:[]}];
 let target;
 for(let i=0;i<40&&!target;i++){
    f.state.scopeId='remote'+i;
    if(view(f,0).opportunity?.circle===1&&view(f,0).opportunity?.toPersonId==='b')target=f.state.scopeId;
 }
 assert.ok(target);
 const opportunity=view(f,0).opportunity;
 f.state.life.intentions.b=[{text:'商谈密约',place:'金矿'}];
 assert.deepEqual(view(f,0).opportunity,opportunity);
 let calls=0;
 const out=await runLifeTurn(f,opts(async({input})=>{
   calls++;
   assert.equal(input.people.length,1);
   if(input.people[0].id==='b'){
     assert.match(JSON.stringify(input),/金矿/);
     assert.doesNotMatch(JSON.stringify(input),/多的纸|北城门|补货|寄了一张便笺/);
     return {quietReason:'继续自己的行程'};
   }
   assert.equal(input.opportunity.circle,1);
   assert.doesNotMatch(JSON.stringify(input),/私约|南城外|密约|金矿/);
   const claim='麻烦你帮我看看有没有多的纸。';
   return {events:[{key:'note',participantIds:['a'],description:'青禾寄了一张便笺。'}],
      deliveries:[{toPersonId:'b',eventId:'note',claim,route:'mail',minutes:90}]};
 }));
 assert.equal(calls,2);
 assert.equal(out.state.life.inTransit.length,1);
 for(const i of [1,2,3])assert.doesNotMatch(JSON.stringify(view({...f,state:out.state},i)),/多的纸|寄了一张便笺/);
});
test('a prior public mood with a narrow audience cannot become shared context via an unrelated member',()=>{
 const f=example();
 f.state.developmentAtmospheres=[{id:'old',circleRef:'foundation:group:x',personIds:['a','b'],description:'两人私下商量',
   sources:[],basisEventIds:[],emotion:{values:{sadness:42},publicBasis:'藏品在仓库',severity:'ordinary'}}];
 assert.equal(view(f,0).mood[0].values.sadness,42);
 assert.deepEqual(view(f,0,2).mood,[]);assert.deepEqual(view(f,2).mood,[]);
 assert.doesNotMatch(JSON.stringify(view(f,0,1)),/藏品|仓库|私下商量/);
});
test('a model cannot set a role, time, private condition or an invented reason as a joint routine',()=>{
 const f=example(),g=f.state.foundation.groups[0];
 for(const basis of ['两人不再交接班','已取消的例会','仅在每周三开会','昨晚私下通话','二人仅是同事','两人准备同住','两人是上下级']){
  const group={...g,description:basis};
  const routines=['同岗','同住','交接','通话','议事'].map(kind=>({kind,personIds:['a','b'],basis}));
  assert.equal(readClimate({tone:'不明',routines},group).routines.length,0);
 }
 assert.equal(readClimate({tone:'不和',basis:'根本没有这句话'},g),undefined);
 assert.equal(readClimate({tone:'融洽',basis:'从来相处融洽'},{...g,description:'他暗自觉得大家从来相处融洽。'}),undefined);
});

test('omitted legacy climates are completed once from separate circle profiles with no private context',async()=>{
 const {completeCircleReview}=await import('./circle-life.ts');
 const f=example();
 f.state.foundation.groups[0].description+='私信里写着藏宝地点。';
 f.state.events.push({id:'secret',description:'家门密码',participantIds:['a'],sources:[]});
 const model={request:async({task,input})=>{
   assert.equal(task,'atmosphere');
   assert.doesNotMatch(JSON.stringify(input),/家门密码|藏宝地点|院里风声/);
   assert.equal(input.circleProfiles.length,2);
   return {circleClimates:[{circle:1,climate},{circle:2,climate}],circleCues:[{circle:1,tone:'不和'}]};
 }};
 const changes=await completeCircleReview(f.people,f.state,[],model);
 assert.equal(changes[0].climate.tone,'融洽');
 assert.equal(changes[1].climate.assessment,'unanswered');
 assert.equal(changes[0].signal,undefined);
 f.state.foundation=applyCircleChanges(f.state.foundation,changes);
 await completeCircleReview(f.people,f.state,[],{request:()=>assert.fail('already assessed')});
 assert.ok(view(f,0).mood.length);assert.equal(view(f,3).mood.length,0);
 assert.doesNotMatch(JSON.stringify(view(f,0)),/棋社|藏宝地点|队员们相处/);
});


test('QQJ live regular pairs are checked against names, membership and current counterevidence without sharing profile text',async()=>{
 const f=example();
 f.state.life={lastConsidered:{},opportunityMinutes:{a:500,b:500},intentions:{},seenMedia:{}};
 const relations='与小雨每天交班，柜子红色。';
 f.people[0].profilePresentationSource={relations,personality:'心里想辞职'};
 assert.equal(planLife(f).stats.routineCandidates,1);
 for(let n=0;n<50&&!planLife(f).stats.routineMatches;n++)f.state.scopeId='profile'+n;
 assert.equal(planLife(f).stats.routineMatches,1);
 await runLifeTurn(f,opts(async({input})=>{
   assert.deepEqual(input.people.map(p=>p.id),['a','b']);
   assert.doesNotMatch(JSON.stringify(input),/红色|辞职|交班|前台/);
   return {quietReason:'错过'};
 }));
 f.people[1].profilePresentationSource={relations:'与青禾不再交班。'};
 assert.equal(planLife(f).stats.routineCandidates,0);
 f.people[1].profilePresentationSource=undefined;
 for(const text of ['小雨是同事','听说小雨每天交班','私下与小雨每天交班','与小雨、若水每天交班','与小山每天交班','曾经与小雨每天交班','与小雨每周三开会']){
   f.people[0].profilePresentationSource.relations=text;
   assert.equal(planLife(f).stats.routineCandidates,0,text);
 }
 f.people[0].profilePresentationSource.relations=relations;
 f.people[2].aliases=['小雨'];
 assert.equal(planLife(f).stats.routineCandidates,0);
});
