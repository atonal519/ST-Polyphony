import '../../scripts/source-loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const {runLifeTurn,personalView,lifeJobs}=await import('./life-turn.ts');
const {createEmptyState}=await import('../domain/world-state.ts');
const {reviewScene,unreadTurns,consumedText,boundedStory}=await import('./scene-review.ts');
const {createQQJWorld}=await import('../sources/qqj-world.ts');

function fixture(...due){
 const people=['a','b','c'].map(id=>({id,displayName:id.toUpperCase(),aliases:[],description:'邻居',source:{kind:'plugin',id,label:id}}));
 const state={...createEmptyState('q'),automaticDevelopmentEnabled:true,processedThroughSeq:3,storyTime:{text:'2026-05-12T09:00'},
  foundation:{people:[],relations:[],groups:[{id:'g',name:'小区',members:people.map(p=>({personId:p.id})),sources:[]}]},
  activities:[{id:'hide',participantIds:['a'],status:'active',description:'把蓝瓷瓶藏好',sources:[]}],
  events:[{id:'secret',participantIds:['a'],description:'信在蓝瓷瓶',visibility:'private',sources:[]},
   {id:'msg',participantIds:['a','b'],description:'甲告诉乙：有封信',visibility:'private',sources:[]}],
  knowledge:[{personId:'b',eventId:'secret',reason:'有封信',viaEventId:'msg',fromPersonId:'a',sources:[]}]};
 const story={status:'ready',throughSeq:4,turns:[{seq:4,isUser:false,text:'甲私下藏起蓝瓷瓶。公示栏写着明天停水。'}]};
 const scene={stages:[{key:'now',sourceSeqs:[4],onstagePersonIds:[],offstagePersonIds:[]}],publicTurns:[],currentClock:'2026-05-12T10:00'};
 const prepared={currentClock:scene.currentClock,materials:[{routerText:'全知摘要蓝瓷瓶',materials:people.map(({id})=>({personId:id,stateText:'状态'+id,memoryText:'私念'+id}))}]};
 return {state,people,initial:false,scene,story,scheduled:new Set(due),prepared};
}
const options=(request,other={})=>({model:{request},materials:{readForQuestion:()=>assert.fail()},progress:{replies:new Map()},...other});

test('private, reported, unknown and a shared encounter have distinct wire payloads',async()=>{
 const f=fixture('a','b','c'),calls=[];
 const out=await runLifeTurn(f,options(async({input})=>{
  calls.push(input);return {events:[{description:'强行替他人决定',participantIds:['c','a']}],quietReason:'平静'};
 }));
 assert.equal(out.state.events.length,2);assert.equal(out.state.processedThroughSeq,4);
 const [a,b,c]=['a','b','c'].map(id=>JSON.stringify(calls.find(call=>call.people[0].id===id)));
 assert.match(a,/蓝瓷瓶/);assert.match(b,/有封信/);assert.doesNotMatch(b,/蓝瓷瓶|私念a|私念c/);
 assert.doesNotMatch(c,/有封信|蓝瓷瓶|私念a|私念b|全知摘要|secret/);
 assert.doesNotMatch(JSON.stringify(personalView(f,{actors:f.people})),/有封信|蓝瓷瓶|私念|全知摘要/);
 f.state.events[1].correction={byEventId:'x',reason:'未传达'};
 assert.equal(personalView(f,{actors:[f.people[1]]}).reports.length,0);
});
test('transfer only receives an accepted statement next round; arbitrary ids and forged writes are rejected',async()=>{
 const f=fixture('a','b','c'),out=await runLifeTurn(f,options(async({input})=>{
  const id=input.people[0].id;
  return id==='b'?{deliveries:[{eventId:'secret',toPersonId:'c',claim:'听说有信'},{eventId:'invented',toPersonId:'c',claim:'假的'}],
   plans:[{text:'去邮局'}],events:[{key:'x',description:'越权',participantIds:['a']}]}:{quietReason:'没有变化'};
 }));
 assert.equal(out.state.knowledge.length,2);assert.equal(out.state.events.length,3);
 const c=personalView({...f,state:out.state},{actors:[f.people[2]]});
 assert.equal(c.reports[0].claim,'听说有信');
 assert.doesNotMatch(JSON.stringify(c),/蓝瓷瓶|假的|去邮局/);
 assert.equal(out.state.life.intentions.b[0].text,'去邮局');
});
test('separate workers share one cutoff, resume only the failed actor, and reject a missing scene',async()=>{
 const f=fixture('a','b','c'),sent=[];
 let fail=true;
 const opts=options(async({input})=>{const id=input.people[0].id;sent.push(id);if(fail&&id==='b')throw Error('timeout');return {quietReason:'平静'};});
 await assert.rejects(runLifeTurn(f,opts),/timeout/);assert.equal(f.state.processedThroughSeq,3);
 fail=false;await runLifeTurn(f,opts);assert.equal(sent.filter(id=>id==='a').length,1);assert.equal(sent.filter(id=>id==='b').length,2);
 await assert.rejects(reviewScene(f,{request:async()=>({stages:[]})}),/在场/);
 const scene=await reviewScene(f,{request:async()=>({stages:f.scene.stages,publicQuotes:[{seq:4,quote:'蓝瓷瓶',visibility:'public'},{seq:4,quote:'明天停水',visibility:'public'}]})});
 assert.equal(scene.publicTurns[0].text,'明天停水');
});
test('verified persona and NPC use identical scene and time gates; only a deadline wakes a quiet interval',()=>{
 const f=fixture();f.people[0]={...f.people[0],id:'persona:["q"]',specialRole:'user'};
 f.scene.currentClock=f.state.storyTime.text;
 assert.equal(lifeJobs(f).length,0);
 f.scheduled.add(f.people[0].id);assert.equal(lifeJobs(f)[0].actors[0].id,f.people[0].id);
 f.scene.stages[0].onstagePersonIds=[f.people[0].id];assert.equal(lifeJobs(f).length,0);
});
test('a reader chooses a medium before seeing its content, no mass delivery',async()=>{
 const f=fixture('b','c'),repo={list:async()=>({refs:[{medium:'广播',recordId:'r',count:1,throughSeq:2}]}),read:async()=>[{recordId:'r',entries:[{body:'今晚下雪',source:'天气台'}]}]};
 const out=await runLifeTurn(f,options(async({input})=>{assert.doesNotMatch(JSON.stringify(input),/今晚下雪/);return input.people[0].id==='c'?{readMedium:'广播'}:{quietReason:'没有读广播'};},{repo}));
 assert.match(out.state.events.at(-1).description,/今晚下雪/);assert.deepEqual(out.state.events.at(-1).participantIds,['c']);
});
test('one continuation suffix, bounded ranges, no discarded AI messages',()=>{
 const old={seq:2,isUser:false,text:'旧段'};const next={...old,text:'旧段接着写'};
 assert.equal(unreadTurns([next],consumedText(old))[0].text,'接着写');
 assert.deepEqual(unreadTurns([next],consumedText(next)),[]);
 const turns=Array.from({length:50},(_,i)=>({...old,seq:i+1}));const out=[];
 while(turns.length){const part=boundedStory({turns});assert.ok(part.turns.length<=8);out.push(...part.turns);turns.splice(0,part.turns.length);}
 assert.deepEqual(out.map(t=>t.seq),Array.from({length:50},(_,i)=>i+1));
});
test('QQJ is mandatory; bind by host and world id, never infer user via same name, calendar cannot grant knowledge',async()=>{
 const globals={},host={chatId:'h',name1:'小明',powerUserSettings:{persona_description:'人设'}};
 const world=createQQJWorld({getGlobals:()=>globals,getContext:()=>host});assert.equal(world.people.readPeople().scopeId,null);
 const identity={hostChatId:'h',qqjChatId:'q'};
 const bridge=globals.qqj_v3_public_bridge_v1={kind:'qqj-public-memory-bridge',schemaVersion:1,getStatus:()=>({status:'ready',identity}),
  getReadiness(){},subscribeReadiness(){},getSnapshot(){},readContext(){},getPeopleSnapshot:()=>({status:'ready',identity,people:{status:'ready',items:[{entityId:'a',displayName:'小明'}]}}),
  readWorldInfo:async()=>({status:'ready',identity,worldbook:[{uid:'允许书::1',content:'小区'}]})};
 const people=world.people.readPeople().people;assert.equal(people.length,2);assert.notEqual(people[0].id,people[1].id);assert.equal(people[1].qqjPersonId,undefined);
 assert.equal((await world.settings.read()).books[0].name,'允许书');
 const matter={currentEventId:'e',scheduledTime:'帝历1032年10月30日早上六点半',status:'planned',following:true,people:[{entityId:'a'}],description:'收好蓝瓷瓶'};
 const events=[{id:'old',sourceMessageIndex:2,scheduledTime:'帝历1032年10月29日 21:20',people:matter.people},{id:'e',sourceMessageIndex:3}];
 globals.qqj_qianshi_backend_v1={schemaVersion:1,kind:'qqj-qianshi-backend-bridge',getSnapshot:()=>({status:'ready',identity,events,matters:[matter]})};
 const due=(from='06:25',to='06:30',through=5)=>world.scheduled('q',through,'帝历1032年10月30日 '+from,'帝历1032年10月30日 '+to);
 assert.deepEqual(world.scheduled('q',4,'帝历1032年10月29日 21:15','帝历1032年10月29日 21:25'),[]);
 assert.deepEqual(due(),[{at:'帝历1032年10月30日 06:30',personIds:[people[0].id],description:'收好蓝瓷瓶'}]);
 assert.deepEqual(due('06:25','06:40',3),[]);
 assert.deepEqual(due('06:30','06:40'),[]);
 for(const status of ['completed','cancelled','occurred']){matter.status=status;assert.deepEqual(due(),[]);}
 matter.status='inProgress';matter.following=false;assert.deepEqual(due(),[]);
 matter.following=true;matter.scheduledTime='帝历1032年10月30日下午三点一刻';
 assert.deepEqual(due(),[]);assert.equal(due('15:00','15:15').length,1);
 const prose=world.scheduled('q',5,'帝历1032年10月30日 15:00',null);
 assert.equal(prose.length,1);
 const f=fixture();f.people[0].qqjPersonId=people[0].id;
 const review=endClock=>reviewScene({...f,dueMatters:prose},{request:async()=>({stages:f.scene.stages,endClock})});
 assert.deepEqual((await review('次日清晨')).duePersonIds,[]);
 assert.deepEqual((await review('帝历1032年10月30日 15:10')).duePersonIds,[]);
 assert.deepEqual((await review('帝历1032年10月30日下午三点一刻')).duePersonIds,['a']);
 matter.scheduledTime='帝历1032年11月1日早上六点半';
 const across=world.scheduled('q',5,'帝历1032年10月31日 09:00','帝历1032年11月3日 06:05');
 assert.deepEqual(across,[{at:'帝历1032年11月1日 06:30',personIds:[people[0].id],description:'收好蓝瓷瓶'}]);
 assert.deepEqual(world.scheduled('q',5,across[0].at,'帝历1032年11月3日 06:05'),[]);
 matter.scheduledTime='帝历1032年10月30日下午三点一刻';
 matter.currentEventId=null;assert.deepEqual(due('15:00','15:15'),[]);
 host.chatId='other';assert.equal(world.scope(),null);host.chatId='h';delete bridge.readContext;assert.throws(()=>world.check('q'),/千千结/);
});

test('revocation removes a delivered statement and cannot turn the transfer into firsthand evidence',async()=>{
 const f=fixture();
 f.state.knowledge[0].correction={treatment:'invalidated',byEventId:'undo',reason:'未送达'};
 const b=personalView(f,{actors:[f.people[1]]});
 assert.deepEqual(b.direct,[]);assert.deepEqual(b.reports,[]);
 const result=await runLifeTurn(f,options(async({input})=>({deliveries:input.people[0].id==='b'?
  [{eventId:'msg',toPersonId:'c',claim:'有封信'},{eventId:'secret',toPersonId:'c',claim:'有封信'}]:[]})));
 assert.equal(result.state.events.length,2);
 delete f.state.knowledge[0].correction;
 f.scene.calibration={knowledgeCorrections:[{personId:'b',eventId:'secret'}]};
 assert.deepEqual(personalView(f,{actors:[f.people[1]]}).reports,[]);
});

test('shared activities have one public view and a relationship requires an accepted common event',async()=>{
 const f=fixture();
 f.state.activities.push({id:'both',participantIds:['a','b'],status:'active',description:'其中甲私下藏好蓝瓷瓶',sources:[]});
 f.state.life={lastConsidered:{},intentions:{},seenMedia:{},opportunityMinutes:{a:90,b:90}};
 const calls=[];
 const result=await runLifeTurn(f,options(async({input})=>{
   calls.push(input);
   if(input.people.length===1)return {quietReason:'照常'};
   assert.doesNotMatch(JSON.stringify(input),/蓝瓷瓶|有封信|私念|全知摘要/);
   const pair={fromPersonId:'a',toPersonId:'b',fromRole:'搭档',toRole:'搭档'};
   return {events:[{key:'together',activityId:'both',description:'两人一起搭好了棚子',participantIds:['a','b'],publicCue:'一起搭好了棚子'}],
    relations:[{...pair,basisEventIds:['together']},{...pair,basisEventIds:['secret'],fromRole:'知情人'}]};
 }));
 assert.equal(calls.filter(row=>row.people.some(p=>['a','b'].includes(p.id))).length,1);
 assert.equal(result.state.events.at(-1).publicCue,'一起搭好了棚子');
 assert.equal(result.state.foundation.relations.length,1);
 assert.equal(result.state.foundation.relations[0].fromRole,'搭档');
});
test('self contacts, duplicate recipients, and fabricated knowledge cannot create a second action',async()=>{
 const f=fixture('a');f.state.life={lastConsidered:{},intentions:{a:[{toPersonId:'a',text:'自己联系自己'}]},seenMedia:{}};
 assert.ok(lifeJobs(f).every(job=>job.actors.length===1));
 const out=await runLifeTurn(f,options(async({input})=>input.people[0].id!=='a'?{quietReason:'平静'}:{
   events:[{description:'非法',participantIds:['a'],usesKnowledge:'missing'}],
   deliveries:['a','b','c','c'].map(toPersonId=>({eventId:'secret',toPersonId,claim:'通知一次'}))
 }));
 assert.equal(out.state.knowledge.length,2);assert.equal(out.state.events.length,3);
 assert.equal(out.state.knowledge.at(-1).personId,'c');
});
test('an inactive persona is not revived by old saved profiles',async()=>{
 const {mergeWorldPeople}=await import('../domain/world-foundation.ts');
 const f=fixture(),id='persona:old';
 f.state.foundation.people=[{id,name:'同名',aliases:[],sources:[]}];
 assert.ok(!mergeWorldPeople([...f.people,{...f.people[0],id:'persona:new',displayName:'同名',specialRole:'user'}],f.state).some(p=>p.id===id));
});


