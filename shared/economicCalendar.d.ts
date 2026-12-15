export type Filters={impacts:string[];currencies:string[];categories:string[]};
export const OPTIONS:Filters;
export const DEFAULT_FILTERS:Filters;
export function validateFilters(input:unknown):Filters|null;
export function matchesEvent(event:{impact:string;currency:string;category:string},filters:Filters):boolean;