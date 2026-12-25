import {readCompletion} from './transport';
import {recordDiagnostic,type DiagnosticTrace} from '../diagnostics/development';

// Luker proxies /generate through a WS subscription. Bind the outgoing request before
// waiting for its headers, so a lost head and a lost final frame are both recoverable.
export function deliveryId(){
  if(!('Luker' in globalThis)||!globalThis.crypto?.getRandomValues)return;
  return crypto.randomUUID?.()??Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
}

export function completedReplay(job:any,id:string){
  if(job?.id!==id||job.status!=='completed'||job.error||!Array.isArray(job.events)||
     !job.events.length||job.last_seq!==job.events.length)return;
  const frames=job.events;
  if(!frames.every((e:any,i:number)=>e?.seq===i+1&&e.attempt===1&&e.data))return;
  const head=frames[0].data,meta=frames.at(-2)?.data;
  if(head.kind!=='head'||head.data?.status!==200||meta?.kind!=='meta'||meta.data?.generation_id!==id||
    meta.data?.status!=='completed'||frames.at(-1).data.kind!=='end')return;
  const chunks:BlobPart[]=[];
  for(const {data:event} of frames.slice(1,-2)){
    if(event.kind==='meta'&&event.data?.generation_id===id)continue;
    if(event.kind!=='chunk'||!event.data)return;
    const bytes=event.data.type==='Buffer'?event.data.data:event.data;
    if(!bytes||typeof bytes!=='object')return;
    const keys=Object.keys(bytes);
    if(!keys.every((key,i)=>key===String(i)&&Number.isInteger(bytes[key])&&bytes[key]>=0&&bytes[key]<=255))return;
    chunks.push(Uint8Array.from(keys.map(key=>bytes[key])));
  }
  if(!chunks.length)return;
  const headers=new Headers(head.data.headers);
  headers.set('x-luker-generation-id',id);
  return new Response(new Blob(chunks),{headers});
}

export async function receiveGeneration(fetchImpl:typeof fetch,headers:Headers,body:string,signal:AbortSignal,
    id:string|undefined,timeoutSec:number,diagnostic?:DiagnosticTrace){
  const base='/api/backends/chat-completions/';
  const controller=new AbortController();
  const cancel=()=>controller.abort(signal.reason);
  signal.throwIfAborted();
  signal.addEventListener('abort',cancel,{once:true});
  const read=async(response:Response)=>{
    let raw='';
    const completion=await readCompletion(response,controller.signal,value=>{raw=value;});
    return {response,raw,...completion};
  };
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    const mainHeaders=new Headers(headers);
    if(id)mainHeaders.set('x-luker-request-id',id);
    const primary=fetchImpl(base+'generate',{method:'POST',headers:mainHeaders,body,signal:controller.signal}).then(read);
    if(!id)return await primary;
    // One read of the same job before the deadline. Missing/incomplete replay leaves the live stream in charge.
    const replay=new Promise<Awaited<ReturnType<typeof read>>>((resolve,reject)=>{
      timer=setTimeout(async()=>{
        try{
          const result=await fetchImpl(base+'jobs/events',{method:'POST',headers,body:JSON.stringify({id,after_seq:0}),signal:controller.signal});
          const response=result.ok&&completedReplay(await result.json(),id);
          if(!response||controller.signal.aborted)return;
          const value=await read(response);
          if(!value.text.trim()||controller.signal.aborted)return;
          recordDiagnostic(diagnostic,'model-recovered',{jobId:id});
          resolve(value);
        }catch{/* Keep waiting for the live result or the original timeout. */}
      },timeoutSec*800);
      controller.signal.addEventListener('abort',()=>reject(controller.signal.reason),{once:true});
    });
    return await Promise.race([primary,replay]);
  }finally{
    clearTimeout(timer);
    signal.removeEventListener('abort',cancel);
    controller.abort();
  }
}
