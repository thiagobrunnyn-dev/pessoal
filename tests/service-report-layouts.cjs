// Synthetic certificate fixtures only. No production records or files.
/* eslint-disable @typescript-eslint/no-require-imports */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const {test}=require('node:test');
const cache=new Map();
function load(name){
 if(cache.has(name))return cache.get(name);
 const source=fs.readFileSync('lib/'+name+'.ts','utf8');
 const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
 const mod={};
 cache.set(name,mod);
 new Function('require','exports',outputText)(load,mod);
 return mod;
}
const {parsePhotoServiceReport:photo,parseServiceReport,proposeServiceFields,selectPhotoServiceReport:select}=load('./service-report-prefill');
const {collectServiceCertificate}=load('./service-certificate-extract');
const propose=(reading,existing={})=>proposeServiceFields(reading,existing,'2018-12-17').proposed;
function positioned(text){
 const collector=collectServiceCertificate();
 collector.capture(1,text.split('\n').map((str,i)=>({str,transform:[10,0,0,10,0,1000-i*14]})));
 return collector.apply(parseServiceReport([{page:1,text}]));
}

test('rótulos plurais, OS e datas em colunas sem alterar o imóvel escolhido',()=>{
 const lines=[
  'CERTIFICADO DE GARANTIA','FICTOVIA','Controle de Vetores e Pragas','CLIENTE','Endereço: Rua do Cadastro QA, nº 876',
  'Nº da OS | Data do serviço | Validade','008741 | 16/07/2018 | 16/01/2019',
  'Serviços executados: Higienização de','caixa-d’água',
 ];
 const chosen={property_id:'743',address:'Rua do Cadastro QA, nº 289'};
 const expected={service_kind:'water_tank',certificate_number:'008741',performed_on:'2018-07-16',due_on:'2019-01-16',responsible:'Fictovia'};
 for(const separator of [' | ','\t','   ']){
  const text=lines.join('\n').replaceAll(' | ',separator);
  const report=photo(text,1);
  assert.deepEqual(propose(report,chosen),expected);
  assert.match(report.site.value,/876/);
  assert.deepEqual(propose(positioned(text).report,chosen),expected);
 }
 assert.deepEqual(chosen,{property_id:'743',address:'Rua do Cadastro QA, nº 289'});
});

test('datas rotuladas e nomes do prestador são preservados',()=>{
 const lines=['Serviços realizados: Desratização','Data de execução dos serviços: 4 de dezembro de 2018','Válida até 04/06/2019','Empresa prestadora de serviços: Exemplo Ambiental','Responsável técnico: Pessoa Técnica','O.S. Nº','000712'];
 const report=photo(lines.join('\n'),1);
 assert.deepEqual(propose(report),{service_kind:'pest_control',performed_on:'2018-12-04',due_on:'2019-06-04',responsible:'Exemplo Ambiental',certificate_number:'000712'});
 assert.deepEqual(propose(report,{performed_on:'2018-11-30',provider_id:'a',certificate_number:'manual'}),{});
 assert.equal(photo('Serviços executados: Descupinização',1).fields.service_kind?.value,'pest_control');
});

test('campos de outra OS, execução divergente, cancelamento e orçamento exigem revisão',()=>{
 const text='Serviço: Dedetização\nOS 000713\nData do serviço: 01/11/2018\nVencimento: 01/01/2019';
 const doc=photo(text,1);
 assert.deepEqual(propose(doc,{certificate_number:'000714'}),{});
 assert.equal(propose(doc,{performed_on:'2018-06-14'}).due_on,undefined);
 for(const status of ['OS cancelada','Serviço não executado','Limpeza de caixa d’água não realizada','Orçamento de dedetização']){
  const cancelled=text+'\n'+status;
  assert.deepEqual(propose(photo(cancelled,1)),{});
  assert.deepEqual(propose(positioned(cancelled).report),{});
 }
});

test('locais divergentes no mesmo laudo não misturam OS e vencimento',()=>{
 const first='Serviço: Dedetização\nOS 000713\nLocal do serviço: Rua A, 10';
 const second='Serviço: Dedetização\nLocal do serviço: Rua B, 100\nVencimento: 10/11/2019';
 for(const report of [parseServiceReport([{page:1,text:first},{page:2,text:second}]),positioned(first+'\n'+second).report]){
  assert.equal(report.siteConflict,true);
  assert.deepEqual(propose(report),{});
 }
});

test('um candidato com outra rua, município, UF ou complemento não autoriza seleção do imóvel',()=>{
 const {matchCertificateProperty}=load('./service-certificate');
 for(const [site,address] of [
  ['Rua das Palmeiras, 150, Cidade Azul/PA','Rua das Palmeiras, 150, Cidade Verde/PA'],
  ['Rua A, 32, Cidade Azul/PA','Rua B, 32, Cidade Azul/PA'],
  ['Av. Brasil, 400, Cidade Azul/PA','Rua Brasil, 400, Cidade Azul/PA'],
  ['Rua Brasil, 400, Centro/PA','Rua Brasil, 400, Centro/MA'],
  ['Rua Brasil, 400, Centro/PA','Rua Brasil, 400, Ap 1, Centro/PA']
 ])assert.equal(matchCertificateProperty(site,[{id:'x',name:'Imóvel',address}]).confident,false);
});

