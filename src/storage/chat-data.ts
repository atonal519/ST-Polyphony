import { smellNoticeKey, smellRecordRef } from '../domain/public-messages';
import { getHostContext } from '../host/host-context';
import type { createPluginSettings } from '../host/plugin-settings';
import type { DevelopmentDiagnostics } from '../diagnostics/development';
import type { createBainiaoClient } from './bainiao-client';

type Client = Pick<ReturnType<typeof createBainiaoClient>, 'get'|'listRecordIds'|'removePermanent'>;
type Settings = Pick<ReturnType<typeof createPluginSettings>, 'hasSmellSchedule'|'clearSmellSchedule'|'getSmellSchedule'>;
type World = { revision:number; generationId:string; data:{schemaVersion:number;scopeId:string;activities:unknown[];events:unknown[]} };
export interface CleanupPlan {
  scopeId:string; chat:string; revision:number; generationId?:string; activities:number; events:number;
  media:string[]; diagnosticRevision:number; diagnostics:number; schedule:string; receipt:boolean;
}
export type ChatData = ReturnType<typeof createChatData>;

export function hasChatData(plan:CleanupPlan) {
  return Boolean(plan.revision||plan.media.length||plan.diagnostics||plan.schedule||plan.receipt);
}

/** Only the live QQJ identity selects records. A host name is a display label, never a key. */
export function createChatData(client:Client, scope:()=>string|null, settings:Settings,
  diagnostics:DevelopmentDiagnostics, context=getHostContext) {
  function check(id:string) {
    if(!id || scope()!==id)throw Error('聊天已切换或千千结尚未就绪，请重新检查。');
  }
  function hasReceipt(id:string){
    try{return globalThis.localStorage?.getItem(smellNoticeKey(id))!=null;}catch{return false;}
  }
  async function mediaIds(id:string) {
    // Preview/cancel must not backfill the index on legacy TT stores.
    const {ids,complete}=await client.listRecordIds('npc-media-'+id,true);
    // Older messages used media-... IDs and were referenced by the world itself.
    if(!complete||new Set(ids).size!==ids.length||ids.some(key=>!smellRecordRef(key)&&!/^media-[a-z0-9-]{1,90}$/iu.test(key)))
      throw Error('公开消息目录不完整或包含未知记录，请重新检查。');
    return ids;
  }
  async function inspect(id:string) {
    check(id);
    const host=context();
    const chat=String(host?.chatId || (typeof host?.getCurrentChatId==='function'?host.getCurrentChatId():'') || id);
    const [world,media,logs]=await Promise.all([
      client.get('npc-world-'+id,'world') as Promise<World|null>,mediaIds(id),diagnostics.prepareClear?.(id),
    ]);
    check(id);
    if(world&&(!Number.isSafeInteger(world.revision)||world.revision<1||typeof world.generationId!=='string'||!world.generationId||
      world.data?.scopeId!==id||world.data.schemaVersion!==1||!Array.isArray(world.data.activities)||!Array.isArray(world.data.events)))
      throw Error('无法核对世界存档，请先检查当前聊天。');
    const plan:CleanupPlan={scopeId:id,chat,revision:world?.revision??0,generationId:world?.generationId,
      activities:world?.data.activities.length??0,events:world?.data.events.length??0,media,
      diagnosticRevision:logs?.revision??0,diagnostics:logs?.count??0,
      schedule:settings.hasSmellSchedule(id)?JSON.stringify(settings.getSmellSchedule(id)):'',receipt:hasReceipt(id)};
    return {plan,logs};
  }
  async function preview(){
    const id=scope();
    if(!id)throw Error('请先打开聊天，等千千结就绪后再检查。');
    return (await inspect(id)).plan;
  }
  async function clear(previous:CleanupPlan, progress:(done:number)=>void) {
    const id=previous.scopeId;
    const {plan,logs}=await inspect(id);
    check(id);
    if(plan.chat!==previous.chat||plan.revision!==previous.revision||plan.generationId!==previous.generationId||
      plan.diagnosticRevision!==previous.diagnosticRevision||plan.schedule!==previous.schedule||plan.receipt!==previous.receipt||
      plan.media.length!==previous.media.length||plan.media.some((key,i)=>key!==previous.media[i]))
      throw Error('检查后数据有变化，请重新核对。');
    if(!hasChatData(plan))return;
    // Media records are immutable at revision 1. Bound native/server requests and drain
    // each group before reporting failures. Keep the world until the directory is empty.
    const media='npc-media-'+id, world='npc-world-'+id;
    let done=0;
    progress(0);
    try {
      for(let start=0;start<plan.media.length;start+=4){
        check(id);
        const group=plan.media.slice(start,start+4);
        const results=await Promise.allSettled(group.map((key,i)=>
          client.removePermanent(media,key,1,start+i===plan.media.length-1?{lastMedia:true}:{})));
        done+=results.filter(row=>row.status==='fulfilled').length;
        progress(done);
        const failure=results.find(row=>row.status==='rejected');
        if(failure)throw failure.reason;
      }
      check(id);
      if((await mediaIds(id)).length)throw Error('公开消息目录已变化。');
      check(id);
      if(plan.revision)await client.removePermanent(world,'world',plan.revision,{generationId:plan.generationId});
      check(id);
      if(await client.get(world,'world'))throw Error('世界存档仍有记录。');
      check(id);
      await logs?.apply();
      check(id);
      if(plan.receipt)globalThis.localStorage.removeItem(smellNoticeKey(id));
      if(plan.schedule)settings.clearSmellSchedule(id);
    }catch(error){
      const reason=error instanceof Error?error.message:'无法确认清除结果。';
      const mediaProgress=done?`已清除 ${done} 组公开消息。`:'';
      throw Error(`清除未完成。${mediaProgress}${reason} 已清除的部分无法撤销，请重新检查。`);
    }
  }
  return {preview,clear};
}
