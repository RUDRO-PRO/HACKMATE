import type { SQLiteDatabase } from 'expo-sqlite';

// The base scope includes the API, event, role and staff ID. Never transfer
// work between identities or replace a current revision during recovery.
export type HeldWork = {scope:string; payload:string; kind:'note'|'evaluation'; id:string; version:string};
function priorScope(scope:string, current:string) {
  const base=current.replace(/\|v\d+$/, '');
  const version=(value:string)=>value===base ? 0 : value.startsWith(base+'|v') && /^\d+$/.test(value.slice(base.length+2)) ? Number(value.slice(base.length+2)) : -1;
  return version(scope)>=0 && version(scope)<version(current);
}

export async function heldWork(db:Pick<SQLiteDatabase,'getAllAsync'>,current:string) {
  if(!/\|v\d+$/.test(current)) return [];
  const base=current.replace(/\|v\d+$/, '');
  const rows=await db.getAllAsync<HeldWork>(
    `SELECT scope,payload,'evaluation' kind,team_id id,version FROM outbox_queue_v2
       WHERE status='pending' AND instr(scope,?)=1 AND scope<>?
     UNION ALL SELECT scope,payload,'note',id,'' FROM mentor_outbox
       WHERE instr(scope,?)=1 AND scope<>?`,base,current,base,current);
  return rows.filter(row=>priorScope(row.scope,current));
}

export async function moveReviewedWork(db:Pick<SQLiteDatabase,'runAsync'>,row:HeldWork,current:string) {
  if(!priorScope(row.scope,current)) throw new Error('Sign in to the original event and role.');
  const result=row.kind==='note'
    ? await db.runAsync('UPDATE OR IGNORE mentor_outbox SET scope=? WHERE scope=? AND id=? AND payload=?',
        current,row.scope,row.id,row.payload)
    : await db.runAsync("UPDATE OR IGNORE outbox_queue_v2 SET scope=? WHERE scope=? AND team_id=? AND version=? AND payload=? AND status='pending'",
        current,row.scope,row.id,row.version,row.payload);
  if(result.changes!==1) throw new Error('Work changed or a current entry already exists. Check with your organizer.');
}