test('o cabeçalho do prestador não define o serviço, endereço ou validade',()=>{
 const text=['CERTIFICADO DE GARANTIA','EXEMPLO','Controle de Vetores e Pragas','Endereço: Rua do emissor, 51','Ordem de Serviço Nº 000715 Data do Serviço: 16/07/2018','HIGIENIZAÇÃO DE CAIXA D’ÁGUA - VENCIMENTO: 16/01/2019','Alvará de funcionamento','Validade: 25/02/2020'].join('\n');
 const result=positioned(text);
 assert.equal(result.report.site,undefined);
 assert.ok(!result.certificate?.address);
 assert.deepEqual(propose(result.report),{service_kind:'water_tank',performed_on:'2018-07-16',due_on:'2019-01-16',responsible:'Exemplo',certificate_number:'000715'});
 assert.equal(photo('Somos especializados em limpeza de caixa d’água',1).fields.service_kind,undefined);
 assert.equal(photo('Certificado de higienização de caixa de água\nAlvará sanitário\nValidade: 25/02/2020',1).fields.due_on,undefined);
});

test('ruído entre a marca e o lema exige domínio corroborante e o bloco do cliente antes da OS',()=>{
 const lines=['CERTIFICADO DE GARANTIA','“mão q,','FICTOVIA S','A o','* Controle de Vetores e Pragas x e)” o',
  'Rua do Emissor QA','CIDADE MODELO CEP','E-mail: contatoOsuafictovia.com.invalid','Tel','MWizado',
  'MOBILIZA FACILITIES UNIDADE MODELO QA','CNPJ: 00.000.000/0000-00','Endereço: Rua do Serviço, 10',
  'Ordem de Serviço Nº 000741 Data do Serviço: 01/12/2018','DESINSETIZAÇÃO - VENCIMENTO: 01/03/2019'];
 const scan=lines.join('\n');
 const result=photo(scan,1);
 assert.equal(result.site.value,'Rua do Serviço, 10');
 assert.equal(result.fields.responsible.value,'Fictovia');
 assert.equal(photo(scan.replace('suafictovia.com.invalid',''),1).fields.responsible,undefined);
 assert.equal(photo(scan.replace('MOBILIZA FACILITIES UNIDADE MODELO QA','FICTOVIA'),1).site,undefined);
 assert.equal(photo(scan.replace('CNPJ','TEL'),1).site,undefined);
});

test('o segundo leitor não aceita ano truncado ou um texto de cabeçalho avulso como prestador',()=>{
 const text=['Página 1 de 2','CERTIFICADO','Cliente','Endereço: Rua da Unidade QA, 401','Ordem de Serviço nº 000716 Data do Serviço: 16/07/20186','DESINSETIZAÇÃO - VENCIMENTO: 16/01/20197'].join('\n');
 const result=positioned(text);
 assert.equal(result.report.fields.performed_on,undefined);
 assert.equal(result.report.fields.due_on,undefined);
 assert.equal(result.report.fields.responsible,undefined);
 assert.equal(result.report.fields.certificate_number.value,'000716');
});

test('certificado e OS em linha compartilhada ficam separados da data sem adivinhar caracteres de OCR',()=>{
 for(const doc of ['Certificado nº 000717','O.S.: 000717']){
  const text='Laudo de dedetização\nPrestador\nEmpresa Ambiental\n'+doc+' Data do serviço 01/02/2018';
  assert.deepEqual(propose(positioned(text).report),{service_kind:'pest_control',responsible:'Empresa Ambiental',certificate_number:'000717',performed_on:'2018-02-01'});
 }
 const uncertain=photo('Laudo de dedetização\nOS: 01/07/2018\nRealização: 01/07/2018O',1);
 assert.deepEqual(propose(uncertain),{service_kind:'pest_control'});
});

test('páginas da mesma ordem completam lacunas sem misturar campos de locais ou datas divergentes',()=>{
 const a=photo('Serviço: Dedetização\nOS 000718\nLocal de execução: Rua A, 50\nData do serviço: 02/09/2018',1);
 const b=photo('Serviço: Dedetização\nOS 000718\nLocal de execução: Rua A, 50\nValidade: 02/12/2018',2);
 assert.deepEqual(propose(select([a,b])),{service_kind:'pest_control',certificate_number:'000718',performed_on:'2018-09-02',due_on:'2018-12-02'});
 assert.equal(select([a,b]).fields.due_on.page,2);
 const onlyExpiry=photo('OS 000718\nValidade: 02/12/2018',2);
 assert.equal(select([a,onlyExpiry]).fields.due_on.page,2);
 const mixedPdf=parseServiceReport([{page:1,text:'Serviço: Dedetização\nOS 000718'},{page:2,text:'OS 000719\nValidade: 02/12/2018'}]);
 assert.deepEqual(propose(mixedPdf),{});
 for(const other of ['Local de execução: Rua B, 50','Data do serviço: 03/09/2018','OS 000720']){
  const c=photo('Serviço: Dedetização\nOS 000718\n'+other,3);
  assert.deepEqual(propose(select([a,b,c])),{});
 }
});
