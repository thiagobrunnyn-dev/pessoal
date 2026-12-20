// Temporary, read-only migration backup. Authentication is enforced by the route.
const encoder = new TextEncoder();
export const EXPORT_EXPIRES_AT = Date.parse('2026-10-22T23:59:59Z');
export const EXPORT_HEADERS = {'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive'};
type Row = Record<string, unknown>;
type Asset = {key:string; path:string; content_type:string; expected_size:number|null; expected_sha256:string|null; references:{table:string; id:unknown; column:string}[]};
const SKIP = new Set(['app_members','integration_keys','visit_sessions','cleaning_sessions','guest_channel_sessions','request_form_sessions','visit_rate_limits','regional_epoch','regional_snapshots','regional_assignments']);
const PRIVATE_ACCESS_FIELDS = new Set(['code_hash','code_salt','token_hash','share_token']);
export async function migrationSnapshot(database:D1Database, ownerId:string) {
  const schema = (await database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE '__drizzle%' AND name!='d1_migrations' ORDER BY name").all<{name:string}>()).results;
  const tables:Record<string,Row[]> = {}, skipped:string[] = [], redacted:Record<string,string[]> = {};
  for (const {name} of schema) {
    if (!/^[a-z][a-z0-9_]*$/.test(name) || SKIP.has(name)) {skipped.push(name);continue;}
    const columns=(await database.prepare(`PRAGMA table_info("${name}")`).all<{name:string}>()).results;
    let statement:D1PreparedStatement;
    if(columns.some(c=>c.name==='owner_id')) statement=database.prepare(`SELECT * FROM "${name}" WHERE owner_id=? LIMIT 20001`).bind(ownerId);
    else if(name==='occupancy_property_scopes') statement=database.prepare('SELECT s.* FROM occupancy_property_scopes s JOIN properties p ON p.id=s.property_id WHERE p.owner_id=? LIMIT 20001').bind(ownerId);
    else if(name==='property_import_rows') statement=database.prepare('SELECT r.* FROM property_import_rows r JOIN property_import_batches b ON b.id=r.batch_id WHERE b.owner_id=? LIMIT 20001').bind(ownerId);
    else if(name==='cleaning_page_opens') statement=database.prepare('SELECT o.* FROM cleaning_page_opens o JOIN cleaning_locations l ON l.id=o.location_id WHERE l.owner_id=? LIMIT 20001').bind(ownerId);
    else if(name==='property_number_counter') statement=database.prepare('SELECT * FROM property_number_counter');
    else {skipped.push(name);continue;}
    const rows=(await statement.all<Row>()).results;
    if(rows.length>20000) throw new Error('Exportação excedeu o limite por tabela.');
    const removed=columns.map(c=>c.name).filter(c=>PRIVATE_ACCESS_FIELDS.has(c));
    if(removed.length) redacted[name]=removed;
    for(const row of rows) for(const column of removed) row[column]=null;
    tables[name]=rows;
  }
  const assets=new Map<string,Asset>();
  for(const [table,rows] of Object.entries(tables)) for(const row of rows) for(const column of ['object_key','identification_photo_key','signature_object_key']) {
    const key=row[column];if(typeof key!=='string'||!key)continue;
    if(key.length>1024||key.includes('\u0000'))throw new Error('Referência de arquivo inválida.');
    const prefix=column==='identification_photo_key'?'identification_photo_':column==='signature_object_key'?'signature_':'';
    const size=row[prefix+'size'],sha=row[prefix+'sha256'];
    const found=assets.get(key)||{key,path:`files/${String(assets.size+1).padStart(6,'0')}`,content_type:String(row[prefix+'content_type']||row.identification_photo_type||'application/octet-stream'),expected_size:typeof size==='number'?size:null,expected_sha256:typeof sha==='string'?sha:null,references:[]};
    found.references.push({table,id:row.id??row.equipment_id??null,column});assets.set(key,found);
  }
  const snapshot={format:'mobiliza-migration-v1',exported_at:new Date().toISOString(),owner_id:ownerId,tables,skipped,redacted,assets:[...assets.values()]};
  if(encoder.encode(JSON.stringify(snapshot)).length>20*1024*1024)throw new Error('Exportação excedeu o limite de metadados.');
  return snapshot;
}
export function tarHeader(name:string,size:number) {
  if(!/^(manifest\.json|result\.json|files\/[0-9]{6})$/.test(name)||!Number.isSafeInteger(size)||size<0||size>1024*1024*1024)throw new Error('Entrada TAR inválida.');
  const header=new Uint8Array(512);
  const write=(value:string,offset:number)=>header.set(encoder.encode(value),offset);
  write(name,0);write('0000600\0',100);write('0000000\0',108);write('0000000\0',116);
  write(size.toString(8).padStart(11,'0')+'\0',124);write('00000000000\0',136);
  header.fill(32,148,156);header[156]=48;write('ustar\0',257);write('00',263);
  write(header.reduce((sum,n)=>sum+n,0).toString(8).padStart(6,'0')+'\0 ',148);
  return header;
}
async function* entry(name:string,bytes:Uint8Array) {yield tarHeader(name,bytes.length);yield bytes;const padding=(512-bytes.length%512)%512;if(padding)yield new Uint8Array(padding);}
export function migrationArchive(snapshot:Awaited<ReturnType<typeof migrationSnapshot>>,storage:R2Bucket) {
  async function* archive() {
    yield* entry('manifest.json',encoder.encode(JSON.stringify(snapshot)));
    const result:{complete:boolean;downloaded:{path:string;size:number;etag:string}[];missing:string[]}={complete:false,downloaded:[],missing:[]};
    for(const asset of snapshot.assets) {
      const object=await storage.get(asset.key);
      if(!object){result.missing.push(asset.path);continue;}
      yield tarHeader(asset.path,object.size);
      const reader=object.body.getReader();let size=0;
      try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;yield value;}}finally{reader.releaseLock();}
      if(size!==object.size)throw new Error('Arquivo incompleto.');
      const padding=(512-size%512)%512;if(padding)yield new Uint8Array(padding);
      result.downloaded.push({path:asset.path,size,etag:object.etag});
    }
    result.complete=true;yield* entry('result.json',encoder.encode(JSON.stringify(result)));yield new Uint8Array(1024);
  }
  const iterator=archive();
  return new ReadableStream<Uint8Array>({async pull(controller){try{const item=await iterator.next();if(item.done)controller.close();else controller.enqueue(item.value);}catch(error){controller.error(error);}},async cancel(){await iterator.return(undefined);}});
}
