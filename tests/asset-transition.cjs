// Standalone regression. Only touches fixtures created by this process.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

async function main() {
  const {inspect, checkHtml, transition} = await import('../scripts/asset-transition.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mobiliza-assets-'));
  const put = (file, text) => {
    fs.mkdirSync(path.dirname(file), {recursive:true});
    fs.writeFileSync(file, text);
  };
  const page = id => '<link rel="stylesheet" href="/_next/static/css/'+id+'.css"><script src="/_next/static/chunks/'+id+'.js"></script>';
  function build(id, name=id) {
    const base = path.join(tmp, name);
    const js = '_next/static/chunks/'+id+'.js', css = '_next/static/css/'+id+'.css';
    const entry = {file:js, css:[css], dynamicImports:['lazy']};
    const lazy = {file:'_next/static/chunks/lazy-'+id+'.js'};
    const rsc = 'export default '+JSON.stringify({bootstrapScriptContent:js,clientReferenceDeps:{app:{js:[js],css:[css]}}});
    put(path.join(base,'server/__vite_rsc_assets_manifest.js'), rsc);
    put(path.join(base,'server/ssr/__vite_rsc_assets_manifest.js'), rsc);
    put(path.join(base,'server/vinext-client-assets.js'), 'export default '+JSON.stringify({lazyChunks:[lazy.file]}));
    put(path.join(base,'server/BUILD_ID'), id);
    put(path.join(base,'client/.vite/manifest.json'), JSON.stringify({entry,lazy}));
    for(const file of [js, css, lazy.file, ...['_buildManifest.js','_ssgManifest.js'].map(f=>'_next/static/'+id+'/'+f)])
      put(path.join(base, 'client', file), id);
    return base;
  }
  try {
    const a = build('old'), b = build('new'), out = path.join(tmp,'result');
    const result = transition(a, b, out);
    assert.equal(result.assets, 10);
    for(const [phase,id] of [['prepare','old'], ['active','new']]){
      const root = path.join(out, phase);
      assert.equal(inspect(root).buildId, id);
      for(const [f] of Object.entries({...result.old.files,...result.next.files}))
        assert.equal(fs.readFileSync(path.join(root,'client',f),'utf8'), f.includes('old')?'old':'new');
    }
    assert.equal(checkHtml(page('new'),result.next).length, 2);
    assert.throws(()=>checkHtml(page('old'),result.next),/outro build/);
    assert.throws(()=>checkHtml('',result.next),/sem assets/);
    assert.throws(()=>transition(a,b,out),/saída nova/);
    assert.throws(()=>transition(a,b,path.join(b,'bad')),/separada/);
    const collision=build('old','collision');
    put(path.join(collision,'client/_next/static/chunks/old.js'),'different');
    assert.throws(()=>transition(a,collision,path.join(tmp,'bad')),/imutável/);
    assert.equal(fs.existsSync(path.join(tmp,'bad','verified.json')),false);
    put(path.join(b,'server/ssr/__vite_rsc_assets_manifest.js'),'{}');
    assert.throws(()=>inspect(b),/divergentes/);
    put(path.join(a,'server/vinext-client-assets.js'),'"/_next/static/chunks/missing.js"');
    assert.throws(()=>inspect(a),/Asset ausente/);
    const c=build('empty');
    put(path.join(c,'client/_next/static/css/empty.css'),'');
    assert.throws(()=>inspect(c),/Asset vazio/);
    put(path.join(c,'server/BUILD_ID'),'../bad');
    assert.throws(()=>inspect(c),/BUILD_ID/);
    console.log('PASS two versions including lazy chunks, immutable paths, manifests and HTML guards');
  } finally {
    fs.rmSync(tmp, {recursive:true, force:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
