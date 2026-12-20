const assert = require('node:assert/strict');
const {test} = require('node:test');

const adapter = import('../n8n-mobiliza/ninna-inbound.mjs');
const group = '123456789012345@g.us';
const bot = '5594990000000@c.us';
const direct = '123456789012345@lid';
const config = {session: 'qa', groupIds: [group], botIds: [bot], allowDirect: true, wahaOrigin: 'https://waha.example.test'};
function inbound(from, fields = {}) {
  return {event: 'message', session: 'qa', payload: {id: 'false_qa_001', from, fromMe: false, ...fields}};
}

test('a group needs both the approved chat and a real mention', async () => {
  const {normalizeNinnaInbound: normalize} = await adapter;
  assert.equal(normalize(inbound(group, {body: '@Ninna, ajuda'}), config), null);
  assert.equal(normalize(inbound('123456789012346@g.us', {body: 'Ajuda', mentionedIds: [bot]}), config), null);
  assert.equal(normalize(inbound(group, {body: 'Ajuda', mentions: ['1594990000000@c.us']}), config), null);
  const message = normalize(inbound(group, {body: 'Ajuda', _data: {mentionedJidList: ['5594990000000@s.whatsapp.net']}}), config);
  assert.equal(message.kind, 'text');
  assert.equal(message.chatId, group);
  assert.equal(message.sender, null);
});

test('preserves the exact direct chat and ignores other sessions, deliveries, and messages sent by the bot', async () => {
  const {normalizeNinnaInbound: normalize} = await adapter;
  const message = inbound(direct, {body: 'Ajuda'});
  assert.equal(normalize(message, config).chatId, direct);
  assert.equal(normalize(message, {...config, allowDirect: false}), null);
  assert.equal(normalize({...message, session: 'different'}, config), null);
  assert.equal(normalize({...message, event: 'message.ack'}, config), null);
  assert.equal(normalize(inbound(direct, {body: 'Resposta', fromMe: true}), config), null);
  assert.equal(normalize(inbound(direct, {body: 'Resposta', source: 'api'}), config), null);
});

test('recognizes audio, photo and location without arbitrary downloads or unsupported files', async () => {
  const {normalizeNinnaInbound: normalize} = await adapter;
  const media = (mimetype, url) => ({hasMedia: true, media: {mimetype, url}});
  assert.equal(normalize(inbound(direct, media('audio/ogg; codecs=opus', config.wahaOrigin + '/api/files/qa/a.ogg')), config).filePath, '/api/files/qa/a.ogg');
  for (const url of ['http://127.0.0.1/api/files/a.jpg', 'https://outside.example.test/api/files/a.jpg', config.wahaOrigin + '/api/sessions', config.wahaOrigin + '/api/files/a.jpg?x=1', config.wahaOrigin + '/api/files/%2e%2e%2fsessions']) {
    const photo = normalize(inbound(direct, media('image/jpeg', url)), config);
    assert.equal(photo.kind, 'photo');
    assert.equal(photo.filePath, null);
  }
  assert.equal(normalize(inbound(direct, media('application/pdf', config.wahaOrigin + '/api/files/a.pdf')), config), null);
  assert.deepEqual(normalize(inbound(direct, {location: {latitude: 0, longitude: -49.5}}), config).location, {latitude: 0, longitude: -49.5});
  assert.equal(normalize(inbound(direct, {location: {latitude: 91, longitude: 0}}), config), null);
});

test('the generated Code node keeps the tested behavior on authenticated webhook items', async () => {
  const {buildNinnaInboundCode} = await adapter;
  const execute = new Function('$input', buildNinnaInboundCode(config));
  const result = execute({all: () => [{json: {body: inbound(group, {body: 'Sem menção'})}}, {json: inbound(direct, {body: 'Chamado'})}]});
  assert.equal(result.length, 1);
  assert.equal(result[0].json.text, 'Chamado');
});
