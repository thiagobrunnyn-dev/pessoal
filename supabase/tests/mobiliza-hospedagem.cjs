// Run against an in-memory PostgreSQL database:
// PGLITE_MODULE=<installed pglite module> node supabase/tests/mobiliza-hospedagem.cjs
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {readdirSync, readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {test} = require('node:test');

const {PGlite} = require(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const migrations = resolve(__dirname, '../migrations');
const migrationFiles = readdirSync(migrations).filter(file => /^\d{14}_mobiliza_hospedagem\.sql$/.test(file));
assert.equal(migrationFiles.length, 1);
const migration = resolve(migrations, migrationFiles[0]);
const schema = 'mobiliza_hospedagem';
const apiRoles = ['anon', 'authenticated', 'service_role'];

test('hospedagem: schema vazio e privado, vínculos por imóvel e gestão de estadias', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS');
  await db.exec(readFileSync(migration, 'utf8'));

  const {rows: tables} = await db.query(`
    SELECT c.relname, c.relrowsecurity
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = $1 AND c.relkind = 'r'
  `, [schema]);
  assert.deepEqual(tables.map(table => table.relname).sort(), [
    'beds', 'employee_registration_links', 'guests', 'lodging_environment_photos',
    'properties', 'rooms', 'stays',
  ]);
  for (const table of tables) {
    assert.equal(table.relrowsecurity, true, table.relname);
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM ${schema}.${table.relname}`)).rows[0].n, 0);
    for (const role of apiRoles) {
      const {rows: [grants]} = await db.query(`
        SELECT has_schema_privilege($1, $2, 'USAGE') AS schema_access,
               has_table_privilege($1, $3, 'SELECT,INSERT,UPDATE,DELETE') AS table_access
      `, [role, schema, schema + '.' + table.relname]);
      assert.deepEqual(grants, {schema_access: false, table_access: false}, role + ': ' + table.relname);
    }
  }
  await db.exec('SET ROLE authenticated');
  await assert.rejects(db.query(`SELECT * FROM ${schema}.guests`), {code: '42501'});
  await db.exec('RESET ROLE');

  const owner = 'locally-isolated-tenant';
  const tenant2 = 'other-isolated-tenant';
  const [home, otherHome, room, person, otherGuest] = Array.from({length: 5}, randomUUID);
  const guestArgs = [owner, person, 'Pessoa do teste isolado'];
  const guestInsert = `INSERT INTO ${schema}.guests (owner_id,id,display_name) VALUES ($1,$2,$3)`;
  const propertyInsert = `INSERT INTO ${schema}.properties (owner_id,id,name) VALUES ($1,$2,$3)`;
  await db.query(guestInsert, guestArgs);
  await db.query(guestInsert, [tenant2, otherGuest, 'Pessoa em outro locatário']);
  await db.query(propertyInsert, [owner, home, 'Alojamento de teste']);
  await db.query(propertyInsert, [owner, otherHome, 'Outra unidade de teste']);
  const roomInsert = `INSERT INTO ${schema}.rooms (owner_id,id,property_id,name,capacity) VALUES ($1,$2,$3,$4,$5)`;
  await assert.rejects(db.query(roomInsert, [tenant2, room, home, 'Quarto sem vínculo', 2]), {code: '23503'});
  await db.query(roomInsert, [owner, room, home, 'Quarto de teste', 2]);
  const bedInsert = `INSERT INTO ${schema}.beds (owner_id,property_id,room_id,slot_number) VALUES ($1,$2,$3,$4)`;
  await assert.rejects(db.query(bedInsert, [owner, otherHome, room, 1]), {code: '23503'});
  await db.query(bedInsert, [owner, home, room, 1]);
  await db.query(bedInsert, [owner, home, room, 2]);
  const stayInsert = `INSERT INTO ${schema}.stays
    (owner_id,id,property_id,room_id,slot_number,guest_id,entry_on,recorded_at)
    VALUES ($1,$2,$3,$4,$5,$6,DATE '2020-01-01',TIMESTAMPTZ '2020-01-01 UTC')`;
  await assert.rejects(db.query(stayInsert, [owner, randomUUID(), home, room, 1, otherGuest]), {code: '23503'});
  const stay = randomUUID();
  await db.query(stayInsert, [owner, stay, home, room, 1, person]);
  await assert.rejects(db.query(stayInsert, [owner, randomUUID(), home, room, 2, person]), {code: '23505'});
  const secondGuest = randomUUID();
  await db.query(guestInsert, [owner, secondGuest, 'Outra pessoa do teste isolado']);
  await assert.rejects(db.query(stayInsert, [owner, randomUUID(), home, room, 1, secondGuest]), {code: '23505'});
  await db.query(`UPDATE ${schema}.stays SET exit_on = DATE '2020-01-01' WHERE owner_id=$1 AND id=$2`, [owner, stay]);
  await db.query(stayInsert, [owner, randomUUID(), home, room, 2, person]);
  const {rows: active} = await db.query(`SELECT slot_number FROM ${schema}.stays WHERE exit_on IS NULL`);
  assert.deepEqual(active, [{slot_number: 2}]);

  const photoId = randomUUID();
  const requestId = randomUUID();
  const insertPhoto = `INSERT INTO ${schema}.lodging_environment_photos
    (owner_id,id,property_id,scope_version,environment,environment_key,object_key,
    content_type,size,sha256,created_at,uploaded_by,request_id)
    VALUES ($1,$2,$3,0,'Quarto','quarto',$4,'image/png',64,$5,now(),$6,$7)`;
  const photoArgs = [owner, photoId, home, 'qa/private/' + photoId, 'a'.repeat(64), owner, requestId];
  const publicKeyArgs = [owner, randomUUID(), home, 'https://example.invalid/public.png', 'a'.repeat(64), owner, requestId];
  await assert.rejects(db.query(insertPhoto, publicKeyArgs), {code: '23514'});
  await db.query(insertPhoto, photoArgs);
  await assert.rejects(db.query(insertPhoto, [owner, randomUUID(), home, 'qa/duplicate', 'b'.repeat(64), owner, requestId]), {code: '23505'});

  const registration = `INSERT INTO ${schema}.employee_registration_links
    (owner_id,id,guest_id,employee_profile_id,employer_id,registration,source_system,source_record_id,verified_by,verified_at)
    VALUES ($1,$2,$3,$4,$5,'QA-123',$6,'qa-record','qa-verifier',now())`;
  const registrationArgs = [owner, randomUUID(), person, randomUUID(), randomUUID(), ''];
  await assert.rejects(db.query(registration, registrationArgs), {code: '23514'});
  registrationArgs[5] = 'qa-source';
  await db.query(registration, registrationArgs);
  const competingLink = [owner, randomUUID(), person, randomUUID(), randomUUID(), 'qa-source'];
  await assert.rejects(db.query(registration, competingLink), {code: '23505'});
  await db.query(`UPDATE ${schema}.employee_registration_links
    SET revoked_at=now(), revoked_by='qa-verifier' WHERE owner_id=$1 AND id=$2`, [owner, registrationArgs[1]]);
  await db.query(registration, competingLink);
  const {rows: [count]} = await db.query(`SELECT count(*)::int AS n FROM ${schema}.employee_registration_links`);
  assert.equal(count.n, 2);
});
