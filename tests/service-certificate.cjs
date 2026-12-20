/* eslint-disable @typescript-eslint/no-require-imports -- Use the CommonJS transpile harness shared by the backend suites. */
// Leitura de certificados de serviço: lib/service-certificate.ts.
// Empresa, pessoas, endereços e números abaixo são inventados; só o formato do documento é real.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'lib/service-certificate.ts'), 'utf8');
const mod = {exports: {}};
new Function('require', 'module', 'exports', ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText)(require, mod, mod.exports);
const {
  foldText, brDateToIso, isValidCnpj, formatCnpj, pdfItemsToLines, parseServiceCertificate, certificateFormValues, addressTokens, matchCertificateProperty,
} = mod.exports;

const report = [];
function test(name, body) {
  try {body(); report.push([name, true]); console.log('PASS ' + name);}
  catch (error) {report.push([name, false]); console.error('FAIL ' + name + '\n' + (error && error.stack || error));}
}

// Certificado fictício no formato emitido por sistemas de controle de pragas.
// A tabulação marca colunas afastadas, como o leitor de PDF entrega.
function certificate(changes = {}) {
  const base = {
    header: ['CERTIFICADO DE GARANTIA', 'EXEMPLO VERDE', '⋆ Controle de Vetores e Pragas ⋆', 'RUA DO EMISSOR QA, 10', 'CIDADE EXEMPLO CEP: 00000-000', 'E-mail: contato@example.invalid', 'Tel: 00 000000000'],
    client: ['CERTIFICADO', 'CLIENTE EXEMPLO LTDA', 'CNPJ: 77.777.777/0000-00', 'Endereço: Rua das Palmeiras, Qd12, Lt05, B. jardim modelo, Cidade Exemplo/PA'],
    order: ['Ordem de Serviço Nº 000741 Data do Serviço: 10/11/2018'],
    services: ['Certificamos que os serviços abaixo são válidos até:', 'DESINSETIZAÇÃO - ARANHAS, BARATAS e FORMIGAS GARANTIA 3 MESES - VENCIMENTO:', '(10/02/2019)', 'DESRATIZAÇÃO - RATOS GARANTIA 3 MESES - VENCIMENTO: (10/02/2019)', 'OUTROS SERVIÇOS - ESCORPIÕES - VENCIMENTO: (10/02/2019)'],
    description: ['Descrição dos serviços:', 'DEDETIZAÇÃO E DESRATIZAÇÃO EM TODA A ÁREA DO ALOJAMENTO..'],
    products: ['Característica(s) do(s) Produto(s) Aplicado(s):', 'Nome Comum\tGrupo Químico\tRegistro MS\tQtd. Usada\tConc. Uso', 'ISCA EXEMPLO\tCUMARÍNICO\t3.0000.0000.000-0 5 Gr\t0 %'],
    places: ['Locais Tratados', 'TODA A ÁREA DO ALOJAMENTO.'],
    signatures: ['RESPONSÁVEL TÉCNICO\tRESPONSÁVEL LEGAL', 'PESSOA EXEMPLO DO ENSAIO\tEXEMPLO VERDE SERVICOS EPP', 'CREA-XX nº 000000T\t88888888000000', 'EMPRESA REGISTRADA E LICENCIADA', 'https://example.invalid/conferencia'],
  };
  return Object.values({...base, ...changes}).flat();
}

test('lê todos os campos do certificado de dedetização', () => {
  const reading = parseServiceCertificate(certificate());
  assert.deepEqual(reading, {
    recognized: true,
    serviceKind: 'pest_control',
    performedOn: '2018-11-10',
    dueOn: '2019-02-10',
    dueDates: ['2019-02-10'],
    certificateNumber: 'OS 000741',
    providerName: 'EXEMPLO VERDE',
    providerLegalName: 'EXEMPLO VERDE SERVICOS EPP',
    providerTaxId: '88.888.888/0000-00',
    technicalResponsible: 'PESSOA EXEMPLO DO ENSAIO',
    technicalRegistration: 'CREA-XX nº 000000T',
    clientName: 'CLIENTE EXEMPLO LTDA',
    clientTaxId: '77.777.777/0000-00',
    address: 'Rua das Palmeiras, Qd12, Lt05, B. jardim modelo, Cidade Exemplo/PA',
    services: ['DESINSETIZAÇÃO - ARANHAS, BARATAS e FORMIGAS GARANTIA 3 MESES', 'DESRATIZAÇÃO - RATOS GARANTIA 3 MESES', 'OUTROS SERVIÇOS - ESCORPIÕES'],
    area: 'TODA A ÁREA DO ALOJAMENTO.',
    warnings: [],
  });
});