test('18 comparable people rotate in three long intervals, and independent appointments are admitted together',async()=>{
 const f=fixture();
 f.people=Array.from({length:18},(_,i)=>({...f.people[0],foundationFields:{interests:'练习小提琴'},id:'actor-'+i,displayName:'邻居'+i}));
 const seen=new Set();
 for(let step=0;step<3;step++){
   f.story.throughSeq=f.story.turns[0].seq=4+step;f.scene.stages[0].sourceSeqs=[4+step];
   f.scene.currentClock=new Date(Date.UTC(2026,4,12,17+step*3)).toISOString().slice(0,16);
   const out=await runLifeTurn(f,options(async({input})=>{
     const id=input.people[0].id;assert.equal(seen.has(id),false);seen.add(id);return {quietReason:'日常'};
   }));
   f.state=out.state;
 }
 assert.equal(seen.size,18);
 f.scene.currentClock='2026-05-13T10:00';
 for(const p of f.people)f.state.life.intentions[p.id]=[{text:'备货',at:'2026-05-13T07:30'}];
 assert.equal(lifeJobs(f).length,18);
 let active=0,peak=0,done=0;
 f.story.throughSeq=f.story.turns[0].seq=10;f.scene.stages[0].sourceSeqs=[10];
 await runLifeTurn(f,options(async()=>{peak=Math.max(peak,++active);await new Promise(resolve=>setImmediate(resolve));active--;done++;return {quietReason:'照常'};}));
 assert.equal(peak,3);assert.equal(done,18);
});
test('short turns accumulate story time without rerolling ordinary events, while due matters still proceed',async()=>{
 const f=fixture();const quiet=options(async()=>assert.fail('three minutes do not justify a new ordinary action'));
 for(let i=1;i<=3;i++){
  f.scene.currentClock='2026-05-12T09:0'+i;
  f.story.throughSeq=f.story.turns[0].seq=3+i;f.scene.stages[0].sourceSeqs=[3+i];
  f.state=(await runLifeTurn(f,quiet)).state;
 }
 f.scheduled.add('c');assert.deepEqual(lifeJobs(f).map(j=>j.actors[0].id),['c']);
 f.scheduled.clear();f.scene.currentClock='2026-05-12T09:05';assert.equal(lifeJobs(f).length,0);
 f.scene.currentClock=null;f.scene.brief=true;assert.equal(lifeJobs(f).length,0);
});
test('archive cutoffs require a unique final memory anchor, even when earlier source floors were compacted',async()=>{
 const {boundContextReads}=await import('../sources/qqj-context-boundary.ts');
 const snapshot={status:'ready',identity:{qqjChatId:'q'},memory:{floors:[{floorId:'last',messageIndex:3},{floorId:'future',messageIndex:5}]}};
 const read=ids=>boundContextReads([{routerText:'',coverage:{},materials:[{refs:[{memoryId:'m',floorIds:ids}],sources:[],stateText:'',memoryText:'- 亲历（AI #3；记忆 m）：收到了回信'}]}],snapshot,4,'q')[0].materials[0].memoryText;
 assert.match(read(['old','last']),/收到了回信/);
 assert.equal(read(['last','unknown']),'');assert.equal(read(['old','future']),'');assert.equal(read(['future','last']),'');
 snapshot.memory.floors.push({floorId:'last',messageIndex:4});assert.equal(read(['old','last']),'');
});
test('persona author notes cannot enter a personal turn, and updated clock headers preserve only the new narrative',()=>{
 const f=fixture(),p={...f.people[0],specialRole:'user',id:'persona:bound',profileReferenceDescription:'本人尚不知蓝瓷瓶的存在。'};
 assert.doesNotMatch(JSON.stringify(personalView(f,{actors:[p]})),/蓝瓷瓶/);
 const old={seq:3,isUser:false,text:'故事时间参考：<!-- QQJ-end 2026-05-12T09:00 -->\n\n甲说完。'};
 const next={...old,text:old.text.replace('09:00','09:20')+'乙出门。'};
 const suffix=unreadTurns([next],consumedText(old))[0].text;
 assert.match(suffix,/09:20/);assert.match(suffix,/乙出门/);assert.doesNotMatch(suffix,/甲说完/);
});


test('a mutually planned call can happen when due, and a private joint event stays with both witnesses',async()=>{
 const f=fixture(),at=f.scene.currentClock;
 f.state.life={lastConsidered:{},seenMedia:{},intentions:{a:[{text:'约好通话',at,toPersonId:'b'}],b:[{text:'约好通话',at,toPersonId:'a'}]}};
 const joint=lifeJobs(f).find(j=>j.actors.length===2);
 assert.ok(joint);
 const out=await runLifeTurn(f,options(async({input})=>input.people.length===1?{quietReason:'平静'}:{
  events:[{key:'e',participantIds:['a','b'],description:'两人商量好明天轮流值班'}]}));
 assert.equal(out.state.events.at(-1).visibility,'private');
 const next={...f,state:out.state};
 for(const p of f.people.slice(0,2))assert.match(JSON.stringify(personalView(next,{actors:[p]})),/明天轮流值班/);
 assert.doesNotMatch(JSON.stringify(personalView(next,{actors:[f.people[2]]})),/明天轮流值班/);
 const witness=out.state.knowledge.find(k=>k.personId==='b'&&k.eventId===out.state.events.at(-1).id);
 witness.correction={treatment:'invalidated',reason:'未参加'};
 assert.doesNotMatch(JSON.stringify(personalView(next,joint)),/明天轮流值班/);
});
test('the real wire codec uses local person aliases for known contacts and routes an accepted delivery back to its owner',async()=>{
 const {createModelRequester}=await import('../models/client.ts');
 const f=fixture('a','b','c'),wire=[];
 const model=createModelRequester({primary:{}},{async generate(_profile,messages){
   const req=JSON.parse(messages[1].content);wire.push(req);
   assert.deepEqual(req.people.map(p=>p.id),['P1']);
   if(req.people[0].name!=='B')return JSON.stringify({quietReason:'没有行动'});
   const toPersonId=req.contacts.find(p=>p.name==='C').personId;
   assert.match(toPersonId,/^P[23]$/);
   return JSON.stringify({deliveries:[{eventId:req.reports[0].id,toPersonId,claim:'听说有信'}]});
 }});
 const result=await runLifeTurn(f,options(null,{model}));
 assert.equal(wire.length,3);assert.equal(result.state.knowledge.at(-1).personId,'c');
 assert.equal(result.state.knowledge.at(-1).fromPersonId,'b');
});

test('a unique local exchange can deliver the spoken part in this round without exposing its private source',async()=>{
 const f=fixture('a','b','c');
 const result=await runLifeTurn(f,options(async({input})=>{
  const actor=input.people[0].id;
  if(actor==='c')return {quietReason:'平静'};
  return {events:[{key:'m',participantIds:[actor],description:actor==='a'?'甲从蓝瓷瓶取出信，通知乙来领取。':'乙请丙修灯。'}],
    deliveries:[{eventId:'m',toPersonId:actor==='a'?'b':'c',claim:actor==='a'?'可以来取信了。':'请来修灯。'}]};
 }));
 assert.equal(result.state.knowledge.length,3);
 const seen=f.people.map(p=>personalView({...f,state:result.state},{actors:[p]}));
 assert.equal(seen[1].reports.at(-1).claim,'可以来取信了。');
 assert.equal(seen[2].reports.at(-1).claim,'请来修灯。');
 assert.doesNotMatch(JSON.stringify(seen[1]),/蓝瓷瓶/);
 assert.doesNotMatch(JSON.stringify(seen[2]),/有封信|取信|蓝瓷瓶/);
 assert.notEqual(seen[1].reports.at(-1).id,seen[2].reports.at(-1).id);
});
test('an unconfirmed, rejected or ambiguous local exchange cannot grant knowledge',async()=>{
 const f=fixture('a');
 const result=await runLifeTurn(f,options(async({input})=>input.people[0].id!=='a'?{quietReason:'平静'}:{
   events:[{key:'m',description:'错人',participantIds:['b']},{key:'x',description:'只是计划',participantIds:['a'],status:'planned'},
     {key:'y',description:'两项同名',participantIds:['a']},{key:'y',description:'另一项',participantIds:['a']},
     {key:'z',description:'尚未收到',participantIds:['a']}],
   deliveries:['m','x','y','z'].map(eventId=>({eventId,claim:'隐私',toPersonId:'c',delivered:eventId!=='z'}))
 }));
 assert.equal(result.state.knowledge.length,1);assert.ok(!result.state.events.some(e=>e.description.includes('隐私')));
});
test('existing matters survive key/id confusion and omitted actors only on a uniquely owned update',async()=>{
 const f=fixture('a','b');
 const result=await runLifeTurn(f,options(async({input})=>input.people[0].id==='a'?
  {activities:[{key:'hide',description:'已收好',status:'waiting',participantIds:['a']},{id:'new',description:'未知事务',status:'active'}]}:
  {activities:[{id:'hide',description:'越权',status:'completed'}]}));
 assert.equal(result.state.activities.length,1);
 assert.equal(result.state.activities[0].description,'已收好');
 const next=await runLifeTurn(f,options(async({input})=>input.people[0].id==='a'?
  {activities:[{id:'hide',description:'等人来取',status:'waiting'}]}:{quietReason:'照常'}));
 assert.equal(next.state.activities[0].status,'waiting');
});
test('a copied sample floor never overrides a private sentence or an ambiguous story range',async()=>{
 const f=fixture();
 f.story.turns[0].text='他压低声音只对我说：“锁码是4827。” 公告写着明天停水。';
 const request=async({input})=>({stages:[{...f.scene.stages[0],sourceSeqs:input.story.map(t=>t.seq)}],
  publicQuotes:['明天停水','锁码是4827','未提及'].map(quote=>({visibility:'public',seq:1,quote}))});
 assert.equal((await reviewScene(f,{request})).publicTurns[0].text,'明天停水');
 f.story.turns.push({seq:5,isUser:false,text:'无关的一楼'});
 assert.deepEqual((await reviewScene(f,{request})).publicTurns.map(t=>t.text),['','']);
});

test('a due visit connects through an actual message without pooling either side’s private information',()=>{
 const f=fixture();
 f.state.events[1].description='甲告诉乙：来小卖店取信';
 f.state.knowledge[0].reason='来小卖店取信';
 f.state.life={intentions:{b:[{text:'带着私人凭证去取',at:'2026-05-12T09:45',place:'小卖店',toPersonId:'a'}]},seenMedia:{},lastConsidered:{}};
 const joint=()=>lifeJobs(f).find(j=>j.actors.length>1);
 const job=joint();assert.ok(job);
 const view=personalView(f,job);
 assert.deepEqual(view.sharedMessages,[{fromPersonId:'a',toPersonId:'b',claim:'来小卖店取信'}]);
 assert.doesNotMatch(JSON.stringify(view),/私人凭证|蓝瓷瓶|私念|全知摘要/);
 f.state.storyTime.text='2026-05-12T09:46';assert.equal(joint(),undefined);
 f.state.storyTime.text='2026-05-12T09:00';f.state.life.intentions.b[0].place='码头';assert.equal(joint(),undefined);
 f.state.life.intentions.b[0].place='小卖店';f.state.knowledge[0].correction={treatment:'invalidated',reason:'未传达'};
 assert.equal(joint(),undefined);assert.equal(personalView(f,job).sharedMessages,undefined);
});

test('joint wire has a dedicated contract and a one-sided invented location does not become shared history or consume rotation',async()=>{
 const {createModelRequester}=await import('../models/client.ts');
 for(const missed of [false,true]){
  const f=fixture(),at=f.scene.currentClock;
  f.state.life={lastConsidered:{a:2,b:2},seenMedia:{},intentions:{a:[{text:'私下收好信',at,toPersonId:'b'}],b:[{text:'去拿信',at,toPersonId:'a'}]}};
  const model=createModelRequester({primary:{}},{async generate(_profile,messages){
   const req=JSON.parse(messages[1].content);
   if(req.people.length===1)return JSON.stringify({quietReason:'没有行动'});
   assert.match(messages[0].content,/共同互动/);
   assert.deepEqual(req.jointParticipantIds,['P1','P2']);
   assert.equal(req.personal,undefined);assert.equal(req.plans,undefined);assert.equal(req.media,undefined);
   assert.deepEqual(req.sharedMessages,[{fromPersonId:'P1',toPersonId:'P2',claim:'有封信'}]);
   assert.equal(req.confirmedVisit,undefined);
   assert.doesNotMatch(JSON.stringify(req),/蓝瓷瓶|私下收好信|私念/);
   return JSON.stringify(missed?{events:[],quietReason:'没能见上面'}:{
    events:[{key:'e1',participantIds:['P1'],description:'信在抽屉里，等人来取。'}],
    activities:[{key:'a1',participantIds:['P1'],description:'在店里等待',status:'active'}]});
  }});
  const result=await runLifeTurn(f,options(null,{model}));
  assert.equal(result.state.events.length,2);assert.equal(result.state.activities.length,1);
  assert.equal(result.state.life.lastConsidered.a,missed?4:2);
  assert.equal(result.state.life.lastConsidered.b,missed?4:2);
 }
});

