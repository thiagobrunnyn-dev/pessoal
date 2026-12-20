const assert = require('node:assert/strict');
const fs = require('node:fs');
const postcss = require('postcss');
const css = postcss.parse(fs.readFileSync('app/executive-system.css','utf8'));
const theme = css.nodes.at(-1);
assert.equal(theme.type,'atrule');
assert.equal(theme.params,'screen');
theme.walkRules(rule => {
 for (const selector of rule.selectors) {
  assert(selector.startsWith(':root[data-theme=dark] .hub-workspace.executive-design'), selector);
  assert.doesNotMatch(selector, /hub-compact-header|hub-sidebar|brand|\[data-home-root\]/);
 }
});
const backdrop = theme.nodes[0];
assert.match(backdrop.selector,/\.app-workspace,\.hub-overview-home/);
for (const name of ['base','start','end','panel','inset','line']) assert(backdrop.nodes.some(n=>n.prop==='--mobiliza-content-'+name));
assert(backdrop.nodes.some(n=>n.prop==='background' && n.value.startsWith('linear-gradient')));
const surface = theme.nodes.find(r=>r.selector?.includes('.operational-pdf-skin'));
assert(surface.nodes.some(n=>n.prop==='background'&&n.value==='transparent'));
assert(surface.nodes.some(n=>n.prop==='--op-card'&&n.value==='var(--mobiliza-content-panel)'));
for (const path of ['app/hub.tsx','app/components/app-shell.tsx']) assert.match(fs.readFileSync(path,'utf8'), /import ['"].*executive-system\.css['"]/);
const L = hex => { const [r,g,b] = hex.match(/../g).map(x => parseInt(x,16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4); return .2126*r + .7152*g + .0722*b; };
for (const ink of ['edf2fa','bfcce1','b8cbd5','b7cbd4']) for (const bg of backdrop.nodes.filter(n=>/--mobiliza-content-(?:start|end|base|panel|inset)/.test(n.prop??'')).map(n=>n.value.slice(1))) assert((L(ink)+.05)/(L(bg)+.05)>=4.5, ink+' on '+bg);
console.log('PASS: authentic dashboard shell and workspaces, readable matte dark palette, logo/light mode/print untouched');
