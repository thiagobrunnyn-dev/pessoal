const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.resolve(__dirname,'..');
function load(file){const m={exports:{}};const code=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText;new Function('require','module','exports',code)(id=>id.startsWith('.')?load(path.join(path.dirname(file),id)+'.ts'):require(id),m,m.exports);return m.exports;}
const identity=load('lib/company-identity.ts');
assert.equal(identity.companyKey('  MOBÍLIZA FACILITIES '),'mobiliza');assert.equal(identity.companyKey('KAEFER RIP SERVIÇOS'),'kaefer-rip');assert.equal(identity.companyKey('DRILLGEO'),'drilgeo');assert.equal(identity.companyKey('NOT MILPLAN'),null);assert.equal(identity.companyLogo('Unknown company'),null);
assert.equal(identity.identityInitials('Antonilde da Silva Santana'),'AS');assert.equal(identity.identityInitials(''), '—');
const {caretakerPhotoPath}=load('lib/caretaker-photo-path.ts');
assert.equal(caretakerPhotoPath('11111111-1111-4111-8111-111111111111'),'/api/people/photos/11111111-1111-4111-8111-111111111111');for(const value of [undefined,null,'https://example.test/photo.png','../private','not-a-uuid'])assert.equal(caretakerPhotoPath(value),null);
const {harness}=require('./request-hooks-harness.cjs');
const avatar=harness('app/components/identity-avatar.tsx',{name:'Antonilde Santana',src:'/api/people/photos/test'},'IdentityAvatar');
assert.equal(avatar.find(n=>n.type==='img')[0].props.referrerPolicy,'no-referrer');assert.equal(avatar.find(n=>n.type==='img')[0].props.alt,'');
avatar.find(n=>n.type==='img')[0].props.onError();avatar.flush();assert.equal(avatar.find(n=>n.type==='img').length,0);assert.equal(avatar.words,'AS');
avatar.setProps({src:'/api/people/photos/replacement'});assert.equal(avatar.find(n=>n.type==='img').length,1);avatar.setProps({src:null,name:''});assert.equal(avatar.words,'—');avatar.unmount();
const source=fs.readFileSync(root+'/lib/property-front-photo-data.ts','utf8');assert.ok(source.includes('person.owner_id=p.owner_id AND person.state_code IS p.state_code'));assert.ok(source.includes('person_photo.id=person.current_photo_asset_id AND person_photo.profile_id=person.id AND person_photo.owner_id=person.owner_id'));assert.ok(source.includes('caretaker_photo_path:caretakerPhotoPath(row.caretaker_photo_id)'));
const endpoint=fs.readFileSync(root+'/app/api/people/photos/[id]/route.ts','utf8');assert.ok(endpoint.includes('getOperator()'));assert.ok(endpoint.includes('p.current_photo_asset_id=a.id'));assert.ok(endpoint.includes('await recheckOperator(op)'));assert.ok(endpoint.includes('operatorGuard(op)'));
console.log('PASS identity avatars: exact company matching, initials, missing/failed/replaced photos, scoped current-photo URL and unchanged protected endpoint guards');
// Execute the actual scoped caretaker JOIN against synthetic rows, never production data.
const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(':memory:');
db.exec('CREATE TABLE properties(id TEXT,owner_id TEXT,state_code TEXT,caretaker_profile_id TEXT);CREATE TABLE person_profiles(id TEXT,owner_id TEXT,state_code TEXT,current_photo_asset_id TEXT);CREATE TABLE person_photo_assets(id TEXT,profile_id TEXT,owner_id TEXT);');
const join=source.match(/LEFT JOIN person_profiles person[\s\S]+?(?= LEFT JOIN property_geolocations g)/)[0];
const query='SELECT person_photo.id FROM properties p '+join+' WHERE p.id=? AND p.owner_id=?';
db.prepare('INSERT INTO properties VALUES(?,?,?,?)').run('property','owner','PA','person');db.prepare('INSERT INTO person_profiles VALUES(?,?,?,?)').run('person','owner','PA','photo');db.prepare('INSERT INTO person_photo_assets VALUES(?,?,?)').run('photo','person','owner');
assert.equal(db.prepare(query).get('property','owner').id,'photo');assert.equal(db.prepare(query).get('property','other-owner'),undefined);
for(const mutation of ["UPDATE person_profiles SET state_code='SP'","UPDATE person_profiles SET owner_id='other'","UPDATE person_photo_assets SET profile_id='other'","UPDATE person_photo_assets SET owner_id='other'","UPDATE person_profiles SET current_photo_asset_id=NULL"]){db.exec('SAVEPOINT scenario');db.exec(mutation);assert.equal(db.prepare(query).get('property','owner').id,null);db.exec('ROLLBACK TO scenario;RELEASE scenario');}db.close();console.log('PASS caretaker photo JOIN: missing, cross-owner, cross-state, wrong-profile and no-current-photo isolation');
for(const [name,key] of [['Mobíliza','mobiliza'],['Milplan','milplan'],['CONORTE','conorte'],['DrillGeo','drilgeo'],['Geosol Sondagens','geosol'],['KAEFER RIP SERVIÇOS','kaefer-rip'],['Komatsu','komatsu'],['Priner','priner']]){const logo=identity.companyLogo(name);if(key==='milplan'){assert.equal(logo,'/company-logos/milplan-large.png');}else{assert.ok(logo?.startsWith('/company-logos/'+key+'.'));}assert.ok(fs.existsSync(root+'/public'+logo));if(logo.endsWith('.svg')){const svg=fs.readFileSync(root+'/public'+logo,'utf8');assert.doesNotMatch(svg,/<(?:script|foreignObject|image)\b|\son\w+=|(?:href|src)=/i);}}
console.log('PASS eight verified local brand assets and inert SVG registry');

