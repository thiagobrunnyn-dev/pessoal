const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const {PDFDocument, PDFName, PDFDict, PDFString} = require('pdf-lib');
const compile = (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}
}).outputText,file);
require.extensions['.ts'] = compile;
const {channelPosterUrl, makeChannelPoster} = require('../app/components/guest-channel-pdf.ts');
const origin='https://mobiliza.example.invalid', id='99999999-9999-4999-8999-999999999999';
const first={can_manage:true,enabled:true,scope_changed:false,revision:2,path:'/canal/'+'a'.repeat(64),
  property:{id,name:'Alojamento Demonstração',address:'Rua Exemplo, 123',control_number:108}};
const logo=fs.readFileSync('public/mobiliza-logo-canal-oficial.jpeg');
(async()=>{
  const url=origin+first.path;
  assert.equal(channelPosterUrl(first,id,origin),url);
  for(const item of [{...first,can_manage:false},{...first,enabled:false},{...first,scope_changed:true},
    {...first,path:'//example.com/canal/'+'a'.repeat(64)},{...first,path:first.path+'?x=y'},
    {...first,property:{...first.property,id:'other'}}]){
    assert.equal(channelPosterUrl(item,id,origin),'');
    await assert.rejects(makeChannelPoster(item,id,origin,logo),/não está disponível/);
  }
  assert.equal(channelPosterUrl(first,id,'http://example.com'),'');
  const a=await makeChannelPoster(first,id,origin,logo);
  assert.equal(a.filename,'Mobiliza-Canal-Imovel-108.pdf');
  const second={...first,path:'/canal/'+'b'.repeat(64),property:{...first.property,id:'other',control_number:9,name:'Unidade número dois'}};
  const b=await makeChannelPoster(second,'other',origin,logo);
  assert.equal(b.filename,'Mobiliza-Canal-Imovel-09.pdf');
  for(const [pdfdata,expected] of [[a,url],[b,origin+second.path]]){
    const pdf=await PDFDocument.load(pdfdata.bytes);
    assert.equal(pdf.getPageCount(),1);
    const page=pdf.getPage(0);
    assert.deepEqual(page.getSize(),{width:595.28,height:841.89});
    const anns=page.node.Annots();
    assert.equal(anns.size(),1);
    const link=anns.lookup(0,PDFDict).lookup(PDFName.of('A'),PDFDict).lookup(PDFName.of('URI'),PDFString);
    assert.equal(link.decodeText(),expected);
  }
  if(process.env.MOBILIZA_POSTER_TEST_OUTPUT)fs.writeFileSync(process.env.MOBILIZA_POSTER_TEST_OUTPUT,a.bytes);
  console.log('Placa do canal: A4, QR por imóvel, link clicável e emissão restrita.');
})().catch(e=>{console.error(e);process.exitCode=1;});
