import {seededRandom} from '../vendor/gouhua-vectors/draw';
import {publicMessageText,type PublicMessageRecord,type PublicMessageRef} from '../domain/public-messages';

export const articleKey=(recordId:string,index:number)=>JSON.stringify([recordId,index]);
export function hasUnread(ref:PublicMessageRef,seen:string[]=[]){
  if(seen.includes(ref.recordId))return false;
  for(let i=0;i<(ref.count??1);i++)if(!seen.includes(articleKey(ref.recordId,i)))return true;
  return false;
}

const words=new Intl.Segmenter('zh',{granularity:'word'});
const ignore=new Set('阅读 查阅 寻找 打听 查看 有没有 有关 今天 今日 刚才 是否 消息 纸媒 报纸 公告 新闻 最近 事情 情况 相关 最新 目前 已经 现在'.split(' '));
function keywords(text:string){
 const terms=new Set<string>();
 for(const item of words.segment(text.normalize('NFKC').toLowerCase().slice(0,600))){
   const value=item.segment;
   if(!item.isWordLike||value.length<2||ignore.has(value))continue;
   terms.add(value);
 }
 return terms;
}

// Rank locally after a person has chosen a channel. Neither the catalogue nor
// an unsuccessful search discloses an article, another reader or a private source.
export function chooseReading(refs:PublicMessageRef[],records:Map<string,PublicMessageRecord|undefined>,seen:string[],
    scopeId:string,reader:string,topic:string,interests:string){
 const wanted=keywords(topic),related=keywords(interests);
 const options=refs.flatMap(ref=>{
   const record=records.get(ref.recordId);
   return record?.entries.flatMap((entry,i)=>{
     const index=record.entryIndexes?.[i]??i;
     if(seen.includes(articleKey(ref.recordId,index))||entry.sourceSeq>ref.throughSeq)return [];
     const title=(entry.title??'').normalize('NFKC').toLowerCase();
     const text=publicMessageText(entry).normalize('NFKC').toLowerCase();
     const relevance=(terms:Set<string>)=>[...terms].reduce((score,word)=>score+(title.includes(word)?3:text.includes(word)?1:0),0);
     const match=relevance(wanted);
     if(topic&&!match)return [];
     const draw=seededRandom(JSON.stringify([scopeId,reader,ref.recordId,index]))();
     const score=match*10+Math.min(8,relevance(related))+draw;
     return [{entry,index,ref,score}];
   })??[];
 });
 return options.sort((a,b)=>b.score-a.score)[0];
}
