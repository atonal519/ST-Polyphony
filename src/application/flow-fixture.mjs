// The offline host has a single active scope. No QQJ calendar is due unless a test provides one.
export const qqj={check(id){if(!id)throw Error('missing scope');},scheduled:()=>[]};
// Explicit due owners for tests exercising actor requests independently of time.
export const appointments=owners=>({...qqj,scheduled:(_id,through)=>owners(through).map(id=>({
  at:'2026-05-12T10:00',personIds:[id],description:'个人到期事务'
}))});
export function scene(input,onstage=[],offstage=[]){
  return {stages:[{key:'now',sourceSeqs:input.story.map(t=>t.seq),onstagePersonIds:onstage,offstagePersonIds:offstage}],
    mentionedOnly:(input.checkAppearances??[]).filter(row=>!onstage.includes(row.personId)),
    publicQuotes:input.story.filter(t=>!t.isUser).map(t=>({seq:t.seq,quote:t.text.replace(/<!--[\s\S]*?-->/g,'').trim(),visibility:'public'}))};
}
