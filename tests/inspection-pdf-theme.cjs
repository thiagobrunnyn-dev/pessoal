const assert=require('node:assert/strict'),fs=require('node:fs');const css=fs.readFileSync('app/components/property-pdf-imports.css','utf8');
function palette(selector){const start=css.indexOf(selector);assert(start>=0);const body=css.slice(start,css.indexOf('}',start));return Object.fromEntries([...body.matchAll(/--pdf-([a-z-]+):(#\w+)/g)].map(m=>[m[1],m[2]]));}
const light=palette('html .pdf-import-dialog,html[data-theme=light]'),dark=palette('html[data-theme=dark] .pdf-import-dialog{');
function lum(hex){const c=hex.slice(1).match(/../g).map(n=>parseInt(n,16)/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;}
function contrast(a,b){const x=lum(a),y=lum(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
for(const p of [light,dark]){for(const [fg,bg]of [['text','bg'],['muted','bg'],['text','control'],['muted','control'],['text','soft'],['muted','soft'],['error','error-bg'],['note','note-bg']])assert(contrast(p[fg],p[bg])>=4.5,`${fg}/${bg} insufficient`);assert(contrast('#ffffff',p.action)>=4.5);assert(contrast(p.focus,p.bg)>=3);}
for(const rule of ['color-scheme:dark','color-scheme:light','-webkit-text-fill-color:var(--pdf-text)','.confirm span','.field span','summary',':focus-visible','::file-selector-button'])assert(css.includes(rule));
const appended=css.slice(css.indexOf('/* Portal dialog:'));for(const block of appended.split('}')){const selector=block.slice(0,block.indexOf('{'));if(selector.includes('{'))continue;if(selector.trim()&&!selector.startsWith('\n/*'))assert(selector.includes('.pdf-import-dialog'),'Unscoped theme mutation');}
console.log('PASS scoped PDF modal light/dark text/control/error/button contrast ≥4.5:1; focus ≥3:1; iOS text fill + native color scheme explicit.');
