import type {PresentationSource} from './presentation';
import type { SourceRef, Person } from './world';

export interface SourcePerson {
  id: string;
  displayName: string;
  aliases: string[];
  description: string;
  /** The public directory already supplies or protects this person's author profile. */
  profileMaterialProvided?: boolean;
  identityDescription?: string;
  nonPersonProfile?: true;
  specialRole?: string;
  identitySummary?: string;
  identityCaption?: string;
  presentationSource?: PresentationSource;
  /** The live public source before a local foundation fills an empty personality. */
  profilePresentationSource?: PresentationSource;
  qqjPersonId?: string;
  /** Directory-only counterpart. It is not an accepted, saved binding. */
  inferredProvider?: true;
  foundationFields?: import('./world-foundation').FoundationFields;
  /** The current public reference stays separate from the locally projected short foundation. */
  profileReferenceDescription?: string;
  /** Explicit manual decisions from the public profile, including cleared fields. */
  manualProfile?: Record<string,string>;
  source: SourceRef;
}

/** Use the subject's declared identity only. Names, affiliations and species are not evidence. */
export function hasNonPersonIdentity(value?:string):boolean {
  return (value??'').normalize('NFKC').split('\n').some(line=>{
    const identity=line.trim().replace(/^(?:身份|职业|类型|实体类型)\s*:\s*/u,'');
    if(!identity||/^[^(),。;:]+:/u.test(identity))return false;
    return /^(?:组织|机构|组织机构|商贸机构|地点|地名|物品|道具)[。.]?$/u.test(identity)||
      /(?:^|[(,、。;])\s*(?:非人物|并非人物|不是人物)\s*(?:[),、。;]|$)/u.test(identity);
  });
}

/** Only the current persona has a verified local user identity. */
export function unboundUser(person:Pick<SourcePerson,'id'|'specialRole'>){
  return person.specialRole==='user'&&!person.id.startsWith('persona:');
}

export function projectSourcePerson(person: SourcePerson): Person {
  return {
    id: person.id,
    name: person.displayName,
    aliases:person.aliases,
    status: '尚无活动记录',
    description: person.description,
    identityDescription: person.identityDescription,
    identitySummary: person.identitySummary,
    identityCaption: person.identityCaption,
    presentationSource: person.presentationSource,
    profileMaterialProvided:person.profileMaterialProvided,
    ...(person.specialRole?{specialRole:person.specialRole}:{}),
    ...(person.nonPersonProfile?{nonPersonProfile:true}:{}),
    sources: [person.source],
  };
}
