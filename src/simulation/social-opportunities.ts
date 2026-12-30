import type {Job,Round} from './life-context';
import {encounterRoll} from './life-opportunities';
import type {SourcePerson} from '../domain/source-people';
import type {SocialContext} from '../domain/social-circles';
import {list} from './trajectory';
import {privateProse} from './story-evidence';
import {seededRandom} from '../vendor/gouhua-vectors/draw';

// Author-side candidates only. No event, location history, address book or
// knowledge is created by a profile match. Never copy source prose to a job.
export interface SocialSetting {
  key:string;
  members:string[];
  hosts?:Set<string>;
  groupId?:string;
  proposed:boolean;
  scenes:readonly string[];
  place?:string;
}
const patterns=[
  {name:/骑士团|卫队|巡防队|护卫队|守备队|巡警队/u,scenes:['器材清点','换班交接','例行操练']},
  {name:/议会|议事堂|理事会|委员会|议事会|内阁/u,scenes:['例行议事','核对议程','散会前的短暂闲谈']},
  {name:/教廷|寺院|修道院|教会|神殿|道观/u,scenes:['整理公共用物','筹备例行仪式','商量日常分工']},
  {name:/公司|事务所|商行|商会|工坊|作坊|剧团|工作室|编辑部|医院|书店|报社/u,scenes:['日常交接','核对公用物品','休息间隙的闲谈']},
  {name:/小区|街坊|邻里|住户|业主|村民/u,scenes:['公共区域的日常维护','邻里互助','交换闲置物品']},
  {name:/家族|家庭|一家人|宗族/u,scenes:['安排家宴','商量探望','节令家事']},
  {name:/社团|棋社|协会|同好会|公会|门派|宗门/u,scenes:['日常切磋','筹备下一次活动','整理共用场地']},
];
const privateSetting=/秘密|暗中|私密|隐蔽|伪装|化名|卧底|潜伏|不为人知|无人知晓|已解散|已停业|已歇业|倒闭|解散后|旧址/u;
const remote=/异地|驻外|远行|离城|远征|出差|外派|分居|分隔|不同驻地|散居|各地|只靠书信|仅靠书信|分散|无法见面|无法碰面/u;
const unavailable=/离职|调离|不再|已经离开|搬离|搬走|离任|失踪|已故|曾任|前任|原任|被关押|囚禁|禁足/u;
const proximity=/同住|同居一处|同一屋檐|同在.{1,10}(?:工作|值守|驻扎)|一起(?:工作|值守|训练|当班|执勤)|同一处|同驻|共同值守|共同办公|同一栋|同一小区|共用.{0,8}(?:场地|工作室|办公室|工位|客厅|厨房|车间|议事厅|营地|院子)|定期(?:集会|会面)|例会|一同当班|交班|共同驻守|集中训练|当面|碰面|轮值交接/u;
const uncertain=/不再|不曾|并非|未能|未曾|从未|从不|没有|不能|无法|取消|暂停|曾经|曾在|计划|打算|尚未|很少|难以|线上|远程|轮流独自|从前|过去|原先|每周|每月|星期|周[一二三四五六日天]/u;
const venue=/^(?:居住在|住在|住|任职于|经营着?|在|常去|每天去|路过|途经)?([\p{L}\d·]{2,16}?(?:便利店|小卖部|杂货铺|商店|书店|药铺|茶馆|咖啡馆|饭馆|面馆|酒馆|客栈|餐馆|餐厅|面包店|花店|报亭|菜市场|集市|码头|车站|图书馆|电影院|驿站))(?:的)?(.*)$/u;
const host=/^(?:老板娘?|店主|馆主|掌柜|店员|雇员|管理员|摊主|经理|售货员|收银员|值班员|服务员|工作人员|当班|工作|值班|上班|任职|经营)/u;
const visitor=/^(?:常客|顾客|熟客|楼上|隔壁|旁边|对面|附近|一带|周边|邻居|办事|买|取|借|还|喝|吃)/u;

