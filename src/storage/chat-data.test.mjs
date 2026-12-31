import '../../scripts/source-loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const {createChatData,hasChatData}=await import('./chat-data.ts');
const {createBainiaoClient}=await import('./bainiao-client.ts');
const {createDevelopmentDiagnostics}=await import('../diagnostics/development.ts');
const {createPluginSettings}=await import('../host/plugin-settings.ts');
const {createEmptyState}=await import('../domain/world-state.ts');
const {createPeopleWorld}=await import('../application/people-world.ts');

const key=i=>'smell~'+(i+1)+'~abc~issue-'+i+'~1~广播';
const noop=()=>{};
function fixture(count=2){
  const host={chatId:'月湾',extensionSettings:{'st-dollars':{
    pluginEnabled:true,smellSchedules:{A:{everyReplies:8,enabledAfter:9},B:{everyReplies:10,enabledAfter:2}}
  }},saveSettingsDebounced(){f.settingsWrites++;}};
  const f={id:'A',settingsWrites:0,complete:true,
    world:{revision:4,generationId:'v1',data:{...createEmptyState('A'),automaticDevelopmentEnabled:true}},
    media:Array.from({length:count},(_,i)=>i===0?'media-older-0':key(i)),deletes:[],active:0,peak:0,
    logs:{revision:2,data:{schemaVersion:1,runs:['A','B',null].map((scopeId,i)=>({id:String(i),startedAt:Date.now(),scopeId,events:[]}))}},
  };
  const client={
    async get(collection,id){
      if(collection==='diagnostics-development'){assert.equal(id,'recent');return structuredClone(f.logs);}
      assert.equal(collection,'npc-world-A');assert.equal(id,'world');return structuredClone(f.world);
    },
    async put(collection,id,data,rev){
      assert.equal(collection,'diagnostics-development');assert.equal(id,'recent');
      assert.equal(rev,f.logs.revision);return f.logs={revision:rev+1,data:structuredClone(data)};
    },
    async listRecordIds(collection){assert.equal(collection,'npc-media-A');return {complete:f.complete,ids:f.media.slice()};},
    async removePermanent(collection,id,revision,options){
      f.deletes.push(id);
      if(collection==='npc-world-A'){
        assert.equal(id,'world');assert.equal(revision,f.world.revision);assert.equal(options.generationId,f.world.generationId);
        if(!f.noAck)f.world=null;
        return;
      }
      assert.equal(collection,'npc-media-A');assert.equal(revision,1);
      f.peak=Math.max(++f.active,f.peak);
      await new Promise(resolve=>setImmediate(resolve));f.active--;
      if(id===f.fail)throw Error('conflict');
      f.media=f.media.filter(item=>item!==id);
    }
  };
  const settings=createPluginSettings(()=>host);
  const diagnostics=createDevelopmentDiagnostics({client});
  return Object.assign(f,{host,diagnostics,settings,cleanup:createChatData(client,()=>f.id,settings,diagnostics,()=>host)});
}

test('preview is read-only, clear handles old and new records in bounded groups and keeps other chats',async()=>{
  const f=fixture(19),plan=await f.cleanup.preview();
  assert.equal(plan.media.length,19);assert.equal(plan.diagnostics,1);
  assert.deepEqual(f.deletes,[]);assert.equal(f.settingsWrites,0);
  const progress=[];
  await f.cleanup.clear(plan,n=>progress.push(n));
  assert.equal(f.peak,4);assert.equal(f.active,0);assert.deepEqual(progress,[0,4,8,12,16,19]);
  assert.equal(f.deletes.at(-1),'world');assert.equal(f.world,null);
  assert.deepEqual(f.logs.data.runs.map(r=>r.scopeId),['B',null]);
  assert.deepEqual(f.host.extensionSettings['st-dollars'],{pluginEnabled:true,smellSchedules:{B:{everyReplies:10,enabledAfter:2}}});
  assert.equal(f.settingsWrites,1);
  const empty=await f.cleanup.preview();assert.equal(hasChatData(empty),false);
  await f.cleanup.clear(empty,assert.fail);assert.equal(f.settingsWrites,1);
});

test('incomplete/unknown directory, wrong scope and changes since preview never issue a delete',async()=>{
  for(const modify of [
    f=>{f.id=null;},f=>{f.id='B';},f=>{f.host.chatId='another';},f=>{f.complete=false;},
    f=>{f.world.data.scopeId='B';},f=>{f.world.revision++;},f=>{f.world.generationId='recreated';},
    f=>{f.media.push('other');},f=>{f.media[0]=key(100);},f=>{f.media.push(f.media[0]);},
    f=>{f.logs.revision++;},f=>{f.settings.saveSmellSchedule('A',{everyReplies:2,enabledAfter:null});}
  ]){
    const f=fixture(),plan=await f.cleanup.preview();modify(f);
    await assert.rejects(f.cleanup.clear(plan,assert.fail));
    assert.deepEqual(f.deletes,[]);assert.equal(f.logs.data.runs.length,3);
  }
});

