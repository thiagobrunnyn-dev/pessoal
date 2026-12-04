/* eslint-disable @typescript-eslint/no-require-imports -- Use the CommonJS transpile harness shared by the backend suites. */
// Página inicial pública: renderiza os componentes reais e confere os acessos, os avisos e os arquivos de imagem.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const React = require('react'), {renderToStaticMarkup} = require('react-dom/server');
const root = path.resolve(__dirname, '..'), cache = {};
// As classes do CSS module viram o próprio nome, para o HTML ficar legível nas conferências.
const styles = new Proxy({}, {get: (_, name) => typeof name === 'string' ? name : undefined});
function load(file) {
  file = path.resolve(root, file);
  if (cache[file]) return cache[file].exports;
  const mod = {exports: {}};
  cache[file] = mod;
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true}}).outputText;
  const req = id => {
    if (id.endsWith('.webp?inline')) return 'data:image/webp;base64,' + fs.readFileSync(path.resolve(path.dirname(file), id.slice(0, -'?inline'.length))).toString('base64');
    if (id.endsWith('.module.css')) return {__esModule: true, default: styles};
    if (id.startsWith('.')) {const target = path.resolve(path.dirname(file), id); return load(target + (path.extname(target) ? '' : fs.existsSync(target + '.tsx') ? '.tsx' : '.ts'));}
    return require(id);
  };
  new Function('require', 'module', 'exports', 'React', js)(req, mod, mod.exports, React);
  return mod.exports;
}
const PublicHome = load('app/public-home.tsx').default;
const SIGN_IN = '/entrar?return_to=%2F';
const html = renderToStaticMarkup(React.createElement(PublicHome, {signInHref: SIGN_IN}));
const links = [...html.matchAll(/<a\b([^>]*)>/g)].map(match => ({href: (match[1].match(/href="([^"]*)"/) || [])[1].replace(/&amp;/g, '&'), target: (match[1].match(/target="([^"]*)"/) || [])[1] || ''}));

const report = [];
function test(name, body) {
  try {body(); report.push([name, true]);}
  catch (error) {report.push([name, false]); console.error('FAIL ' + name + '\n' + (error && error.stack || error));}
}

test('o acesso ao painel continua disponível e sai de dentro de molduras', () => {
  const signIn = links.filter(link => link.href === SIGN_IN);
  assert.equal(signIn.length, 1, 'acesso apenas dentro do menu de três pontos');
  assert.match(html, /<details[^>]*>[\s\S]*Mais opções[\s\S]*Entrar no painel[\s\S]*<\/details>/);
  assert.doesNotMatch(html, /<h3[^>]*>Entrar no painel<\/h3>/);
  for (const link of signIn) assert.equal(link.target, '_top');
});

test('Dia / Noite aparece no cabeçalho e a preferência do site é independente do painel', () => {
  assert.match(html, /<header[\s\S]*aria-pressed="false" aria-label="Modo escuro"[\s\S]*<\/header>/);
  assert.match(html, /data-home-root="true" data-home-theme="light"/);
  assert.doesNotMatch(html, /Dia \/ Noite|Alternar entre Dia e Noite/);
  assert.match(html, /mobiliza-institucional-dia\.webp/);
  assert.match(html, /mobiliza-institucional-noite\.webp/);
  const {HOME_THEME_INIT, HOME_THEME_KEY} = load('app/public-home-theme.ts');
  const {runInNewContext} = require('node:vm');
  for (const [saved, expected] of [['dark', 'dark'], ['light', 'light'], [null, 'light'], ['invalid', 'light']]) {
    const root = {dataset: {homeTheme: 'light'}};
    const document = {currentScript: {parentElement: root}, documentElement: {dataset: {theme: 'dark'}}};
    runInNewContext(HOME_THEME_INIT, {document, localStorage: {getItem: key => {
      assert.equal(key, HOME_THEME_KEY);
      return saved;
    }}});
    assert.equal(root.dataset.homeTheme, expected);
    assert.equal(document.documentElement.dataset.theme, 'light', 'isolamento do CSS global mantido');
  }
  const fallback = {dataset: {homeTheme: 'light'}};
  runInNewContext(HOME_THEME_INIT, {document: {currentScript: {parentElement: fallback}, documentElement: {dataset: {}}}, localStorage: {getItem() {throw new Error('blocked');}}});
  assert.equal(fallback.dataset.homeTheme, 'light');
  const css = fs.readFileSync(path.join(root, 'app/public-home.module.css'), 'utf8');
  for (const line of css.split('\n').slice(css.split('\n').findIndex(line => line.includes('Independent theme')))) {
    if (line.includes('[data-home-theme=dark]')) assert.match(line, /\.home\[data-home-theme=dark\]/);
  }
});