function advance(f,out,time){
 f.state=JSON.parse(JSON.stringify(out.state));
 const seq=f.state.processedThroughSeq+1;
 f.story.throughSeq=f.story.turns[0].seq=seq;f.scene.stages[0].sourceSeqs=[seq];
 f.prepared.currentClock=f.scene.currentClock=time;
}
test('a received request survives a turn onstage, allows a reply and never shares the underlying event',async()=>{
 const f=fixture('a');
 const out=await runLifeTurn(f,options(async({input})=>input.people[0].id==='a'?{
  events:[{key:'e',description:'翻过账本，决定让乙来领信',participantIds:['a']}],
  deliveries:[{eventId:'e',toPersonId:'b',claim:'请来小卖店领信'}]}:{quietReason:'照常'}));
 advance(f,out,'2026-05-12T10:01');f.scheduled.clear();
 assert.deepEqual(personalView(f,{actors:[f.people[0]]}).sent.at(-1),{toPersonId:'b',claim:'请来小卖店领信'});
 f.scene.stages[0].onstagePersonIds=['b'];
 const second=await runLifeTurn(f,options(async()=>assert.fail('the recipient belongs to the foreground')));
 advance(f,second,'2026-05-12T10:02');
 f.scene.stages[0].onstagePersonIds=[];f.scene.stages[0].offstagePersonIds=['b'];
 const seen=[];
 const third=await runLifeTurn(f,options(async({input})=>{
  seen.push(input.people[0].id);
  assert.equal(input.reports.at(-1).new,true);
  assert.doesNotMatch(JSON.stringify(input),/账本|蓝瓷瓶/);
  return {events:[{key:'e',description:'从衣兜里摸出快递单，给甲回话。',participantIds:['b']}],
   deliveries:[{eventId:'e',toPersonId:'a',claim:'十一点再来'}]};
 }));
 assert.deepEqual(seen,['b']);
 advance(f,third,'2026-05-12T10:03');
 assert.deepEqual(lifeJobs(f).flatMap(j=>j.actors.map(a=>a.id)),['a']);
 const reply=personalView(f,{actors:[f.people[0]]});
 assert.equal(reply.reports.at(-1).claim,'十一点再来');
 assert.doesNotMatch(JSON.stringify(reply),/快递单/);
 assert.doesNotMatch(JSON.stringify(personalView(f,{actors:[f.people[2]]})),/快递单|来小卖店|十一点再来/);
});
test('a witnessed handoff retires only its own visit, then lets the sender finish the private waiting matter',async()=>{
 const f=fixture();
 f.state.events[1].description='甲说：来小卖店取信';f.state.knowledge[0].reason='来小卖店取信';
 const visit={text:'独自带凭证来',place:'小卖店',toPersonId:'a',at:'2026-05-12T09:30'};
 const later={text:'晚点去散步',at:'2026-05-12T16:00'};
 f.state.life={lastConsidered:{},intentions:{b:[visit,later]},seenMedia:{}};
 const joint=lifeJobs(f).find(j=>j.invitationId);
 const view=personalView(f,joint);
 assert.equal(view.chance,personalView(f,joint).chance);
 assert.doesNotMatch(JSON.stringify(view),/独自|散步|蓝瓷瓶/);
 const first=await runLifeTurn(f,options(async({input})=>input.people.length===2?{
  events:[{key:'handoff',description:'两人在店门口碰面。乙收下了挂号信。',publicCue:'两人在店门口碰面。',participantIds:['a','b']}]}:{quietReason:'平静'}));
 advance(f,first,'2026-05-12T10:01');
 assert.deepEqual(f.state.life.intentions.b,[later]);
 assert.equal(f.state.activities[0].status,'active');
 assert.equal(personalView(f,{actors:[f.people[0]]}).direct.at(-1).new,true);
 assert.doesNotMatch(JSON.stringify(personalView(f,{actors:[f.people[2]]})),/挂号信/);
 const second=await runLifeTurn(f,options(async({input})=>{
   if(input.people[0].id!=='a')return {quietReason:'平静'};
   assert.match(input.direct.at(-1).description,/收下了挂号信/);
   return {activities:[{id:'hide',status:'completed',description:'已交给本人'}]};
 }));
 assert.equal(second.state.activities[0].status,'completed');
 assert.deepEqual(second.state.life.pending,{});
});
test('a miss gets one personal reconsideration, no invented encounter and no repeated urgent calls',async()=>{
 const f=fixture(),at=f.scene.currentClock;
 f.state.life={lastConsidered:{},intentions:{a:[{text:'见面',at,toPersonId:'b'}],b:[{text:'见面',at,toPersonId:'a'}]},seenMedia:{}};
 const first=await runLifeTurn(f,options(async()=>({quietReason:'未能碰面'})));
 advance(f,first,'2026-05-12T10:01');
 assert.equal(f.state.events.length,2);
 assert.deepEqual(lifeJobs(f).map(j=>j.actors.length),[1,1]);
 const second=await runLifeTurn(f,options(async({input})=>{
   assert.equal(input.plans[0].review,'pending');
   return {quietReason:'暂时不处理'};
 }));
 advance(f,second,'2026-05-12T10:02');
 assert.equal(lifeJobs(f).length,0);
});
test('public reaction and announcement can both reach taste without the private sentence between them',async()=>{
 const f=fixture(),quotes=['公示栏贴出停电公告。','她压低声音说密码是4827。','楼下邻居纷纷公开抱怨。'];
 f.story.turns[0].text=quotes.join('');
 const result=await reviewScene(f,{request:async()=>({stages:f.scene.stages,publicQuotes:quotes.map(quote=>({quote,seq:4,visibility:'public'}))})});
 assert.equal(result.publicTurns[0].text,quotes[0]+'\n'+quotes[2]);
});

test('a burst of mail is read in bounded batches without losing the oldest or duplicating the newest',async()=>{
 const f=fixture(),pending=[];
 f.state.events=[];f.state.knowledge=[];
 for(let i=0;i<15;i++){
   const id='note-'+i,viaEventId='receipt-'+i,reason='消息-'+i;
   f.state.events.push({id,description:'秘密原件-'+i,participantIds:['a'],sources:[]},
     {id:viaEventId,description:'甲告诉乙：'+reason,participantIds:['a','b'],visibility:'private',sources:[]});
   f.state.knowledge.push({personId:'b',fromPersonId:'a',eventId:id,reason,viaEventId,sources:[]});
   pending.push(viaEventId);
 }
 f.state.life={pending:{b:pending},lastConsidered:{},intentions:{},seenMedia:{}};
 f.scene.currentClock='2026-05-12T09:01';
 const fresh=[];
 for(let i=0;i<2;i++){
   const result=await runLifeTurn(f,options(async({input})=>{
     assert.equal(input.people[0].id,'b');
     assert.doesNotMatch(JSON.stringify(input),/秘密原件/);
     assert.ok(input.reports.length<=12);
     fresh.push(...input.reports.filter(r=>r.new).map(r=>r.claim));
     return {quietReason:'收到消息'};
   }));
   advance(f,result,'2026-05-12T09:0'+(i+2));
 }
 assert.deepEqual(fresh,Array.from({length:15},(_,i)=>'消息-'+i));
 assert.equal(lifeJobs(f).length,0);
});

test('a private deadline cannot be repeatedly displaced by some other shared matter',async()=>{
 const f=fixture();
 f.scene.currentClock='2026-05-12T09:01';
 f.state.activities.push({id:'shared',status:'active',description:'丙负责看柜台',participantIds:['a','c'],sources:[]});
 f.state.life={intentions:{a:[{text:'独自回信',at:f.scene.currentClock}]},lastConsidered:{},seenMedia:{}};
 const first=await runLifeTurn(f,options(async({input})=>{
   assert.deepEqual(input.people.map(p=>p.id),['a']);
   assert.equal(input.plans[0].text,'独自回信');return {quietReason:'没有新的变化'};
 }));
 advance(f,first,f.scene.currentClock);
 assert.deepEqual(lifeJobs(f),[]);
});
test('a mere mention, a different invitation id or a later cancellation cannot summon a visitor',()=>{
 const f=fixture(),plan={text:'看情况再去',place:'小卖店',at:f.scene.currentClock,toPersonId:'a'};
 f.state.life={intentions:{b:[plan]},lastConsidered:{},seenMedia:{}};
 const joint=()=>lifeJobs(f).find(j=>j.actors.length>1);
 const say=text=>{f.state.events[1].description='甲说：'+text;f.state.knowledge[0].reason=text;};
 say('小卖店今天涨价');assert.equal(joint(),undefined);
 say('九点来小卖店取信');assert.equal(joint().invitationId,'secret');
 plan.invitationId='another';assert.equal(joint(),undefined);
 plan.invitationId='secret';
 f.state.events.push({id:'later',description:'决定撤销',participantIds:['a'],sources:[]},
   {id:'cancel',description:'甲说：今天取消',participantIds:['a','b'],sources:[],visibility:'private'});
 f.state.knowledge.push({personId:'b',fromPersonId:'a',eventId:'later',viaEventId:'cancel',reason:'今天取消',sources:[]});
 assert.equal(joint(),undefined);
});
test('a legacy private group event grants at most the recorded literal observation',()=>{
 const f=fixture();
 f.state.events.push({id:'legacy',participantIds:['a','b'],description:'乙接过信，甲暗想把钥匙藏到桥下。',visibility:'private',sources:[]});
 const k={personId:'b',eventId:'legacy',reason:'乙接过信',sources:[]};
 f.state.knowledge.push(k);
 const read=()=>personalView(f,{actors:[f.people[1]]});
 assert.equal(read().direct.at(-1).description,'乙接过信');
 assert.doesNotMatch(JSON.stringify(read()),/桥下/);
 k.reason='据称知道';
 assert.doesNotMatch(JSON.stringify(read()),/桥下|接过信/);
});

test('two articles in one issue are independently read, only after choosing and only by that reader',async()=>{
 const f=fixture('b','c');
 let reads=0;
 const ref={medium:'传闻',recordId:'issue',count:2,throughSeq:3};
 const repo={list:async()=>({refs:[ref]}),read:async()=>{reads++;return [{recordId:'issue',entries:[
   {body:'搭伙摆摊？',source:'门房',rumor:{observation:'一起搭棚。',basisEventId:'source-a'}},
   {body:'难道要合唱？',source:'茶摊',rumor:{observation:'一起听歌。',basisEventId:'source-b'}}
 ]}];}};
 for(let i=0;i<3;i++){
   const out=await runLifeTurn(f,options(async({input})=>{
    if(input.people[0].id!=='c'){
     assert.doesNotMatch(JSON.stringify(input),/搭伙摆摊|难道要合唱|source-a|source-b/);
     return {quietReason:'没来得及读'};
    }
    assert.deepEqual(input.media,i<2?['传闻']:[]);
    assert.doesNotMatch(JSON.stringify(input),/source-a|source-b/);
    return {readMedium:'传闻'};
   },{repo}));
   advance(f,out,'2026-05-12T1'+(i+1)+':00');
 }
 assert.equal(reads,2);
 const read=f.state.events.filter(e=>e.publication);
 assert.equal(read.length,2);
 assert.deepEqual(read.map(e=>e.publication.entryIndex).sort(),[0,1]);
 assert.deepEqual(read.map(e=>e.publication.basisEventId).sort(),['source-a','source-b']);
 assert.ok(read.every(e=>e.visibility==='private'&&e.participantIds.join()==='c'&&e.description.includes('猜测')));
 assert.deepEqual(Object.keys(f.state.life.seenMedia),['c']);
});
test('one actual intermediary can carry a report across circles, never the private source or a new invitation',async()=>{
 const f=fixture('b','c');
 const group=(id,pair)=>({id,name:id,members:pair.map(personId=>({personId})),sources:[]});
 f.state.foundation.groups=[group('east',['a','b']),group('west',['b','c'])];
 f.state.developmentAtmospheres=f.state.foundation.groups.map((g,i)=>({id:g.id,title:g.name,description:'幕后' +g.id,
   circleRef:'foundation:group:'+g.id,personIds:g.members.map(m=>m.personId),basisEventIds:[],sources:[],
   emotion:{values:{worry:i?9:32},throughSeq:3,stimulusRefs:[],severity:'ordinary',ongoing:false}}));
 const aView=personalView(f,{actors:[f.people[0]]});
 assert.ok(!aView.contacts.some(c=>c.personId==='c'));
 const bView=personalView(f,{actors:[f.people[1]]});
 assert.equal(bView.mood.length,2);
 for(const [id,worry] of [['a',32],['c',9]]){
  const [circle]=bView.contacts.find(p=>p.personId===id).circles;
  assert.equal(bView.mood.find(row=>row.circle===circle).values.worry,worry);
 }
 assert.doesNotMatch(JSON.stringify(bView),/幕后|蓝瓷瓶/);
 const first=await runLifeTurn(f,options(async({input})=>{
   if(input.people[0].id==='b')return {deliveries:[{toPersonId:'c',eventId:'secret',claim:'听说来小卖店取信'}]};
   if(input.people[0].id==='c')assert.doesNotMatch(JSON.stringify(input),/取信|有封信|蓝瓷瓶/);
   return {quietReason:'无事'};
 }));
 advance(f,first,'2026-05-12T10:20');
 const transfer=f.state.knowledge.find(k=>k.personId==='c');
 assert.equal(transfer.previousViaEventId,'msg');
 const cView=()=>personalView(f,{actors:[f.people[2]]});
 assert.equal(cView().reports[0].relayed,true);
 assert.doesNotMatch(JSON.stringify(cView()),/蓝瓷瓶|有封信|幕后|previousViaEventId/);
 f.state.events.find(e=>e.id==='msg').correction={byEventId:'fix',reason:'并未传达'};
 assert.deepEqual(cView().reports,[]);
});
test('retained reports can be remembered but cannot summon a meeting or create an invalid downstream transfer',async()=>{
 const f=fixture(),at=f.scene.currentClock;
 f.state.knowledge[0].reason='来小卖店取信';
 f.state.events[1].description='甲说：来小卖店取信';
 f.state.events[0].correction={byEventId:'fix',reason:'没有这封信'};
 f.state.knowledge[0].correction={treatment:'retained-report',byEventId:'fix',reason:'确实听说过'};
 f.state.life={lastConsidered:{},seenMedia:{},intentions:{b:[{text:'赴约',toPersonId:'a',invitationId:'secret',place:'小卖店',at}]}};
 assert.equal(lifeJobs(f).some(j=>j.actors.length>1),false);
 const out=await runLifeTurn(f,options(async({input})=>{
  if(input.people[0].id!=='b')return {quietReason:'平静'};
  assert.deepEqual(input.plans,[]);assert.equal(input.reports[0].retained,true);
  assert.doesNotMatch(JSON.stringify(input),/没有这封信|蓝瓷瓶/);
  return {deliveries:[{toPersonId:'c',eventId:'secret',claim:'来小卖店取信'}]};
 }));
 assert.equal(out.state.knowledge.length,1);
});
test('a person remembers how a specific exchange changed future choices; it is not mutual or shared, and revoked evidence disappears',async()=>{
 const f=fixture('b');
 const out=await runLifeTurn(f,options(async({input})=>input.people[0].id==='b'?{impressions:[
  {personId:'a',basisEventId:'secret',effect:'今后找他代收前先确认时间'},
  {personId:'c',basisEventId:'secret',effect:'错误人选'},
  {personId:'a',basisEventId:'unknown',effect:'杜撰'}]}:{quietReason:'照常'}));
 advance(f,out,'2026-05-12T11:00');
 const see=(...actors)=>JSON.stringify(personalView(f,{actors:actors.map(i=>f.people[i])}));
 assert.match(see(1),/代收前先确认时间/);assert.doesNotMatch(see(1),/错误人选|杜撰/);
 assert.doesNotMatch(see(0)+see(2)+see(0,1),/代收前先确认时间/);
 f.state.events[1].correction={byEventId:'fix',reason:'未传达'};
 assert.doesNotMatch(see(1),/代收前先确认时间/);
});
test('an edited mood circle is not an address book and a hidden circle does not erase a real contact',()=>{
 const f=fixture();
 f.state.foundation.groups[0].members.pop();
 const view=()=>personalView(f,{actors:[f.people[0]]}).contacts.map(p=>p.personId);
 f.state.foundation.groups[0].taste={personIds:['a','c']};
 assert.deepEqual(view(),['b']);
 f.state.foundation.groups[0].taste={hidden:true};
 assert.deepEqual(view(),['b']);
});

