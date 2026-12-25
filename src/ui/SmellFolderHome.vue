<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,ref,watch} from 'vue';
import {folderLayers,folderOpening,folderSpring,folderStep,smellFolderPose} from './smell-folder-layout';

type FolderLabel={medium:string;count:number;recent:boolean;tone:string};
const props=defineProps<{folders:FolderLabel[];enabled:boolean;active:boolean;reading?:string;scopeId:string|null}>();
const emit=defineEmits<{open:[medium:string,origin:HTMLButtonElement,notice?:DOMRect]}>();
const indexShape='M0 91 V8 Q0 0 6 0 H34 Q38 0 41 3 L50 13 Q53 16 57 16 H94 Q100 16 100 24 V91 Q100 100 93 100 H7 Q0 100 0 91Z';
const emblems:Record<string,string>={
  paper:'M3 5h14v12a2 2 0 0 0 4 0V9h-4M3 5v12q0 2 2 2h14M6.5 9h7M6.5 12H9v3H6.5zM12 12h1.5M12 15h1.5',
  radio:'M4 9v6m4-9v12m4-15v18m4-14v10m4-8v6',
  rumor:'M20 11a8 7 0 0 1-8 7q-1.5 0-3-.5L4 20l1.3-5A8 7 0 1 1 20 11ZM9 10v2H8m7-2v2h-1',
  notice:'M3 10h5l11-5v14L8 14H3zM8 10v4l2 6H7l-2-6',
  feature:'M12 7Q8 4 3 5v13q5-1 9 2 4-3 9-2V5q-5-1-9 2ZM12 7v13',
  supplement:'M4 21 16 9M8 17q-1-12 13-14 0 6-3 10l-4 1h3q-3 4-9 3Z',
};
const surface=ref<HTMLElement>(),focused=ref(''),movingPosition=ref<number|null>(null);
const focusedIndex=computed(()=>{
  const selected=props.folders.findIndex(item=>item.medium===focused.value);
  return selected>=0?selected:Math.max(0,props.folders.findIndex(item=>item.medium==='纸媒'));
});
const position=computed(()=>movingPosition.value??focusedIndex.value);
const notices=computed(()=>props.folders.filter(item=>item.recent));
const ready=()=>props.enabled&&props.active&&!props.reading;
const reduced=()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
function folderIndex(index:number){
  const count=props.folders.length;
  return count?((index%count)+count)%count:0;
}
function folderDistance(index:number,from:number) {
  const count=props.folders.length,delta=index-from;
  return count?delta-Math.round(delta/count)*count:0;
}
const settledOpenings=()=>props.folders.map((_,index)=>Number(index===focusedIndex.value));
const openings=ref(settledOpenings());
let openingFrame:number|undefined;
function stopOpening(){
  if(openingFrame!==undefined)window.cancelAnimationFrame(openingFrame);
  openingFrame=undefined;
}
// A fast swipe may pass several folders. Only the destination opens during the glide.
watch(position,()=>{
  if(!props.active||!window.requestAnimationFrame||reduced()){
    stopOpening();
    openings.value=props.folders.map((_,i)=>folderOpening(folderDistance(i,position.value)));
    return;
  }
  if(openingFrame!==undefined)return;
  let last=performance.now();
  const tick=(now:number)=>{
    const elapsed=Math.min(50,Math.max(0,now-last));
    last=now;
    let moving=false;
    openings.value=props.folders.map((_,i)=>{
      const target=!pointer&&frame!==undefined&&folderIndex(destination)!==i
        ?0:folderOpening(folderDistance(i,position.value));
      const previous=openings.value[i]??0;
      const delta=target-previous,step=elapsed/(delta>0?392:202);
      if(Math.abs(delta)<=step)return target;
      moving=true;
      return previous+Math.sign(delta)*step;
    });
    openingFrame=moving?window.requestAnimationFrame(tick):undefined;
  };
  openingFrame=window.requestAnimationFrame(tick);
});
const tiles=computed(()=>props.folders.map((item,index)=>{
  const distance=folderDistance(index,position.value),pose=smellFolderPose(distance);
  const layers=folderLayers(openings.value[index]??0);
  return {item,pose,style:{
    '--bmx-folder-x':pose.x+'cqw','--bmx-folder-y':pose.y+'cqh','--bmx-folder-scale':pose.scale,
    '--aim':Math.max(-1,Math.min(1,distance)),...layers,
    opacity:pose.opacity,zIndex:3-Math.round(Math.abs(distance)),
  }};
}));
const readout=computed(()=>tiles.value[folderIndex(Math.round(position.value))]);
const tileFor=(medium:string)=>Array.from(surface.value?.querySelectorAll<HTMLButtonElement>('.bmx-smell-folder')??[])
  .find(node=>node.getAttribute('data-medium')===medium);