// Today's corrections apply before matching and before projecting membership.
// Keep the original state intact for calibration and the eventual save.
export function socialState({state,scene}:Round){
  const revoked=new Set(list(scene.calibration?.eventCorrections).map(row=>row.eventId));
  return revoked.size?{...state,events:state.events.filter(e=>!revoked.has(e.id))}:state;
}

function localGroup(group:SocialContext){
  const body=group.name+' '+group.description;
  return proximity.test(group.description)&&!remote.test(body)&&!uncertain.test(body)&&!privateSetting.test(body)&&!privateProse.test(body);
}

export function sharedOffice(group:SocialContext){
  return !!group.description&&localGroup(group)&&/办公|工作室|工位|编辑部|办公室|一同工作|一起工作/u.test(group.description);
}

export function socialSettings(people:SourcePerson[],groups:SocialContext[],keyOf:(name:string)=>string){
  const venues=new Map<string,SocialSetting>();
  const result:SocialSetting[]=[];
  const roster=new Set(people.map(p=>p.id));
  const away=new Set<string>();
  for(const person of people){
    const identity=person.identityCaption?.trim()||person.foundationFields?.identity||'';
    if(remote.test(identity)||unavailable.test(identity)||unavailable.test(person.foundationFields?.life??'')){away.add(person.id);continue;}
    if(privateSetting.test(identity)||privateProse.test(identity)||uncertain.test(identity))continue;
    for(const line of identity.split(/[\n。；，,;]+/u)){
      const title=line.trim().replace(/^(?:职业|身份|住址|社会身份)[:：]\s*/u,'');
      const match=venue.exec(title);
      if(!match)continue;
      const [,place,role]=match,key=keyOf(place);
      if(!key||/^(?:一个|某个|一家|这家|附近|楼下|街边|当地|那家|原来|曾在|过去|搬离|不在|不去|以前)/u.test(place))continue;
      const operator=host.test(role)||/^经营/u.test(title);
      if(!operator&&!visitor.test(role)&&!(/^(?:常去|每天去|路过|途经)/u.test(title)&&!role))continue;
      const setting:SocialSetting=venues.get(key)??{key:'place:'+key,members:[],hosts:new Set<string>(),proposed:false,place,scenes:['顺路停留','日常事务','临时的小插曲']};
      if(!setting.members.includes(person.id))setting.members.push(person.id);
      if(operator)setting.hosts!.add(person.id);
      venues.set(key,setting);
    }
  }
  for(const v of venues.values())if(v.hosts!.size&&v.members.length>1)result.push(v);
  for(const group of groups){
    const body=group.name+' '+group.description;
    if(!group.description||privateSetting.test(body)||privateProse.test(body)||/停止往来|不再往来|禁止联系|从不联系/u.test(body))continue;
    const pattern=patterns.find(p=>p.name.test(group.name))??patterns.find(p=>p.name.test(group.description));
    // Being in the same family or organisation alone can motivate a proposal,
    // never place the entire membership in one room.
    const local=localGroup(group);
    if(!pattern&&!local)continue;
    const members=group.personIds.filter(id=>roster.has(id)&&!away.has(id));
    if(members.length<2)continue;
    result.push({key:'circle:'+group.entityId,groupId:group.entityId,members,scenes:pattern?.scenes??['共同日常中的短暂交流'],proposed:!local});
  }
  return result;
}

export function variation(seed:string,mode:string,short:boolean){
  const draw=seededRandom(seed);
  const simple=['照常结束，不必留下后续','随口寒暄即可','有一点小耽搁'];
  const options=short?simple:[...simple,'有人可能听岔一句话','有人可能顺手帮忙','临时换一种办法','可以提出下次再办，未获答复不算约好'];
  return mode==='照面'?undefined:options[Math.floor(draw()*options.length)];
}

type Inputs={
  round:Round; settings:SocialSetting[]; remaining:number;
  end:number|null; minutes:(t?:string)=>number|null; format:(t:number)=>string;
  eligible:Map<string,SourcePerson>; blocked:Set<string>; ready:Set<string>;
  busy:(id:string)=>boolean; age:(id:string)=>number; tried:Set<string>;
  common:(ids:string[])=>[number,number]|undefined;
  mood:(groupId:string,ids:string[])=>number;
  recent:(ids:string[])=>boolean;
  take:(job:Job,reason:string)=>boolean;
  rolls:{actorIds:string[];roll:number;limit:number;outcome:string}[];
};