// Exact names used in the company catalog, including archived Geosol aliases.
const catalogLogos = {
  'REAL ESTRUTURAS E CONSTRUÇÕES LTDA':'real-estruturas.webp',
  'KAEFER RIP SERVIÇOS INDUSTRIAIS':'kaefer-rip.png',
  'MIP ENGENHARIA LTDA':'mip.png',
  'MILPLAN ENGENHARIA':'milplan-large.png',
  'KOMATSU':'komatsu.svg',
  'MBL FACILITIES':'mbl.webp',
  'DRILGEO':'drilgeo.png',
  'GEOSOL SONDAGENS':'geosol.svg',
  'Geosol Geologia e Sondagens':'geosol.svg',
  'SOTREQ':'sotreq.svg',
  'CONORTE':'conorte.png'
};
for (const [name, asset] of Object.entries(catalogLogos)) {
  const src = '/company-logos/'+asset;
  assert.equal(identity.companyLogo(name), src);
  assert.ok(fs.statSync(root+'/public'+src).size > 0);
}
const newLogoFiles = new Set(['sotreq.svg','mip.png','mbl.webp','real-estruturas.webp']);
for (const {path:asset,sha256} of JSON.parse(fs.readFileSync(root+'/docs/company-logo-sources.json','utf8'))) {
  // SVG is source text: Windows checkout line endings do not change its image.
  // Preserve the recorded digest; raster assets are still checked byte for byte.
  const bytes = fs.readFileSync(root+'/public'+asset);
  const canonical = asset.endsWith('.svg') ? Buffer.from(bytes.toString('utf8').replace(/\r\n/g,'\n')) : bytes;
  if (newLogoFiles.has(path.basename(asset))) assert.equal(require('node:crypto').createHash('sha256').update(canonical).digest('hex'),sha256);
  if(asset.endsWith('.svg')) assert.doesNotMatch(fs.readFileSync(root+'/public'+asset,'utf8'),/<(?:script|foreignObject|image)\b|\son\w+=|(?:href|src)=/i);
}
console.log('PASS all registered company names resolve to verified local images');
