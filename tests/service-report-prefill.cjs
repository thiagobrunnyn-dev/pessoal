// Synthetic certificate fixtures only. No production records or files.
const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');const mod={};
new Function('exports',ts.transpileModule(fs.readFileSync('lib/service-report-prefill.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(mod);
const {parseServiceReport:parse,proposeServiceFields:propose}=mod;
const today='2018-12-04', sample=[
 {page:1,text:"Certificado de higienização de caixa d’água\nEmissão: 03/12/2018\nData de execução: 02/12/2018\nVálido até: 02/06/2019\nPrestador: Empresa Fictícia\nCertificado nº: H-2018/12\nLocal de execução: Rua Exemplo, 90\nReservatório: Caixa superior\nObservações: espaço livre"},
 {page:2,text:"Data de execução: 02/12/2018"}];
const v=parse(sample);
assert.deepEqual(propose(v,{},today).proposed,{service_kind:'water_tank',performed_on:'2018-12-02',due_on:'2019-06-02',responsible:'Empresa Fictícia',certificate_number:'H-2018/12',area:'Caixa superior'});
assert.deepEqual(v.site,{value:'Rua Exemplo, 90',page:1});
assert.equal(v.fields.performed_on.page,1);
assert.equal(propose(v,{service_kind:'pest_control'},today).blocked,true);
assert.deepEqual(propose(v,{service_kind:'pest_control'},today).proposed,{});
const pr=propose(v,{performed_on:'2018-11-30',responsible:'Já digitado',provider_id:'test'},today);
assert.deepEqual(pr.review,['performed_on','responsible']);
assert.equal(pr.proposed.performed_on,undefined);
assert.equal(propose(v,{provider_id:'test'},today).proposed.responsible,undefined);
const conflict=parse([...sample,{page:3,text:'Data da realização: 01/12/2018\nPrestador: Outro'}]);
assert.deepEqual(conflict.conflicts,['performed_on','responsible']);
assert.equal(propose(conflict,{},today).proposed.due_on,undefined);
const invalid=parse([{page:1,text:'Laudo de dedetização\nData da realização: 31/11/2018\nData de emissão: 01/12/2018\nValidade: 180 dias\nVencimento: 01/01/2019'}]);
assert.equal(invalid.fields.performed_on,undefined);
assert.equal(invalid.fields.due_on.value,'2019-01-01');
const ambiguous=parse([{page:1,text:'Certificado de dedetização\nServiço: higienização de reservatório de água\nData da execução: 04/12/2018'}]);
assert.equal(propose(ambiguous,{},today).blocked,true);
assert.deepEqual(propose(parse([{page:1,text:'Laudo de análise de potabilidade da água\nData da realização: 03/12/2018\nResponsável técnico: Fulano'}]),{service_kind:'water_tank'},today).proposed,{});
const dates=parse([{page:1,text:'Laudo de dedetização\nData da execução: 05/12/2018\nVencimento: 01/12/2018\nÁrea atendida: Praça central'}]);
assert.equal(propose(dates,{},today).proposed.performed_on,undefined);
assert.equal(propose(dates,{performed_on:'2018-12-02'},today).proposed.due_on,undefined);
assert.equal(parse([{page:1,text:''}]).hasText,false);
console.log('Service report suggestions: parsing, ambiguity, scope and existing entries passed.');
const {parsePhotoServiceReport:photo,selectPhotoServiceReport:select}=mod;
const certificate=['CERTIFICADO DE GARANTIA','Empresa Exemplo','Controle de Vetores e Pragas','Endereço: Rua do Emissor QA, 17','Cliente Fictício','Identificação do tomador','Dados da unidade','Endereço: Av. Exemplo Nº84, Centro','Ordem de Serviço [Nº 0007235 Data do Serviço: 20/11/2018','Certificamos que os serviços abaixo são válidos até:',"LIMPEZA E HIGIENIZAÇÃO DE CAIXA D’ÁGUA - GARANTIA 6 MESES - VENCIMENTO:",'(20/05/2019)','Alvará de funcionamento - validade: 01/02/2021'].join('\n');
const img=photo(certificate,1);
assert.deepEqual(propose(img,{},today).proposed,{service_kind:'water_tank',performed_on:'2018-11-20',due_on:'2019-05-20',certificate_number:'0007235'});
assert.deepEqual(img.site,{value:'Av. Exemplo Nº84, Centro',page:1});
assert.equal(img.fields.responsible,undefined,'issuer address or title must not guess provider');
assert.equal(photo(certificate.replace('(20/05/2019)',''),1).fields.due_on,undefined,'warranty duration never becomes a date');
assert.equal(photo('Foto das tarefas\nControle de vetores e pragas\nAlvará: válido até 01/02/2021',1).fields.service_kind,undefined);
assert.equal(select([img,photo(certificate,2)]).fields.certificate_number.value,'0007235');
assert.deepEqual(select([img,photo(certificate.replace('0007235','0007240'),2)]).conflicts,['service_kind']);
assert.equal(select([photo('',1),img]).fields.performed_on.value,'2018-11-20');
console.log('Photo certificates: dates, service vs provider, same-document selection and exact OS passed.');
const pest=photo('Certificado de dedetização\nData da execução: 24/10/2017\nGarantia até: 23/11/2017\nValidade até: 22/01/2018',1);
assert.equal(propose(pest,{},today).proposed.due_on,'2018-01-22');
assert.deepEqual(propose(photo('Relatório de ensaio de potabilidade\nColeta: 20/11/2018\nAmostra: garrafão lacrado',1),{},today).proposed,{});
const wasmFrontend=fs.readFileSync('public/vendor/service-ocr-7/tesseract.esm.min.js','utf8');
assert.match(wasmFrontend,/export \{ [\w$]+ as default \}/);
const readPhoto=fs.readFileSync('lib/service-photo-ocr.ts','utf8');
assert.match(readPhoto,/api\.default\.createWorker/);
assert.match(readPhoto,/new URL\(root\+'\/',window\.location\.origin\)/);
const {findReportProvider:provider}=mod;
const p1={id:'x',name:'EMPRESA FICTÍCIA',scope_states:['PA']};
assert.equal(provider('Empresa Ficticia',[p1],true).id,'x');
assert.equal(provider('Empresa Ficticia',[p1,{...p1,id:'y'}]),undefined);
assert.equal(provider('Empresa Ficticia',[{...p1,scope_states:['MA']}],true),undefined);
assert.equal(provider('Empresa Ficticia',[{...p1,name:'Empresa Ficticia Engenharia'}]),undefined);
assert.equal(provider('Empresa Ficticia',[{...p1,archived_at:'old'}]),undefined);

// Synthetic OCR fixture with a fictitious provider, dates and service order.
// The target address is deliberately different from the selected property's address.
const fictovia=[
 'CERTIFICADO DE GARANTIA',
 'FICTOVIA',
 'Controle de Vetores e Pragas',
 'Endereço: Rua do Emissor QA, 18',
 'Cliente: Unidade sintética QA',
 'Dados do atendimento',
 'Endereço: Rua do Atendimento QA, Nº 876',
 'O.S. [Nº 008741] Data da realização: 16 / 07 / 2018',
 'Certificamos a realização dos serviços abaixo:',
 'HIGIENIZAÇÃO DE CAIXA-D’ÁGUA - GARANTIA 6 MESES - VENCIMENTO:',
 '(16 / 01 / 2019)',
 'Alvará de funcionamento - validade: 01/02/2021',
].join('\n');
const expectedFictovia={service_kind:'water_tank',performed_on:'2018-07-16',due_on:'2019-01-16',responsible:'Fictovia',certificate_number:'008741'};
for(const preview of [photo(fictovia,1),parse([{page:1,text:fictovia}])]){
 assert.deepEqual(propose(preview,{},today).proposed,expectedFictovia);
 assert.deepEqual(preview.conflicts,[]);
 assert.deepEqual(preview.site,{value:'Rua do Atendimento QA, Nº 876',page:1});
 const existing={property_id:'qa-property-743',property_name:'Imóvel 743 QA',address:'Rua do Imóvel QA, nº 289',service_kind:'water_tank'},before={...existing};
 const proposal=propose(preview,existing,today);
 assert.deepEqual(existing,before,'parsing never mutates the selected property/address');
 assert.equal(proposal.proposed.property_id,undefined);assert.equal(proposal.proposed.address,undefined);
 assert.match(preview.site.value,/876$/);assert.doesNotMatch(preview.site.value,/289|743/);
 assert.equal(preview.fields.certificate_number.value,'008741','leading zeros are preserved');
}
for(const tank of ['CAIXA-D’ÁGUA',"CAIXA D' ÁGUA",'CAIXA DE ÁGUA','CAIXA‑D’ÁGUA'])assert.equal(photo(fictovia.replace('CAIXA-D’ÁGUA',tank),1).fields.service_kind.value,'water_tank');
for(const os of ['OS 008741','O.S. Nº: 008741','O . S . [Nº 008741]','Ordem de Serviço número 008741']){
 const preview=photo(fictovia.replace('O.S. [Nº 008741]',os),1);assert.equal(preview.fields.certificate_number.value,'008741');assert.equal(preview.fields.performed_on.value,'2018-07-16');
}
for(const label of ['Data da realização','Data de execução','Data do serviço','Realização']){
 const preview=parse([{page:2,text:'Certificado de higienização de caixa-d’água\n'+label+' 16 / 07 / 2018\nVencimento (16 / 01 / 2019)\nPrestador: Fictovia\nOS 008741'}]);
 assert.deepEqual(propose(preview,{},today).proposed,expectedFictovia);assert.equal(preview.fields.performed_on.page,2);
}
const split=photo(fictovia.replace('Data da realização: 16 / 07 / 2018','Data da realização:\n16 / 07 / 2018'),1);
assert.equal(split.fields.performed_on.value,'2018-07-16');
const merged=photo(fictovia.replace('Data da realização: 16 / 07 / 2018','Data da realização: 16/07/2018 Vencimento: 16/01/2019'),1);
assert.deepEqual(propose(merged,{},today).proposed,expectedFictovia,'side-by-side labeled columns retain both exact dates');
for(const text of [fictovia.replace('16 / 07 / 2018','31 / 02 / 2018'),fictovia.replace('16 / 07 / 2018','16/07/20186'),fictovia.replace('16 / 07 / 2018','16 / O7 / 2018')])assert.equal(photo(text,1).fields.performed_on,undefined,'invalid or uncertain OCR digits are not repaired by guessing');
assert.equal(photo(fictovia.replace('(16 / 01 / 2019)',''),1).fields.due_on,undefined,'six-month warranty is not converted into a date');
const unrelated=photo('Certificado de higienização de caixa-d’água\nData da realização: 16/07/2018\nAlvará de funcionamento\nVálido até: 01/02/2021',1);
assert.equal(unrelated.fields.due_on,undefined,'a permit expiry on the following line is unrelated');
assert.equal(photo('Relatório de análise de potabilidade\nRecomendação: higienização de caixa-d’água\nData da realização: 16/07/2018',1).fields.service_kind,undefined,'recommendations do not certify work performed');
assert.equal(photo(fictovia.replace('FICTOVIA\nControle de Vetores e Pragas','Cliente: Fictovia\nControle de Vetores e Pragas'),1).fields.responsible,undefined,'a customer name is not the issuing provider');
assert.equal(photo('Fictovia\nControle de Vetores e Pragas\nEspecializada em higienização de caixa-d’água',1).fields.responsible,undefined,'a company speciality alone is not a certificate');
const conflictingFictovia=parse([{page:1,text:fictovia},{page:2,text:fictovia.replace('16 / 07 / 2018','17 / 07 / 2018').replace('008741','008742')}]);
assert.deepEqual(conflictingFictovia.conflicts,['performed_on','certificate_number']);assert.equal(propose(conflictingFictovia,{},today).proposed.due_on,undefined);
const repeatedFictovia=parse([{page:1,text:fictovia},{page:2,text:fictovia}]);assert.deepEqual(repeatedFictovia.conflicts,[]);assert.equal(repeatedFictovia.fields.certificate_number.page,1);assert.equal(repeatedFictovia.site.page,1);
const samePageConflict=photo(fictovia.replace('Data da realização: 16 / 07 / 2018','Data da realização: 16/07/2018 Data da realização: 17/07/2018'),1);
assert.ok(samePageConflict.conflicts.includes('performed_on'));assert.equal(propose(samePageConflict,{},today).proposed.due_on,undefined);
assert.equal(propose(photo(fictovia,1),{service_kind:'pest_control'},today).blocked,true);
assert.equal(propose(photo(fictovia,1),{performed_on:'2018-08-01'},today).proposed.performed_on,undefined);
assert.equal(propose(photo(fictovia.replace('(16 / 01 / 2019)','(15/07/2018)'),1),{},today).proposed.due_on,undefined,'expiry before the performed date requires review');
assert.equal(propose(photo(fictovia,1),{},'2018-07-15').proposed.performed_on,undefined,'future work still requires review');
assert.deepEqual(select([photo(fictovia,1),photo(fictovia.replace('008741','008742'),2)]).conflicts,['service_kind']);
console.log('Synthetic Fictovia OCR-shaped text: exact OS/dates, PDF parity, unchanged property, ambiguity and expiry guards passed.');

const contrast={};
new Function('exports',ts.transpileModule(fs.readFileSync('lib/service-ocr-contrast.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(contrast);
const width=80,height=40,pixels=new Uint8ClampedArray(width*height*4);
const darkPrint=new Set([10,30,50,70]);
for(let y=0;y<height;y++)for(let x=0;x<width;x++){
 const i=(y*width+x)*4;
 const brightness=90+x-(darkPrint.has(x)&&y>=10&&y<=30?45:0);
 pixels[i]=pixels[i+1]=pixels[i+2]=brightness;pixels[i+3]=255;
}
contrast.normalizePhotoLighting(pixels,width,height);
for(const x of darkPrint){
 const i=(20*width+x)*4;
 assert.ok(pixels[i]<140,'printed strokes stay darker than nearby paper even in shadow');
 assert.ok(pixels[i+4]>245,'background brightness is normalized');
 assert.equal(pixels[i+3],255,'image opacity is preserved');
}
console.log('OCR contrast: faint strokes preserved on both bright and shadowed paper.');
