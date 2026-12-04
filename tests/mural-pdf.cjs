// Synthetic PDFs only. Exercise the actual validator without rewriting accepted files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const {createHash} = require('node:crypto');
const {PDFDocument,PDFName,PDFRef,PDFString,PDFNumber} = require('pdf-lib');
const cache = {};
function load(file) {
 if(cache[file])return cache[file].exports;
 const mod={exports:{}};
 cache[file]=mod;
 const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
 }).outputText;
 new Function('require','module','exports',code)(id=>id==='./http-security'?load('lib/http-security.ts'):require(id),mod,mod.exports);
 return mod.exports;
}
const {readMuralPdf,MURAL_FILE_LIMIT}=load('lib/mural-pdf.ts');
const {RequestError}=load('lib/http-security.ts');
const N=PDFName.of;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function make(edit=()=>{}) {
 const doc=await PDFDocument.create();
 for(let n=0;n<4;n++)doc.addPage();
 await edit(doc);
 return doc.save({useObjectStreams:false});
}
const fit=(doc,page=doc.getPages()[0].ref,mode=N('Fit'))=>doc.context.obj([page,mode]);
const open=(doc,value)=>doc.catalog.set(N('OpenAction'),value);
const file=bytes=>new File([bytes],'synthetic.pdf',{type:'application/pdf'});
async function accepted(bytes) {
 const result=await readMuralPdf(file(bytes));
 assert.deepEqual(result.bytes,bytes);
 assert.equal(result.sha256,hash(bytes));
 assert.equal(result.pages,4);
 assert.equal(result.size,bytes.length);
 assert.equal(result.filename,'synthetic.pdf');
}
async function rejected(bytes,automatic=false) {
 await assert.rejects(readMuralPdf(file(bytes)),error=>error instanceof RequestError&&error.status===400&&
  (!automatic||error.message==='Este PDF contém uma ação automática. Exporte uma versão de impressão.'));
}
const tests=[];
function test(name,run){tests.push({name,run});}
test('ordinary four-page PDF preserves original bytes and hash',async()=>accepted(await make()));
test('direct catalog Fit to a real page preserves bytes and hash',async()=>accepted(await make(doc=>open(doc,fit(doc)))));
test('indirect catalog Fit to a real page preserves bytes and hash',async()=>accepted(await make(doc=>open(doc,doc.context.register(fit(doc,doc.getPages()[3].ref))))));
test('JavaScript automatic action is rejected',async()=>rejected(await make(doc=>open(doc,doc.context.obj({S:'JavaScript',JS:PDFString.of('void(0)')}))),true));
test('GoTo action dictionary remains rejected',async()=>rejected(await make(doc=>open(doc,doc.context.obj({S:'GoTo',D:fit(doc)}))),true));
test('malformed arrays and non-array destinations are rejected',async()=>{
 for(const value of [[],[N('Fit')],[PDFNumber.of(0),N('Fit')],PDFString.of('destination')])
  await rejected(await make(doc=>open(doc,doc.context.obj(value))),true);
});
test('dangling page reference is rejected',async()=>rejected(await make(doc=>open(doc,fit(doc,PDFRef.of(99999)))),true));
test('removed page is rejected even if its object survives',async()=>rejected(await make(doc=>{
 const page=doc.getPages()[0].ref;
 doc.removePage(0);
 doc.addPage();
 open(doc,fit(doc,page));
}),true));
test('foreign document page is rejected',async()=>{
 const other=await PDFDocument.create();
 // Allocate an object number outside the four-page fixture, avoiding numeric ref collisions.
 for(let n=0;n<20;n++)other.addPage();
 await rejected(await make(doc=>open(doc,fit(doc,other.getPages()[19].ref))),true);
});
test('extra arguments and actions inside the array are rejected',async()=>{
 await rejected(await make(doc=>open(doc,doc.context.obj([doc.getPages()[0].ref,N('Fit'),0]))),true);
 await rejected(await make(doc=>open(doc,fit(doc,doc.getPages()[0].ref,doc.context.obj({S:'JavaScript',JS:PDFString.of('void(0)')})))),true);
});
test('FitH and XYZ are rejected',async()=>{
 for(const mode of ['FitH','XYZ'])await rejected(await make(doc=>open(doc,fit(doc,doc.getPages()[0].ref,N(mode)))),true);
});
test('OpenAction outside the catalog is rejected for direct and indirect arrays',async()=>{
 for(const indirect of [false,true])await rejected(await make(doc=>{
  const value=fit(doc);
  doc.getPages()[0].node.set(N('OpenAction'),indirect?doc.context.register(value):value);
 }),true);
});
test('unreferenced JavaScript is still inspected',async()=>rejected(await make(doc=>{
 doc.context.register(doc.context.obj({S:'JavaScript',JS:PDFString.of('void(0)')}));
})));
test('AcroForm and AA remain rejected',async()=>{
 for(const key of ['AcroForm','AA'])await rejected(await make(doc=>doc.catalog.set(N(key),doc.context.obj({}))));
});
test('MIME and extension validation remain intact',async()=>{
 const bytes=await make();
 for(const [name,type] of [['fixture.pdf','image/png'],['fixture.txt','application/pdf']])
  await assert.rejects(readMuralPdf(new File([bytes],name,{type})),error=>error instanceof RequestError&&error.status===415);
 await accepted(await make());
 const result=await readMuralPdf(new File([bytes],'fixture.PDF'));
 assert.equal(result.sha256,hash(bytes));
});
test('empty oversized and missing files remain rejected',async()=>{
 for(const value of [null,'text',new File([],'empty.pdf'),new File([new Uint8Array(MURAL_FILE_LIMIT+1)],'large.pdf')])
  await assert.rejects(readMuralPdf(value),error=>error instanceof RequestError&&error.status===413);
});
test('invalid PDF signature and malformed body remain rejected',async()=>{
 for(const bytes of [new TextEncoder().encode('invalid'),new TextEncoder().encode('%PDF-invalid')])
  await rejected(bytes);
});
test('page limits and indirect mode names remain rejected',async()=>{
 const doc=await PDFDocument.create();
 for(let n=0;n<81;n++)doc.addPage();
 await rejected(await doc.save());
 await rejected(await make(doc=>open(doc,fit(doc,doc.getPages()[0].ref,doc.context.register(N('Fit'))))),true);
});
// Preserve the public PR12 regression matrix alongside the production-only cases.
test('public regression: direct Fit also accepts the last page',async()=>accepted(await make(doc=>open(doc,fit(doc,doc.getPages()[3].ref)))));
test('public regression: indirect JavaScript automatic actions remain rejected',async()=>rejected(await make(doc=>open(doc,doc.context.register(doc.context.obj({S:'JavaScript',JS:PDFString.of('void(0)')})))),true));
test('public regression: incomplete arrays and real non-page objects remain rejected',async()=>{
 await rejected(await make(doc=>open(doc,doc.context.obj([doc.getPages()[0].ref]))),true);
 await rejected(await make(doc=>open(doc,fit(doc,doc.context.register(doc.context.obj({Type:'Example'}))))),true);
});
test('public regression: a direct page dictionary cannot replace its reference',async()=>rejected(await make(doc=>open(doc,fit(doc,doc.getPages()[0].node))),true));
test('public regression: trailing arguments cannot hide an action',async()=>{
 for(const action of [N('Fit'),null])await rejected(await make(doc=>open(doc,doc.context.obj([doc.getPages()[0].ref,N('Fit'),action||doc.context.obj({S:'GoTo'})]))),true);
});
test('public regression: permitted Fit cannot bypass unrelated JavaScript checks',async()=>rejected(await make(doc=>{
 open(doc,fit(doc));
 doc.context.register(doc.context.obj({JS:PDFString.of('void(0)')}));
})));
test('public regression: permitted Fit cannot bypass AcroForm or additional actions',async()=>{
 for(const key of ['AcroForm','AA'])await rejected(await make(doc=>{
  open(doc,fit(doc));
  doc.catalog.set(N(key),doc.context.obj({}));
 }));
});
test('public regression: compressed object streams preserve safe PDF bytes',async()=>{
 for(const destination of [false,true]){
  const doc=await PDFDocument.create();
  for(let n=0;n<4;n++)doc.addPage();
  if(destination)open(doc,fit(doc));
  await accepted(await doc.save());
 }
});

(async()=>{
 for(const {name,run} of tests){await run();console.log('PASS',name);}
 console.log(JSON.stringify({passed:tests.length,total:tests.length}));
})().catch(error=>{console.error(error);process.exitCode=1;});