let frame:number|undefined,destination=0,speed=0;
let wheelTime=-Infinity,wheelDistance=0;
let ignorePointerClick=false,pendingFocus=false;
let pointer:{id:number;x:number;y:number;from:number;step:number;time:number;velocity:number;axis?:'vertical'|'horizontal'}|undefined;

function stopMotion(){
  if(frame!==undefined)window.cancelAnimationFrame?.(frame);
  frame=undefined;speed=0;pendingFocus=false;
}
function slide(to:number,velocity=0){
  const from=position.value;
  destination=Math.round(to);
  if(from===destination||!window.requestAnimationFrame||reduced()){
    stopMotion();movingPosition.value=null;return;
  }
  movingPosition.value=from;
  speed=velocity;
  // Retarget the running frame loop. Restarting its clock on every wheel event stalls trackpads.
  if(frame!==undefined)return;
  let last:number|undefined;
  const tick=(now:number)=>{
    const sample=folderSpring(position.value,destination,speed,now-(last??now));
    last=now;
    if(Math.abs(sample.position-destination)<.001&&Math.abs(sample.velocity)<.0001){
      frame=undefined;speed=0;movingPosition.value=null;return;
    }
    movingPosition.value=sample.position;
    speed=sample.velocity;
    frame=window.requestAnimationFrame(tick);
  };
  frame=window.requestAnimationFrame(tick);
}
// A fast series of keystrokes can target a folder that is still hidden on the far side.
function focusVisible(){
  if(!pendingFocus||!tiles.value[focusedIndex.value]?.pose.visible)return;
  pendingFocus=false;
  if(ready())tileFor(focused.value)?.focus({preventScroll:true});
}
watch(()=>tiles.value[focusedIndex.value]?.pose.visible,focusVisible,{flush:'post'});
function select(to:number,keyboard=false,velocity=speed){
  const item=props.folders[folderIndex(Math.round(to))];
  if(!item)return;
  const root=surface.value?.getRootNode() as Document|ShadowRoot|undefined;
  const moveFocus=keyboard||!!root?.activeElement?.matches('.bmx-smell-folder');
  slide(to,velocity);
  focused.value=item.medium;
  pendingFocus=moveFocus;
  if(moveFocus)void nextTick(focusVisible);
}
function stepBy(direction:number,keyboard=false){
  const to=(frame===undefined?focusedIndex.value:destination)+direction;
  if(!keyboard&&Math.abs(to-position.value)>2.8)return;
  select(to,keyboard);
}
function resume(){
  if(movingPosition.value!==null)slide(position.value+folderDistance(focusedIndex.value,position.value));
}
function resetMotion(){
  stopMotion();stopOpening();
  openings.value=settledOpenings();
  pointer=undefined;ignorePointerClick=false;movingPosition.value=null;
  wheelTime=-Infinity;wheelDistance=0;
}
watch(()=>props.scopeId,()=>{focused.value='';resetMotion();});
watch(()=>props.active,active=>{if(!active)resetMotion();});
watch(()=>props.folders.map(item=>item.medium).join('\0'),resetMotion);
watch(()=>props.reading,reading=>{
  if(!reading&&props.active)resume();
});
onBeforeUnmount(()=>{stopMotion();stopOpening();});

