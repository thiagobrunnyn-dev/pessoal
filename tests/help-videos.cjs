/* eslint-disable @typescript-eslint/no-require-imports -- Use the CommonJS transpile harness shared by the backend suites. */
// Vídeos de ajuda ("Ver como funciona"): escolha por tela, arquivos publicados e botão nos cabeçalhos.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
function load(file, stubs = {}) {
  const js = ts.transpileModule(read(file), {fileName: file, compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true}}).outputText;
  const mod = {exports: {}};
  new Function('require', 'module', 'exports', js)(id => id in stubs ? stubs[id] : require(id), mod, mod.exports);
  return mod.exports;
}
const {HELP_VIDEOS, helpVideoFor, helpVideoLength} = load('lib/help-videos.ts');
// Approved MP4 bytes introduced by Site commit c25a94c. Unlike SVG source text,
// video is binary: do not normalize or rewrite it when repairing the harness.
const VIDEO_SHA256 = {
  '/ajuda/01-visao-geral.mp4': 'df6d3de656fd77e2b94e44f5f33005d4390c39e28bab86833c4c36cf9d3ceac8',
  '/ajuda/02-imoveis-hospedagem.mp4': 'b1deedf881132727dd055304cc593025468726b7cf019fe3ac09e447168d6b76',
  '/ajuda/03-vistorias-laudos.mp4': 'bc7b0cb796e819cb67adcaa9bea1441678654de7663b4cf98a6b52c78f663f85',
  '/ajuda/04-solicitacoes-servicos.mp4': '751ac7585efc0852179c8d92e46ba31be5d4c705dfe764b8a3875af679876bb7',
  '/ajuda/05-modulos-acessos.mp4': 'ae94fdbcf49795c8ed5fdd1cef01916b97574668eb7f5f8b3c8803ef847840bd',
  '/ajuda/06-dia-ou-noite.mp4': '441c57f04f59220ee1d0359a1f7f406d7193fb3ba9c58f45b42d093d458fab78',
};

const report = [];
function test(name, body) {
  try {body(); report.push([name, true]);}
  catch (error) {report.push([name, false]); console.error('FAIL ' + name + '\n' + (error && error.stack || error));}
}

test('cada tela abre o vídeo do seu módulo', () => {
  const id = pathname => helpVideoFor(pathname).id;
  assert.equal(id('/'), 'visao-geral');
  assert.equal(id('/imoveis'), 'imoveis-hospedagem');
  assert.equal(id('/imoveis/'), 'imoveis-hospedagem');
  assert.equal(id('/imoveis/importar'), 'imoveis-hospedagem');
  assert.equal(id('/ocupacao'), 'imoveis-hospedagem');
  assert.equal(id('/imoveis/5eedda7a-0003-4000-8000-000000000002'), 'vistorias-laudos');
  assert.equal(id('/servicos-laudos'), 'vistorias-laudos');
  assert.equal(id('/solicitacoes'), 'solicitacoes-servicos');
  assert.equal(id('/ordens'), 'solicitacoes-servicos');
  assert.equal(id('/hoje'), 'solicitacoes-servicos');
  assert.equal(id('/cadastros'), 'modulos-acessos');
  assert.equal(id('/equipe'), 'modulos-acessos');
});

test('tela sem vídeo próprio, ou caminho ausente, abre a visão geral', () => {
  for (const pathname of ['/whatsapp', '/configuracoes', '/imoveisx', '/ordens/qualquer', '', null, undefined]) assert.equal(helpVideoFor(pathname).id, 'visao-geral', String(pathname));
});

test('lista: identificadores únicos, rotas sem repetição e duração legível', () => {
  assert.equal(new Set(HELP_VIDEOS.map(video => video.id)).size, HELP_VIDEOS.length);
  const routes = HELP_VIDEOS.flatMap(video => video.routes);
  assert.equal(new Set(routes).size, routes.length);
  for (const video of HELP_VIDEOS) {
    assert.ok(video.title && video.summary, video.id);
    assert.ok(Number.isInteger(video.seconds) && video.seconds > 0 && video.seconds < 120, video.id);
  }
  assert.equal(helpVideoLength(19), '0:19');
  assert.equal(helpVideoLength(9), '0:09');
  assert.equal(helpVideoLength(75), '1:15');
});

