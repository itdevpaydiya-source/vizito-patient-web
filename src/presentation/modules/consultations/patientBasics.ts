export type Basics={dateOfBirth?:string|null;gender?:string|null};
/** What the patient has not given yet. `undefined` means the profile is still loading, so nothing is asked. */
export function missingBasics(p:Basics):('date of birth'|'gender')[]{
 const empty=(v?:string|null)=>v!==undefined&&!String(v??'').trim();
 return [...(empty(p.dateOfBirth)?['date of birth' as const]:[]),...(empty(p.gender)?['gender' as const]:[])];
}
