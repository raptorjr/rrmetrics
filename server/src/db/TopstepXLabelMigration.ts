import type {Db} from './connection';
// RR calls the platform TopstepX (owner decision, 2026-12-25). Only a name RR
// made itself changes; one the user wrote is never touched. Runs at every
// start: a no-op when there is nothing left to rename.
export function migrateTopstepXLabels(db:Db){
 return db.prepare("UPDATE broker_connections SET label='TopstepX — '||(SELECT p.username FROM projectx_connections p WHERE p.broker_connection_id=broker_connections.id) WHERE broker='projectx' AND label=(SELECT 'ProjectX — '||p.username FROM projectx_connections p WHERE p.broker_connection_id=broker_connections.id)").run().changes;
}