test('aceita o texto inteiro em vez de linhas e ignora espaços duplicados', () => {
  const reading = parseServiceCertificate(certificate().join('\r\n').replace(/Data do Serviço:/, 'Data  do  Serviço :'));
  assert.equal(reading.performedOn, '2018-11-10');
  assert.equal(reading.certificateNumber, 'OS 000741');
});

test('monta os valores do formulário sem inventar prazo', () => {
  const values = certificateFormValues(parseServiceCertificate(certificate()));
  assert.deepEqual(values, {
    service_kind: 'pest_control',
    performed_on: '2018-11-10',
    due_on: '2019-02-10',
    responsible: 'EXEMPLO VERDE',
    certificate_number: 'OS 000741',
    area: 'TODA A ÁREA DO ALOJAMENTO.',
    notes: 'Serviços: DESINSETIZAÇÃO - ARANHAS, BARATAS e FORMIGAS GARANTIA 3 MESES; DESRATIZAÇÃO - RATOS GARANTIA 3 MESES; OUTROS SERVIÇOS - ESCORPIÕES. Responsável técnico: PESSOA EXEMPLO DO ENSAIO (CREA-XX nº 000000T).',
  });
  // "GARANTIA 3 MESES" sem data escrita não vira vencimento.
  const noDate = parseServiceCertificate(certificate({services: ['DESINSETIZAÇÃO - BARATAS GARANTIA 3 MESES']}));
  assert.equal(noDate.dueOn, null);
  assert.equal(certificateFormValues(noDate).due_on, '');
  assert.equal(noDate.warnings.includes('Vencimento não encontrado no PDF.'), true);
  assert.equal(noDate.serviceKind, 'pest_control');
});

test('sugere o vencimento mais próximo quando o documento traz datas diferentes', () => {
  const reading = parseServiceCertificate(certificate({services: ['DESINSETIZAÇÃO - BARATAS - VENCIMENTO: (10/05/2019)', 'DESRATIZAÇÃO - RATOS - VENCIMENTO: (10/02/2019)']}));
  assert.equal(reading.dueOn, '2019-02-10');
  assert.deepEqual(reading.dueDates, ['2019-02-10', '2019-05-10']);
  assert.deepEqual(reading.warnings, ['O documento traz vencimentos diferentes (10/02/2019, 10/05/2019). Foi sugerido o mais próximo.']);
});

test('ignora vencimentos de licença fora do serviço', () => {
  const reading = parseServiceCertificate(certificate({
    services: ['DESINSETIZAÇÃO - BARATAS - VENCIMENTO: (10/02/2019)', 'Licença sanitária', 'Validade: 01/12/2018'],
  }));
  assert.deepEqual(reading.dueDates, ['2019-02-10']);
});

test('descarta data inexistente e vencimento anterior ao serviço', () => {
  const invalid = parseServiceCertificate(certificate({services: ['DESRATIZAÇÃO - RATOS - VENCIMENTO: (31/02/2019)']}));
  assert.equal(invalid.dueOn, null);
  assert.deepEqual(invalid.dueDates, []);
  const before = parseServiceCertificate(certificate({services: ['DESRATIZAÇÃO - RATOS - VENCIMENTO: (10/10/2018)']}));
  assert.equal(before.dueOn, null);
  assert.deepEqual(before.warnings, ['O vencimento lido é anterior à data do serviço. Confira no documento.']);
  const noService = parseServiceCertificate(certificate({order: ['Ordem de Serviço Nº 000741 Data do Serviço: 32/11/2018']}));
  assert.equal(noService.performedOn, null);
  assert.equal(noService.warnings[0], 'Data da realização não encontrada no PDF.');
});

test('PDF sem texto ou de outro assunto não é reconhecido', () => {
  const empty = parseServiceCertificate([]);
  assert.equal(empty.recognized, false);
  assert.deepEqual(certificateFormValues(empty), {service_kind: '', performed_on: '', due_on: '', responsible: '', certificate_number: '', area: '', notes: ''});
  const other = parseServiceCertificate('Recibo de aluguel\nValor: R$ 1.000,00\nProdutos nº 5 entregues');
  assert.equal(other.recognized, false);
  assert.equal(other.certificateNumber, '');
  assert.equal(other.serviceKind, null);
});

test('assinaturas sem separação de colunas ficam em branco', () => {
  const reading = parseServiceCertificate(certificate({signatures: ['RESPONSÁVEL TÉCNICO RESPONSÁVEL LEGAL', 'PESSOA EXEMPLO DO ENSAIO EXEMPLO VERDE SERVICOS EPP', 'CREA-XX nº 000000T 88888888000000']}));
  assert.equal(reading.technicalResponsible, '');
  assert.equal(reading.providerLegalName, '');
  assert.equal(reading.providerTaxId, '');
  assert.equal(reading.area, 'TODA A ÁREA DO ALOJAMENTO.');
  const single = parseServiceCertificate(certificate({signatures: ['RESPONSÁVEL TÉCNICO', 'PESSOA EXEMPLO DO ENSAIO', 'CREA-XX nº 000000T']}));
  assert.equal(single.technicalResponsible, 'PESSOA EXEMPLO DO ENSAIO');
  assert.equal(single.technicalRegistration, 'CREA-XX nº 000000T');
  assert.equal(single.providerLegalName, '');
});