// These are possible errands, not appointments. Use the existing ordinary
// budget and record attempts even on misses so a "continue" cannot reroll.
export function scheduleSocial(x:Inputs){
  const {round,settings,minutes,end}=x;
  const clocks:Record<string,string>={};
  const prior=round.state.life?.socialAttempts??{};
  let used=0,attempts=0,missed=0,proposals=0;
  const last=(s:SocialSetting)=>minutes(prior[s.key])??-Infinity;
  const age=(s:SocialSetting)=>Math.max(...s.members.map(x.age));
  const max=Math.ceil(x.remaining/2);
  for(const s of settings.sort((a,b)=>last(a)-last(b)||age(b)-age(a))){
    if(prior[s.key])clocks[s.key]=prior[s.key];
    if(end===null||!round.scene.currentClock||used>=max||end-last(s)<(s.proposed?1440:480))continue;
    const candidates=s.members.filter(id=>x.eligible.has(id)&&x.ready.has(id)&&!x.busy(id)&&!x.tried.has(id))
      .sort((a,b)=>x.age(b)-x.age(a));
    const seed=JSON.stringify([round.state.scopeId,s.key,round.scene.currentClock]);
    const draw=seededRandom(seed);
    const topic=s.scenes[Math.floor(draw()*s.scenes.length)];
    // A remote proposal uses only the initiator. The receiver is selected
    // later from that person's own contacts, never from the available roster.
    if(s.proposed){
      const id=candidates[0];
      if(!id||!x.common([id]))continue;
      clocks[s.key]=round.scene.currentClock;
      x.tried.add(id);attempts++;
      if(draw()>=0.55){missed++;continue;}
      if(x.take({actors:[x.eligible.get(id)!],proposal:{groupId:s.groupId!,topic}},'圈内提议')){used++;proposals++;}
      continue;
    }
    const compatible=(ids:string[])=>!x.recent(ids)&&ids.every((a,i)=>ids.slice(i+1).every(b=>
      !x.blocked.has(JSON.stringify([a,b].sort()))));
    const opening=(ids:string[])=>{
      const span=x.common(ids);
      return span&&span[1]-span[0]>=5?span:undefined;
    };
    // Stop after the first eligible pair. No all-pairs requests, and no
    // extra participant may be invented after the shared view was formed.
    for(const a of candidates){
      if(s.hosts&&!s.hosts.has(a))continue;
      const b=candidates.find(b=>a!==b&&compatible([a,b])&&opening([a,b]));
      if(!b)continue;
      const ids=[a,b];
      if(!s.hosts&&draw()<0.25){
        const c=candidates.find(c=>!ids.includes(c)&&compatible([...ids,c])&&opening([...ids,c]));
        if(c)ids.push(c);
      }
      const [from,to]=opening(ids)!;
      const dice=encounterRoll(round,ids,s.key,s.groupId?0.65+x.mood(s.groupId,ids):0.55,to-from<10);
      attempts++;
      clocks[s.key]=round.scene.currentClock;
      for(const id of ids)x.tried.add(id);
      if(x.rolls.length<10)x.rolls.push({actorIds:ids,...dice});
      if(dice.outcome==='错过'){missed++;break;}
      const encounter=s.place?'在'+s.place+'营业区域可能偶遇。第一位在这里工作，未相识时用店家、来客称呼。只有双方实际互报姓名才算介绍。缘由可以是'+topic:
        '在本圈可能有一次'+topic+'。未约好，不代表全员参加，不能补写旁人。';
      if(x.take({actors:ids.map(id=>x.eligible.get(id)!),routine:true,inferred:true,outcome:dice.outcome,
        interval:{from:x.format(from),until:x.format(Math.min(to,from+30))},encounter,groupId:s.groupId},
        s.place?'场所日常':'团体活动'))used++;
      break;
    }
  }
  return {clocks,used,attempts,missed,proposals};
}