test('same-floor continuations rotate individual turns fairly across 36 equally eligible people',async()=>{
 const f=fixture(),counts=new Map();
 f.people=Array.from({length:36},(_,i)=>({...f.people[0],foundationFields:{motivations:'给社区义卖攒货'},id:'neighbor'+i,displayName:'邻居'+i}));
 f.state.activities=[];f.state.events=[];f.state.knowledge=[];f.state.foundation.groups=[];
 for(let n=0;n<12;n++){
  f.scene.currentClock=new Date(Date.UTC(2026,4,12,17+n*3)).toISOString().slice(0,16);
  const out=await runLifeTurn(f,options(async({input})=>{
   const id=input.people[0].id;
   counts.set(id,1+(counts.get(id)??0));
   return {quietReason:'暂无需要处理的事'};
  }));
  f.state=JSON.parse(JSON.stringify(out.state));
 }
 assert.equal(counts.size,36);
 assert.ok([...counts.values()].every(count=>count===2));
});
test('waiting with the same partner never suppresses private life or another joint matter',async()=>{
 const f=fixture(),history=[];
 f.people[0].foundationFields={interests:'下棋'};
 f.people[1].foundationFields={interests:'做点心'};
 f.state.activities=['one','two'].map(id=>({id,status:'waiting',participantIds:['a','b'],description:'甲的想法不宜透露',sources:[]}));
 f.scene.currentClock='2026-05-12T21:00';
 for(let n=0;n<4;n++){
  history.push([]);
  const out=await runLifeTurn(f,options(async({input})=>{
   if(input.people.length===2){
    assert.doesNotMatch(JSON.stringify(input),/想法不宜透露/);
    history[n].push(input.activities[0].id);
   }else history[n].push(input.people[0].id);
   return {quietReason:'暂无变化'};
  }));
  advance(f,out,new Date(Date.UTC(2026,4,12,33+12*n)).toISOString().slice(0,16));
 }
 assert.deepEqual(history.map(row=>row.sort()),[['one'],['a','b'],['two'],['a','b']]);
});
test('a bound invitation survives thirteen newer messages, unless cancelled',()=>{
 const f=fixture();
 f.state.events[1].description='来小卖店领信';f.state.knowledge[0].reason='来小卖店领信';
 f.state.life={intentions:{b:[{text:'去取信',invitationId:'secret',at:f.scene.currentClock,place:'小卖店',toPersonId:'a'}]},seenMedia:{},lastConsidered:{}};
 for(let i=0;i<13;i++){
  const reason='别处的消息'+i;
  f.state.events.push({id:'origin'+i,participantIds:['c'],description:reason,sources:[]},{id:'via'+i,description:reason,participantIds:['b','c'],sources:[]});
  f.state.knowledge.push({eventId:'origin'+i,viaEventId:'via'+i,fromPersonId:'c',personId:'b',reason,sources:[]});
 }
 const job=lifeJobs(f).find(row=>row.invitationId);
 assert.ok(job);
 assert.deepEqual(personalView(f,job).sharedMessages.map(r=>r.claim),['来小卖店领信']);
 assert.doesNotMatch(JSON.stringify(personalView(f,job)),/别处的消息|蓝瓷瓶/);
});
test('a stale personal matter remains addressable without re-enacting the earlier private event',()=>{
 const f=fixture();
 f.state.simulationRanges=['initial','second','third','fourth'].map((id,i)=>({id,throughSeq:i+1,kind:'elapsed'}));
 f.state.activities[0].currentStateWindowId='initial';
 const view=()=>personalView(f,{actors:[f.people[0]]});
 assert.equal(view().activities[0].reconsider,true);
 f.state.events[0].activityId='hide';f.state.events[0].simulationWindowId='fourth';
 assert.equal(view().activities[0].reconsider,undefined);
});

test('an explicitly sourced rest spans several batches; only the actor is unavailable and no private quote goes to friends',async()=>{
 const f=fixture('b');
 f.people[0].displayName='店主阿甲';
 const quote='店主阿甲从九点起一直睡到十一点。';
 f.story.turns[0].text=quote+'阿乙还在门外。';
 const rest={personId:'a',kind:'rest',sourceSeq:4,quote,from:'2026-05-12T09:00',to:'2026-05-12T11:00'};
 f.scene=await reviewScene(f,{request:async()=>({stages:f.scene.stages,endClock:f.scene.currentClock,arrangements:[
  rest,{...rest,personId:'b'},{...rest,quote:'店主阿甲不想见任何人'},{...rest,sourceSeq:9}
 ]})});
 assert.equal(f.scene.arrangements.length,1);
 f.scheduled.add('a');
 const result=await runLifeTurn(f,options(async({input})=>{
   assert.ok(input.people.every(p=>p.id!=='a'));
   assert.doesNotMatch(JSON.stringify(input),/睡到|T11:00/);
   return {quietReason:'平静'};
 }));
 assert.equal(result.state.developmentArrangements.length,1);
 advance(f,result,'2026-05-12T10:20');f.scene.arrangements=[];
 assert.ok(!lifeJobs(f).some(j=>j.actors.some(p=>p.id==='a')));
 f.scene.currentClock='2026-05-12T11:30';
 assert.ok(lifeJobs(f).some(j=>j.actors.some(p=>p.id==='a')));
});
test('the retry of a failed request keeps the original scheduled actors even when the live calendar now differs',async()=>{
 const f=fixture(),asked=[];
 f.scene.currentClock=f.state.storyTime.text;f.scheduled.add('a');
 const opt=options(async({input})=>{asked.push(input.people[0].id);if(asked.length===1)throw Error('临时失败');return {quietReason:'照常'};});
 await assert.rejects(runLifeTurn(f,opt),/临时失败/);
 f.scheduled.clear();f.scheduled.add('c');
 await runLifeTurn(f,opt);
 assert.deepEqual(asked,['a','a']);
});

test('joint actions require overlapping availability and do not reveal why either party was unavailable',()=>{
 const f=fixture();
 const setup=(personId,from,to)=>({personId,kind:'rest',from:'2026-05-12T'+from,to:'2026-05-12T'+to});
 f.state.activities.push({id:'work',description:'值班',participantIds:['a','b'],status:'active',sources:[]});
 f.state.life={lastConsidered:{},intentions:{},seenMedia:{},opportunityMinutes:{a:90,b:90}};
 f.state.developmentArrangements=[setup('a','09:00','09:30'),setup('b','09:30','10:00')];
 assert.equal(lifeJobs(f).some(j=>j.actors.length===2),false);
 f.state.developmentArrangements[1]=setup('b','09:45','10:00');
 const joint=lifeJobs(f).find(j=>j.actors.length===2);
 const view=personalView(f,joint);
 assert.equal(view.from,'2026-05-12T09:30');assert.equal(view.until,'2026-05-12T09:45');
 assert.doesNotMatch(JSON.stringify(view),/rest|睡|私念|蓝瓷瓶/);
});
test('notification, personal choice, meeting and closing the original matter all survive distinct saves without media',async()=>{
 const f=fixture('a');f.state.events=[];f.state.knowledge=[];
 f.state.activities[0].description='等收件人来店里取信';f.state.activities[0].status='waiting';
 const step=async(time,respond)=>{
  const out=await runLifeTurn(f,options(async({input})=>respond(input)??{quietReason:'照常'}));
  advance(f,out,'2026-05-12T'+time);f.scheduled.clear();
 };
 await step('10:01',input=>input.people[0].id==='a'?{
  events:[{key:'letter',participantIds:['a'],activityId:'hide',description:'把信放在暗格里，通知收件人。'}],
  deliveries:[{eventId:'letter',toPersonId:'b',claim:'十一点来小卖店取信'}]}:undefined);
 await step('11:02',input=>{
  assert.equal(input.people[0].id,'b');
  assert.doesNotMatch(JSON.stringify(input),/暗格/);
  return {plans:[{text:'取信',at:'2026-05-12T11:00',place:'小卖店',invitationId:input.reports[0].id,toPersonId:'a'}]};
 });
 await step('11:03',input=>{
  if(input.people.length===1)return;
  assert.equal(input.confirmedVisit,true);
  assert.equal(input.sharedMessages[0].claim,'十一点来小卖店取信');
  assert.doesNotMatch(JSON.stringify(input),/暗格|私念/);
  return {events:[{key:'exchange',participantIds:input.jointParticipantIds,description:'两人在店里碰面，信件已当面交清。'}]};
 });
 await step('11:04',input=>{
  assert.equal(input.people[0].id,'a');
  assert.match(input.direct.at(-1).description,/当面交清/);
  return {activities:[{id:'hide',description:'已经交信',status:'completed'}]};
 });
 assert.equal(f.state.activities[0].status,'completed');
 assert.deepEqual(f.state.life.intentions.b,[]);
 assert.doesNotMatch(JSON.stringify(personalView(f,{actors:[f.people[2]]})),/交信|小卖店|暗格|交清/);
});

test('named story calendars bound actions, rest and short intervals, including the first round after an untimed save',async()=>{
 const {storyClockFrame,readStoryClock,readStoryStart,storyMinutes}=await import('../host/story-clock.ts');
 const f=fixture('a','b','c'),date='星历326年4月7日',stamp=t=>date+' '+t;
 const marker=(from,to)=>'<date>'+date+'</date> <time>'+from+'</time> <!-- SDC-start | date='+date+' | time='+from+' --> 送走客人。<!-- SDC-end | date='+date+' | time='+to+' -->';
 f.state.storyTime=null;
 f.story.turns[0].text=marker('18:50','19:15');
 const review=()=>reviewScene(f,{request:async()=>({stages:f.scene.stages,endClock:'次日清晨'})});
 f.scene=await review();
 assert.equal(f.scene.currentClock,stamp('19:15'));
 assert.equal(readStoryStart(f.story.turns),stamp('18:50'));
 assert.equal(storyMinutes(stamp('19:15')),null);
 const sent=[];
 const result=await runLifeTurn(f,options(async({input})=>{
   sent.push([input.from,input.until,input.elapsedMinutes]);return {quietReason:'无新进展'};
 }));
 assert.equal(sent.length,3);
 for(const times of sent)assert.deepEqual(times,[stamp('18:50'),stamp('19:15'),25]);
 assert.equal(result.state.storyTime.text,stamp('19:15'));
 f.state=result.state;f.scheduled.clear();
 f.state.developmentRoutines=[{personId:'a',activeHours:[[6,16]]}];
 f.story.turns[0].text=marker('19:15','19:18');
 f.scene=await review();
 assert.deepEqual(lifeJobs(f),[]);
 f.story.turns[0].text=marker('19:15','19:55');
 f.state.activities=f.people.map(p=>({id:p.id,description:'值班',status:'active',participantIds:[p.id],sources:[]}));
 f.state.life.opportunityMinutes={a:60,b:60,c:60};
 f.scene=await review();
 assert.deepEqual(lifeJobs(f).flatMap(j=>j.actors.map(p=>p.id)).sort(),['b','c']);
 const {minutes}=storyClockFrame(stamp('19:55'));
 assert.equal(minutes(stamp('19:55'))-minutes(stamp('19:15')),40);
 assert.equal(minutes('别历326年4月7日 19:55'),null);
 assert.equal(minutes('星历326年5月7日 19:55')-minutes(stamp('19:55')),30*1440);
 assert.equal(readStoryClock([{isUser:false,text:marker('12:00','25:15')}]),null);
 assert.equal(readStoryClock([{isUser:false,text:marker('12:00','12:30')+marker('12:30','12:40')}]),null);
});

test('a scene settlement takes precedence over stale errands before dispatch without leaking its private facts',async()=>{
 const f=fixture('a');
 f.story.turns[0].text='小林已经交货。只有他知道仓库暗号。';
 f.state.activities[0].description='还在等待交货';
 f.prepared.focus={mentionedActivityIds:['hide'],personIds:['a']};
 const change={id:'hide',sourceSeqs:[4],change:{status:'completed',description:'已交货，仓库暗号不变'}};
 f.scene=await reviewScene(f,{request:async()=>({stages:f.scene.stages,calibration:{
   activityUpdates:[change],
   facts:[{key:'done',activityId:'hide',sourceSeqs:[4],participantIds:['a'],description:'小林已交货。'}],
 }})});
 const views=[];
 const out=await runLifeTurn(f,options(async({input})=>{
   views.push(input);
   return {events:[{key:'old',activityId:'hide',description:'重复交货',participantIds:[input.people[0].id]}]};
 }));
 assert.equal(f.state.activities[0].status,'active');
 assert.ok(views.length);
 assert.doesNotMatch(JSON.stringify(views),/等待交货|仓库暗号|小林已交货/);
 assert.equal(out.state.activities[0].status,'completed');
 assert.equal(out.state.events.at(-1).activityId,'hide');
 assert.ok(!out.state.events.some(e=>e.description==='重复交货'));
 f.scene.currentClock=f.state.storyTime.text;f.scheduled.clear();
 const quiet=await runLifeTurn(f,options(()=>assert.fail('a settled matter is not due')));
 assert.equal(quiet.state.activities[0].status,'completed');
 change.sourceSeqs=[999];f.scene.currentClock='2026-05-12T11:00';
 const invalid=[];
 await runLifeTurn(f,options(async({input})=>{invalid.push(...input.activities);return {quietReason:'无事'};}));
 assert.equal(invalid[0].description,'还在等待交货');
});

test('only the verified continuation can bring a same-floor name and its errand into focus',async()=>{
 const {selectFlowFocus}=await import('./flow-focus.ts');
 const f=fixture();
 f.people[0].displayName='梁叔';f.people[1].displayName='阿雪';
 f.state.activities[0].description='清点码头货单';
 const old={seq:3,isUser:false,text:'阿雪开门。'};
 const fresh=unreadTurns([{...old,text:old.text+'梁叔清点码头货单。'}],consumedText(old));
 const focus=selectFlowFocus(f.people,f.state,fresh,f.scene.currentClock);
 assert.deepEqual(focus.mentions.map(p=>p.personId),['a']);
 assert.deepEqual(focus.mentionedActivityIds,['hide']);
 assert.deepEqual(selectFlowFocus(f.people,f.state,[old],f.scene.currentClock).mentions,[]);
});

test('solo actions cannot claim a second person in the foreground as a passive participant',async()=>{
 const f=fixture('a');f.scene.stages[0].onstagePersonIds=['b'];
 const result=await runLifeTurn(f,options(async({input})=>({
   events:[{key:'intrude',participantIds:[input.people[0].id],interactionPersonIds:['b'],description:'替台前人物换衣服'}],
   quietReason:'无进展'
 })));
 assert.equal(result.state.events.length,2);
});

test('ten ten-minute advances for 30 people with only profiles or membership cost no actor requests',async()=>{
 const f=fixture();
 f.state.activities=[];f.state.events=[];f.state.knowledge=[];
 f.people=Array.from({length:30},(_,i)=>({...f.people[0],id:'id'+i,displayName:'邻居'+i,identityDescription:'小区居民',
  presentationSource:{personality:'热心开朗'},foundationFields:{life:'住在东区',interests:'未知'}}));
 f.state.foundation.groups[0].members=f.people.map(p=>({personId:p.id}));
 for(let i=0;i<10;i++){
  f.scene.currentClock=new Date(Date.UTC(2026,4,12,9,10*(i+1))).toISOString().slice(0,16);
  const out=await runLifeTurn(f,options(()=>assert.fail('no actor has an action')));
  assert.equal(out.state.processedThroughSeq,4+i);
  advance(f,out,f.scene.currentClock);
 }
 assert.equal(f.state.events.length,0);
 assert.deepEqual(f.state.life.lastConsidered,{});
 assert.deepEqual(f.state.life.opportunityMinutes,{});
});

test('a real errand accumulates opportunity in awake time, a mention does not wake anyone, same-time clicks do not roll',async()=>{
 const f=fixture();
 f.prepared.focus={mentionedActivityIds:['hide']};
 f.state.developmentRoutines=[{personId:'a',activeHours:[[10,14],[10,12]]}];
 f.state.developmentArrangements=[{personId:'a',kind:'rest',from:'2026-05-12T10:00',to:'2026-05-12T10:30'}];
 f.scene.currentClock='2026-05-12T10:40';
 const quiet=options(()=>assert.fail('no dispatch yet'));
 const out=await runLifeTurn(f,quiet);
 assert.equal(out.state.life.opportunityMinutes.a,10);
 advance(f,out,'2026-05-12T10:40');
 assert.deepEqual(lifeJobs(f),[]);
 f.scene.currentClock=null;assert.deepEqual(lifeJobs(f),[]);
 f.scene.currentClock='2026-05-12T12:00';
 assert.deepEqual(lifeJobs(f).map(j=>j.actors[0].id),['a']);
 const acted=await runLifeTurn(f,options(async()=>({quietReason:'继续做原来的事'})));
 assert.equal(acted.state.life.opportunityMinutes.a,undefined);
 advance(f,acted,'2026-05-12T12:00');
 assert.deepEqual(lifeJobs(f),[]);
});