test('cada vídeo da lista existe em public/ajuda, é MP4 e é leve', () => {
  for (const video of HELP_VIDEOS) {
    assert.match(video.file, /^\/ajuda\/[a-z0-9-]+\.mp4$/);
    const bytes = fs.readFileSync(path.join(root, 'public', video.file));
    assert.equal(require('node:crypto').createHash('sha256').update(bytes).digest('hex'), VIDEO_SHA256[video.file], video.file + ': mídia aprovada alterada');
    // Caixa "ftyp" no início: é um MP4 de verdade, com o índice na frente para tocar sem baixar tudo.
    assert.equal(bytes.subarray(4, 8).toString('latin1'), 'ftyp', video.file);
    assert.ok(bytes.indexOf(Buffer.from('moov')) < bytes.indexOf(Buffer.from('mdat')), video.file + ': índice depois dos dados');
    assert.ok(bytes.length < 3 * 1024 * 1024, video.file + ' passa de 3 MB');
  }
  const published = fs.readdirSync(path.join(root, 'public/ajuda')).sort();
  assert.deepEqual(published, HELP_VIDEOS.map(video => video.file.slice('/ajuda/'.length)).sort());
});

test('o botão está no cabeçalho das telas internas e no da visão geral, e some na impressão', () => {
  // The shared header owns both buttons; the shell and overview both render it.
  assert.match(read('app/components/app-shell.tsx'), /import HubHeader from '\.\/hub-header'/);
  assert.match(read('app/components/app-shell.tsx'), /<HubHeader[^>]+passwordSession=\{passwordSession\} logoutFirst\/>/);
  assert.match(read('app/hub.tsx'), /import HubHeader from '\.\/components\/hub-header'/);
  assert.match(read('app/hub.tsx'), /<HubHeader[^>]+passwordSession=\{passwordSession\}\/>/);
  assert.match(read('app/components/hub-header.tsx'), /<HelpVideoButton\/>\s*<ThemeToggle\/>/);
  const React = require('react'), {renderToStaticMarkup} = require('react-dom/server');
  const stubButton = className => () => React.createElement('button', {className}, className);
  const {default: HubHeader} = load('app/components/hub-header.tsx', {
    './admin-menu': {__esModule: true, default: () => null},
    './hub-navigation': {__esModule: true, default: () => null},
    './password-sign-out': {__esModule: true, default: () => null},
    './help-video': {__esModule: true, default: stubButton('help-video-button')},
    './theme-toggle': {__esModule: true, default: stubButton('theme-toggle')},
  });
  const header = renderToStaticMarkup(React.createElement(HubHeader, {displayName: 'QA', accessTitle: 'Gestão', regional: false, canManageAccess: true, passwordSession: false}));
  assert.match(header, /<header[^>]*>[\s\S]*class="help-video-button"[\s\S]*class="theme-toggle"[\s\S]*<\/header>/);
  assert.equal((header.match(/class="help-video-button"/g) || []).length, 1);
  assert.equal((header.match(/class="theme-toggle"/g) || []).length, 1);
  const component = read('app/components/help-video.tsx');
  // O arquivo só é pedido depois do clique: o vídeo fica dentro da janela, que só existe aberta.
  assert.match(component, /\{video && \(\s*<dialog/);
  assert.match(component, /className="help-video-button"/);
  assert.match(component, /Demonstração com dados fictícios/);
  assert.match(read('app/theme.css'), /@media print\{[\s\S]*\.theme-toggle,\.help-video-button\{display:none\}/);
  assert.match(read('public/_headers'), /\/ajuda\/\*\n\s+Cache-Control: public, max-age=86400/);
});

console.log(JSON.stringify({passed: report.filter(item => item[1]).length, total: report.length}));
if (report.some(item => !item[1])) process.exitCode = 1;
