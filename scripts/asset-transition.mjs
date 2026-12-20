// Offline. Never change a source build or contact a publishing service.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const clean = raw => {
  const name = raw.replace(/^\//,'');
  if (!/^_next\/static\/[\w.-]+(?:\/[\w.-]+)+$/.test(name) ||
      name.split('/').some(part=>part==='..'||part==='.')) throw Error('Caminho de asset inválido');
  return name;
};
const refs = text => [...new Set(text.match(/_next\/static\/[\w.\/-]+\.(?:m?js|css|woff2?|ttf|png|webp|svg|jpg)\b/g)||[])];
const read=(root,name)=>fs.readFileSync(path.join(root,name),'utf8');
export function inspect(root){
  const rsc=read(root,'server/__vite_rsc_assets_manifest.js');
  if (rsc!==read(root,'server/ssr/__vite_rsc_assets_manifest.js'))throw Error('Manifestos SSR e RSC divergentes');
  const manifest=JSON.parse(rsc.replace(/^\s*export default\s+/, '').trim().replace(/;$/,''));
  if(!manifest.clientReferenceDeps||!manifest.bootstrapScriptContent)throw Error('Manifesto incompleto');
  const vite=JSON.parse(read(root,'client/.vite/manifest.json'));
  const buildId=read(root,'server/BUILD_ID').trim();
  if(!/^[\w-]+$/.test(buildId))throw Error('BUILD_ID inválido');
  const names=new Set([...refs(rsc),...refs(read(root,'server/vinext-client-assets.js'))].map(clean));
  for(const name of ['_buildManifest.js','_ssgManifest.js']){
    const file=clean('_next/static/'+buildId+'/'+name);
    names.add(file);
    for(const url of refs(read(root,'client/'+file)))names.add(clean(url));
  }
  for(const entry of Object.values(vite)){
    for(const name of [entry.file,...entry.css||[],...entry.assets||[]])names.add(clean(name));
    for(const ref of [...entry.imports||[],...entry.dynamicImports||[]]){
      if(!Object.hasOwn(vite,ref))throw Error('Import ausente no manifesto Vite');
    }
  }
  const files={};
  for(const name of names){
    const file=path.join(root,'client',name);
    if(!fs.existsSync(file)||!fs.lstatSync(file).isFile())throw Error('Asset ausente: '+name);
    const bytes=fs.readFileSync(file);
    // A module stripped by Rollup can be an intentionally empty JS file.
    if(!bytes.length&&!name.endsWith('.js'))throw Error('Asset vazio: '+name);
    files[name]=digest(bytes);
  }
  return {version:digest(rsc).slice(0,16),buildId,files};
}
export function checkHtml(text,release){
  const urls=refs(text);
  if(!urls.length)throw Error('HTML sem assets');
  for(const url of urls)if(!Object.hasOwn(release.files,clean(url)))throw Error('HTML de outro build: '+url);
  return urls;
}
export function transition(oldRoot,newRoot,out){
  const old=inspect(oldRoot),next=inspect(newRoot);
  const all={...old.files,...next.files};
  for(const [name,hash] of Object.entries(old.files)){
    if(hash!==all[name])throw Error('Conteúdo mudou no mesmo caminho imutável: '+name);
  }
  for(const base of [oldRoot,newRoot]){
    const rel=path.relative(path.resolve(base),path.resolve(out));
    if(!rel||!rel.startsWith('..'+path.sep))throw Error('A saída deve ficar separada dos builds');
  }
  if(fs.existsSync(out))throw Error('Escolha uma saída nova para preservar a anterior');
  fs.mkdirSync(out,{recursive:true});
  // Both releases must serve the union. Only the worker/HTML and its own
  // manifests differ. Do not carry forward generations outside the two manifests.
  for(const [phase,root] of [['prepare',oldRoot],['active',newRoot]]){
    const dir=path.join(out,phase);
    fs.cpSync(root,dir,{recursive:true,filter:file=>{
      const rel=path.relative(root,file).split(path.sep).join('/');
      if(fs.lstatSync(file).isSymbolicLink())throw Error('Link no build');
      if(!rel.startsWith('client/_next/static/')||fs.statSync(file).isDirectory())return true;
      return Object.hasOwn(all,rel.slice(7));
    }});
    for(const [name,hash] of Object.entries(all)){
      const dest=path.join(dir,'client',name);
      if(!fs.existsSync(dest)){
        fs.mkdirSync(path.dirname(dest),{recursive:true});
        fs.copyFileSync(path.join(old.files[name]?oldRoot:newRoot,'client',name),dest,fs.constants.COPYFILE_EXCL);
      }
      if(digest(fs.readFileSync(dest))!==hash)throw Error('Asset inconsistente: '+name);
    }
    const copy=inspect(dir),expected=phase==='prepare'?old:next;
    if(copy.version!==expected.version||copy.buildId!==expected.buildId)throw Error('Manifesto inesperado');
  }
  const result={old,next,assets:Object.keys(all).length};
  // Write readiness evidence only after both phases have been fully checked.
  fs.writeFileSync(path.join(out,'verified.json'),JSON.stringify(result,null,2));
  return result;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.argv[2]==='--verify'&&process.argv.length===4){
    const {version,buildId,files}=inspect(process.argv[3]);
    console.log(JSON.stringify({version,buildId,assets:Object.keys(files).length}));
  }else{
    if(process.argv.length!==5)throw Error('Uso: node scripts/asset-transition.mjs dist-anterior dist-atual saída-nova');
    const {old,next,assets}=transition(...process.argv.slice(2));
    console.log(JSON.stringify({old:old.version,next:next.version,assets}));
  }
}