test('confirmed deceased remain in history but cannot act or receive new messages',async()=>{
 const f=fixture('a','b','c');
 f.people[0].foundationFields={life:'已故；曾经经营小店'};
 f.people[1].foundationFields={life:'照料已故朋友的猫'};
 f.people[2].foundationFields={life:'已故',interests:'画画'};
 f.state.life={lastConsidered:{},seenMedia:{},intentions:{},pending:{a:['msg']}};
 const calls=[];
 const out=await runLifeTurn(f,options(async({input})=>{
   calls.push(input.people[0].id);
   assert.deepEqual(input.contacts,[]);
   assert.equal(input.reports[0].claim,'有封信');
   return {events:[{key:'e',description:'乙写下回信',participantIds:['b']}],
     deliveries:[{eventId:'e',toPersonId:'a',claim:'收到啦'}]};
 }));
 assert.deepEqual(calls,['b']);
 assert.equal(out.state.knowledge.length,1);
 assert.equal(out.state.events[0].id,'secret');
});

test('calendar references select only confirmed, bound responsible people and do not enter personal material',async()=>{
 const f=fixture();
 f.people[0].qqjPersonId='qa';
 f.scene.currentClock='2026-05-12T09:00';
 const matter={at:f.scene.currentClock,personIds:['qa','b','unbound'],description:'甲去叫乙，暗号海棠'};
 const ask=async ids=>reviewScene({...f,dueMatters:[matter]},{request:async({input})=>{
  assert.deepEqual(input.dueMatters[0].personIds,['a','b']);
  return {stages:f.scene.stages,dueActors:[{key:'m0',personIds:ids},{key:'unknown',personIds:['b']}]};
 }});
 assert.deepEqual((await ask([])).duePersonIds,[]);
 f.scene=await ask(['a','a','c','unbound']);f.scheduled=new Set(f.scene.duePersonIds);
 assert.deepEqual([...f.scheduled],['a']);
 const seen=[];
 await runLifeTurn(f,options(async({input})=>{
  seen.push(input.people[0].id);
  assert.doesNotMatch(JSON.stringify(input),/海棠|去叫乙|dueMatters/);
  return {quietReason:'暂无变化'};
 }));
 assert.deepEqual(seen,['a']);
});

test('independent errands at the same time and place can meet without exposing or consuming either private reason',async()=>{
 const f=fixture(),at='2026-05-12T09:45';
 f.state.life={lastConsidered:{},seenMedia:{},intentions:{
  a:[{text:'去买蓝瓷瓶',at,place:'集市'}],b:[{text:'取一封密信',at,place:'集市'}]}};
 for(let i=0;i<100;i++){
  f.state.scopeId='q'+i;
  const jobs=lifeJobs(f);
  assert.equal(jobs.length,1);
  assert.deepEqual(jobs[0].actors.map(p=>p.id).sort(),['a','b']);
 }
 f.state.scopeId='q';
 const out=await runLifeTurn(f,options(async({input})=>{
  assert.match(input.encounter,/09:45.*集市/);
  assert.doesNotMatch(JSON.stringify(input),/蓝瓷瓶|密信|私念|有封信/);
  return {events:[{key:'e',participantIds:['a','b'],description:'两人在集市门口互相点头致意'}]};
 }));
 assert.equal(out.state.events.at(-1).description,'两人在集市门口互相点头致意');
 assert.equal(out.state.life.intentions.a[0].text,'去买蓝瓷瓶');
 assert.equal(out.state.life.intentions.b[0].text,'取一封密信');
 f.state.life.intentions.b[0].at='2026-05-12T09:50';
 assert.equal(lifeJobs(f).length,2);
 f.state.life.intentions.b[0].at=at;
 f.state.developmentArrangements=[{personId:'b',kind:'rest',from:'2026-05-12T09:35',to:'2026-05-12T09:55'}];
 assert.equal(lifeJobs(f).some(j=>j.actors.length>1),false);
});

test('exact Chinese appointment clocks normalize without inventing a date or a period',async()=>{
 const {scheduleClock}=await import('../host/story-clock.ts');
 assert.equal(scheduleClock('帝历1032年10月30日下午3:05'),'帝历1032年10月30日 15:05');
 assert.equal(scheduleClock('帝历1032年10月30日晚上十二点'),null);
 assert.equal(scheduleClock('2026年3月8日早上六点半'),'2026-03-08T06:30');
 assert.equal(scheduleClock('2026年3月8日晚上十点零五分'),'2026-03-08T22:05');
 assert.equal(scheduleClock('帝历1032年10月30日中午十二点整'),'帝历1032年10月30日 12:00');
 for(const x of ['明早六点半','2026年3月8日六点','2026年3月8日上午九点左右','2026年3月8日25点','2026年2月30日上午九点'])
   assert.equal(scheduleClock(x),null,x);
});

test('a calendar task cannot be replaced by an unrelated shared activity',async()=>{
 const f=fixture('a');
 f.state.activities.push({id:'other',participantIds:['a','b'],status:'active',description:'另一件共同工作',sources:[]});
 f.scene.currentClock='2026-05-12T09:01';
 const audit=[];
 f.diagnostic={record:(stage,data)=>{if(stage==='life-plan')audit.push(data);}};
 await runLifeTurn(f,options(async({input})=>{
   assert.deepEqual(input.people.map(p=>p.id),['a']);
   assert.doesNotMatch(JSON.stringify(input),/另一件共同工作/);
   return {quietReason:'静候'};
 }));
 assert.deepEqual(audit[0].submittedWork,[{reason:'千千结日程',actorIds:['a']}]);
 assert.doesNotMatch(JSON.stringify(audit),/蓝瓷瓶|私念|另一件共同工作/);
});

test('a rejected invitation cannot turn into a chance meeting through a residual place',async()=>{
 for(const target of ['a','not-a-contact']){
  const f=fixture('b'),at='2026-05-12T10:30',place='小卖店';
  const result=await runLifeTurn(f,options(async()=>({plans:[{text:'去领信',at,place,toPersonId:target,invitationId:'fake'}]})));
  advance(f,result,at);f.scheduled.clear();
  f.state.life.intentions.a=[{text:'去买文具',at,place}];
  assert.deepEqual(f.state.life.intentions.b,[{text:'去领信',at}]);
  const jobs=lifeJobs(f);
  assert.deepEqual(jobs.map(j=>j.actors.map(p=>p.id)).sort(),[['a'],['b']]);
 }
});

test('quiet ordinary checks cool down, urgent events bypass the delay',async()=>{
 const f=fixture();
 f.scene.currentClock='2026-05-12T10:30';
 const out=await runLifeTurn(f,options(async()=>({quietReason:'还在等待'})));
 assert.equal(out.state.life.quietStreak.a,1);
 advance(f,out,'2026-05-12T11:30');
 assert.deepEqual(lifeJobs(f),[]);
 f.scheduled.add('a');
 const result=await runLifeTurn(f,options(async()=>({events:[{key:'e',description:'甲锁好了柜门。',participantIds:['a']}]})));
 assert.equal(result.state.life.quietStreak.a,undefined);
 assert.equal(result.state.events.at(-1).description,'甲锁好了柜门。');
});

test('a common task requires overlapping shifts, and an unavailable partner alone is not a solo errand',()=>{
 const f=fixture();
 f.scene.currentClock='2026-05-12T17:00';
 f.state.activities=[{id:'work',description:'共同值班',participantIds:['a','b'],status:'active',sources:[]}];
 f.state.developmentRoutines=[{personId:'a',activeHours:[[9,13]]},{personId:'b',activeHours:[[13,17]]}];
 assert.deepEqual(lifeJobs(f),[]);
 f.state.developmentRoutines[0].activeHours=[[9,14]];
 const [job]=lifeJobs(f);
 assert.equal(job.actors.length,2);
 assert.deepEqual(job.interval,{from:'2026-05-12T13:00',until:'2026-05-12T14:00'});
});

test('the real model codec passes bound multisubject calendar IDs through the scene reviewer only',async()=>{
 const {createModelRequester}=await import('../models/client.ts');
 const f=fixture(),calls=[];
 f.people[0].qqjPersonId='qa';
 f.story.turns[0].text='钟响了。<!-- SDC-end 2026-05-12T09:10 -->';
 const model=createModelRequester({primary:{},secondary:{}},{async generate(_profile,messages){
   const req=JSON.parse(messages[1].content);calls.push(req);
   if(req.story){
     const m=req.dueMatters[0];
     assert.deepEqual(m.personIds,['P1','P2']);
     assert.doesNotMatch(JSON.stringify(req),/not-bound/);
     return JSON.stringify({stages:[{key:'now',sourceSeqs:[4],onstagePersonIds:[],offstagePersonIds:[]}],
       dueActors:[{key:m.key,personIds:['P1','P3']}]});
   }
   assert.deepEqual(req.people.map(p=>p.name),['A']);
   assert.doesNotMatch(JSON.stringify(req),/海棠|dueMatters|来叫乙/);
   return JSON.stringify({quietReason:'无变化'});
 }});
 f.scene=await reviewScene({...f,dueMatters:[{personIds:['qa','b','not-bound'],at:'2026-05-12T09:10',description:'海棠来叫乙'}]},model);
 assert.deepEqual(f.scene.duePersonIds,['a']);
 f.scheduled=new Set(f.scene.duePersonIds);
 await runLifeTurn(f,options(null,{model}));
 assert.equal(calls.length,2);
});

test('only a unique scene roster binds silent actors, never the draft, user, illustration or an ambiguous name',async()=>{
 const {createStoryHistoryReader}=await import('../host/story-history.ts');
 const {sceneRoster}=await import('../application/contracts.ts');
 const {readSceneRoster}=await import('../host/story-text.ts');
 const f=fixture('a','b','c');
 f.people[0].aliases=['白蛾','店主'];
 f.people[1].displayName='凯';
 f.people[1].aliases=['店主'];
 f.people[2].aliases=['店主'];
 const header=names=>'<PreStatus><characters>'+names+'</characters></PreStatus>';
 assert.deepEqual(readSceneRoster(header('阿·布 · 凯、甲')),['阿·布','凯','甲']);
 assert.deepEqual(readSceneRoster(header('["C"]')),[]);
 assert.deepEqual(readSceneRoster('<content>'+header('C')+'</content>'),[]);
 const raw='[DRAFT]'+header('C')+'[/DRAFT]'+header('白蛾 · 凯 · 店主 · 未收录')+'<content>天亮了。<characters>["C"]</characters></content>';
 const chat=[{},{},{mes:header('C'),is_user:true},{mes:raw}];
 for(const cooked of [false,true]){
  f.story=createStoryHistoryReader({getContext:()=>({chat,...(cooked?{readPluginFloors:()=>[
   {seq:3,role:'user',text:header('C')},{seq:4,role:'assistant',mesCooked:'天亮了。'}
  ]}:{})})}).readStoryHistory({fromSeq:3,readyThroughSeq:4,scopeId:'q'});
  assert.equal(f.story.turns[0][sceneRoster],undefined);
  assert.doesNotMatch(JSON.stringify(f.story.turns.at(-1)),/白蛾|未收录/);
  f.scene=await reviewScene(f,{request:async({input})=>{
   assert.deepEqual(input.castByFloor,[{seq:4,personIds:['a','b']}]);
   return {stages:[{key:'s',sourceSeqs:[4],onstagePersonIds:[],offstagePersonIds:['a','b']}]};
  }});
  assert.deepEqual(f.scene.stages[0].onstagePersonIds,['a','b']);
  assert.deepEqual(f.scene.stages[0].offstagePersonIds,[]);
  assert.ok(f.scene.publicTurns.every(t=>!(sceneRoster in t)));
  assert.deepEqual(lifeJobs(f).flatMap(job=>job.actors.map(p=>p.id)),['c']);
 }
 f.state.developmentOnstagePersonIds=['a','b'];
 // Continuing the same floor does not replay its original roster over a subsequent exit.
 f.story.turns=[{...f.story.turns.at(-1),continuation:true,text:'白蛾已随车离开。'}];
 f.scene=await reviewScene(f,{request:async({input})=>{
  assert.equal(input.castByFloor,undefined);
  return {stages:[{key:'exit',sourceSeqs:[4],onstagePersonIds:[],offstagePersonIds:['a']}]};
 }});
 assert.deepEqual(lifeJobs(f).flatMap(job=>job.actors.map(p=>p.id)).sort(),['a','c']);
});

test('explicit non-person identity bars even due jobs and contacts, without excluding employees, affiliations or non-human actors',async()=>{
 const f=fixture('a','b','c');
 f.people[0].displayName='东街商馆';
 f.people[0].foundationFields={identity:'东街商贸机构（非人物）'};
 f.people[1].displayName='东街商馆管事';
 f.people[1].identityDescription='职业：商馆管事\n所属组织：东街商馆（非人物）';
 f.people[2].foundationFields={identity:'以白蛾形态行动的神灵'};
 const calls=[];
 const out=await runLifeTurn(f,options(async({input})=>{
  calls.push(input.people[0].id);
  assert.ok(!input.contacts.some(c=>c.personId==='a'));
  return {quietReason:'平静',deliveries:[{eventId:'secret',toPersonId:'a',claim:'消息'}]};
 }));
 assert.deepEqual(calls.sort(),['b','c']);
 assert.deepEqual(out.state.knowledge,f.state.knowledge);
 assert.ok(out.state.activities.some(a=>a.id==='hide'));
});

