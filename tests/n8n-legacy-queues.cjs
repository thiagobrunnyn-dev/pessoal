const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const {PDFDocument} = require('pdf-lib');
const file = path.resolve(__dirname, '../lib/n8n-legacy-queues.ts');
const moduleUnderTest = {exports: {}};
new Function('require', 'module', 'exports', ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText)(require, moduleUnderTest, moduleUnderTest.exports);
const {createLegacyQueues, validateOmieJob} = moduleUnderTest.exports;
const OWNER = 'synthetic-legacy-owner';
const item = n => ({id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, kind: 'rol', whatsapp: '5591999999999', protocol: `QA-${n}`, week_start: '2026-12-01', snapshot: {name: 'Pessoa sintética', company: 'Empresa QA', point_name: 'Ponto QA'}, items: {camisetas: 2, calcas: 1}});
function fixture(items = []) {
  const queue = items.map(value => ({...value, status: 'queued'})), calls = [], deliveries = [];
  let readyCalls = 0, readyError = null, deliveryError = null, persistenceError = false;
  const rpc = async (name, body) => {
    calls.push({name, body}); assert.equal(body.p_owner_id, OWNER);
    if (name === 'mobiliza_omie_claim') return {job: null};
    if (name === 'mobiliza_omie_complete') return {status: body.p_http_status === 200 ? 'done' : 'uncertain'};
    if (name === 'mobiliza_laundry_claim') {const row = queue.find(x => x.status === 'queued'); if (row) row.status = 'sending'; return {item: row ? {...row} : null};}
    const row = queue.find(x => x.id === body.p_event_id); assert.ok(row);
    if (persistenceError) throw Error('Synthetic database failure');
    if (name === 'mobiliza_laundry_receipt') {row.status = body.p_provider_id ? 'sent' : 'uncertain'; row.provider_id = body.p_provider_id; return {status: row.status};}
    if (name === 'mobiliza_laundry_settle') {row.status = body.p_status; row.provider_id = body.p_provider_id; return {status: row.status};}
    throw Error('Unexpected RPC');
  };
  const worker = createLegacyQueues({ownerId: OWNER, rpc, ready: async () => {readyCalls++; if (readyError) throw readyError;}, deliver: async payload => {deliveries.push(payload); if (deliveryError) throw deliveryError; return {provider_id: 'synthetic-provider-' + payload.event_id};}});
  return {worker, queue, calls, deliveries, readyCalls: () => readyCalls, setReadyError: e => readyError = e, setDeliveryError: e => deliveryError = e, setPersistenceError: b => persistenceError = b};
}
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
test('Omie vazio funciona sem depender da ponte WhatsApp', async () => {const f = fixture(); f.setReadyError(Error('offline')); assert.deepEqual(await f.worker.omie({action: 'claim'}), {job: null}); assert.equal(f.readyCalls(), 0);});
test('proprietário é configuração fixa e não pode vir do pedido', async () => {const f = fixture(); await assert.rejects(f.worker.omie({action: 'claim', owner_id: 'another-owner'}), /Campo/); assert.equal(f.calls.length, 0);});
test('claim Omie devolve somente contrato permitido, sem campos internos', () => {assert.deepEqual(validateOmieJob({id: 'job', lease: 'lease', path: 'geral/clientes', call: 'ListarClientes', param: [{pagina: 1}], owner_id: 'internal'}), {id: 'job', lease: 'lease', path: 'geral/clientes', call: 'ListarClientes', param: [{pagina: 1}]});});
test('bloqueia serviço arbitrário, método cruzado e segredo em parâmetro aninhado', () => {const j = {id: 'job', lease: 'lease', path: 'geral/clientes', call: 'ListarClientes', param: [{}]}; assert.throws(() => validateOmieJob({...j, path: 'https://invalid.example'})); assert.throws(() => validateOmieJob({...j, call: 'IncluirPedCompra'})); assert.throws(() => validateOmieJob({...j, param: [{nested: {app_secret: 'SYNTHETIC'}}]}));});
test('limita consultas financeiras ao contrato efetivo do n8n', () => {const j = {id: 'job', lease: 'lease', path: 'financas/mf', call: 'ListarMovimentos', param: [{cTpLancamento: 'CP', cNatureza: 'P', cExibirDepartamentos: 'S', nRegPorPagina: 50, nPagina: 1}]}; assert.ok(validateOmieJob(j)); assert.throws(() => validateOmieJob({...j, param: [{...j.param[0], nPagina: 201}]}));});
test('complete envia lease/status sem afirmar sucesso de falha do provedor', async () => {const f = fixture(); assert.deepEqual(await f.worker.omie({action: 'complete', job_id: 'job', lease: 'lease', http_status: 0, retry_after: 0, response: null}), {status: 'uncertain'}); assert.equal(f.calls[0].body.p_lease, 'lease');});
test('rejeita confirmação inválida e resposta excessiva antes de tocar a fila', async () => {const f = fixture(); const b = {action: 'complete', job_id: 'job', lease: 'lease', http_status: 200, retry_after: 0, response: {}}; await assert.rejects(f.worker.omie({...b, http_status: 999})); await assert.rejects(f.worker.omie({...b, response: {large: 'x'.repeat(2_000_000)}})); assert.equal(f.calls.length, 0);});
test('ponte indisponível bloqueia lavanderia antes da reserva', async () => {const f = fixture([item(1)]); f.setReadyError(Error('offline')); await assert.rejects(f.worker.laundry({action: 'dispatch'}), /offline/); assert.equal(f.calls.length, 0); assert.equal(f.queue[0].status, 'queued');});
test('envia no máximo três PDFs reais por ciclo e mantém resto na fila', async () => {const f = fixture([item(1), item(2), item(3), item(4)]); assert.deepEqual(await f.worker.laundry({action: 'dispatch'}), {sent: 3, uncertain: 0, failed: 0}); assert.equal(f.deliveries.length, 3); assert.equal(f.queue[3].status, 'queued'); const sent = f.deliveries[0]; assert.equal(sent.chatId, '5591999999999@c.us'); assert.equal(sent.file.mimetype, 'application/pdf'); const pdf = await PDFDocument.load(Buffer.from(sent.file.data, 'base64')); assert.ok(pdf.getPageCount() >= 1);});
test('erro depois de iniciar envio é incerto e não é repetido no próximo ciclo', async () => {const f = fixture([item(1)]); f.setDeliveryError(Error('synthetic timeout with sensitive detail')); assert.deepEqual(await f.worker.laundry({action: 'dispatch'}), {sent: 0, uncertain: 1, failed: 0}); await f.worker.laundry({action: 'dispatch'}); assert.equal(f.deliveries.length, 1); assert.equal(f.queue[0].status, 'uncertain'); assert.ok(!JSON.stringify(f.calls).includes('sensitive detail'));});
test('PDF inválido falha antes do envio, sem inventar comprovante', async () => {const f = fixture([{...item(1), snapshot: null}]); assert.deepEqual(await f.worker.laundry({action: 'dispatch'}), {sent: 0, uncertain: 0, failed: 1}); assert.equal(f.deliveries.length, 0);});
test('falha de persistência após envio deixa reserva e não reenvia', async () => {const f = fixture([item(1)]); f.setPersistenceError(true); await assert.rejects(f.worker.laundry({action: 'dispatch'}), /database failure/); assert.equal(f.queue[0].status, 'sending'); f.setPersistenceError(false); await f.worker.laundry({action: 'dispatch'}); assert.equal(f.deliveries.length, 1);});
test('receipt funciona com ponte offline e permite reconciliação tardia', async () => {const f = fixture([item(1)]); f.queue[0].status = 'uncertain'; f.setReadyError(Error('offline')); assert.deepEqual(await f.worker.laundry({action: 'receipt', event_id: item(1).id, provider_id: 'verified-provider'}), {status: 'sent'}); assert.equal(f.readyCalls(), 0);});
test('receipt vazio não comprova envio e não aceita evento malformado', async () => {const f = fixture([item(1)]); f.queue[0].status = 'sending'; assert.deepEqual(await f.worker.laundry({action: 'receipt', event_id: item(1).id, provider_id: ''}), {status: 'uncertain'}); await assert.rejects(f.worker.laundry({action: 'receipt', event_id: 'not-uuid', provider_id: 'p'}));});
test('tarefa inválida persistida pela RPC vira erro 422 visível ao n8n', async () => {const worker=createLegacyQueues({ownerId:OWNER,rpc:async()=>({job:null,error:'invalid_job',review_required:true}),ready:async()=>{},deliver:async()=>({provider_id:'p'})});await assert.rejects(worker.omie({action:'claim'}),error=>error.status===422);});
test('prazo de execução bloqueia novas reservas depois de readiness lenta', async () => {const original=Date.now;let time=1000,calls=0;Date.now=()=>time;try{const worker=createLegacyQueues({ownerId:OWNER,rpc:async()=>{calls++;return{item:null};},ready:async()=>{time+=23000;},deliver:async()=>({provider_id:'p'})});assert.deepEqual(await worker.laundry({action:'dispatch'}),{sent:0,uncertain:0,failed:0});assert.equal(calls,0);}finally{Date.now=original;}});
(async () => {let failed = 0; for (const [name, fn] of tests) {try {await fn(); console.log('PASS', name);} catch (error) {failed++; console.error('FAIL', name, error.stack);}} console.log(`${tests.length-failed}/${tests.length} passed`); if (failed) process.exitCode = 1;})();
