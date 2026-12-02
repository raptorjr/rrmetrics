export interface DisplayPreferences { dateFormat:string; timeFormat:'12h'|'24h'; timeZone:string }
export const DEFAULT_DISPLAY:Readonly<DisplayPreferences>;
export const DISPLAY_KEYS:Readonly<Record<keyof DisplayPreferences,string>>;
export function validDisplayField(key:unknown,value:unknown):boolean;
export function validateDisplayPreferences(input:unknown):DisplayPreferences|null;
export function readLegacyDisplay(storage:{getItem(key:string):string|null}):DisplayPreferences|null;
export function mirrorDisplay(settings:DisplayPreferences,storage:{setItem(key:string,value:string):void}):void;