test('QQJ floor locators separate current evidence from history and keep merged archives out of the scene',async()=>{
 const {boundContextReads}=await import('../sources/qqj-context-boundary.ts');
 const {collectLifeMaterials}=await import('./life-materials.ts');
 const f=fixture();
 const actor=f.people[0];
 actor.qqjPersonId='qqj:["q","a"]';
 const floors=[{floorId:'old',messageIndex:0,assistantSeq:1},{floorId:'now',messageIndex:3,assistantSeq:2},
  {floorId:'later',messageIndex:5,assistantSeq:3}];
 const snapshot={status:'ready',identity:{qqjChatId:'q'},memory:{floors}};
 const read={status:'ready',message:'',coverage:{partial:false},routerText:'',materials:[{
   personId:actor.qqjPersonId,profileText:'',sources:[],
   refs:[{floorIds:['old'],memoryId:'one'},{floorIds:['now'],memoryId:'two'},
    {floorIds:['old','now'],memoryId:'archive'},{floorIds:['later'],memoryId:'three'}],
   stateText:'- 已保存情境（AI #1）：在旧礼堂观礼\n- 个人状态（AI #2）：在家做饭',
   memoryText:'- 亲历（AI #1；记忆 one）：听见旧誓词\n- 亲历（AI #2；记忆 two）：关掉炉火\n- 亲历（AI #1；记忆 archive）：旧档汇总\n- 亲历（AI #3；记忆 three）：未来的来信'
 }]};
 snapshot.identity.hostChatId='chat-id';
 const host={chatId:'chat-id',chat:[{mes:'另一个人的私密台词<!-- QQJ-end date=帝历1032年10月17日 | time=09:30 -->'}]};
 const reader={readForQuestions:async()=>boundContextReads([read],snapshot,4,'q',host)};
 f.prepared=await collectLifeMaterials([actor],f.state,reader,4,{focusActivityIds:[],turns:f.story.turns});
 const full=personalView(f,{actors:[actor]}).personal;
 assert.deepEqual(full.current.map(row=>row.sourceSeq),[4]);
 assert.match(JSON.stringify(full.current),/在家做饭.*关掉炉火/);
 assert.doesNotMatch(JSON.stringify(full.current),/旧|未来/);
 assert.match(JSON.stringify(full.history),/旧礼堂.*旧誓词.*旧档汇总/);
 assert.equal(full.history.find(row=>row.sourceSeq===1).sourceClock,'帝历1032年10月17日 09:30');
 assert.equal(full.history.find(row=>!row.sourceSeq).sourceClock,undefined);
 assert.doesNotMatch(JSON.stringify(full),/另一个人的私密台词/);
 assert.doesNotMatch(JSON.stringify(full),/未来/);
 const free=personalView(f,{actors:[actor],selfDirected:true}).personal;
 assert.deepEqual(free.current,full.current);
 assert.deepEqual(free.history,[]);
 f.story.turns[0].continuation=true;
 assert.deepEqual(personalView(f,{actors:[actor]}).personal.current,[]);
});

test('an idle personal opportunity cannot replay an old gathering or carry it into plans',async()=>{
 const f=fixture();
 f.people[0].displayName='茶商';
 f.people[1].displayName='张掌柜';
 f.people[2].displayName='何掌柜';
 f.people[0].foundationFields={interests:'制茶'};
 f.state.activities=[];f.state.events=[];f.state.knowledge=[];
 f.state.life={lastConsidered:{},opportunityMinutes:{a:600},intentions:{},seenMedia:{}};
 f.prepared.materials[0].materials[0].memoryText='十天前两名掌柜齐聚婚宴';
 let calls=0;
 const out=await runLifeTurn(f,options(async({input})=>{
  calls++;assert.equal(input.selfDirected,true);assert.doesNotMatch(JSON.stringify(input),/婚宴/);
  return {events:[
   {key:'bad',description:'茶商在礼堂打量张掌柜和何掌柜。',participantIds:['a']},
   {key:'ok',description:'茶商把两份茶样分开封好。',participantIds:['a']}],
   plans:[{text:'继续在原地观察张掌柜与何掌柜'},{text:'明早品茶'}]};
 }));
 assert.equal(calls,1);
 assert.deepEqual(out.state.events.map(e=>e.description),['茶商把两份茶样分开封好。']);
 assert.deepEqual(out.state.life.intentions.a,[{text:'明早品茶'}]);
});

test('the reader resolves named off-camera actions per floor before the scheduler can reuse an old errand',async()=>{
 const f=fixture('a','b','c');
 f.people[0].displayName='马队长';f.people[1].displayName='小店主';
 f.story.turns=[{seq:4,isUser:false,text:'马队长勒住马，在田间查验军令。有人提到小店主。'},{seq:5,isUser:false,text:'镜头转回宅院。'}];
 f.story.throughSeq=5;
 f.prepared.focus={personIds:['a','b'],mentions:['a','b'].map(personId=>({personId,sourceSeqs:[4]}))};
 const read=async(onstage,mentionedOnly)=>reviewScene(f,{request:async({input})=>{
  assert.deepEqual(input.checkAppearances,f.prepared.focus.mentions);
  return {stages:[{key:'field',sourceSeqs:[4],onstagePersonIds:onstage,offstagePersonIds:[]},
   {key:'home',sourceSeqs:[5],onstagePersonIds:[],offstagePersonIds:['a']}],mentionedOnly,endClock:'2026-05-12T10:00'};
 }});
 const mentions=[{personId:'b',sourceSeqs:[4]}];
 const actors=()=>lifeJobs(f).flatMap(job=>job.actors.map(p=>p.id)).sort();
 f.scene=await read([],mentions);
 assert.deepEqual(f.scene.unresolvedPersonIds,['a']);
 assert.deepEqual(actors(),['b','c']);
 f.scene=await read(['a'],mentions);
 assert.equal(f.scene.unresolvedPersonIds,undefined);
 assert.deepEqual(actors(),['b','c']);
 f.scene=await read([],f.prepared.focus.mentions);
 assert.deepEqual(actors(),['a','b','c']);
});

test('two overlapping visits can meet in the shared minutes only, with a stable draw and no pooling',async()=>{
 const {planLife}=await import('./life-schedule.ts');
 const f=fixture();
 f.state.foundation.groups=[]; f.state.events=[]; f.state.knowledge=[];
 f.scene.publicTurns=[{seq:4,text:'城南菜市（又称南市）上午开张。'}];
 const a={at:'2026-05-12T09:10',until:'2026-05-12T09:42',place:'城南菜市',text:'买药'};
 const b={at:'2026-05-12T09:35',until:'2026-05-12T09:55',place:'南市',text:'取私信'};
 f.state.life={lastConsidered:{},seenMedia:{},intentions:{a:[a],b:[b]}};
 const examples=new Map();
 for(let i=0;i<80;i++){
   f.state.scopeId='visit'+i;
   const result=planLife(f);
   assert.deepEqual(result.rolls,planLife(f).rolls);
   assert.equal(result.rolls.length,1);
   examples.set(result.rolls[0].outcome,f.state.scopeId);
 }
 assert.ok(examples.has('错过')&&examples.has('短谈')&&examples.size>=4);
 f.state.scopeId=examples.get('错过');
 assert.deepEqual(lifeJobs(f).map(j=>j.actors.length),[1,1]);
 f.state.scopeId=examples.get('短谈');
 const audit=[];f.diagnostic={record:(s,d)=>audit.push([s,d])};
 const out=await runLifeTurn(f,options(async({input})=>{
   assert.equal(input.from,b.at);assert.equal(input.until,a.until);
   assert.equal(input.elapsedMinutes,7);assert.equal(input.chance,'短谈');
   assert.doesNotMatch(JSON.stringify(input),/私念|买药|私信|蓝瓷瓶/);
   return {events:[{key:'e',participantIds:['a','b'],description:'两人一起避雨，聊了两句天气。'}]};
 }));
 assert.equal(out.state.knowledge.length,2);
 assert.equal(audit.find(([s])=>s==='life-outcomes')[1].encounters.sharedEvents,1);
 assert.doesNotMatch(JSON.stringify(audit),/买药|私信|蓝瓷瓶|南市/);
 assert.ok(personalView({...f,state:out.state},{actors:[f.people[0]]}).contacts.some(c=>c.personId==='b'));
 a.until=b.at;assert.equal(lifeJobs(f).length,2);
 a.until='2026-05-12T09:42';b.place='菜市';assert.equal(lifeJobs(f).length,2);
 b.place='南市';b.toPersonId='c';assert.equal(lifeJobs(f).length,2);
 b.toPersonId='a';assert.equal(lifeJobs(f).length,1);
 f.scene.unresolvedPersonIds=['b'];assert.equal(lifeJobs(f)[0].actors.length,1);
});

test('an agreed QQJ meeting uses the existing calendar slot, without disclosing details or displacing other tasks',async()=>{
 const f=fixture(),at='2026-05-12T09:42';
 const matter={at,description:'甲乙已约定在南街茶楼见面，甲另有私心。',personIds:['a','b']};
 const read=(place,more=[])=>reviewScene({...f,dueMatters:[matter,...more]},{request:async()=>({
   stages:f.scene.stages,endClock:f.scene.currentClock,dueActors:[{key:'m0',personIds:['a','b'],meetingPlace:place}],
 })});
 f.scene=await read('南街茶楼');f.scheduled=new Set(f.scene.duePersonIds);
 assert.deepEqual(lifeJobs(f).map(j=>j.reason),['千千结共同日程']);
 await runLifeTurn(f,options(async({input})=>{
   assert.match(input.encounter,/南街茶楼/);
   assert.doesNotMatch(JSON.stringify(input),/私心|蓝瓷瓶|私念/);
   return {quietReason:'没赶上'};
 }));
 f.scene=await read('南街茶楼',[{at,personIds:['a'],description:'另有委托'}]);
 assert.equal(lifeJobs(f).length,2);
 f.scene=await read('虚构地点');
 assert.equal(lifeJobs(f).length,2);
 f.scene=await read('南街茶楼');f.state.life={pending:{a:['m']},lastConsidered:{},intentions:{},seenMedia:{}};
 assert.equal(lifeJobs(f).length,2);
});

test('one-sided contact uses the owner’s own plan, independent of the other person’s secret or availability',async()=>{
 const f=fixture('a');
 f.state.life={pending:{},lastConsidered:{},seenMedia:{},intentions:{a:[{text:'问凯什么时候换班'}]}};
 f.people[2].displayName='凯·沃克';f.people[2].aliases=['凯'];
 const view=()=>personalView(f,{actors:[f.people[0]]}).opportunity;
 assert.equal(view().toPersonId,'c');
 f.state.life.intentions.a[0].review='considered';
 f.state.activities[0].description='按凯的吩咐守在廊口';
 assert.equal(view().toPersonId,'c');
 const before=view();
 f.state.life.intentions.c=[{text:'躲在老家'}];
 f.scene.stages[0].onstagePersonIds=['c'];
 assert.deepEqual(view(),before);
 const first=await runLifeTurn(f,options(async({input})=>{
   assert.equal(input.opportunity.toPersonId,'c');
   assert.equal(input.opportunity.roll,undefined);
   assert.doesNotMatch(JSON.stringify(input),/躲在老家/);
   return {quietReason:'走不开'};
 }));
 assert.equal(first.state.knowledge.length,1);
});

test('a verified assignment only permits its own outgoing message, not a new friend or unrelated disclosure',async()=>{
 const f=fixture('a');
 f.state.foundation.groups=[];f.state.events=[];f.state.knowledge=[];
 f.people[2].displayName='马泰奥';
 const quote='通知马泰奥取件';f.state.activities[0].description='下午前'+quote;
 const check=q=>reviewScene(f,{request:async()=>({stages:f.scene.stages,endClock:'2026-05-12T10:00',
   contactTasks:[{activityId:'hide',quote:q,toPersonId:'c'}]})});
 f.scene=await check('通知马泰奥来开会');
 const aView=()=>personalView(f,{actors:[f.people[0]]});
 assert.equal(aView().contacts.length,0);
 f.scene=await check(quote);
 assert.equal(aView().contacts[0].taskOnly,'hide');
 assert.equal(personalView(f,{actors:[f.people[2]]}).contacts.length,0);
 const out=await runLifeTurn(f,options(async({input})=>{
   assert.equal(input.opportunity.toPersonId,'c');
   return {events:[{key:'x',description:'无关的事',participantIds:['a']},
     {key:'y',activityId:'hide',description:'发出取件通知',participantIds:['a']}],
     deliveries:[{eventId:'x',toPersonId:'c',claim:'没有依据'},{eventId:'y',toPersonId:'c',claim:'来取件'}]};
 }));
 assert.deepEqual(out.state.knowledge.map(k=>k.reason),['来取件']);
});

test('mail in transit survives saves and short steps, never reaches the onstage recipient early and is delivered once',async()=>{
 const f=fixture('a','c');
 const audit=[];f.diagnostic={record:(s,d)=>audit.push([s,d])};
 const first=await runLifeTurn(f,options(async({input})=>{
   if(input.people[0].id==='c'){
     assert.doesNotMatch(JSON.stringify(input),/换班时间|蓝瓷瓶/);return {quietReason:'在忙'};
   }
   return {events:[{key:'e',participantIds:['a'],description:'从蓝瓷瓶取出信封，投邮。'}],
     deliveries:[{eventId:'e',toPersonId:'c',route:'mail',claim:'请问换班时间',minutes:20},
       {eventId:'e',toPersonId:'c',route:'direct',claim:'重复投递'}]};
 }));
 assert.equal(first.state.life.inTransit.length,1);
 const letter=first.state.life.inTransit[0];
 assert.equal(letter.eventId,first.state.events.at(-1).id);
 assert.ok([20,30,40].includes(letter.remaining));
 assert.equal(first.state.knowledge.length,1);
 advance(f,first,'2026-05-12T10:10');f.scheduled.clear();
 const view=i=>personalView(f,{actors:[f.people[i]]});
 assert.equal(view(0).sent.at(-1).claim,'请问换班时间');
 assert.equal(view(0).inTransit,undefined);
 assert.doesNotMatch(JSON.stringify(view(2)),/蓝瓷瓶|换班时间/);
 const noop=()=>runLifeTurn(f,options(async()=>({quietReason:'无事'})));
 const short=await noop();assert.equal(short.state.life.inTransit[0].remaining,letter.remaining-10);
 advance(f,short,'2026-05-12T10:10');const sameTime=await noop();
 assert.deepEqual(sameTime.state.life.inTransit,short.state.life.inTransit);
 advance(f,sameTime,'2026-05-12T10:41');f.scene.stages[0].onstagePersonIds=['c'];
 const blocked=await noop();assert.equal(blocked.state.knowledge.length,1);
 assert.equal(blocked.state.life.inTransit[0].remaining,0);
 advance(f,blocked,'2026-05-12T10:42');f.scene.stages[0].onstagePersonIds=[];f.scene.stages[0].offstagePersonIds=['c'];
 const arrived=await noop();assert.equal(arrived.state.life.inTransit,undefined);
 assert.equal(arrived.state.knowledge.length,2);
 advance(f,arrived,'2026-05-12T10:43');
 assert.equal(view(2).reports[0].claim,'请问换班时间');assert.equal(view(2).reports[0].new,true);
 assert.doesNotMatch(JSON.stringify(view(2)),/蓝瓷瓶|信封|重复投递/);
 assert.doesNotMatch(JSON.stringify(view(1)),/换班时间/);
 const final=await noop();assert.equal(final.state.knowledge.length,2);
 assert.equal(final.state.life.pending.c,undefined);
 assert.ok(audit.some(([s,d])=>s==='life-outcomes'&&d.transfers?.received===1));
 assert.doesNotMatch(JSON.stringify(audit),/换班时间|蓝瓷瓶/);
});
test('a delayed relay checks the original chain again, even if the source fell out of the recent view',async()=>{
 const f=fixture('b');
 f.state.activities=[];
 const first=await runLifeTurn(f,options(async()=>({events:[{key:'post',participantIds:['b'],description:'将便笺放进信箱。'}],deliveries:[
   {eventId:'secret',toPersonId:'c',route:'drop',minutes:5,claim:'听说有封信'},
   {eventId:'secret',toPersonId:'c',route:'drop',minutes:5,claim:'听说有封信',dispatchKey:'post',dispatchQuote:'放进信箱'},
   {eventId:'invented',toPersonId:'a',route:'mail',minutes:1,claim:'假的'},
 ]})));
 assert.equal(first.state.life.inTransit.length,1);
 assert.equal(first.state.life.inTransit[0].dispatchEventId,first.state.events.at(-1).id);
 advance(f,first,'2026-05-12T10:30');f.scheduled.clear();
 f.state.events.push(...Array.from({length:15},(_,i)=>({id:'k'+i,description:'琐事',participantIds:['b'],sources:[]})));
 const next=()=>runLifeTurn(f,options(()=>assert.fail('a delivery should not need another request')));
 const ok=await next();
 assert.equal(ok.state.knowledge.at(-1).previousViaEventId,'msg');
 assert.equal(ok.state.knowledge.at(-1).reason,'听说有封信');
 f.state.events[1].correction={reason:'没有转告过'};
 const bad=await next();
 assert.equal(bad.state.life.inTransit,undefined);assert.equal(bad.state.knowledge.length,1);
});


