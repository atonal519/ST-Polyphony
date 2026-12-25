import {getHostContext} from './host-context';
import {getSharedBodyWrappers,sanitizeStoryBody} from './shared-body-wrappers.js';
const draftToken = /\[\/?DRAFT\]/gi;
const clockComment = /<!--\s*(?:QQJ|SDC|myknots)-(?:start|end)\b[\s\S]*?-->/gi;
const clockField = /<(date|time|weekday)>([\s\S]*?)<\/\1\s*>/gi;

function removeCompleteDrafts(value: string): string {
  const stack: number[] = [];
  const ranges: Array<[number, number]> = [];
  for (const match of value.matchAll(draftToken)) {
    const start = match.index ?? 0;
    if (match[0][1] === '/') {
      const opening = stack.pop();
      if (opening !== undefined) ranges.push([opening, start + match[0].length]);
    } else stack.push(start);
  }
  if (!ranges.length) return value;
  ranges.sort((a, b) => a[0] - b[0]);
  let result = ''; let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) result += value.slice(cursor, start);
    if (end > cursor) cursor = end;
  }
  return result + value.slice(cursor);
}

// Read only the scene header. Illustration prompts also use <characters> inside the body.
export function readSceneRoster(input:string):string[]{
  const prefix=removeCompleteDrafts(input).replace(/<!--[\s\S]*?-->/gu,'').split(/<content\s*>/iu,1)[0]!.trim();
  const header=/^<PreStatus\s*>([\s\S]*?)<\/PreStatus\s*>/iu.exec(prefix)?.[1];
  if(!header)return [];
  const lists=[...header.matchAll(/<characters\s*>([^<>]+)<\/characters\s*>/giu)];
  if(lists.length!==1)return [];
  const value=lists[0]![1]!.trim();
  if(!value||/[\[\]{}]/u.test(value))return [];
  // A middle dot inside a name is not a separator.
  return value.split(/\s+·\s+|[、,，;；|｜\n]/u).map(name=>name.trim()).filter(Boolean);
}

function hasNarrative(value: string): boolean {
  let remaining = value.replace(clockComment, '').replace(clockField, '');
  let withoutEmptyWrappers = '';
  while (remaining !== withoutEmptyWrappers) {
    withoutEmptyWrappers = remaining;
    remaining = remaining.replace(/<([a-z][\w:.-]*)\b[^>]*>\s*<\/\1\s*>/gi, '');
  }
  return remaining.trim().length > 0;
}

/** Shared wrapper rules clean the narrative copy; the original story clock remains a separate reference. */
export function cleanAssistantStoryText(input: string): { text: string; hasNarrative: boolean } {
  const source = removeCompleteDrafts(input);
  const shared=getSharedBodyWrappers(getHostContext()?.extensionSettings??{});
  const content=[...source.matchAll(/<\s*\/?\s*content\s*>/gi)];
  const singleContent=content.length===2&&!content[0][0].startsWith('</')&&content[1][0].startsWith('</');
  // A single formal body excludes top-level author notes. Give the shared parser the whole
  // floor so an enclosing literal exclusion can still remove the body with its parent.
  const formal=singleContent&&(shared.keepTags??'content').trim().toLowerCase()==='content';
  const body=sanitizeStoryBody(formal?'<bmx-floor>'+source+'</bmx-floor>':source,shared);
  const clockFields=[...(singleContent?source.slice(0,content[0].index):source).matchAll(clockField)];
  const clocks=[...clockFields,...source.matchAll(clockComment)].sort((left,right)=>(left.index??0)-(right.index??0)).map(match=>match[0]);
  const narrative=hasNarrative(body);
  return {text:narrative?(clocks.length?`故事时间参考：${clocks.join(' ')}\n\n${body}`:body):source,hasNarrative:narrative};
}
