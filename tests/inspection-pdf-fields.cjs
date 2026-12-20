const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');const exportsObj={};new Function('exports',ts.transpileModule(fs.readFileSync('lib/inspection-pdf-fields.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(exportsObj);const {parseInspectionPdfPages:parse,isSafePdfTechnicalText:safe}=exportsObj;
const pages=[{page:1,text:`Vistoria de Entrada
Data da Vistoria 16/11/2026 08:00
Código da Vistoria: 123456
Unidade: Casa 01
Endereço: Rua de Teste, 10
Ambientes
1 Garagem
1.1 Piso APROVADO
Pintura conservada, sem rachaduras.
Rubrica Página 1 / 3`},{page:2,text:`1.2 Frente casa APROVADO
Sem fissuras.
2 Banheiro
2.1 Pia APROVADO
3 Quarto 01
3.1 Ar condicionado APROVADO
Quantidade: 2
Estado: Bom
Observações: Limpar filtro.
3.2 Cama Box APROVADO
Estrutura conservada.
Assinaturas
Nome Proprietário
CPF: 123.456.789-00
https://example.test/private?token=secret
Data: 20/11/2026`},{page:3,text:''}];
const r=parse(pages);assert.equal(r.fields.date,'2026-11-16');assert.equal(r.fields.type,'Vistoria de Entrada');assert.equal(r.fields.code,'123456');assert.equal(r.items.length,5);assert.equal(r.items[1].environment,'Garagem');assert.equal(r.items[1].page,2);assert.equal(r.items[3].quantity,2);assert.equal(r.items[3].condition,'Bom');assert.equal(r.items[3].note,'Limpar filtro.');assert.equal(r.items[4].quantity,null);assert(!JSON.stringify(r).includes('123.456'));assert(!JSON.stringify(r).includes('secret'));assert(!JSON.stringify(r).includes('Proprietário'));assert.equal(r.pagesWithText,2);assert.equal(r.totalPages,3);
assert.equal(parse([{page:1,text:'Data da Vistoria: 31/02/2026'}]).fields.date,'');assert.equal(parse([{page:1,text:'Código da Vistoria: 123\nCódigo da Vistoria: 456\nCódigo da Vistoria: 123'}]).fields.code,'');
const q=parse([{page:1,text:'Ambiente: Quarto\nItem: Cama | Quantidade: 2 | Estado: Bom\nQuantidade: 3\nQuantidade: 2'}]);assert.equal(q.items[0].quantity,null);
assert.equal(parse([{page:1,text:'Item: Cama | Quantidade: 2'}]).items.length,0);assert.equal(parse([{page:1,text:'Ambientes\n2.1 Cama APROVADO'}]).items.length,0);
assert.equal(parse([{page:1,text:''}]).pagesWithText,0);assert(parse([{page:1,text:''}]).warnings.some(s=>s.includes('OCR')));
for(const text of ['CPF: 12345678900','token: abc','Senha: 12345','email@example.test','https://example.test','12345678900','12.345.678/0001-90','Assinatura: X','\u0000'])assert.equal(safe(text),false,text);
const polluted=parse([{page:1,text:'Ambiente: Quarto\nItem: Cama\nObservações: CPF 12345678900\nAssinaturas\nNome\nDocumento\nAmbiente: Sala\nItem: Sofá | Quantidade: 1'}]);assert.equal(polluted.items.length,2);assert.equal(polluted.items[0].note,'');assert.equal(polluted.items[1].quantity,1);
assert.throws(()=>parse([{page:2,text:'x'}]));assert.throws(()=>parse([{page:1,text:'x'.repeat(120001)}]));assert.throws(()=>parse(Array.from({length:81},(_,i)=>({page:i+1,text:''}))));
console.log('PASS deterministic PDF technical fields, numbered rooms across pages, null quantities, conflicts, redaction, bounded input, empty/scanned fallback.');

const wrapped=parse([{page:1,text:'Vistoria de Entrada\nData da Vistoria 29/12/2025 18:25\nImóvel        Rua Exemplo, 23, Apto 202, Centro, Município Teste,\n             MA\nÁrea Informada 0,00\nVistoriador Pessoa Exemplo\nLocador Exemplo\nAmbientes\n1 Quarto\n1.1 Mesa APROVADO\nQuantidade: 2. Em bom estado.\nGerado por KSI Vistorias\nEsta página é parte integrante do auto de vistoria.'}]);
assert.equal(wrapped.fields.address,'Rua Exemplo, 23, Apto 202, Centro, Município Teste, MA');assert.equal(wrapped.fields.unit,'');assert.equal(wrapped.fields.type,'Vistoria de Entrada');assert.equal(wrapped.fields.date,'2025-12-29');assert.equal(wrapped.items[0].quantity,2);assert.equal(wrapped.items[0].note,'Em bom estado.');assert(!JSON.stringify(wrapped).includes('Pessoa Exemplo'));
const stop=parse([{page:1,text:'Imóvel Rua Teste,\nLocador Pessoa Segredo\nAmbientes\n1 Quarto\n1.1 Cama APROVADO'}]);assert.equal(stop.fields.address,'Rua Teste,');assert(!JSON.stringify(stop).includes('Pessoa Segredo'));
assert.equal(parse([{page:1,text:'Imóvel: Casa 01'}]).fields.unit,'Casa 01');assert.equal(parse([{page:1,text:'Imóvel: Casa 01'}]).fields.address,'');assert.equal(parse([{page:1,text:'EndereçoFalsoRua Teste'}]).fields.address,'');
assert.equal(parse([{page:1,text:'Código da Vistoria: 12345678901'}]).fields.code,'');assert.equal(parse([{page:1,text:'Tipo: '+ 'A'.repeat(101)}]).fields.type,'');
console.log('PASS wrapped Imóvel address, safe header stop, source footer exclusion, labelled sentence quantity and server field bounds.');

const capped=parse([{page:1,text:'Ambiente: Quarto\n'+Array.from({length:205},(_,i)=>'Item: Cadeira '+i).join('\n')}]);assert.equal(capped.items.length,200);assert(capped.warnings.some(w=>w.includes('200')));assert(capped.warnings.every(w=>w.length<=300));assert(capped.warnings.length<=20);
