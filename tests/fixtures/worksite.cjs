// Tests only. Seed client and cost centre in an isolated, migrated SQLite database.
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
function site(db, owner, anchor = false) {
  assert.ok(db.prepare('PRAGMA database_list').all().every(r => !r.file), 'An in-memory fixture is required');
  const id = randomUUID(), client = randomUUID(), stamp = new Date().toISOString();
  db.prepare('INSERT INTO clients(id,owner_id,name,request_id,created_by,created_at) VALUES(?,?,?,?,?,?)')
    .run(client,owner,'Client QA',randomUUID(),owner,stamp);
  db.prepare('INSERT INTO cost_centers(id,owner_id,client_id,name,request_id,created_by,created_at) VALUES(?,?,?,?,?,?,?)')
    .run(id,owner,client,'Worksite QA',randomUUID(),owner,stamp);
  if (anchor) db.prepare("INSERT INTO properties(id,owner_id,name,address,state_code,worksite_id,created_at) VALUES(?,?,'House QA','QA','PA',?,?)")
    .run(randomUUID(),owner,id,stamp);
  return {id, client};
}
// Do not silently skip a regression callback if an authorization precondition fails.
async function scoped(db, siteId, authorize, request, d1, callback) {
  const uid=request.headers.get('oai-authenticated-user-id');
  const {revision}=db.prepare('SELECT revision FROM app_members WHERE user_id=?').get(uid);
  let entered=false;
  const result=await authorize(request,d1,()=>{entered=true;return callback();},{
    MOBILIZA_MAINTENANCE_WORKSITES:JSON.stringify({[uid]:{revision,worksite_ids:[siteId]}})
  });
  assert.ok(entered, 'Expected the assigned member to reach the scoped handler');
  return result;
}
module.exports={site,scoped};
