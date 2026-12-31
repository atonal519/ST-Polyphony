import '../../scripts/source-loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const {stopFollowing,reconcileMatters}=await import('./stopped-activities.ts');
const {createEmptyState,projectWorldState}=await import('./world-state.ts');
const {hearingSections}=await import('../ui/hearing-activities.ts');
const {hearingScenePrompt}=await import('../host/hearing-injection.ts');
const {bindMatterSteps}=await import('../simulation/matter-basis.ts');
const sources=[{kind:'simulation',id:'w',label:'推演'}];
const activity=(id,description)=>({id,status:'active',description,participantIds:['a'],sources});
const event=(id,activityId=null,patch={})=>({id,description:id,activityId,sources,participantIds:['a'],simulationWindowId:'w',...patch});
const origin={scopeId:'s',personId:'a',eventId:'q',matterId:'m',sourceFloorId:'f',sourceFloorMemoryId:'v1'};
const proof={...origin,description:'改绑前的任务内容',object:'西街庙会礼单'};
const matter={personId:'a',memoryText:'- 本人行动（AI #2；记忆 v1）：打算「取西街庙会礼单」',refs:[{floorIds:['f'],memoryId:'v1'}]};
test('retire one task and its reports, not separate progress, plans or facts by the same actor',()=>{
 const baseline={...createEmptyState('s'),activities:[activity('first','雨停后去接人，带走收据'),activity('second','另办一事')],
  events:[event('inv','first'),event('other','second'),event('delivery'),event('receipt'),event('dependent','second',{eventLinks:[{eventId:'inv',kind:'continues'}]})],
  knowledge:[{personId:'b',eventId:'inv',viaEventId:'delivery'},{personId:'c',eventId:'inv',viaEventId:'receipt',previousViaEventId:'delivery'},
    {personId:'a',eventId:'other'}],
  life:{intentions:{a:[{text:'雨停后去接人'},{text:'拿药',activityId:'second'}],b:[{text:'等他',invitationId:'inv'}]},
   pending:{a:['inv','other']},inTransit:[{eventId:'inv'},{eventId:'other'}]},
  foundation:{people:[],groups:[{name:'一组',signals:[{eventId:'inv'},{eventId:'other'}],taste:{manualTitle:'保留'}}],
   relations:[{id:'keep',basisEventIds:['inv','other'],sources}]}};
 const before=structuredClone(baseline);
 const next=stopFollowing(baseline,['first']);
 assert.deepEqual(next.activities.map(a=>a.id),['second']);
 assert.deepEqual(next.events.map(e=>e.id),['other']);
 assert.deepEqual(next.knowledge.map(k=>k.eventId),['other']);
 assert.deepEqual(next.life.pending.a,['other']);
 assert.deepEqual(next.life.intentions.a.map(p=>p.text),['雨停后去接人','拿药']);
 assert.deepEqual(next.life.intentions.b,[]);
 assert.deepEqual(next.life.inTransit,[{eventId:'other'}]);
 assert.deepEqual(next.foundation.relations[0].basisEventIds,['other']);
 assert.deepEqual(next.foundation.groups[0].signals,[{eventId:'other'}]);
 assert.equal(next.foundation.groups[0].taste.manualTitle,'保留');
 assert.deepEqual(baseline,before);
 assert.equal(stopFollowing(next,['first']),next);
 const world=projectWorldState('s',[{id:'a',name:'甲',sources:[]}],structuredClone(next));
 const card=hearingSections(world).find(s=>s.id==='echoes').rows.find(row=>row.id==='first');
 assert.equal(card.stopped,true);
 assert.equal(card.activity.status,'active');
 assert.doesNotMatch(hearingScenePrompt(world,'甲',40),/inv|delivery/);
});

test('similar wording, lack of a direct memory, other floor, shared work or ambiguous evidence are not proof',()=>{
 const state={...createEmptyState('s'),activities:[activity('a','需要核实西街庙会礼单的去向')]};
 const bind=(record=proof,line=matter,evidence=[record],owner='a')=>{
  const next=structuredClone(state);
  const actor={id:owner,displayName:'甲',aliases:[]};
  const input={state:createEmptyState('s'),people:[actor],prepared:{materials:[{materials:[line]}]},matterEvidence:evidence};
  bindMatterSteps(input,next,new Map([[owner,[line.memoryText]]]));
  return next;
 };
 assert.equal(bind().matterLinks?.length,1);
 assert.equal(bind({...proof,personId:'b'}).matterLinks,undefined);
 assert.equal(bind({...proof,sourceFloorId:'other'}).matterLinks,undefined);
 assert.equal(bind({...proof,sourceFloorMemoryId:'other'}).matterLinks,undefined);
 assert.equal(bind({...proof,object:'西街庙会节目单'}).matterLinks,undefined);
 assert.equal(bind(proof,matter,[proof,{...proof,eventId:'duplicate'}]).matterLinks,undefined);
 assert.equal(bind(proof,{...matter,refs:[]}).matterLinks,undefined);
 assert.equal(bind(proof,{...matter,refs:[{floorIds:['f','g'],memoryId:'v1'}]}).matterLinks,undefined);
 state.activities[0].participantIds.push('other');
 assert.equal(bind().matterLinks,undefined);
 state.activities[0].participantIds.pop();
 state.activities[0].description='整理手头工作';
 assert.equal(bind({...proof,object:'手头工作'},{...matter,memoryText:matter.memoryText.replace('西街庙会礼单','手头工作')}).matterLinks,undefined);
 assert.equal(reconcileMatters(state,[{...proof,personId:'other'}]),state);
});
