// Local imported history does not authorize trading or provider access.
// A previous successful account observation identifies the account; the
// current configured monitor selection still has to permit it. Route-level
// owner, connection, enabled and device authorization checks remain required.
// Do not use this helper for live state, mutation, review writes or subscriptions.
type Known={owner:string;monitored:readonly number[]};
export function localJournalAccountAllowed(known:Known|undefined,owner:string,accountId:number,configured:readonly number[]|null):boolean{
 return !!known&&known.owner===owner&&Number.isSafeInteger(accountId)&&accountId>0&&known.monitored.includes(accountId)&&(configured===null||configured.includes(accountId));
}
