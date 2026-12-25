<script setup lang="ts">
import {computed,ref,watch} from 'vue';
import type {ControllerState} from '../application/contracts';
import type {DevelopmentView} from '../application/development';
import type {SmellGenerationView} from '../application/smell-generation';

const props=withDefaults(defineProps<{
  state:ControllerState; development?:DevelopmentView; readyLabel?:string; generation?:Pick<SmellGenerationView,'scopeId'|'message'|'error'|'busy'|'directoryError'>;
}>(),{readyLabel:'人物资料已载入'});

const status=computed(()=>{
  const {state,development,generation,readyLabel}=props;
  if(generation){
    const {scopeId,busy,directoryError}=generation;
    const error=generation.error||(!busy&&directoryError);
    return {healthy:!!scopeId&&!error&&!busy,alert:!!error,
      message:error||generation.message||(scopeId?readyLabel:'打开聊天后即可新增公开消息。')};
  }
  const error=state.error||(['error','unavailable'].includes(state.source.status)?state.source.message:'');
  const notice=error||(development?.canSave?'有更新尚未保存。':development?.error?'更新失败。':
    development?.needsReload?'需重新读取人物资料。':state.busy?'人物更新进行中':
    development?.status==='waiting'?development.message||'等待新的稳定剧情。':'');
  const healthy=!notice&&state.source.status==='ready'&&!!state.world.people.length;
  return {healthy,alert:!!(error||development?.error&&!development.canSave),
    message:notice||(healthy?readyLabel:state.source.message||'暂无人物资料。')};
});
const visible=ref(true);
watch([()=>status.value.healthy,()=>status.value.message,()=>props.generation?.scopeId??props.state.world.id],
  ([healthy],_,onCleanup)=>{
    visible.value=true;
    if(!healthy)return;
    const timer=setTimeout(()=>{visible.value=false;},1800);
    onCleanup(()=>clearTimeout(timer));
  },{immediate:true});
</script>
<template>
  <p v-if="visible" class="bmx-page-health" :class="{healthy:status.healthy}" :role="status.alert?'alert':'status'">{{ status.message }}</p>
</template>
