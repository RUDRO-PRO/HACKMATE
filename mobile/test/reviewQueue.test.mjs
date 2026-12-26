import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { heldWork, moveReviewedWork } from '../src/lib/reviewQueue.ts';

test('review only earlier credentials for this staff member and preserve conflicting work', async t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`CREATE TABLE outbox_queue_v2(scope TEXT, team_id TEXT, round_number INTEGER, payload TEXT, version TEXT, status TEXT, PRIMARY KEY(scope,team_id,round_number));
    CREATE TABLE mentor_outbox(scope TEXT, id TEXT, payload TEXT, PRIMARY KEY(scope,id));`);
  const adapter={
    getAllAsync:async (sql,...args)=>db.prepare(sql).all(...args),
    runAsync:async (sql,...args)=>db.prepare(sql).run(...args),
  };
  const base='local|event|judge|staff';
  const current=base+'|v2';
  for(const scope of [base,base+'|v1',current,base+'|v3',base+'2','local|other|judge|staff']){
    db.prepare('INSERT INTO outbox_queue_v2 VALUES(?,?,?,?,?,?)').run(scope,'one',1,'{}','a','pending');
  }
  const held=await heldWork(adapter,current);
  assert.equal(held.length,2);
  await assert.rejects(moveReviewedWork(adapter,held[0],current),/already exists/);
  await assert.rejects(moveReviewedWork(adapter,held[0],base+'2|v2'),/original event/);
  assert.equal((await heldWork(adapter,current)).length,2);
  db.prepare('DELETE FROM outbox_queue_v2 WHERE scope=?').run(current);
  await moveReviewedWork(adapter,held[0],current);
  await assert.rejects(moveReviewedWork(adapter,held[0],current));
  assert.equal((await heldWork(adapter,current)).length,1);
  const mentor='local|event|mentor|staff';
  db.prepare('INSERT INTO mentor_outbox VALUES(?,?,?)').run(mentor,'original-id','{}');
  const [note]=await heldWork(adapter,mentor+'|v1');
  await moveReviewedWork(adapter,note,mentor+'|v1');
  assert.equal(db.prepare('SELECT id FROM mentor_outbox WHERE scope=?').get(mentor+'|v1').id,'original-id');
});
