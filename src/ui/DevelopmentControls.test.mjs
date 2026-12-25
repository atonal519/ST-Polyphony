import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import vue from '@vitejs/plugin-vue';
import {createSSRApp,h} from 'vue';
import {renderToString} from 'vue/server-renderer';
let vite,Controls;
test.before(async()=>{vite=await createServer({configFile:false,plugins:[vue()],server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});Controls=(await vite.ssrLoadModule('/src/ui/DevelopmentControls.vue')).default;});
test.after(()=>vite?.close());
const development={status:'idle',started:false,pendingReplies:0,everyReplies:1,processedThroughSeq:null,modelCalls:0,totalCalls:2,remainingCalls:2,requestPending:false,saving:false,canSave:false,needsReload:false,message:'',error:''};
async function render({view={},state={},enabled=true,foundation=false}={}){return renderToString(createSSRApp({render:()=>h(Controls,{state:{world:{people:[],...(foundation?{foundation:{people:[],groups:[],relations:[]}}:{})},source:{status:'ready',message:''},busy:false,error:'',...state},development:{...development,...view},enabled})}));}
function status(html){const match=html.match(/<p class="([^"]*\bbmx-world-status\b[^"]*)"[^>]*>(.*?)<\/p>/);assert.ok(match,'the world status is rendered in the production controls');return{attention:match[1].includes('attention'),message:match[2]};}
test('new and constructed worlds give the explicit start action in a normal status above both buttons',async()=>{for(const foundation of [false,true]){const html=await render({foundation});const row=status(html);assert.equal(row.attention,false);assert.match(row.message,foundation?/世界已构建.*百相流转.*启用/:/尚未启用.*百相流转/);assert.ok(html.indexOf('bmx-world-status')<html.indexOf('bmx-world-actions'));}});
test('an enabled world waits normally and running or saving shows actual progress',async()=>{assert.match(status(await render({view:{started:true,status:'saved'}})).message,/自动流转已启用.*稳定剧情/);for(const saving of [false,true]){const row=status(await render({view:{saving,status:'running',message:'正在整理本轮人物资料。'},state:{busy:true}}));assert.equal(row.attention,false);assert.match(row.message,saving?/保存/:/正在整理本轮人物资料/);}});
test('source and world read failures take precedence over a saved enabled flag',async()=>{for(const state of [{error:'世界读取失败，请重新读取。'},{source:{status:'unavailable',message:'当前资料不可用。'}},{source:{status:'error',message:''}}]){const row=status(await render({state,view:{started:true}}));assert.equal(row.attention,true);assert.match(row.message,/暂停/);assert.match(row.message,/读取失败|资料不可用|重新读取/);}});
test('failed, stopped, resave and reload states use attention and preserve the available action',async()=>{for(const view of [{status:'error',error:'模型请求失败，请点击百相流转重试。'},{status:'stopped',message:'已停止，可点百相流转继续。'},{status:'error',canSave:true,error:'保存失败，可重新保存。'},{status:'error',needsReload:true,error:'未收到保存确认，请重新读取确认。'}]){const html=await render({view:{started:true,...view}}),row=status(html);assert.equal(row.attention,true);assert.match(row.message,/暂停/);if(view.canSave)assert.match(html,/>重新保存<\/button>/);if(view.needsReload)assert.match(html,/>重新读取<\/button>/);if(view.error)assert.equal(html.split(view.error).length-1,1);}});
test('waiting for materials is normal; disabled configuration has an actionable attention status',async()=>{const waiting=status(await render({view:{status:'waiting',message:'等待人物资料。'}}));assert.equal(waiting.attention,false);assert.match(waiting.message,/等待人物资料/);const html=await render({enabled:false,view:{started:true}});assert.equal(status(html).attention,true);assert.match(status(html).message,/已关闭.*设置.*启用/);assert.equal((html.match(/disabled/g)||[]).length,2);});

test('world status points to the saved tavern message and does not borrow the next baseline clock',async()=>{
 const text='星历326年4月7日 19:15';
 const world={people:[],processedThroughSeq:7,storyTime:{text},lastHearingWindow:{id:'heard'},
    simulationRanges:[{id:'heard',throughSeq:7,to:{text,sourceSeqs:[7]}}]};
 const visible=async()=>status(await render({view:{started:true},state:{world}})).message;
 assert.match(await visible(),/已处理至正文 #6 · 星历326年4月7日 19:15/);
 world.storyTime={text:'次日清晨'};
 assert.doesNotMatch(await visible(),/次日清晨/);
});
