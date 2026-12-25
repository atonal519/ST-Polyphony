import '../../scripts/source-loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const {storyClockFrame,storyMinutes,scheduleClock}=await import('./story-clock.ts');
const {advanceEmotion}=await import('../domain/emotion.ts');
const {developmentGate,awakeSummary,awakePeriods,withoutRests}=await import('../simulation/life-rhythm.ts');

test('named calendars round-trip times without mixing eras or accepting rollover dates',()=>{
 for(const [a,b,delta] of [
   ['帝历1032年10月31日 09:00','帝历1032年11月3日 06:05',4145],
   ['星历99年12月31日 23:59:30','星历100年1月1日 00:00',0.5],
   ['帝历1032年2月28日 13:01','帝历1032年3月1日 13:01',2880],
   ['新历1900年2月28日 00:00','新历1900年3月1日 00:00',1440],
   ['新历2000年2月29日 23:59','新历2000年3月1日 00:00',1]
 ]){
   for(const stamp of [a,b]){
     const {minutes,format}=storyClockFrame(stamp);
     assert.equal(minutes(b)-minutes(a),delta);
     assert.equal(format(minutes(a)),a);
     assert.equal(format(minutes(b)),b);
     assert.equal(minutes('公元2026年1月1日 00:00'),null);
     assert.equal(minutes('2026-01-01T00:00'),null);
     assert.equal(storyMinutes(stamp),null);
   }
 }
 for(const date of ['帝历1031年2月29日','帝历1032年4月31日','帝历1032年13月1日','帝历1032年0月1日']){
   assert.equal(scheduleClock(date+' 12:00'),null);
 }
});

test('large jumps preserve shared shifts and temporary exceptions without a daily backlog',()=>{
 const day=1440;
 const years=1e8*day;
 assert.deepEqual(awakeSummary([[-years,0]],[{hours:[[22,2]],active:[]}]),{
   first:[-years,-years+120],last:[-120,0],duration:1e8*240,
 });
 const free=withoutRests(-20*day,day,[[0,15],[-8*day,-7*day],[-8*day,-7*day+300]]);
 const people=[
   {hours:[[22,4],[3,7]],active:[{from:-17*day,to:-4*day+700}]},
   {hours:[[6,12],[21,2]],active:[{from:-14*day,to:-2*day+300}]}
 ];
 const daily=people.reduce((spans,p)=>awakePeriods(spans,p.hours,p.active),free);
 assert.deepEqual(awakeSummary(free,people),{
   first:daily[0],last:daily.at(-1),duration:daily.reduce((total,[a,b])=>total+b-a,0)
 });
});

test('night shifts, rest and fading feelings span the turn of a named year',()=>{
 const start='星历326年12月31日 23:40',end='星历327年1月1日 01:30';
 const state={developmentRoutines:[{personId:'a',activeHours:[[22,2]]}]};
 assert.equal(developmentGate(state,[{id:'a'}],end,start).reason,'active-interval');
 state.developmentArrangements=[{personId:'a',kind:'rest',from:start,to:end}];
 assert.equal(developmentGate(state,[{id:'a'}],end,start).reason,'known-rest-throughout');
 const old={clock:start,values:{worry:60,affinity:38}};
 const next=advanceEmotion(old,end);
 assert.ok(next.values.worry<60);
 assert.equal(next.values.affinity,38);
 assert.equal(advanceEmotion(next,start).clock,end);
});