function keydown(event:KeyboardEvent){
  if(!ready()||pointer||event.altKey||event.ctrlKey||event.metaKey)return;
  const steps:Record<string,number>={ArrowUp:-1,ArrowLeft:-1,ArrowDown:1,ArrowRight:1};
  const direction=steps[event.key];
  if(!direction&&event.key!=='Home'&&event.key!=='End'){pendingFocus=false;return;}
  event.preventDefault();
  if(direction)stepBy(direction,true);
  else {
    const index=event.key==='Home'?0:props.folders.length-1;
    select(position.value+folderDistance(index,position.value),true);
  }
}
function wheel(event:WheelEvent){
  if(!ready()||event.ctrlKey||pointer||props.folders.length<2)return;
  const list=(event.target as Element)?.closest?.('.bmx-smell-notices');
  if(list&&list.scrollHeight>list.clientHeight)return;
  const delta=event.deltaY||event.deltaX;
  if(!delta)return;
  event.preventDefault();
  const now=event.timeStamp;
  if(now-wheelTime>150||Math.sign(wheelDistance)!==Math.sign(delta))wheelDistance=0;
  wheelTime=now;
  wheelDistance+=delta*(event.deltaMode===1?16:event.deltaMode===2?100:1);
  if(Math.abs(wheelDistance)<40)return;
  wheelDistance=0;
  stepBy(Math.sign(delta));
}
function pointerDown(event:PointerEvent){
  if(!ready()||event.isPrimary===false||event.button!==0)return;
  ignorePointerClick=false;
  const target=event.target as Element|null;
  const list=target?.closest?.('.bmx-smell-notices');
  if(props.folders.length<2||target?.closest?.('.bmx-smell-generate')||(list&&list.scrollHeight>list.clientHeight))return;
  const step=Math.max(48,(surface.value?.getBoundingClientRect().height??0)*folderStep);
  stopMotion();
  pointer={id:event.pointerId,x:event.clientX,y:event.clientY,from:position.value,step,time:event.timeStamp,velocity:0};
}
function pointerMove(event:PointerEvent){
  if(pointer?.id!==event.pointerId)return;
  const x=event.clientX-pointer.x,y=event.clientY-pointer.y;
  if(!pointer.axis){
    if(Math.hypot(x,y)<6)return;
    pointer.axis=Math.abs(y)>=Math.abs(x)?'vertical':'horizontal';
    surface.value?.setPointerCapture?.(event.pointerId);
  }
  if(pointer.axis!=='vertical')return;
  const next=pointer.from-y/pointer.step,dt=event.timeStamp-pointer.time;
  if(dt>0)pointer.velocity+=((next-position.value)/dt-pointer.velocity)*(1-Math.exp(-dt/32));
  pointer.time=event.timeStamp;
  movingPosition.value=next;
}
function pointerEnd(event:PointerEvent,cancelled=false){
  if(pointer?.id!==event.pointerId)return;
  const gesture=pointer;pointer=undefined;
  ignorePointerClick=!!gesture.axis;
  if(cancelled||gesture.axis!=='vertical'){resume();return;}
  const velocity=reduced()||event.timeStamp-gesture.time>70?0:gesture.velocity;
  const coast=Math.max(-1.5,Math.min(1.5,velocity*65));
  const delta=gesture.y-event.clientY;
  let target=Math.round(position.value+coast);
  if(target===Math.round(gesture.from)&&Math.abs(delta)>=32)target+=Math.sign(delta);
  select(target,false,velocity);
}
function pointerLeave(event:PointerEvent){
  if(pointer?.id===event.pointerId&&!pointer.axis)pointerEnd(event,true);
}
function lostCapture(event:PointerEvent){
  if(event.target===surface.value)pointerEnd(event,true);
}
function activate(item:FolderLabel,event:MouseEvent,fromNotice=false){
  if(ignorePointerClick&&event.detail>0){ignorePointerClick=false;return;}
  if(!ready())return;
  stopMotion();
  if(!fromNotice){
    emit('open',item.medium,event.currentTarget as HTMLButtonElement);
    return;
  }
  const tile=tileFor(item.medium);
  if(!tile)return;
  const notice=(event.currentTarget as HTMLButtonElement).getBoundingClientRect();
  const index=props.folders.indexOf(item);
  select(position.value+folderDistance(index,position.value));
  emit('open',item.medium,tile,notice);
}
</script>

