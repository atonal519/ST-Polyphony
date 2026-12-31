<script setup lang="ts">
import {nextTick, onBeforeUnmount, ref, shallowRef, watch} from 'vue';
import {hasChatData, type ChatData, type CleanupPlan} from '../storage/chat-data';

const props=defineProps<{active:boolean; busy:boolean; preview:ChatData['preview']; clear:ChatData['clear']}>();
const plan=shallowRef<CleanupPlan>();
const panel=ref<HTMLDetailsElement>(), inspectButton=ref<HTMLButtonElement>(), cancelButton=ref<HTMLButtonElement>();
const checking=ref(false), clearing=ref(false), message=ref(''), error=ref('');
let ticket=0;
function reset(){
  ticket++;
  checking.value=false;
  plan.value=undefined;
  message.value=error.value='';
}
function cancel(){
  reset();
  void nextTick(()=>inspectButton.value?.focus());
}
function onEscape(event:KeyboardEvent){
  if(!plan.value||event.isComposing)return;
  event.stopPropagation();
  cancel();
}
function onToggle(){
  if(!panel.value?.open&&!clearing.value)reset();
}
watch(()=>props.active,active=>{if(!active&&!clearing.value)reset();});
watch(()=>props.busy,busy=>{
  if(busy&&!clearing.value&&(plan.value||checking.value))reset();
});
onBeforeUnmount(()=>{ticket++;});

async function inspect(){
  if(checking.value||clearing.value||props.busy)return;
  reset();
  const current=ticket;
  checking.value=true;
  try{
    const result=await props.preview();
    if(current!==ticket||!props.active||!panel.value?.open)return;
    if(!hasChatData(result)){message.value='当前聊天没有可清除的百面相数据。';return;}
    plan.value=result;
    await nextTick();
    cancelButton.value?.focus({preventScroll:true});
    cancelButton.value?.parentElement?.scrollIntoView({block:'nearest'});
  }catch(reason){
    if(current===ticket)error.value=reason instanceof Error?reason.message:'暂时无法检查当前聊天。';
  }finally{
    if(current===ticket)checking.value=false;
  }
}
async function confirm(){
  const target=plan.value;
  if(!target||clearing.value||props.busy||!props.active||!panel.value?.open)return;
  clearing.value=true;
  plan.value=undefined;
  message.value='正在核对当前聊天…';
  try{
    await props.clear(target,done=>{
      message.value=target.media.length?`正在清除公开消息（${done}/${target.media.length} 组）…`:'正在清除…';
    });
    message.value=`已清除「${target.chat}」的百面相数据。可在「世界观」重新开始流转。`;
  }catch(reason){
    message.value='';
    error.value=reason instanceof Error?reason.message:'清除未完成，请重新检查。';
  }finally{
    clearing.value=false;
    if(props.active&&panel.value?.open)void nextTick(()=>inspectButton.value?.focus({preventScroll:true}));
  }
}
</script>

<template>
  <details ref="panel" class="settings-group bmx-cleanup" @toggle="onToggle" @keydown.esc="onEscape">
    <summary class="settings-group-summary"><h3>数据清除</h3></summary>
    <div class="settings-group-body">
      <p>仅清除当前聊天的百面相数据。保留聊天正文、千千结记忆、其他聊天和 API 等通用设置。</p>
      <template v-if="plan">
        <div class="bmx-cleanup-review" role="group" aria-label="待清除的数据">
          <strong>「{{ plan.chat }}」</strong>
          <p v-if="plan.revision">世界存档 · 含人物关系、圈子和手动修改</p>
          <p v-if="plan.activities || plan.events">推演记录 · {{ plan.activities }} 件事务，{{ plan.events }} 条经历</p>
          <p v-if="plan.media.length">嗅 · {{ plan.media.length }} 组公开消息</p>
          <p v-if="plan.diagnostics">本聊天的诊断记录 · {{ plan.diagnostics }} 条</p>
          <p v-if="plan.schedule || plan.receipt">嗅的{{ plan.schedule ? '更新设置' : '' }}{{ plan.schedule && plan.receipt ? '和' : '' }}{{ plan.receipt ? '已读标记' : '' }}</p>
        </div>
        <p id="bmx-clear-warning" class="bmx-clear-warning">清除后，自动流转和「嗅」自动新增都会停止。此操作无法撤销，请先备份。</p>
        <div class="settings-actions">
          <button ref="cancelButton" type="button" class="secondary-action" @click="cancel">取消</button>
          <button type="button" class="danger-action" :disabled="busy" aria-describedby="bmx-clear-warning" @click="confirm">确认清除</button>
        </div>
      </template>
      <template v-else>
        <div class="settings-actions">
          <button ref="inspectButton" type="button" class="secondary-action" :disabled="busy || checking || clearing" @click="inspect">{{ checking ? '检查中…' : clearing ? '清除中…' : '检查当前聊天' }}</button>
        </div>
        <p v-if="error" role="alert" class="settings-result error">{{ error }}</p>
        <p v-else-if="message" role="status" class="settings-result" :class="{success:!clearing}">{{ message }}</p>
        <p v-else-if="busy" role="status" class="settings-result">请等当前任务结束后再检查。</p>
      </template>
    </div>
  </details>
</template>
