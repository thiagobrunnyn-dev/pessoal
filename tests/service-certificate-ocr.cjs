// Synthetic certificate fixtures only. No production records or files.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');

const site='Rua do Ipê, Quadra 12, Lote 5, Cidade Modelo/PA';
const scan=[
 'CERTIFICADO DE GARANTIA',
 'FICTOVIA o ab',
 'Controle de Vetores e Pragas',
 'CERTIFICADO',
 'CLIENTE EXEMPLO',
 'Endereço: '+site,
 'Ordem de Serviço Nº 000741 Data do Serviço: 10/11/2018',
 'DESINSETIZAÇÃO - VENCIMENTO: 10/02/2019',
 'Descrição dos serviços:',
 'DEDETIZAÇÃO EM TODO O IMÓVEL',
 'Locais Tratados',
 'Toda a área do imóvel.',
 'RESPONSÁVEL TÉCNICO RESPONSÁVEL LEGAL',
 'contatosuafictovia.com.invalid',
].join('\n');

function setup({photos,pages=[{page:3,text:''}],ocrError}){
 const modules=new Map();
 let readCount=0;
 const fakes={
  './inspection-pdf-extract':{
   async readLocalPdf(_file,options){
    const selected=options.pagesToRender(pages);
    return {pages,images:[...new Set(selected)].map(page=>({page,image:new Blob()}))};
   },
  },
  './service-photo-ocr':{
   async readServicePhotos(_images,signal,onPage){
    readCount++;
    onPage(1);
    if(ocrError){ocrError(signal);throw Error('OCR indisponível');}
    return photos;
   },
  },
 };
 function load(name){
  if(fakes[name])return fakes[name];
  if(modules.has(name))return modules.get(name).exports;
  const module={exports:{}};
  modules.set(name,module);
  const filename=path.resolve(__dirname,'../lib',name+'.ts');
  const source=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{
   module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
  }}).outputText;
  new Function('require','module','exports',source)(load,module,module.exports);
  return module.exports;
 }
 const {readServiceReport}=load('./service-report-reader');
 const signal=new AbortController();
 return {load,signal,readCount:()=>readCount,camera:()=>readServiceReport(photos.map((_,i)=>new File(['jpg'],i+'.jpg',{type:'image/jpeg'})),signal.signal,()=>{},true),run:()=>readServiceReport(
  [new File(['%PDF-'],'digitalizado.pdf',{type:'application/pdf'})],signal.signal,()=>{},true)};
}

(async()=>{
 const attempt=setup({photos:[{text:scan,confidence:76}]});
 const result=await attempt.run();
 assert.equal(attempt.readCount(),1);
 const camera=await attempt.camera();
 assert.equal(camera.certificate.address,site);
 assert.equal(camera.certificate.page,1);
 for(const field of ['certificate_number','area','responsible','performed_on','due_on'])assert.equal(camera.fields[field].value,result.fields[field].value);
 assert.equal((await setup({photos:[{text:scan,confidence:44}]}).camera()).certificate,undefined);
 assert.equal((await setup({photos:[{text:scan,confidence:76},{text:scan.replace('000741','000743'),confidence:76}]}).camera()).certificate,undefined);
 assert.equal(result.certificate.address,site);
 assert.equal(result.certificate.page,3);
 assert.equal(result.fields.certificate_number.value,'000741');
 assert.equal(result.fields.responsible.value,'Fictovia');
 assert.equal(result.fields.area.value,'Toda a área do imóvel.');
 const stamped=await setup({photos:[{text:scan.replace('Toda a área do imóvel.','Toda a área do imóvel.\n7 QROFISS,, o ) SP MNE -'),confidence:76}]}).camera();
 assert.equal(stamped.fields.area.value,'Toda a área do imóvel.');
 assert.match(result.certificate.notes,/Serviços:/);
 const {proposeServiceFields}=attempt.load('./service-report-prefill');
 const {matchCertificateProperty}=attempt.load('./service-certificate');
 const existing={property_id:'unidade-ja-escolhida',responsible:'Já informado'};
 const {proposed}=proposeServiceFields(result,existing,'2018-12-05');
 assert.equal(proposed.responsible,undefined);
 assert.equal(proposed.property_id,undefined);
 assert.equal(proposed.due_on,'2019-02-10');
 assert.equal(proposed.due_confirmed,undefined);
 const one={id:'correto',address:site,name:'Unidade de exemplo'};
 assert.equal(matchCertificateProperty(result.certificate.address,[one]).confident,true);
 assert.equal(matchCertificateProperty(result.certificate.address,[one,{...one,id:'ambíguo'}]).confident,false);
 console.log('PASS OCR completa certificado, prestador, área e endereço único sem confirmar ou mudar a seleção.');

 const weak=await setup({photos:[{text:scan,confidence:44}]}).run();
 assert.deepEqual(weak.fields,{});
 assert.equal(weak.certificate,undefined);
 const differentSite=await setup({photos:[{text:scan,confidence:76}],pages:[{page:3,text:'Local de execução: Rua Exemplo, 40, Cidade Modelo/PA'}]}).run();
 assert.equal(differentSite.certificate,undefined);
 assert.equal(differentSite.siteConflict,true);
 assert.equal(proposeServiceFields(differentSite,{},'2018-12-05').blocked,true);
 assert.match(differentSite.site.value,/Rua Exemplo/);
 const mixed=await setup({photos:[{text:scan,confidence:76},{text:scan.replace('000741','000743'),confidence:76}],pages:[{page:1,text:''},{page:2,text:''}]}).run();
 assert.ok(mixed.conflicts.includes('service_kind'));
 assert.equal(mixed.certificate,undefined);
 const unknownIssuer=await setup({photos:[{text:scan.replace('suafictovia.com.invalid',''),confidence:76}]}).run();
 assert.equal(unknownIssuer.fields.responsible,undefined);
 const unavailable=await setup({photos:[],ocrError:()=>{}}).run();
 assert.deepEqual(unavailable.fields,{});
 assert.equal(unavailable.certificate,undefined);
 const interrupted=setup({photos:[],ocrError:()=>interrupted.signal.abort()});
 await assert.rejects(interrupted.run(),/OCR indisponível/);
 console.log('PASS OCR fraco, documentos conflitantes, endereço divergente e falhas ficam para revisão.');
})().catch(e=>{console.error(e);process.exitCode=1;});
