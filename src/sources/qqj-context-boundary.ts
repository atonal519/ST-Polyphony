import {readStoryClock} from '../host/story-clock';
import {getHostContext} from '../host/host-context';
import {materialClocks,materialOrigins,type QuestionMaterialRead} from '../application/contracts';
const record=(value:unknown):Record<string,any>|null=>value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,any>:null;
/** Public floor locators, not AI ordinal numbers, define the story cutoff. */
export function boundContextReads(reads:QuestionMaterialRead[],snapshot:unknown,throughSeq:number|null,qqjChatId:string|null,host=getHostContext()):QuestionMaterialRead[] {
  const value=record(snapshot),floors=new Map<string,number|null>(),ordinals=new Map<number,number|null>();
  const memoryAnchors=new Set<string>();
  // Read only the calendar marker on a verified source floor. The floor body, roster
  // and any other actors' records stay outside the personal material.
  const hostId=host?.chatId||(typeof host?.getCurrentChatId==='function'?host.getCurrentChatId():null);
  const chat=hostId&&hostId===value?.identity?.hostChatId&&Array.isArray(host?.chat)?host.chat:[];
  const clocks=new Map<number,string|null>();
  function floorClock(seq:number){
    if(!clocks.has(seq)){
      const row=chat[seq-1];
      const clock=row&&!row.is_user&&typeof row.mes==='string'?readStoryClock([{seq,isUser:false,text:row.mes}]):null;
      clocks.set(seq,clock);
    }
    return clocks.get(seq);
  }
  const bind=<T>(map:Map<T,number|null>,key:T,seq:number)=>{map.set(key,map.has(key)&&map.get(key)!==seq?null:seq);};
  if(value?.status==='ready'&&record(value.identity)?.qqjChatId===qqjChatId)for(const floor of [...(Array.isArray(value.memory?.floors)?value.memory.floors:[]),...(Array.isArray(value.cse?.floors)?value.cse.floors:[])]) {
    if(!Number.isInteger(floor?.messageIndex)||floor.messageIndex<0)continue;
    const seq=floor.messageIndex+1;
    if(typeof floor.floorId==='string'){
      bind(floors,floor.floorId,seq);
      if(value.memory?.floors?.includes(floor))memoryAnchors.add(floor.floorId);
    }
    if(Number.isInteger(floor.assistantSeq))bind(ordinals,floor.assistantSeq,seq);
  }
  const eligible=(ids:string[])=>ids.length>0&&throughSeq!==null&&ids.every(id=>{const seq=floors.get(id);return typeof seq==='number'&&seq<=throughSeq;});
  // QQJ archives retain an ordered list of source floors but only the final memory anchor remains in the snapshot.
  const eligibleRef=(ids:string[])=>{
    const anchor=ids.at(-1);
    if(!anchor||!memoryAnchors.has(anchor))return eligible(ids);
    const end=floors.get(anchor);
    return typeof end==='number'&&throughSeq!==null&&end<=throughSeq&&
      ids.every(id=>!floors.has(id)||typeof floors.get(id)==='number'&&floors.get(id)!<=end);
  };
  const prefix=(line:string)=>/^\s*-?\s*[^\n]*?（([^）]*)）：/.exec(line)?.[1]??'';
  const memoryId=(line:string)=>/；记忆\s+([^；）]+)$/.exec(prefix(line))?.[1]?.trim();
  const allRefs=new Map<string,string[]>();
  for(const read of reads)for(const actor of read.materials)for(const ref of actor.refs)allRefs.set(ref.memoryId,[...new Set([...(allRefs.get(ref.memoryId)??[]),...ref.floorIds])]);
  const stateSeqs=(line:string)=>{
    const meta=prefix(line),ids=[...meta.matchAll(/AI\s*#(\d+)/g)].map(match=>Number(match[1]));
    return ids.length?ids.map(id=>ordinals.get(id)):[floors.get(meta)];
  };
  const sourcedPrefix=(line:string)=>throughSeq!==null&&stateSeqs(line).every(seq=>typeof seq==='number'&&seq<=throughSeq);
  return reads.map(read=>{
    let omitted=false;
    const filter=(text:string,accept:(line:string)=>boolean,router=false)=>{
      const kept=text.split('\n').filter(line=>{if(!line.trim()||(router&&line.trim().startsWith('[')))return false;const ok=accept(line);omitted||=!ok;return ok;});
      return kept.length?(router?'[作者侧已发生背景；仅供参考，不代表人物均知情]\n':'')+kept.join('\n'):'';
    };
    const materials=read.materials.map(actor=>{
      const refs=new Map<string,boolean>();
      for(const ref of actor.refs)refs.set(ref.memoryId,refs.get(ref.memoryId)!==false&&eligibleRef(ref.floorIds));
      const memoryText=filter(actor.memoryText,line=>{const id=memoryId(line);return Boolean(id&&refs.get(id));});
      const keptIds=new Set(memoryText.split('\n').map(memoryId).filter(Boolean));
      const retainedRefs=actor.refs.filter(ref=>keptIds.has(ref.memoryId)&&eligibleRef(ref.floorIds));
      const sources=actor.sources.filter(source=>{try{return keptIds.has(JSON.parse(source.id.slice('qqj-context:'.length))[1]);}catch{return false;}});
      const stateText=filter(actor.stateText,sourcedPrefix);
      // A merged archive's last floor does not date each earlier line in the archive.
      const origins=new Map<string,number>();
      for(const line of stateText.split('\n')){
        const seqs=stateSeqs(line);
        if(seqs.length===1&&typeof seqs[0]==='number')origins.set(line.trim(),seqs[0]);
      }
      for(const line of memoryText.split('\n')){
        const id=memoryId(line);
        const ids=new Set(retainedRefs.filter(ref=>ref.memoryId===id).flatMap(ref=>ref.floorIds));
        const seq=floors.get([...ids][0]??'');
        if(ids.size===1&&typeof seq==='number')origins.set(line.trim(),seq);
      }
      const dates=new Map<number,string>();
      for(const seq of origins.values()){
        const clock=floorClock(seq);
        if(clock)dates.set(seq,clock);
      }
      return{...actor,stateText,memoryText,refs:retainedRefs,sources,[materialOrigins]:origins,[materialClocks]:dates};
    });
    const routerText=filter(read.routerText,line=>{const id=memoryId(line);return Boolean(id&&(allRefs.has(id)?eligible(allRefs.get(id)!):sourcedPrefix(line)));},true);
    return{...read,materials,routerText,coverage:{...read.coverage,partial:read.coverage.partial||omitted},message:omitted?`${read.message} 已略过晚于本次稳定正文或来源无法确认的动态资料。`:read.message};
  });
}
