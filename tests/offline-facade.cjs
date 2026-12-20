// Node 22.23+ na raiz do projeto: node tests/offline-facade.cjs
// Tela real (hooks simulados), POST e GET reais, DB e bucket em memória. Sem rede.
require('./in-memory-service-harness.cjs')('integrations.cjs', 'const report=[]', async function fachada() {
  const {harness} = require('./request-hooks-harness.cjs');
  const {crc32, deflateSync} = require('node:zlib');
  const photoPost = load('app/api/property-front-photo/route.ts').POST;
  const photoGet = load('app/api/property-front-photo/[id]/route.ts').GET;
  const details = load('app/api/property-location/route.ts').GET;
  const origin = 'https://qa.example';
  const propertyId = randomUUID();
  run('INSERT INTO properties(id,owner_id,name,address,state_code,created_at) VALUES(?,?,?,?,?,?)',
    propertyId, OWNER, 'Synthetic photo property', 'Synthetic address', 'PA', '2026-01-01');

  // PNG RGB de 320 x 240 sem metadados, para comparar bytes antes e depois da higienização.
  const uint = v => {const b = Buffer.alloc(4); b.writeUInt32BE(v); return b;};
  const chunk = (name, data) => {
    const contents = Buffer.concat([Buffer.from(name), data]);
    return Buffer.concat([uint(data.length), contents, uint(crc32(contents))]);
  };
  const pixels = Buffer.alloc(240 * (1 + 320 * 3));
  let n = 0;
  for (let y = 0; y < 240; y++) {
    pixels[n++] = 0;
    for (let x = 0; x < 320; x++) {
      pixels[n++] = x; pixels[n++] = y; pixels[n++] = (x ^ y);
    }
  }
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([uint(320), uint(240), Buffer.from([8,2,0,0,0])])),
    chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
  const file = new File([png], 'synthetic.png', {type: 'image/png'});
  const digest = createHash('sha256').update(png).digest('hex');
  const traces = [];
  const sheet = async () => {
    const res = await details(new Request(origin + '/api/property-location?id=' + propertyId));
    assert.equal(res.status, 200);
    return res.json();
  };
  let row = await sheet(), updates = 0;
  assert.equal(row.front_photo, null);
  const form = () => harness('app/components/property-front-photo-card.tsx',
    {data: row, onSaved: async () => {updates++; row = await sheet();}}, 'default');
  const ui = form(), stale = form();
  ui.button('Adicionar foto da fachada').props.onClick();
  ui.flush();
  const picker = view => view.find(node => typeof node.props.preparePhoto === 'function')[0].props;
  picker(ui).onChange(file);
  ui.flush();
  const submit = () => ui.button('Salvar foto da fachada').props.onClick();
  const count = () => get('SELECT COUNT(*) n FROM property_front_photo_assets').n;
  const send = async (label, index) => {
    const {url, init} = ui.requests[index];
    assert.equal(url, '/api/property-front-photo');
    assert.equal(init.body.get('request_id'), ui.requests[0].init.body.get('request_id'));
    assert.equal(init.body.get('property_id'), propertyId);
    assert.deepEqual(Buffer.from(await init.body.get('front_photo').arrayBuffer()), png);
    const start = performance.now();
    const res = await photoPost(new Request(origin + url, {...init, headers: {origin}}));
    const body = await res.clone().json();
    traces.push({label, status:res.status, ms:Math.round(performance.now()-start),
      alreadySaved:body.alreadySaved, rows:count(), objects:pdfObjects.size});
    assert.equal(res.status, 200);
    assert.equal(body.id, propertyId);
    return {res, body};
  };

  // 1. Rede caiu antes de atingir o servidor. Não deve haver gravação nem ação oculta.
  const offline = submit();
  ui.flush();
  assert.ok(ui.button('Enviando foto…').props.disabled);
  ui.reject(0, new TypeError('Offline'));
  await offline;
  await ui.settle();
  assert.match(ui.words, /A foto selecionada foi mantida/);
  assert.equal(picker(ui).file, file);
  assert.equal(count(), 0);
  assert.equal(pdfObjects.size, 0);
  traces.push({label:'offline', rows:count(), objects:pdfObjects.size, formRetained:true});
  ui.dispatch('online', {});
  ui.dispatch('online', {});
  ui.timers();
  assert.equal(ui.requests.length, 2, 'uma única retomada após reconexão');

  // 2. Retomada automática, servidor confirmou a gravação mas cliente perdeu a resposta.
  assert.equal(ui.requests.length,2);
  const first = await send('commit/lost-response',1);
  assert.equal(first.body.alreadySaved, false);
  ui.reject(1, new TypeError('Network connection lost'));
  await ui.settle();
  await ui.settle();
  assert.match(ui.words, /A foto selecionada foi mantida/);
  assert.equal(picker(ui).file, file);
  assert.equal(ui.button('Salvar foto da fachada').props.disabled, false);
  assert.equal(updates, 0);
  assert.equal(count(), 1);
  assert.equal(pdfObjects.size, 1);
  let warned = false;
  ui.dispatch('beforeunload', {preventDefault(){warned=true;}});
  assert.equal(warned, true);

  // 3. Repetir no mesmo formulário retorna o vínculo anterior sem criar nova foto.
  const retry = submit();
  const replay = await send('retry',2);
  assert.equal(replay.body.alreadySaved, true);
  assert.equal(replay.body.front_photo.id, first.body.front_photo.id);
  ui.requests[2].resolve(replay.res);
  await retry;
  await ui.settle();
  assert.match(ui.words, /Envio já registrado/);
  assert.equal(updates, 1);
  assert.equal(row.revision, 1);
  assert.equal(row.front_photo.id, first.body.front_photo.id);
  assert.equal(count(), 1);
  assert.equal(pdfObjects.size, 1);
  const asset = get('SELECT property_id, size, sha256 FROM property_front_photo_assets');
  assert.equal(asset.property_id, propertyId);
  assert.equal(asset.size, png.length);
  assert.equal(asset.sha256, digest);
  assert.deepEqual(Buffer.from([...pdfObjects.values()][0]), png);
  ui.unmount();

  const start = performance.now();
  const photo = await photoGet(new Request(origin + row.front_photo.path),
    {params:Promise.resolve({id:row.front_photo.id})});
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get('Content-Type'), 'image/png');
  assert.match(photo.headers.get('Cache-Control'), /no-store/);
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()), png);
  traces.push({label:'readback', status:photo.status, ms:Math.round(performance.now()-start), bytes:png.length, digest});

  // 4. Novo envio ainda não gravado. Sair e reabrir não recupera o anexo pendente.
  const edit = form();
  edit.button('Trocar foto da fachada').props.onClick(); edit.flush();
  picker(edit).onChange(file); edit.flush();
  edit.unmount();
  const reopened = form();
  reopened.button('Trocar foto da fachada').props.onClick(); reopened.flush();
  assert.equal(picker(reopened).file, null);
  assert.equal(reopened.find(el=>el.type==='img')[0].props.src, row.front_photo.path);
  reopened.unmount();

  // 5. Um formulário aberto antes da gravação não pode adotar outra revisão
  // apenas porque a ficha foi atualizada e o usuário mudou a observação.
  const changeReason = (view, value) => {
    view.find(node => node.type === 'input')[0].props.onChange({target:{value}});
    view.flush();
  };
  const sendFrom = view => view.button('Salvar foto da fachada').props.onClick();
  const loseResponse = async view => {
    const attempt = sendFrom(view);
    view.flush();
    view.reject(0, new TypeError('Offline'));
    await attempt;
    await view.settle();
    assert.equal(picker(view).file, file);
  };
  stale.button('Adicionar foto da fachada').props.onClick(); stale.flush();
  picker(stale).onChange(file); stale.flush();
  await loseResponse(stale);
  stale.setProps({data:row});
  changeReason(stale, 'Observação alterada');
  stale.dispatch('online', {});
  assert.equal(stale.requests.length, 1, 'editar cancela a retomada anterior');
  const changed = sendFrom(stale);
  const {url,init} = stale.requests[1];
  const original = stale.requests[0].init.body;
  assert.notEqual(init.body.get('request_id'), original.get('request_id'));
  assert.equal(init.body.get('expected_revision'), original.get('expected_revision'));
  const refusal = await photoPost(new Request(origin+url, {...init,headers:{origin}}));
  assert.equal(refusal.status, 409);
  stale.requests[1].resolve(refusal);
  await changed; await stale.settle(); stale.dispatch('online', {});
  assert.equal(picker(stale).file, file);
  assert.equal(stale.requests.length, 2, '409 não deve iniciar nova tentativa');
  assert.equal((await sheet()).revision, 1);
  assert.equal(count(), 1); assert.equal(pdfObjects.size, 1);
  stale.unmount();
  traces.push({label:'reason-after-refresh', status:refusal.status, rows:count(), objects:pdfObjects.size});

  // 6. Cancelar com confirmação antes de reconectar remove a tentativa pendente.
  function replacement(){
    const view = form();
    view.button('Trocar foto da fachada').props.onClick(); view.flush();
    picker(view).onChange(file); view.flush();
    changeReason(view, 'Atualizar imagem');
    return view;
  }
  const cancelled = replacement();
  await loseResponse(cancelled);
  cancelled.confirm(true);
  cancelled.button('Cancelar').props.onClick(); cancelled.flush();
  cancelled.dispatch('online', {});
  cancelled.button('Trocar foto da fachada').props.onClick(); cancelled.flush();
  cancelled.dispatch('online', {});
  assert.equal(picker(cancelled).file, null);
  assert.equal(cancelled.requests.length, 1);
  cancelled.unmount();
  traces.push({label:'cancel-before-online', retries:cancelled.requests.length-1});

  // 7. Uma resposta 200 de outra ficha nunca confirma esta foto.
  const wrong = replacement();
  const sent = sendFrom(wrong);
  wrong.resolve(0, {...first.body,id:randomUUID()});
  await sent; await wrong.settle(); wrong.dispatch('online', {});
  assert.equal(updates, 1);
  assert.equal(picker(wrong).file, file);
  assert.equal(wrong.requests.length, 1);
  assert.match(wrong.words, /Erro no envio/);
  wrong.unmount();
  traces.push({label:'wrong-confirmation', status:200, accepted:false});
  console.log(JSON.stringify(traces));
  console.log('PASS — uma linha, uma revisão, um objeto. Foto idêntica. Arquivo pendente mantido na janela, uma retomada automática enquanto aberta, sem restauração após fechar.');
});