test('o lema do prestador no cabeçalho não define o tipo de serviço', () => {
  const water = parseServiceCertificate(certificate({
    services: ['LIMPEZA E DESINFECÇÃO DE CAIXA D’ÁGUA - VENCIMENTO: (10/05/2019)'],
    description: ['Descrição dos serviços:', 'HIGIENIZAÇÃO DO RESERVATÓRIO SUPERIOR.'],
  }));
  assert.equal(water.serviceKind, 'water_tank');
  const both = parseServiceCertificate(certificate({services: ['DESINSETIZAÇÃO - BARATAS - VENCIMENTO: (10/02/2019)', 'LIMPEZA DE CAIXA D\'AGUA - VENCIMENTO: (10/02/2019)']}));
  assert.equal(both.serviceKind, null);
  assert.deepEqual(both.warnings, ['O documento cita dedetização e caixa d’água. Registre um serviço de cada vez.']);
  const none = parseServiceCertificate(certificate({services: ['MANUTENÇÃO GERAL - VENCIMENTO: (10/02/2019)'], description: []}));
  assert.equal(none.serviceKind, null);
  assert.deepEqual(none.warnings, ['Tipo de serviço não identificado no PDF.']);
});

test('datas, CNPJ e texto sem acento', () => {
  assert.equal(brDateToIso('29/02/2020'), '2020-02-29');
  assert.equal(brDateToIso('29/02/2019'), null);
  assert.equal(brDateToIso('1/2/2019'), null);
  assert.equal(brDateToIso('10/13/2019'), null);
  assert.equal(isValidCnpj('77.777.777/0000-00'), true);
  assert.equal(isValidCnpj('77.777.777/0000-01'), false);
  assert.equal(isValidCnpj('00000000000000'), false);
  assert.equal(formatCnpj('88888888000000'), '88.888.888/0000-00');
  assert.equal(foldText('Nº 5 – ÁREA d’Água'), 'no 5 – area d’agua');
  assert.equal(foldText('Serviço').length, 'Serviço'.length);
});

test('monta linhas a partir dos pedaços de texto do PDF', () => {
  const item = (str, x, y, width, size = 10) => ({str, transform: [size, 0, 0, size, x, y], width, height: size});
  const lines = pdfItemsToLines([
    item('CREA-XX nº 000000T', 60, 100, 90), item('88888888000000', 400, 100, 80),
    item('RESPONSÁVEL TÉCNICO', 60, 130, 110), item('RESPONSÁVEL LEGAL', 400, 130, 100),
    item('Data do Serviço:', 200, 700, 80), item('Ordem de Serviço', 40, 700, 85), item('Nº 000741', 128, 701, 50), item('10/11/2018', 283, 700, 50),
    item('PESSOA EXEMPLO', 60, 115, 70), item(' DO ENSAIO', 130, 115, 45), item('EXEMPLO VERDE SERVICOS EPP', 400, 115, 120),
    item('   ', 10, 500, 5), {type: 'beginMarkedContent'}, {str: 'sem posição'},
  ]);
  assert.deepEqual(lines, [
    'Ordem de Serviço Nº 000741 Data do Serviço: 10/11/2018',
    'RESPONSÁVEL TÉCNICO\tRESPONSÁVEL LEGAL',
    'PESSOA EXEMPLO DO ENSAIO\tEXEMPLO VERDE SERVICOS EPP',
    'CREA-XX nº 000000T\t88888888000000',
  ]);
  const reading = parseServiceCertificate(lines);
  assert.equal(reading.technicalResponsible, 'PESSOA EXEMPLO DO ENSAIO');
  assert.equal(reading.providerTaxId, '88.888.888/0000-00');
  assert.deepEqual(pdfItemsToLines([]), []);
});