<template>
 <div ref="surface" class="bmx-smell-folders" :data-swipe="active&&folders.length>1 ? '' : undefined" @wheel="wheel"
  @pointerdown="pointerDown" @pointermove="pointerMove" @pointerup="pointerEnd($event)"
  @pointercancel="pointerEnd($event,true)" @pointerleave="pointerLeave" @lostpointercapture="lostCapture">
  <div class="bmx-smell-arc" role="group" aria-label="公开消息载体" @keydown="keydown">
  <svg width="0" height="0" style="position:absolute" aria-hidden="true">
   <defs>
    <clipPath id="bmx-smell-index-cut" clipPathUnits="objectBoundingBox">
      <path :d="indexShape" transform="scale(.01)"/>
    </clipPath>
   </defs>
  </svg>
   <button v-for="({item,pose,style},index) in tiles" :key="item.medium" type="button" class="bmx-smell-folder"
    :data-at-rest="style['--raise']===0 ? '' : undefined" :data-medium="item.medium" :data-tone="item.tone" :style="style" :disabled="!enabled"
    :data-offstage="pose.visible ? undefined : ''"
    :aria-hidden="pose.visible ? undefined : true" :aria-current="index===focusedIndex ? true : undefined" aria-haspopup="dialog"
    :aria-expanded="reading===item.medium" :aria-controls="reading===item.medium?'bmx-smell-folder-view':undefined"
    :tabindex="index===focusedIndex&&pose.visible ? 0 : -1"
    :title="item.medium" :aria-label="item.medium+'，'+item.count+' 条'+(item.recent?'，有新消息':'')"
    @click="activate(item,$event)">
    <span class="crease-shadow" aria-hidden="true"></span>
    <span class="bmx-smell-back" aria-hidden="true">
     <span class="index-tab"></span>
     <svg width="100%" height="100%" class="tab-line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path :d="indexShape" fill="none" stroke="currentColor" stroke-width="1" vector-effect="non-scaling-stroke"/>
     </svg>
     <span class="rear-seam"></span>
    </span>
    <span v-if="item.count" class="paper-set" aria-hidden="true">
     <span v-if="item.count>1" class="leaf second"></span>
     <span class="leaf first">
      <span class="masthead"></span>
      <span class="byline"></span>
      <span class="columns"></span>
     </span>
    </span>
    <span class="case-fold" aria-hidden="true"></span>
    <span class="front-frost" aria-hidden="true"></span>
    <span class="cover" aria-hidden="true">
      <span class="bmx-smell-folder-caption"><strong>{{ item.medium }}</strong><small>{{ item.count }} 条</small></span>
      <span class="case-seal"><svg class="bmx-smell-emblem" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.4">
       <path :d="emblems[item.tone]"/>
      </svg></span>
    </span>
   </button>
  </div>
  <div class="bmx-smell-sidebar">
   <div v-if="notices.length" class="bmx-smell-notices" role="group" aria-label="有新消息的载体">
    <button v-for="item in notices" :key="item.medium" type="button" class="bmx-smell-update" aria-haspopup="dialog" :disabled="!enabled"
     :aria-expanded="reading===item.medium" :aria-controls="reading===item.medium?'bmx-smell-folder-view':undefined"
     :aria-label="item.medium+'有新消息'" :title="item.medium+'有新消息'" @click="activate(item,$event,true)">
     <span class="bmx-smell-update-label"><span>{{ item.medium }}</span><span>有新消息</span></span>
    </button>
   </div>
   <div v-if="readout" class="bmx-smell-readout">
    <strong :title="readout.item.medium" :style="{opacity:readout.pose.readout}" aria-hidden="true">{{ readout.item.medium }}</strong>
    <span :style="{opacity:readout.pose.readout}" aria-hidden="true">{{ readout.item.count }} 条</span>
    <slot/>
   </div>
  </div>
 </div>
</template>
