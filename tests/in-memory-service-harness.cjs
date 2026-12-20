// Reutiliza o SQLite em memória, as migrações e os mocks dos testes do painel.
// Executa apenas a montagem do cenário. Não usa chaves, usuários nem dados do servidor.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

module.exports = function runInMemory(testFile, endOfSetup, scenario) {
  const file = path.resolve(__dirname,testFile);
  const source = fs.readFileSync(file, 'utf8');
  const end = source.indexOf(endOfSetup);
  if (end < 0 || !source.slice(0, end).includes("new DatabaseSync(':memory:')")) {
    throw Error('Confira a estrutura do cenário local em ' + testFile);
  }
  // Os handlers são chamados diretamente. Nenhum acesso HTTP deve sair do processo.
  globalThis.fetch = async () => { throw Error('Rede bloqueada em homologação local.'); };
  const run = new Function('require', '__dirname',
    source.slice(0, end) + '\nreturn (' + scenario.toString() + ')().finally(() => sqlite.close());');
  run(createRequire(file), path.dirname(file)).catch(error => {
    console.error('Falha no cenário local', testFile, error.code || error.name, error.stack?.split('\n').find(line => line.includes('at ')));
    process.exitCode = 1;
  });
};
