/* eslint-disable @typescript-eslint/no-require-imports */
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const mod = {};
const src = fs.readFileSync(path.resolve(__dirname,'../lib/maintenance-label.ts'), 'utf8');
new Function('exports', ts.transpileModule(src, {
  compilerOptions:{module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022},
}).outputText)(mod);
const read = mod.parseMaintenanceLabel;

test('etiqueta do painel distingue DATA de HORA e não afirma execução de checklist', () => {
  assert.deepEqual(read(`CONTROLE DE LIMPEZA
AR-CONDICIONADO
Central 2
ID A8F99001
DATA: 17/12/2024 HORA: 11:00 PRÓXIMA LIMPEZA: 18/03/2025 RESPONSÁVEL: Pessoa Exemplo
CHECKLIST DO REGISTRO
□ Conferir aparelho e local □ Informar data e responsável
□ 3 fotos antes e 3 depois □ Salvar o registro no QR
Intervalo operacional: 90 dias`), {
    performedOn:'2024-12-17', nextOn:'2025-03-18', technician:'Pessoa Exemplo', equipmentCode:'A8F99001', conflicts:[],
  });
});
test('campos de terceiros preservam acentos, código com zeros e data futura expressa', () => {
  assert.deepEqual(read(`Patrimônio: AC-00081
Última manutenção preventiva
03/02/2026
Serviços executados: Limpeza dos filtros e desobstrução do dreno
Técnico responsável: José de Sá
Próx. manutenção: 12/04/2026`), {
    equipmentCode:'AC-00081', performedOn:'2026-02-03', nextOn:'2026-04-12',
    services:'Limpeza dos filtros e desobstrução do dreno', technician:'José de Sá', conflicts:[],
  });
});
test('OCR corrige O/I apenas dentro de datas e não altera a identificação', () => {
  assert.deepEqual(read('TAG: AO-I03 | REALIZADA EM: 1O / O7 / 2O26 • PROXIMA LIMPEZA: 1l.10.26'), {
    equipmentCode:'AO-I03', performedOn:'2026-07-10', nextOn:'2026-10-11', conflicts:[],
  });
});
test('data por extenso, ano bissexto, ISO e repetição idêntica', () => {
  assert.deepEqual(read('Data de execução do serviço: 29 de fevereiro de 2024\nLimpeza: 29/02/24\nRetorno: 2024-04-03'), {
    performedOn:'2024-02-29', nextOn:'2024-04-03', conflicts:[],
  });
  assert.deepEqual(read('Últ. manut.: 5-3-26 às 14:30\nPróxima manutenção prevista para: 1/abr/2026'), {
    performedOn:'2026-03-05', nextOn:'2026-04-01', conflicts:[],
  });
});
test('serviço realizado pode indicar texto ou uma data, conforme o conteúdo', () => {
  assert.deepEqual(read('Serviço realizado: Higienização da unidade interna\nExecutado por: Equipe Sul'), {
    services:'Higienização da unidade interna', technician:'Equipe Sul', conflicts:[],
  });
  assert.deepEqual(read('Serviço realizado em: 10/09/2026\nPrestador: Empresa Sul'), {
    performedOn:'2026-09-10', technician:'Empresa Sul', conflicts:[],
  });
});
test('rótulos curtos e técnico indicado após a manutenção', () => {
  assert.deepEqual(read('Última: 10/10/26 Próxima: 10/02/27\nManutenção realizada por: José Carina'), {
    performedOn:'2026-10-10', nextOn:'2027-02-10', technician:'José Carina', conflicts:[],
  });
});
test('marcações de um orçamento ou da próxima visita não contam como execução', () => {
  assert.deepEqual(read('Serviços previstos:\n[X] Limpeza\n[X] Inspeção\nServiços executados:\n[X] Troca do filtro'), {
    services:'Troca do filtro', conflicts:[],
  });
  assert.deepEqual(read('Próxima manutenção:\n[X] Limpeza\n[X] Inspeção'), {conflicts:[]});
  assert.deepEqual(read('Orçamento: [x] Limpeza'), {conflicts:[]});
});
test('somente opções marcadas e sem negação entram nos serviços', () => {
  assert.deepEqual(read('Serviços executados: [x] Limpeza da serpentina [ ] Troca do filtro\n( ) Revisão (X) Higienização\n☑ Higienização □ Recarga\n✓ Troca pendente'), {
    services:'Limpeza da serpentina; Higienização', conflicts:[],
  });
  for (const sample of ['Serviço: Não realizado', 'Serviço executado: pendente', 'Serviços executados: [ ] Limpeza [ ] Higienização', 'Ordem de serviço: 000100', 'Serviço previsto: Revisão']) {
    assert.deepEqual(read(sample), {conflicts:[]}, sample);
  }
});
test('não inventa prazo nem associa datas avulsas, da garantia ou da instalação', () => {
  for (const text of [
    '13/12/2026 13/03/2027', 'Data de emissão: 17/03/2026\nValidade: 17/03/2028',
    'Manutenção a cada 90 dias', 'Próxima limpeza: em 6 meses', 'Data de instalação: 01/12/2026',
    'Última limpeza Próxima limpeza\n10/11/2026', 'Data: 01/02/2026', 'Técnico: Não informado', '',
  ]) assert.deepEqual(read(text), {conflicts:[]}, text);
  assert.deepEqual(read('Data da última limpeza: 03/04/2026\nIntervalo: 90 dias'), {performedOn:'2026-04-03', conflicts:[]});
});
test('datas impossíveis, conflitantes e invertidas são sinalizadas', () => {
  for (const bad of ['29/02/2025','32/05/2026','01/13/2024','10/10/26 ou 11/10/26','03/04/2026 e 03/04/2026']) {
    assert.deepEqual(read('Última limpeza: '+bad), {conflicts:['performedOn']}, bad);
  }
  assert.deepEqual(read('Próxima limpeza: 02/07/2027\nRetorno: 02/06/2027\nRetorno: 02/07/2027'), {conflicts:['nextOn']});
  for (const next of ['28/01/2026','02/03/2026']) {
    assert.deepEqual(read('Execução: 02/03/2026 Próxima: '+next), {conflicts:['performedOn','nextOn']});
  }
});
test('divergência de aparelho, pessoa ou texto exige revisão do respectivo campo', () => {
  assert.deepEqual(read('Patrimônio: 0001\nTAG: 0002\nTécnico: José\nResponsável: Maria\nServiço: Limpeza\nServiço: Revisão'), {
    conflicts:['equipmentCode','technician','services'],
  });
});
