import type {MatterEvidence} from '../domain/stopped-activities';
import type {PeopleDirectoryReader, WorldSettingsReader, WorldSettings} from '../application/contracts';
import {getHostContext, type HostContext} from '../host/host-context';
import {canonicalBook, excludedWorldBooks} from '../host/general-settings';
import {createQQJPeopleReader} from './qqj-people';
import {encodeQQJPersonId} from './qqj-person-id';
import {scheduleClock,storyClockFrame} from '../host/story-clock';

export interface DueMatter {at:string; personIds:string[]; description:string; needsClock?:true}
type Globals = {qqj_v3_public_bridge_v1?:any; qqj_qianshi_backend_v1?:any};
type Options = {getGlobals?:()=>Globals; getContext?:()=>HostContext|undefined};
const clean=(value:unknown)=>typeof value==='string'?value.trim():'';
const required=['getStatus','getReadiness','subscribeReadiness','getPeopleSnapshot','getSnapshot','readContext','readWorldInfo'];

/** A single live authority. Never derive a world key from a tavern name or a file path. */
export function createQQJWorld({getGlobals=()=>globalThis as Globals,getContext=getHostContext}:Options={}) {
  const directory=createQQJPeopleReader({getGlobals});
  function scope():string|null {
    try {
      const context=getContext(),bridge=getGlobals().qqj_v3_public_bridge_v1;
      const hostId=clean(context?.chatId)||(typeof context?.getCurrentChatId==='function'?clean(context.getCurrentChatId()):'');
      if(!hostId||bridge?.schemaVersion!==1||bridge.kind!=='qqj-public-memory-bridge'||required.some(key=>typeof bridge[key]!=='function'))return null;
      const value=bridge.getStatus();
      return value?.status==='ready'&&value.identity?.hostChatId===hostId?clean(value.identity.qqjChatId)||null:null;
    }catch{return null;}
  }
  function check(id:string|null) {
    if(!id||id!==scope())throw Error('百面相需要当前聊天的千千结公开接口，请启用千千结并等待资料就绪。');
  }
  const people:PeopleDirectoryReader={readPeople(){
    const id=scope();
    const unavailable={status:'unavailable' as const,scopeId:null,message:'百面相需要千千结。请启用支持人物、记忆与世界书接口的千千结并打开聊天。',people:[]};
    if(!id)return unavailable;
    const value=directory.readPeople();
    if(value.scopeId!==id)return value.scopeId?unavailable:value;
    if(value.status==='error'||value.status==='unavailable')return {...value,scopeId:null,people:[]};
    if(value.status==='waiting')return {...value,scopeId:null,people:[]};
    const host=getHostContextForPersona(),name=clean(host?.name1);
    if(!name||value.people.some(p=>p.specialRole==='user'))return value;
    // QQJ excludes the persona from its people list. Never match a private record by display name.
    const persona=clean(getGlobals().qqj_v3_public_bridge_v1.getStatus()?.identity?.personaLocator);
    const personId='persona:'+JSON.stringify([id,persona||name]);
    const description=clean(host?.powerUserSettings?.persona_description);
    return {...value,status:'ready',people:[...value.people,{id:personId,displayName:name,description,aliases:[],specialRole:'user',
      source:{kind:'character',id:personId,label:'本聊天的酒馆人设'}}]};
  }};
  function getHostContextForPersona(){return getContext() as (HostContext & {powerUserSettings?:{persona_description?:string}})|undefined;}
  const settings:WorldSettingsReader={async read(){
    const id=scope();check(id);
    const host=getContext(),card=Array.isArray(host?.characters)?host.characters[Number(host.characterId)]:null;
    const value=await getGlobals().qqj_v3_public_bridge_v1.readWorldInfo();
    check(id);
    if(value.identity?.qqjChatId!==id||!['ready','empty'].includes(value.status))throw Error('千千结许可世界书暂不可用。');
    const excluded=new Set(excludedWorldBooks(host?.extensionSettings).map(canonicalBook));
    const catalog=new Map<string,WorldSettings['books'][number]>();
    for(const item of value.worldbook??[]){
      const uid=clean(item.uid),split=uid.lastIndexOf('::');
      const name=split>0?uid.slice(0,split):'千千结许可世界书';
      if(!uid||!clean(item.content)||excluded.has(canonicalBook(name))||split<0&&excluded.size)continue;
      const book=catalog.get(name)??{name,entries:[]};
      book.entries.push({id:split<0?uid:uid.slice(split+2),content:item.content,comment:item.comment,keys:item.keys,constant:item.constant});
      catalog.set(name,book);
    }
    return {characterDescription:clean(card?.description??card?.data?.description),books:[...catalog.values()],partial:false};
  }};
  // This read is independent of deadlines. Absence never proves reassignment.
  function matterEvidence(id:string):MatterEvidence[] {
    try {
      if(scope()!==id)return [];
      const bridge=getGlobals().qqj_qianshi_backend_v1;
      if(bridge?.kind!=='qqj-qianshi-backend-bridge'||bridge.schemaVersion!==1)return [];
      const value=bridge.getSnapshot();
      if(value?.status!=='ready'||value.identity?.qqjChatId!==id||!Array.isArray(value.events))return [];
      const seen=new Set<string>(),duplicates=new Set<string>(),rows:MatterEvidence[]=[];
      for(const event of value.events){
        if(seen.has(event.id))duplicates.add(event.id);
        seen.add(event.id);
        if(![event.id,event.matterId,event.sourceFloorId,event.sourceFloorMemoryId].every(clean)||
           event.people?.length!==1||!clean(event.people[0]?.entityId))continue;
        rows.push({scopeId:id,eventId:event.id,matterId:event.matterId,sourceFloorId:event.sourceFloorId,
          sourceFloorMemoryId:event.sourceFloorMemoryId,personId:encodeQQJPersonId(id,event.people[0].entityId),
          description:clean(event.description),object:clean(event.object),title:clean(event.title)});
      }
      return rows.filter(r=>!duplicates.has(r.eventId));
    }catch{return [];}
  }
  // The current matter reflects rescheduling, closure and manual changes.
  // The event is used only to verify the stable floor, never as an extra alarm.
  function scheduled(id:string,through:number,from:string|null,to:string|null):DueMatter[] {
    check(id);
    const {minutes}=storyClockFrame(to??from);
    const start=minutes(from),end=minutes(to);
    // A prose-only floor can establish the end clock during the same scene review.
    if(start===null||end!==null&&end<=start)return [];
    const bridge=getGlobals().qqj_qianshi_backend_v1;
    if(bridge?.kind!=='qqj-qianshi-backend-bridge'||bridge.schemaVersion!==1)return [];
    const snapshot=bridge.getSnapshot();
    if(snapshot?.status!=='ready'||snapshot.identity?.qqjChatId!==id)return [];
    const events=new Map<string,number>((snapshot.events??[]).map((e:any)=>[e.id,e.sourceMessageIndex]));
    const result:DueMatter[]=[];
    for(const row of snapshot.matters??[]){
      if(!row.currentEventId||row.following===false||!['planned','inProgress'].includes(row.status))continue;
      const index=events.get(row.currentEventId);
      if(index===undefined||!Number.isSafeInteger(index)||index<0||index>=through)continue;
      const at=scheduleClock(row.scheduledTime),due=minutes(at);
      if(!at||due===null||due<=start||end!==null&&due>end)continue;
      const personIds:string[]=[];
      for(const p of row.people??[])if(clean(p.entityId))personIds.push(encodeQQJPersonId(id,p.entityId));
      if(personIds.length)result.push({at,...(end===null?{needsClock:true as const}:{}),personIds:[...new Set(personIds)],description:clean(row.description)||clean(row.title)});
    }
    return result;
  }
  return {people,settings,scope,check,scheduled,matterEvidence};
}
export type QQJWorld=ReturnType<typeof createQQJWorld>;
