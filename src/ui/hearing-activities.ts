import {recordBody,type Activity,type Person,type SourceRef,type WorldEvent,type WorldSnapshot} from '../domain/world';
import {isEffectiveEvent} from '../domain/world-facts';
import {factEvidenceKind} from '../simulation/fact-sources';

interface HearingRow {
  stopped?:true;
  id:string;
  activity:Activity|null;
  people:Person[];
  body:string;
  earlierProgress:Array<{id:string;body:string}>;
  current:boolean;
  floor:number|null;
}
export interface HearingActivity extends HearingRow {activity:Activity;latestProgress:WorldEvent|null}
export interface HearingSection {id:'current'|'pending'|'echoes';label:string;rows:HearingRow[]}
const phaseOrder:Record<Activity['status'],number>={active:0,waiting:1,planned:2,completed:3};
/** Only the display body receives a missing stop; canonical activity/event text stays untouched. */
function sentenceBody(value:string):string {const text=value.trimEnd();return !text||/[。！？.!?…][”’"'」』）》】)\]}]*$/u.test(text)?text:text+'。';}
/** Navigation and hearing share card visibility without changing the saved facts. */
export function visibleHearingActivities(world:Pick<WorldSnapshot,'activities'|'developmentOnstagePersonIds'>):Activity[] {
  const onstage=new Set(world.developmentOnstagePersonIds??[]);
  return world.activities.filter(activity=>activity.status==='completed'||!activity.participantIds.length||activity.participantIds.some(id=>!onstage.has(id)));
}
// The floor is the end of the hearing pass, not the latest chat message or the event's fictional time.
function hearingWindows(world:WorldSnapshot){
  const ranges=(world.simulationRanges??[]).filter(w=>!w.purpose&&!w.referenceSources);
  const order=new Map(ranges.map((w,i)=>[w.id,i]));
  const current=world.lastHearingWindow?.id;
  function resolve(explicit:string|undefined,sources:SourceRef[]){
    if(explicit)return explicit;
    return sources.findLast(s=>s.kind==='simulation'&&(order.has(s.id)||s.id===current))?.id;
  }
  function floor(id:string|undefined){
    const seq=ranges[order.get(id??'')??-1]?.throughSeq;
    return seq&&Number.isSafeInteger(seq)&&seq>0?seq-1:null;
  }
  return {current,order,resolve,floor};
}

/** Event order follows the saved world, including facts explicitly linked by a hearing window. */
export function hearingActivities(world:WorldSnapshot,windows=hearingWindows(world)):HearingActivity[] {
  const {current:windowId,resolve,order,floor}=windows;
  const checkpoints=world.lastHearingWindow?.checkpointActivityIds;
  const updated=new Set(Array.isArray(checkpoints)?checkpoints:[]);
  const fromWindow=(id:string|undefined)=>windowId!==undefined&&id===windowId;
  const byActivity=new Map<string,WorldEvent[]>();
  for(const event of world.events){
    if(!event.activityId||!isEffectiveEvent(event))continue;
    const kind=factEvidenceKind(event,world.id??'');
    if(kind!=='prior-generated'&&!(kind==='body-fact'&&event.simulationWindowId))continue;
    if(recordBody(event).trim()&&fromWindow(resolve(event.simulationWindowId,event.sources)))updated.add(event.activityId);
    const events=byActivity.get(event.activityId);
    if(events)events.push(event);
    else byActivity.set(event.activityId,[event]);
  }
  const rows=visibleHearingActivities(world).map(activity=>{
    const stateWindow=resolve(activity.currentStateWindowId,activity.sources);
    if(fromWindow(stateWindow))updated.add(activity.id);
    const progress=byActivity.get(activity.id)??[];
    const last=progress.at(-1);
    const progressWindow=last&&resolve(last.simulationWindowId,last.sources);
    const checkpoint=order.get(stateWindow??'');
    const eventWindow=order.get(progressWindow??'');
    // A checkpoint can change or close the activity without adding a separate event.
    const newer=checkpoint!==undefined&&eventWindow!==undefined&&checkpoint>eventWindow;
    const latestProgress=newer?null:last??null;
    const earlierProgress=progress.slice(0,latestProgress?-1:undefined).reverse().flatMap(event=>{
      const body=sentenceBody(recordBody(event));
      return body?[{id:event.id,body}]:[];
    });
    const current=windowId?updated.has(activity.id):activity.status!=='completed';
    const latestWindow=(checkpoint??-1)>(eventWindow??-1)?stateWindow:progressWindow??stateWindow;
    return {id:activity.id,activity,current,floor:floor(current&&windowId?windowId:latestWindow),
      people:world.people.filter(p=>activity.participantIds.includes(p.id)),latestProgress,body:sentenceBody(recordBody(latestProgress??activity)),earlierProgress};
  });
  return rows.sort((a,b)=>Number(updated.has(b.activity.id))-Number(updated.has(a.activity.id))
    ||(phaseOrder[a.activity.status]??4)-(phaseOrder[b.activity.status]??4));
}

/** An experience belongs only to this view. It creates no activity and grants nobody knowledge. */
export function hearingSections(world:WorldSnapshot):HearingSection[]{
  const windows=hearingWindows(world);
  const transfers=new Set((world.knowledge??[]).flatMap(k=>[k.viaEventId,k.previousViaEventId]));
  const current:HearingRow[]=[],pending:HearingRow[]=[],echoes:HearingRow[]=[];
  for(const event of world.events){
    if(event.activityId!==null||event.publication||transfers.has(event.id)||!isEffectiveEvent(event))continue;
    if(factEvidenceKind(event,world.id??'')!=='prior-generated')continue;
    const id=windows.resolve(event.simulationWindowId,event.sources);
    if(!id||!windows.order.has(id))continue;
    const body=sentenceBody(recordBody(event));
    const people=world.people.filter(p=>event.participantIds.includes(p.id));
    if(!body||!people.length)continue;
    const fresh=id===windows.current;
    (fresh?current:echoes).push({id:'event:'+event.id,activity:null,body,people,earlierProgress:[],current:fresh,floor:windows.floor(id)});
  }
  for(const line of world.offstage??[]){
    const latest=line.turns.at(-1);
    if(!latest||!windows.order.has(latest.windowId))continue;
    const people=world.people.filter(p=>p.id===line.personId);
    if(!people.length)continue;
    const fresh=latest.windowId===windows.current;
    const label=line.settled?'幕后收束':'幕后进展';
    const earlierProgress=line.turns.slice(0,-1).reverse().map(step=>({id:step.windowId,body:sentenceBody(step.text)}));
    (fresh?current:line.settled?echoes:pending).push({id:'offstage:'+line.personId,activity:null,
      people,body:label+' · '+sentenceBody(latest.text),earlierProgress,current:fresh,floor:windows.floor(latest.windowId)});
  }
  for(const row of hearingActivities(world,windows)){
    if(row.current)current.push(row);
    else if(row.activity.status==='completed')echoes.push(row);
    else pending.push(row);
  }
  if(world.stoppedActivities?.length){
    const archived={...world,activities:world.stoppedActivities,events:world.stoppedEvents??[],developmentOnstagePersonIds:[]};
    for(const row of hearingActivities(archived,windows))echoes.push({...row,stopped:true,current:false});
  }
  const recentFirst=(a:HearingRow,b:HearingRow)=>(b.floor??-1)-(a.floor??-1);
  const sections:HearingSection[]=[{id:'current',label:'',rows:current}];
  if(pending.length)sections.push({id:'pending',label:'待续',rows:pending.sort(recentFirst)});
  if(echoes.length)sections.push({id:'echoes',label:'余音',rows:echoes.sort(recentFirst)});
  return sections;
}
