// Exact same-origin PDF.js code/worker, never fetched from a CDN at runtime.
import {createRequire} from 'node:module';
import {readFile,mkdir,copyFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
const require=createRequire(import.meta.url),root=dirname(require.resolve('pdfjs-dist/package.json'));
const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
if(pkg.version!=='6.5.438')throw new Error('PDF.js version mismatch; expected pinned 6.5.438.');
const out=join(process.cwd(),'public/vendor/inspection-pdfjs-6.5.438');await mkdir(out,{recursive:true});
for(const name of ['pdf.min.mjs','pdf.worker.min.mjs'])await copyFile(join(root,'legacy/build',name),join(out,name));
await copyFile(join(root,'LICENSE'),join(out,'LICENSE'));
console.log('Prepared pinned same-origin PDF text extraction assets.');