test('after partial failure workers are drained, the world survives and retry only deletes the remainder',async()=>{
  const f=fixture(13);f.fail=key(1);
  await assert.rejects(f.cleanup.clear(await f.cleanup.preview(),noop),/已清除 3 组/);
  assert.equal(f.active,0);assert.equal(f.deletes.length,4);assert.equal(f.media.length,10);
  assert(f.world);assert.equal(f.settingsWrites,0);f.fail=null;
  await f.cleanup.clear(await f.cleanup.preview(),noop);
  assert.equal(f.world,null);assert.equal(f.media.length,0);
});

test('scope change mid-cleanup stops at the group boundary and unconfirmed world deletion is reported',async()=>{
  const f=fixture(8);
  await assert.rejects(f.cleanup.clear(await f.cleanup.preview(),done=>{if(done===4)f.id='B';}),/切换/);
  assert.equal(f.media.length,4);assert(f.world);assert.equal(f.settingsWrites,0);
  f.id='A';f.noAck=true;
  await assert.rejects(f.cleanup.clear(await f.cleanup.preview(),noop),/世界存档仍有记录/);
  assert.equal(f.logs.revision,2);
});

test('cached diagnostics cannot return after a later trace for another chat',async()=>{
  const f=fixture(0);
  const old=f.diagnostics.begin('first',{scopeId:'A'});
  await new Promise(resolve=>setImmediate(resolve));
  await f.cleanup.clear(await f.cleanup.preview(),noop);
  old.record('late',{rawResponse:'old'});
  f.diagnostics.begin('later',{scopeId:'B'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(f.logs.data.runs.map(run=>run.scopeId),['B',null,'B']);
});

test('active cleanup excludes duplicate actions, invalidates pending projection and stops automatic scans',async()=>{
  const f=fixture(),plan=await f.cleanup.preview();
  let invalidations=0,history=0;
  const app=createPeopleWorld({
    chatData:f.cleanup,qqj:{check:id=>assert.equal(id,'A')},
    directory:{readPeople:()=>({status:'empty',scopeId:'A',people:[],message:''})},
    repository:{load:async()=>f.world?{state:f.world.data,revision:f.world.revision}:null},
    history:{readStoryHistory:()=>{history++;return {status:'empty',turns:[],throughSeq:null};}}
  });
  app.configureDevelopment({isEnabled:()=>true,getEveryReplies:()=>1});
  await app.refresh();app.inspectDevelopment();assert.equal(history,1);
  const run=app.clearChatData(plan,noop,()=>invalidations++);
  assert(app.state.value.busy);assert(app.clearing.value);
  await assert.rejects(app.clearChatData(plan,noop,assert.fail),/请先处理/);
  await app.onStoryCompleted({source:'qqj-ready'});await run;
  for(let i=0;i<10;i++)await app.onStoryCompleted({source:'qqj-ready'});
  assert.equal(history,1);assert.equal(invalidations,1);assert.equal(app.state.value.busy,false);
  assert.equal(app.developmentView.value.started,false);
  assert.equal(app.state.value.world.id,'A');assert.equal(app.state.value.processedThroughSeq,null);
});

test('BaiNiao uses one revision-checked permanent DELETE, no fallback after ambiguous responses',async()=>{
  for(const [status,body] of [[200,{permanentlyDeleted:true,deletedRevision:3}],[409,{error:'conflict'}],[200,{}],[200,{permanentlyDeleted:true,deletedRevision:4}]]){
    let calls=0;
    const client=createBainiaoClient({fetchImpl:async(url,options)=>{
      calls++;assert.equal(url,'/api/plugins/st-bainiaodata/v1/records/st-dollars/npc-world-A/world/permanent');
      assert.equal(options.method,'DELETE');assert.equal(JSON.parse(options.body).expectedRevision,3);
      return new Response(JSON.stringify(body),{status});
    }});
    const job=client.removePermanent('npc-world-A','world',3);
    if(body.deletedRevision===3)await job;else await assert.rejects(job);
    assert.equal(calls,1);
  }
});

test('a late media record in an initially empty directory keeps the world intact',async()=>{
  const f=fixture(0);
  await assert.rejects(f.cleanup.clear(await f.cleanup.preview(),()=>f.media.push(key(7))),/目录已变化/);
  assert.deepEqual(f.deletes,[]);assert(f.world);
});
