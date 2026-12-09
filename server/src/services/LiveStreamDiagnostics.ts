import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const safeError=require('../../../client/utils/liveDiagnostics.js').safeError as (error:unknown)=>string;
export function liveStreamFailure(error:unknown):string{
 // Only our DiagnosticError carries a message approved for display. Native
 // transport errors may contain a bearer URL, payload or provider identity.
 return safeError(error);
}

export const liveHubTerminal=require('../../../client/utils/liveDiagnostics.js').safeHubFailure as (error:unknown)=>import('./ProjectXServerHub').HubTerminal|null;