test('a shopkeeper staying for two hours gets no repeat calls, but a new visitor can cross paths during the stay',async()=>{
 const f=fixture('a','b');
 f.state.activities=[];f.state.events=[];f.state.knowledge=[];
 const first=await runLifeTurn(f,options(async({input})=>({plans:input.people[0].id==='a'?
   [{text:'看店',place:'春日杂货',at:'2026-05-12T10:00',until:'2026-05-12T12:00'}]:
   [{text:'去买东西',place:'春日杂货',at:'2026-05-12T10:15',until:'2026-05-12T10:35'}]})));
 assert.equal(first.state.life.intentions.a[0].review,undefined);
 f.scheduled.clear();
 advance(f,first,'2026-05-12T10:00');
 for(let i=0;i<8;i++){
   const out=await runLifeTurn(f,options(()=>assert.fail('a continuing stay never creates a solo deadline')));
   advance(f,out,'2026-05-12T10:0'+(i+1));
 }
 f.scene.currentClock='2026-05-12T10:30';
 for(let i=0;i<20&&lifeJobs(f)[0].actors.length!==2;i++)f.state.scopeId='shop'+i;
 assert.equal(lifeJobs(f)[0].actors.length,2);
 const second=await runLifeTurn(f,options(async({input})=>{
   assert.equal(input.from,'2026-05-12T10:15');assert.equal(input.until,'2026-05-12T10:30');
   return {quietReason:'各忙各的'};
 }));
 advance(f,second,'2026-05-12T10:31');
 assert.equal(lifeJobs(f).length,0);
});

test('a person who has not themselves accumulated a second request can be encountered by a visitor, within budget',()=>{
 const f=fixture();
 f.state.activities=[];f.state.events=[];f.state.knowledge=[];
 f.state.life={pending:{},lastConsidered:{},seenMedia:{},opportunityMinutes:{b:300},intentions:{
  a:[{text:'看店',at:'2026-05-12T08:00',until:'2026-05-12T09:40',place:'东门理发店'}],
  b:[{text:'剪发',place:'东门理发店'}]}};
 let matches=0;
 for(let i=0;i<40;i++){
   f.state.scopeId='meet'+i;
   const jobs=lifeJobs(f);
   assert.equal(jobs.length,1);
   if(jobs[0].actors.length===2){
     matches++;
     assert.equal(jobs[0].interval.until,'2026-05-12T09:40');
   }
 }
 assert.ok(matches>0&&matches<40);
 f.scene.currentClock='2026-05-12T09:01';assert.equal(lifeJobs(f).length,0);
});


test('a passing glance cannot start a joint business, create roles, or add a second scene',async()=>{
 const f=fixture();f.state.activities=[];f.state.knowledge=[];f.state.events=[];
 f.state.foundation.groups=[];
 const at='2026-05-12T09:30',stop={text:'经过码头',at,place:'三号码头',passing:true};
 f.state.life={pending:{},lastConsidered:{},seenMedia:{},intentions:{a:[stop],b:[{...stop}]}};
 for(let i=0;i<50&&lifeJobs(f)[0].outcome!=='照面';i++)f.state.scopeId='glance'+i;
 const out=await runLifeTurn(f,options(async({input})=>{
   assert.equal(input.chance,'照面');
   const pair=input.jointParticipantIds;
   return {events:[{key:'see',participantIds:pair,description:'两人迎面点了一下头。'},
    {key:'again',participantIds:pair,description:'下午又见了一面。'}],
    activities:[{key:'a',description:'决定合伙开店',participantIds:pair,status:'active'}],
    relations:[{fromPersonId:'a',toPersonId:'b',fromRole:'合伙人',toRole:'合伙人',basisEventIds:['see']}]};
 }));
 assert.equal(out.state.events.length,1);
 assert.equal(out.state.activities.length,0);assert.equal(out.state.foundation.relations.length,0);
 assert.equal(out.state.events[0].sighting,true);
 assert.deepEqual(out.state.life.pending,{});
 const owner=personalView({...f,state:out.state},{actors:[f.people[0]]});
 assert.deepEqual(owner.contacts,[]);assert.match(owner.direct[0].description,/点了一下头/);
});

test('the real wire keeps the planned recipient local and does not grant knowledge during dispatch',async()=>{
 const {createModelRequester}=await import('../models/client.ts');
 const f=fixture('a','c');
 f.state.life={pending:{},lastConsidered:{},seenMedia:{},intentions:{a:[{text:'问换班',toPersonId:'c'}]}};
 const calls=[];
 const model=createModelRequester({primary:{}},{async generate(_profile,messages){
  const req=JSON.parse(messages[1].content);
  calls.push(req.people[0].name);
  if(req.people[0].name!=='A'){
    assert.doesNotMatch(JSON.stringify(req),/换班|蓝瓷瓶/);
    return JSON.stringify({quietReason:'无事'});
  }
  assert.equal(req.opportunity.toPersonId,req.contacts.find(c=>c.name==='C').personId);
  assert.match(req.opportunity.toPersonId,/^P[23]$/);
  return JSON.stringify({events:[{key:'dispatch',participantIds:['P1'],description:'托值班处捎话。'}],
    deliveries:[{eventId:'dispatch',toPersonId:req.opportunity.toPersonId,claim:'今天何时换班？',route:'drop',minutes:5}]});
 }});
 const out=await runLifeTurn(f,options(null,{model}));
 assert.deepEqual(calls.sort(),['A','C']);
 assert.equal(out.state.life.inTransit[0].toPersonId,'c');
 assert.equal(out.state.knowledge.length,1);
});

test('circle mood changes the chances of an ordinary approach but never supplies a fact or a new contact',async()=>{
 const {contactOpportunity}=await import('./life-opportunities.ts');
 function count(affinity,aversion){
   let count=0;
   for(let i=0;i<300;i++){
     const offer=contactOpportunity({seed:'circle'+i,plans:[],preferred:new Set(),sent:[],recent:new Set(),
       contacts:[{personId:'b',circles:[1]},{personId:'c',circles:[2]}],
       mood:[{circle:1,values:{affinity,aversion}}],working:false,personal:true,waiting:false});
     if(offer.toPersonId==='b')count++;
     assert.ok(!offer.toPersonId||['b','c'].includes(offer.toPersonId));
   }
   return count;
 }
 assert.ok(count(80,0)>count(0,80));
});


test('unfinished letters remain private even with a dispatch instruction, including old queued drafts',async()=>{
 const f=fixture('a');
 const draft='写好给邻居的信，封好火漆待发。';
 const plan='打算与密信一并明日交信使送出。';
 const old=[draft,plan].map((description,i)=>({id:'old'+i,participantIds:['a'],description,sources:[]}));
 f.state.events.push(...old);
 f.state.life={lastConsidered:{},intentions:{},seenMedia:{},inTransit:old.map(e=>({
   eventId:e.id,fromPersonId:'a',toPersonId:'c',remaining:1,route:'mail',as:'direct',claim:'不该传出去'
 }))};
 const first=await runLifeTurn(f,options(async({input})=>{
   assert.deepEqual(input.drafts,['old0','old1']);assert.doesNotMatch(JSON.stringify(input),/不该传出去/);
   return {events:[draft,plan,'写下便笺。','把信投邮。','把信投邮。'].map((description,i)=>({participantIds:['a'],key:'e'+i,description})),
     deliveries:[0,1,2,3,4].map(i=>({eventId:'e'+i,toPersonId:'c',route:'mail',minutes:5,claim:i===3?'典礼已于今日午前中断。':'信件'+i}))};
 }));
 assert.deepEqual(first.state.life.inTransit.map(m=>m.claim),['信件4']);
 assert.equal(first.state.knowledge.length,1);
 assert.ok(first.state.events.some(e=>e.description===draft));
 assert.equal(f.state.life.inTransit.length,2);
});


test('readers of one medium find different topics across issues without learning the catalogue or failed searches',async()=>{
 const f=fixture('a','b','c');
 f.people[0].foundationFields={interests:'河运与港口'};
 const refs=['early','later','future'].map((recordId,i)=>({recordId,medium:'纸媒',count:1,throughSeq:i+2}));
 const entries=[
   {source:'甲报',title:'港口河运',body:'北岸码头增设泊位',sourceSeq:2},
   {source:'乙报',title:'婚礼中断',body:'教堂发布一则声明',sourceSeq:3},
   {source:'丙报',title:'赛马',body:'下周赛马',sourceSeq:4}
 ];
 let reads=0;
 const repo={list:async()=>({refs}),read:async(scope,requested)=>{
   reads++;assert.deepEqual(requested.map(r=>r.recordId),['later','early']);
   return refs.slice(0,2).map((r,i)=>({recordId:r.recordId,entries:[entries[i]]}));
 }};
 const out=await runLifeTurn(f,options(async({input})=>{
   assert.doesNotMatch(JSON.stringify(input),/泊位|一则声明|赛马|甲报|乙报/);
   return {readMedium:'纸媒',readTopic:({a:'',b:'婚礼',c:'赛马'})[input.people[0].id]};
 },{repo}));
 assert.equal(reads,1);
 const read=out.state.events.filter(e=>e.publication);
 assert.equal(read.length,2);
 assert.match(read.find(e=>e.participantIds[0]==='b').description,/一则声明/);
 assert.match(read.find(e=>e.participantIds[0]==='a').description,/泊位/);
 assert.equal(out.state.life.seenMedia.c,undefined);
 assert.doesNotMatch(JSON.stringify(personalView({...f,state:out.state},{actors:[f.people[2]]})),/泊位|声明|赛马/);
});

test('a cross-month jump runs one batch and delivers only addressed words after the shared cutoff',async()=>{
 const f=fixture('c');
 f.state.storyTime.text='帝历1032年10月31日 09:00';
 f.prepared.currentClock=f.scene.currentClock='帝历1032年11月3日 06:05';
 f.state.life={lastConsidered:{},seenMedia:{},intentions:{},inTransit:[
  {fromPersonId:'a',toPersonId:'c',eventId:'secret',route:'mail',as:'direct',remaining:4145,claim:'周末取件'},
  {fromPersonId:'a',toPersonId:'b',eventId:'extra',route:'mail',as:'direct',remaining:4146,claim:'查收回信'}]};
 f.state.events.push({id:'extra',participantIds:['a'],description:'回信已寄出',sources:[]});
 const calls=[];
 const out=await runLifeTurn(f,options(async({input})=>{
   calls.push(input.people[0].id);
   assert.equal(input.elapsedMinutes,4145);
   assert.doesNotMatch(JSON.stringify(input.reports),/周末取件|查收回信/);
   return {quietReason:'照常'};
 }));
 assert.deepEqual(calls.sort(),['a','c']);
 assert.equal(out.state.simulationRanges.at(-1).kind,'elapsed');
 assert.equal(out.state.life.inTransit.length,1);
 assert.equal(out.state.life.inTransit[0].remaining,1);
 advance(f,out,'帝历1032年11月3日 06:06');
 const recipient=personalView(f,{actors:[f.people[2]]});
 assert.equal(recipient.reports.at(-1).claim,'周末取件');
 assert.doesNotMatch(JSON.stringify(recipient),/蓝瓷瓶|查收回信/);
 assert.doesNotMatch(JSON.stringify(personalView(f,{actors:[f.people[1]]})),/周末取件|查收回信/);
});

test('mutual contacts share only their delivered words, never a third party, pending mail or a visit guarantee',()=>{
 const f=fixture(),actors=f.people.slice(0,2);
 f.state.events.push({id:'reply',participantIds:['b'],description:'本人私事',sources:[]},
  {id:'via',participantIds:['b','a'],description:'乙回复甲：知道了',sources:[]},
  {id:'other',participantIds:['b','c'],description:'乙告诉丙：楼下见',sources:[]});
 f.state.knowledge.push({personId:'a',fromPersonId:'b',reason:'知道了',eventId:'reply',viaEventId:'via',sources:[]},
  {personId:'c',fromPersonId:'b',reason:'楼下见',eventId:'reply',viaEventId:'other',sources:[]});
 f.state.life={intentions:{},seenMedia:{},lastConsidered:{},inTransit:[{
  fromPersonId:'a',toPersonId:'b',eventId:'secret',route:'mail',as:'direct',remaining:10,claim:'未送达'}]};
 const view=()=>personalView(f,{actors,bilateral:true});
 assert.deepEqual(view().sharedMessages.map(m=>m.claim).sort(),['有封信','知道了'].sort());
 assert.equal(view().chance,personalView(f,{actors}).chance);
 assert.doesNotMatch(JSON.stringify(view()),/楼下见|本人私事|蓝瓷瓶|未送达/);
 assert.equal(personalView(f,{actors,outcome:'照面'}).sharedMessages,undefined);
 assert.equal(personalView(f,{actors:f.people,bilateral:true}).sharedMessages,undefined);
 f.scene.calibration={knowledgeCorrections:[{personId:'b',eventId:'reply'}]};
 assert.deepEqual(view().sharedMessages.map(m=>m.claim),['有封信']);
 f.state.knowledge[0].correction={treatment:'retained-report',reason:'已修正'};
 assert.equal(view().sharedMessages,undefined);
});

test('posted mail is bound to the actual handoff, not a copied sentence or a past letter',async()=>{
 const f=fixture('a');
 const rows=[
  ['将单据交信使出发。',undefined],
  ['写第三封急件交信使带回，嘱其尽快。',undefined],
  ['写下便笺，询问货期，托商行渠道转交。','写下便笺，托商行渠道转交。'],
  ['听说行会昨日发出的公文尚未送达，决定回信表示愿意帮忙。',undefined],
  ['收到此前发出的通知。','发出'],
  ['回函交信使送往码头。','回函交信使送往城门。'],
  ['写回信，盖印交驿卒送往码头。','写回信，盖印，交驿卒送往码头'],
  ['叫来骑兵交代驿站转递。','叫来骑兵交代驿站转递给邻居'],
 ];
 const out=await runLifeTurn(f,options(async()=>({
  events:rows.map(([description],i)=>({participantIds:['a'],key:'e'+i,description})).concat([
   {participantIds:['a'],key:'bad',kind:'dispatch',description:'错件交信使带回。'},
   {participantIds:['a'],key:'dup',kind:'dispatch',description:'又一次交信使出发。'},
   {participantIds:['a'],key:'independent',description:'整理物品。'}]),
  deliveries:rows.map(([,dispatchQuote],i)=>({eventId:'e'+i,toPersonId:'c',route:'mail',minutes:10,claim:'消息'+i,dispatchQuote})).concat([
   {eventId:'bad',toPersonId:'nobody',route:'mail',minutes:5,claim:'错人'},
   {eventId:'dup',toPersonId:'c',route:'mail',minutes:0,claim:'无效时间'}])
 })));
 assert.deepEqual(out.state.life.inTransit.map(m=>m.claim),['消息0','消息1','消息2','消息6','消息7']);
 const written=out.state.events.map(e=>e.description).join(' ');
 assert.match(written,/整理物品/);assert.match(written,/决定回信/);
 assert.doesNotMatch(written,/错件|又一次|送往城门|回函交信使送往码头/);
 assert.equal(out.state.knowledge.length,1);
 for(const m of out.state.life.inTransit)assert.ok(out.state.events.some(e=>e.id===m.eventId));
});

