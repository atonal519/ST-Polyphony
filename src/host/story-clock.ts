import type { StoryTurn } from '../application/contracts';

// Only anchored, exact times are eligible. Relative phrases need a story reference.
export function scheduleClock(value:unknown):string|null {
  if(typeof value!=='string')return null;
  const text=value.trim().replace(/(凌晨|清晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜间)\s*(\d{1,2})[:：](\d{2})$/u,'$1$2点$3分');
  if(isStoryClock(text))return normalizeStoryTime(text);
  const match=/^(.+年\d{1,2}月\d{1,2}日|\d{4}-\d{1,2}-\d{1,2})\s*(凌晨|清晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜间)?\s*([零〇一二两三四五六七八九十\d]{1,3})[点时](?:钟|整|(半|一刻|三刻)|([零〇一二三四五六七八九十\d]{1,3})分)?$/u.exec(text);
  if(!match)return null;
  const [,day,period,h,part,m]=match;
  function number(s:string){
    if(/^\d{1,2}$/.test(s))return Number(s);
    const digits='零一二三四五六七八九',v=s.replace('两','二').replace('〇','零');
    if(/^[零一二三四五六七八九]$/.test(v))return digits.indexOf(v);
    if(/^零[一二三四五六七八九]$/.test(v))return digits.indexOf(v[1]);
    const pair=/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/.exec(v);
    return pair?(pair[1]?digits.indexOf(pair[1]):1)*10+(pair[2]?digits.indexOf(pair[2]):0):NaN;
  }
  let hour=number(h);
  const minute=m?number(m):part==='半'?30:part==='一刻'?15:part==='三刻'?45:0;
  if(!Number.isFinite(hour+minute)||minute>=60||hour>23||(!period&&hour>0&&hour<=12))return null;
  if(period){
    if(hour>12||hour===0&&period!=='凌晨')return null;
    if(hour===12&&period!=='中午'&&period!=='凌晨')return null;
    if(['下午','傍晚','晚上','夜间'].includes(period))hour+=12;
    else if(period==='中午'){
      if(hour<1||hour>2&&hour<11)return null;
      if(hour<=2)hour+=12;
    }else if(hour===12&&period==='凌晨')hour=0;
  }
  const full=day+' '+String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0');
  return isStoryClock(full)?normalizeStoryTime(full):null;
}

function numericDate(value:string):string {
  return value.replace(/^(\d{4})年(\d{1,2})月(\d{1,2})日\s*[T ]?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?$/,(_all,year,month,day,hour,minute,second)=>`${year}-${month.padStart(2,'0')}-${day.padStart(2,'0')}T${hour.padStart(2,'0')}:${minute}${second===undefined?'':':'+second}`);
}
/** Normalizes only an explicit Gregorian value; other calendars remain untouched. */
export function normalizeStoryTime(value:string):string {
  const converted=numericDate(value.trim());
  return converted!==value.trim()&&storyMinutes(converted)!==null?converted:value;
}

/** Gregorian numbers from explicit story metadata, never the host's real clock. */
export function storyMinutes(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})[T ](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(numericDate(value.trim()));
  if (!match) return null;
  const [year, month, day, hour, minute, second = 0] = match.slice(1).map(value=>Number(value ?? 0));
  const stamp = Date.UTC(year, month - 1, day, hour, minute, second), date = new Date(stamp);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day && hour < 24 && minute < 60 && second < 60 ? stamp / 60000 : null;
}
// Named eras never share an axis. Use the civil 400-year cycle for month lengths
// without mapping a fictional year to the host clock (including years 0–99).
const cycleMinutes=146097*1440;
const epoch=Date.UTC(2000,0,1);
function localClock(value:unknown){
  if(typeof value!=='string')return null;
  const match=/^([\p{L}·]{1,16})(\d{1,6})年(\d{1,2})月(\d{1,2})日[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?$/u.exec(value.trim());
  if(!match)return null;
  const [year,month,day,hour,minute,second]=match.slice(2).map(v=>Number(v??0));
  if(month<1||month>12||day<1||hour>23||minute>59||second>59)return null;
  const date=new Date(Date.UTC(2000+year%400,month-1,day));
  if(date.getUTCDate()!==day)return null;
  const midnight=Math.floor(year/400)*cycleMinutes+(date.getTime()-epoch)/60000;
  return {era:match[1],midnight,time:hour*60+minute+second/60};
}

export function storyClockFrame(reference:unknown){
  const local=localClock(reference);
  function minutes(value:unknown){
    if(!local)return storyMinutes(value);
    const point=localClock(value);
    return point&&point.era===local.era?point.midnight-local.midnight+point.time:null;
  }
  function format(minute:number){
    const absolute=Math.round(minute*60)/60+(local?.midnight??0);
    const cycle=Math.floor(absolute/cycleMinutes);
    const date=new Date(Math.round((local?absolute-cycle*cycleMinutes:absolute)*60000)+(local?epoch:0));
    const iso=date.toISOString();
    const precision=iso.slice(17,19)==='00'?16:19;
    if(!local)return iso.slice(0,precision);
    const year=cycle*400+date.getUTCFullYear()-2000;
    return local.era+year+'年'+(date.getUTCMonth()+1)+'月'+date.getUTCDate()+'日 '+iso.slice(11,precision);
  }
  return {minutes,format};
}
export const isStoryClock=(value:unknown)=>storyMinutes(value)!==null||localClock(value)!==null;

function numericClock(text: string): string | null {
  const date = /\bdate\s*=\s*([^|<>\s]+)/i.exec(text)?.[1];
  const time = /\btime\s*=\s*(\d{1,2}:\d{2}(?::\d{2})?)\b/i.exec(text)?.[1];
  const value=date&&time?date+' '+time:text.trim();
  if(localClock(value))return value.replace('日T','日 ');
  const iso = /\b\d{4}-\d{1,2}-\d{1,2}[T ]\d{1,2}:\d{2}(?::\d{2})?\b/.exec(value)?.[0];
  const exact=iso??value;
  const minute=storyMinutes(exact);
  if(minute===null)return null;
  return /年/.test(exact)?normalizeStoryTime(exact):new Date(minute*60000).toISOString().slice(0,19);
}

function markedClock(markers:RegExpMatchArray[]){
  const values=markers.map(match=>numericClock(match[1]));
  return values.every(value=>value!==null&&value===values[0])?values[0]:null;
}

export function readStoryStart(turns:StoryTurn[]){
  const first=turns.find(turn=>!turn.isUser);
  if(!first||first.continuation)return null;
  const starts=[...first.text.matchAll(/<!--\s*(?:SDC|QQJ|myknots)-start\b([\s\S]*?)-->/gi)];
  return starts.length?markedClock(starts):null;
}

export function readStoryClock(turns: StoryTurn[]): string | null {
  const last = turns.filter(turn => !turn.isUser).at(-1);
  if (!last) return null;
  const endings = [...last.text.matchAll(/<!--\s*(?:SDC|QQJ|myknots)-end\b([\s\S]*?)-->/gi)];
  if (endings.length) return markedClock(endings);
  const dates = [...last.text.matchAll(/<date>([^<]*)<\/date\s*>/gi)].map(match => match[1].trim());
  const times = [...last.text.matchAll(/<time>([^<]*)<\/time\s*>/gi)].map(match => match[1].trim());
  if (!dates.length || !times.length || new Set(dates).size !== 1 || new Set(times).size !== 1) return null;
  return numericClock(`${dates[0]}T${times[0]}`);
}