test('no celular, a logo e os dois controles ficam na mesma faixa', () => {
  const head = html.match(/<header[\s\S]*?<\/header>/)[0];
  assert.match(head, /class="brand"[\s\S]*class="headerControls"[\s\S]*class="homeThemeSwitch"[\s\S]*class="teamMenu"/);
  assert.match(head, /class="mobileNavLinks"[\s\S]*href="#solucoes"[\s\S]*Entrar no painel/);
  assert.doesNotMatch(head, /Abrir menu|Fechar menu/);
  const css = fs.readFileSync(path.join(root, 'app/public-home.module.css'), 'utf8').split('Mobile masthead:')[1];
  assert.match(css, /\.header\{[^}]*display:flex;justify-content:space-between;align-items:center/);
  const allCss = fs.readFileSync(path.join(root, 'app/public-home.module.css'), 'utf8');
  assert.match(allCss, /\.teamMenu\{[^}]*margin-block:0/, 'override global details margin');
  assert.match(css, /\.homeThemeSwitch,\.teamMenu>summary\{[^}]*width:44px;height:44px;[^}]*margin:0;padding:0/);
});
test('a página pública não divulga o portal da operação nem os formulários internos', () => {
  assert.doesNotMatch(html, /Portal da operação|portal-title|#solicitacoes|\/formularios\//i);
});

test('todo link aponta para a própria página, o login do painel ou o contato comercial', () => {
  for (const link of links) assert.ok(link.href === SIGN_IN || link.href.startsWith('#') || link.href === 'https://wa.me/5511999990000', link.href);
  const anchors = new Set(links.filter(link => link.href.startsWith('#')).map(link => link.href.slice(1)));
  for (const id of anchors) assert.match(html, new RegExp(`id="${id}"`), 'âncora sem destino: ' + id);
});

test('os avisos de ilustração, demonstração e contato estão escritos', () => {
  assert.match(html, /Imagens geradas por IA; não são instalações reais\./);
  assert.match(html, /não possui IA conectada/);
  assert.match(html, /Sem IA conectada, sistemas integrados, atendimento real ou envio de dados\./);
  assert.doesNotMatch(html, /PRÉVIA PARA REVISÃO|Nesta prévia|Esta prévia/);
});

test('o contato mantém o WhatsApp comercial e retira o formulário de resumo', () => {
  assert.doesNotMatch(html, /<form\b|Preparar um resumo|Preparar resumo|nenhuma mensagem é enviada por esta página/);
  assert.match(html, /Converse com nossa equipe/);
  assert.match(html, /Nossa equipe comercial ajuda você/);
  assert.ok(links.some(link => link.href === "https://wa.me/5511999990000" && link.target === "_blank"));
});

test('as três cenas usam arquivos que existem e textos alternativos', () => {
  const images = [...html.matchAll(/<img\b[^>]*src="([^"]+)"[^>]*alt="([^"]*)"/g)].map(match => ({src: match[1], alt: match[2]}));
  const scenes = images.filter(image => image.src.startsWith('/home/'));
  assert.equal(scenes.length, 3);
  for (const image of images) {
    if (image.src.startsWith('/home/')) {
      const {serveHomeImage} = load('build/home-images.ts');
      const response = serveHomeImage(new Request('https://mobilizafacilities.com.br' + image.src, {method: 'HEAD'}));
      assert.equal(response?.status, 200, image.src);
      assert.equal(response.headers.get('content-type'), 'image/webp');
      assert.equal(response.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    } else {
      assert.ok(fs.existsSync(path.join(root, 'public', image.src)), image.src);
    }
    assert.ok(image.alt.length > 5, image.src);
  }
  // Nenhum vídeo é pedido enquanto não houver arquivo configurado.
  assert.doesNotMatch(html, /<video\b/);
  const headers = fs.readFileSync(path.join(root, 'public/_headers'), 'utf8');
  assert.ok(!headers.includes('\r'), 'public/_headers must use LF line endings');
  assert.match(headers, /\/home\/\*\n\s+Cache-Control: public, max-age=31536000, immutable/);
});

test('os sete cartões de solução mantêm um caminho para o contato', () => {
  const cards = [...html.matchAll(/<a href="#contato" class="cardContact" aria-label="Tenho interesse: ([^"]+)"/g)];
  assert.deepEqual(cards.map(card => card[1]), ['Hospedagem corporativa', 'Lavanderia industrial', 'Manutenção predial', 'Áreas verdes', 'Climatização e refrigeração', 'Serviços elétricos', 'Manutenção de equipamentos']);
});

test('a impressão mostra todas as seções, mesmo sem ter rolado a página', () => {
  const css = fs.readFileSync(path.join(root, 'app/public-home.module.css'), 'utf8');
  // As seções entram com opacidade 0 até serem vistas; no papel isso precisa ser desfeito.
  assert.match(css, /\.home\[data-motion=ready\] \[data-reveal\]\{opacity:0;/);
  const print = css.slice(css.lastIndexOf('@media print{'));
  assert.match(print, /\.home\[data-motion=ready\] \[data-reveal\]\{opacity:1!important;transform:none!important\}/);
  assert.match(print, /print-color-adjust:exact/);
  assert.match(print, /animation:none!important;transition:none!important/);
});

test('a trajetória apresenta estados e clientes sem afirmar contratos ativos', () => {
  for (const state of ['Pará','Maranhão','Minas Gerais','Goiás']) assert.ok(html.includes(state));
  for (const client of ['Geosol','Grupo Geopar','Layne do Brasil','Komatsu','Priner','Conorte','DrillGeo Sondagens','Milplan Engenharia','RIP','MIP Engenharia','Empa','Sotreq','Construtora Barbosa Mello','Rumo Engenharia','Civil Master','Andrade Gutierrez','Construtora Ápia']) assert.ok(html.includes(client), client);
  assert.match(html, /não representa necessariamente contratos ativos/);
});

console.log(JSON.stringify({passed: report.filter(item => item[1]).length, total: report.length}));
if (report.some(item => !item[1])) process.exitCode = 1;