test('an unbound delivery cannot close a job or leave a sent event, unrelated actions survive',async()=>{
 const f=fixture('a');
 const out=await runLifeTurn(f,options(async()=>({
   activities:[{id:'hide',status:'completed',description:'口信已送出。',participantIds:['a']}],
   events:[{key:'note',activityId:'hide',participantIds:['a'],description:'交仆从放到书房案头。'},
     {key:'solo',participantIds:['a'],description:'煮了一碗面。'}],
   deliveries:[{eventId:'secret',toPersonId:'c',claim:'周日来。',route:'drop',minutes:30}],
 })));
 assert.equal(out.state.activities.find(a=>a.id==='hide').status,'active');
 assert.equal(out.state.life.inTransit,undefined);
 assert.equal(out.state.events.length,3);
 assert.equal(out.state.events.at(-1).description,'煮了一碗面。');
});

test('a pending reply about a previously issued document cannot turn into an outbound letter',async()=>{
 const f=fixture('a');
 f.state.events.push({id:'reply',participantIds:['a'],description:'得知商行上周发出的文书未到，决定回信表示愿意帮忙。',sources:[]});
 f.state.life={lastConsidered:{},intentions:{},seenMedia:{},inTransit:[{
   fromPersonId:'a',toPersonId:'c',eventId:'reply',route:'mail',as:'direct',remaining:0,claim:'我去询问。'}]};
 const out=await runLifeTurn(f,options(async({input})=>{
   assert.doesNotMatch(JSON.stringify(input.sent),/我去询问/);return {quietReason:'平静'};
 }));
 assert.equal(out.state.knowledge.length,1);
 assert.equal(out.state.life.inTransit,undefined);
 assert.equal(f.state.life.inTransit.length,1);
});


test('confirmed temporary people pause otherwise valid sealed mail without sending it or restoring revoked letters',async()=>{
  const {mailFor}=await import('./life-mail.ts');
  for(const hidden of ['a','c']){
    const f=fixture();
    const letter={fromPersonId:'a',toPersonId:'c',eventId:'secret',claim:'保密便条',route:'mail',as:'direct',remaining:10};
    f.people=f.people.filter(person=>person.id!==hidden);
    f.state.foundation.people.push({id:hidden,qqjPersonId:'external:'+hidden});
    f.state.life={intentions:{},lastConsidered:{},seenMedia:{},inTransit:[letter]};
    for(const [temporaryIds,invalid,expected] of [[[],false,0],[[hidden],false,1],[['external:'+hidden],false,1],[[hidden],true,0]]){
      const events=[],knowledge=[];
      const state=invalid?{...f.state,events:[]}:f.state;
      const mail=mailFor({...f,state,temporaryIds},events,knowledge);
      const queued=mail.finish(state,new Map());
      assert.deepEqual(queued,expected?[letter]:[]);
      assert.deepEqual(events,[]);
      assert.deepEqual(knowledge,[]);
    }
  }
});

test('幕后支线沿已排个人机会推进、停顿并收束，普通请求、传话和正文注入均隔离',async()=>{
 const {projectWorldState}=await import('../domain/world-state.ts');
 const {hearingSections}=await import('../ui/hearing-activities.ts');
 const {hearingScenePrompt}=await import('../host/hearing-injection.ts');
 const f=fixture();
 f.people[0].displayName='修琴师';
 f.people[0].foundationFields={interests:'修复旧琴',motivations:'办独奏会'};
 f.state.activities=[];f.state.events=[];f.state.knowledge=[];
 f.state.foundation.groups=[];
 f.state.life={lastConsidered:{a:2},opportunityMinutes:{a:600},intentions:{},seenMedia:{}};
 const calls=[],secret='旧琴音柱断了';
 let attempts=0;
 for(let k=0;k<6;k++){
  const before=calls.length;
  const out=await runLifeTurn(f,options(async({instructions,input})=>{
   calls.push(input);
   assert.equal(input.people.length,1);
   if(!input.previous){
    assert.doesNotMatch(JSON.stringify(input),/旧琴音柱断了|独奏会取消/);
    return {quietReason:'无事'};
   }
   assert.match(instructions,/幕后/);
   assert.doesNotMatch(JSON.stringify(input),/私念|蓝瓷瓶|圈子|联系人/);
   if(!attempts++)assert.deepEqual(input.previous,[]);
   else assert.equal(input.previous.at(-1).text,secret);
   if(attempts===2)return {quietReason:'还在积攒材料'};
   return {offstage:{step:attempts===1?'turn':'end',text:attempts===1?secret:'独奏会取消，旧琴改作练习琴'},
    events:[{key:'x',participantIds:['a'],description:secret,publicCue:secret}],
    activities:[{key:'y',participantIds:['a'],status:'active',description:secret}],
    plans:[{text:secret}],deliveries:[{toPersonId:'b',eventId:'x',claim:secret}],knowledge:[{eventId:'x',personId:'a',reason:secret}]};
  }));
  assert.equal(calls.length,before+1);
  assert.equal(out.state.life.offstage[0].turns.length,k>=4?2:1);
  const {life,...ordinary}=out.state;
  assert.doesNotMatch(JSON.stringify(ordinary),/旧琴音柱断了|独奏会取消/);
  assert.deepEqual([ordinary.events,ordinary.activities,ordinary.knowledge],[[],[],[]]);
  assert.equal(life.intentions.a,undefined);
  assert.doesNotMatch(JSON.stringify(personalView({...f,state:out.state},{actors:[f.people[0]]})),/旧琴音柱断了/);
  assert.doesNotMatch(JSON.stringify(personalView({...f,state:out.state},{actors:f.people.slice(0,2)})),/旧琴音柱断了/);
  const world=projectWorldState('q',f.people.map(p=>({id:p.id,name:p.displayName})),out.state);
  assert.equal(hearingScenePrompt(world,'修琴师正在擦拭旧琴',99),'');
  const row=hearingSections(world).flatMap(group=>group.rows).find(row=>row.id==='offstage:a');
  assert.match(row.body,k>=4?/幕后收束/:/幕后进展/);
  if(k>=4)assert.match(row.earlierProgress[0].body,/旧琴音柱断了/);
  advance(f,out,new Date(Date.UTC(2026,4,12,10+48*(k+1))).toISOString().slice(0,16));
 }
 assert.equal(attempts,3);
});

test('offstage private envelope uses the development wire, respects a live player and discards ordinary payloads',async()=>{
 const {createModelRequester}=await import('../models/client.ts');
 for(const player of [false,true]){
  const f=fixture();
  const who=player?'persona:actor':'a',actor=f.people[0];
  actor.id=who;
  if(player)actor.specialRole='user';
  actor.foundationFields={interests:'装订古书'};
  f.prepared.materials[0].materials[0].personId=who;
  f.state.foundation.groups=[];
  f.state.activities=[];f.state.events=[];f.state.knowledge=[];
  f.state.life={lastConsidered:{[who]:1},opportunityMinutes:{[who]:600},intentions:{},seenMedia:{}};
  const profile={url:'https://example.invalid',model:'offline',key:'local'};
  let count=0;
  const model=createModelRequester({primary:profile,secondary:profile},{generate:async(spec,messages)=>{
   count++;
   assert.equal(spec,profile);
   const data=JSON.parse(messages[1].content);
   assert.equal(data.people.length,1);
   assert.equal(Object.hasOwn(data,'previous'),!player);
   if(player)return '{"quietReason":"回家"}';
   assert.equal(data.people[0].interests,'装订古书');
   assert.match(messages[0].content,/offstage/);
   return JSON.stringify({development:{events:[{key:'a',participantIds:[data.people[0].id],description:'夹带共同动作'}],
    plans:[{text:'夹带行动'}],readMedium:'广播',deliveries:[{claim:'夹带私信'}]}});
  }});
  const out=await runLifeTurn(f,options(null,{model}));
  assert.equal(count,1);
  assert.doesNotMatch(JSON.stringify(out.state),/夹带/);
  assert.equal(out.state.life.offstage,undefined);
  assert.equal(Boolean(out.state.life.offstageAttempt),!player);
 }
});

test('a due owner outside preparation keeps the same slot without opening the calendar or requesting unrelated materials',async()=>{
 const {encodeQQJPersonId}=await import('../sources/qqj-person-id.ts');
 const f=fixture(),actor=f.people[2],binding=encodeQQJPersonId('q','only-c');
 actor.qqjPersonId=binding;
 f.prepared.materialPersonIds=['a'];
 f.prepared.materials[0].materials=f.prepared.materials[0].materials.slice(0,1);
 f.scene.currentClock=f.state.storyTime.text;
 const read=()=>reviewScene({...f,dueMatters:[{at:'2026-05-12T09:00',description:'秘记：金匣密码',personIds:[binding]}]},
   {request:async()=>({stages:f.scene.stages,endClock:f.scene.currentClock})});
 f.scene=await read();
 assert.deepEqual(f.scene.duePersonIds,['c']);
 f.scheduled=new Set(f.scene.duePersonIds);
 const reads=[],packets=[];
 await runLifeTurn(f,options(async({input})=>{
  packets.push(input);
  return {quietReason:'照常巡营'};
 },{materials:{async readForQuestions(requests){
   reads.push(requests.flatMap(r=>r.personIds));
   return requests.map(()=>({status:'empty',message:'',routerText:'金匣密码',materials:[],coverage:{partial:false}}));
 }}}));
 assert.deepEqual(reads,[[binding]]);
 assert.deepEqual(packets.map(r=>r.people.map(p=>p.id)),[['c']]);
 assert.doesNotMatch(JSON.stringify(packets),/金匣密码|秘记|dueMatters|私念a|蓝瓷瓶/);
 f.people[0].qqjPersonId=binding;
 assert.deepEqual((await read()).duePersonIds,[]);
 delete f.people[0].qqjPersonId;
 actor.inferredProvider=true;
 assert.deepEqual((await read()).duePersonIds,[]);
});

test('one owner may use their ordinary state and profile; a repeated or inferred provider cannot lend private material',async()=>{
 const {encodeQQJPersonId}=await import('../sources/qqj-person-id.ts');
 const f=fixture(),actor=f.people[2],peer=f.people[1];
 actor.displayName=peer.displayName;
 actor.qqjPersonId=encodeQQJPersonId('q','pilot');
 actor.presentationSource={personality:'言简意赅',relations:''};
 actor.foundationFields={identity:'教师',life:'白天上课',interests:'制茶',motivations:'办茶会'};
 f.prepared.materials[0].materials[2].stateText='本人资料：要先办茶会\n作者塑造参考：全览暗记';
 const solo=()=>personalView(f,{actors:[actor]});
 assert.equal(solo().people[0].personality,'言简意赅');
 assert.equal(solo().people[0].identity,'教师');
 assert.equal(solo().people[0].life,'白天上课');
 assert.match(JSON.stringify(solo().personal),/本人资料/);
 assert.doesNotMatch(JSON.stringify(solo()),/全览暗记|私念a/);
 assert.doesNotMatch(JSON.stringify(personalView(f,{actors:[actor,peer]})),/本人资料|私念c|白天上课/);
 peer.qqjPersonId=actor.qqjPersonId;
 assert.deepEqual(solo().personal,{current:[],history:[]});
 delete peer.qqjPersonId;
 actor.inferredProvider=true;
 assert.deepEqual(solo().personal,{current:[],history:[]});
});

test('a single personal floor with a unique object binds only that new activity and its own plan; a new memory id can correct the owner',async()=>{
 const {reconcileMatters}=await import('../domain/stopped-activities.ts');
 const f=fixture('a'),person=f.people[0],stable='qqj:'+JSON.stringify(['q','one']);
 person.qqjPersonId=stable;
 const row=f.prepared.materials[0].materials[0];
 row.memoryText='本人行动（AI #3；记忆 ref-a）：打算「收拾文学社评分表」；结果：尚未交表';
 row.refs=[{memoryId:'ref-a',floorIds:['F1']}];
 const origin={scopeId:'q',eventId:'event-a',matterId:'matter-a',sourceFloorId:'F1',sourceFloorMemoryId:'ref-a',personId:stable};
 const entry={...origin,description:'不能给本人的事件附注',title:'其他人的安排',object:'文学社评分表'};
 f.matterEvidence=[entry];
 const out=await runLifeTurn(f,options(async({input})=>{
  assert.doesNotMatch(JSON.stringify(input),/不能给本人的事件附注|其他人的安排|event-a|sourceFloor/);
  if(input.people[0].id!=='a')return {quietReason:'暂歇'};
  assert.match(JSON.stringify(input),/文学社评分表/);
  return {activities:[{key:'grade',description:'整理抽屉，等回电',participantIds:['a'],status:'active'},
    {key:'run',description:'去体育馆准备运动会',participantIds:['a'],status:'active'}],
   events:[{key:'grade-step',description:'将文学社评分表装进信封',activityId:'grade',participantIds:['a']}],
   plans:[{text:'晚上送去',activityId:'grade'},{text:'跑三公里',activityId:'run'}]};
 }));
 const state=JSON.parse(JSON.stringify(out.state));
 assert.equal(state.matterLinks?.length,1);
 assert.deepEqual(state.matterLinks[0].origin,origin);
 assert.equal(state.life.intentions.a[0].activityId,state.matterLinks[0].activityIds[0]);
 for(const patch of [{scopeId:'other'},{sourceFloorId:'F2'},{eventId:'event-b'},{matterId:'matter-b'}]){
  const changed={...entry,sourceFloorMemoryId:'new',personId:'qqj:other',...patch};
  assert.equal(reconcileMatters(state,[changed]),state);
 }
 assert.equal(reconcileMatters(state,[]),state);
 const fixed=reconcileMatters(state,[{...entry,sourceFloorMemoryId:'new',personId:'qqj:other'}]);
 assert.equal(fixed.activities.length,2);
 assert.equal(fixed.stopped.activities.length,1);
 assert.deepEqual(fixed.life.intentions.a.map(p=>p.text),['跑三公里']);
 assert.equal(fixed.events.some(e=>e.description.includes('文学社')),false);
 assert.equal(fixed.activities.some(a=>a.description.includes('运动会')),true);
 assert.deepEqual(fixed.stopped.events.at(-1).participantIds,['a']);
 row.memoryText=row.memoryText.replace('ref-a','ref-b')+'\n本人行动（AI #3；记忆 ref-b）：打算「今天画幅画」';
 row.refs[0].memoryId='ref-b';
 const wire=JSON.stringify(personalView({...f,state:fixed},{actors:[person]}));
 assert.doesNotMatch(wire,/文学社|晚上送去/);
 assert.match(wire,/今天画幅画/);
 row.refs[0].floorIds=['F2'];
 assert.match(JSON.stringify(personalView({...f,state:fixed},{actors:[person]})),/文学社/);
});