const PROPERTIES = [
  {id: 'a', name: 'CASA MODELO', address: 'RUA DAS PALMEIRAS, Q12 , L05, JARDIM MODELO 2, CIDADE EXEMPLO - PA'},
  {id: 'b', name: 'CASA VIZINHA', address: 'RUA DAS PALMEIRAS, Q12, L06, JARDIM MODELO 2, CIDADE EXEMPLO - PA'},
  {id: 'c', name: 'Rua do Sol, nº 602, Ap 01', address: 'Rua do Sol, Nº602, AP01, Centro - Cidade Exemplo/Pa'},
  {id: 'd', name: 'Rua do Sol, nº 602, Ap 02', address: 'Rua do Sol, Nº602, AP02, Centro - Cidade Exemplo/Pa'},
  {id: 'e', name: 'Rua do Sol, nº 602, Ap 08', address: 'Rua do Sol, Nº602, Ap08, Centro - Cidade Exemplo/Pa'},
  {id: 'f', name: 'Rua do Sol, nº 111', address: 'Rua do Sol, N°111, Centro - Cidade Exemplo'},
  {id: 'g', name: 'CASA ANTIGA', address: 'RUA DAS MANGUEIRAS, Nº 40, CENTRO, CIDADE EXEMPLO - PA', archived_at: '2018-01-01T00:00:00.000Z'},
];

test('separa palavras e marcadores do endereço', () => {
  const tokens = addressTokens('Rua das Palmeiras, Qd12, Lt05, B. jardim modelo, Cidade Exemplo/PA - CEP: 00000-000');
  assert.deepEqual([...tokens.words].sort(), ['cidade', 'exemplo', 'jardim', 'modelo', 'palmeiras']);
  assert.deepEqual(Object.fromEntries([...tokens.markers].map(([kind, values]) => [kind, [...values]])), {quadra: ['12'], lote: ['5']});
  const unit = addressTokens('Rua do Sol, Nº602, Ap08, Casa B, Bloco 3');
  assert.deepEqual(Object.fromEntries([...unit.markers].map(([kind, values]) => [kind, [...values]])), {apartamento: ['8'], casa: ['b'], bloco: ['3'], numero: ['602']});
});

test('encontra o imóvel mesmo com a escrita diferente no cadastro', () => {
  const result = matchCertificateProperty('Rua das Palmeiras, Qd12, Lt05, B. jardim modelo, Cidade Exemplo/PA', PROPERTIES);
  assert.deepEqual(result, {best: {id: 'a', score: 1}, confident: true, candidates: [{id: 'a', score: 1}]});
});

test('não escolhe sozinho entre apartamentos do mesmo prédio', () => {
  const building = matchCertificateProperty('Rua do Sol, 602, Centro, Cidade Exemplo/PA', PROPERTIES);
  assert.equal(building.confident, false);
  assert.deepEqual(building.candidates.map(c => c.id), ['c', 'd', 'e']);
  const unit = matchCertificateProperty('Rua do Sol, nº 602, Ap 08, Centro, Cidade Exemplo/PA', PROPERTIES);
  assert.equal(unit.confident, true);
  assert.equal(unit.best.id, 'e');
  assert.deepEqual(unit.candidates.map(c => c.id), ['e']);
});

test('não sugere imóvel arquivado, de outra rua ou sem endereço', () => {
  assert.deepEqual(matchCertificateProperty('Rua das Mangueiras, nº 40, Centro, Cidade Exemplo/PA', PROPERTIES), {best: null, confident: false, candidates: []});
  assert.deepEqual(matchCertificateProperty('Avenida Inexistente, 9, Centro, Cidade Exemplo/PA', PROPERTIES), {best: null, confident: false, candidates: []});
  assert.deepEqual(matchCertificateProperty('', PROPERTIES), {best: null, confident: false, candidates: []});
  assert.deepEqual(matchCertificateProperty('Rua do Sol, 999, Centro, Cidade Exemplo/PA', PROPERTIES), {best: null, confident: false, candidates: []});
});

test('não confunde ruas parecidas ou um cadastro sem o complemento informado', () => {
  const option = (address) => [{id: 'x', name: 'Teste', address}];
  assert.equal(matchCertificateProperty('Rua Dom Pedro, 100, Centro, Cidade Exemplo/PA', option('Rua Dom João, 100, Centro, Cidade Exemplo/PA')).confident, false);
  assert.equal(matchCertificateProperty('Rua Exemplo, 100, Casa C, Centro, Cidade Exemplo/PA', option('Rua Exemplo, 100, Centro, Cidade Exemplo/PA')).confident, false);
});

test('exige um único candidato mesmo quando um endereço tem mais detalhes', () => {
  const candidates = [
    {id: 'a', name: 'Unidade 1', address: 'Rua Exemplo, 100, Centro, Cidade Teste/PA'},
    {id: 'b', name: 'Unidade 2', address: 'Rua Exemplo, 100, Cidade Teste/PA'},
  ];
  const result = matchCertificateProperty('Rua Exemplo, 100, Centro, Cidade Teste/PA', candidates);
  assert.equal(result.candidates.length, 2);
  assert.equal(result.confident, false);
});

console.log(JSON.stringify({passed: report.filter(item => item[1]).length, total: report.length}));
if (report.some(item => !item[1])) process.exitCode = 1;
