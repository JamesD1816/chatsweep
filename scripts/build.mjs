// npm run build -> dist/chatsweep/ (unpacked), dist/chatsweep.zip (Chrome/Edge), dist/chatsweep-firefox.zip
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import JSZip from 'jszip';

const out = 'dist/chatsweep';
rmSync('dist', { recursive: true, force: true });
mkdirSync(out + '/vendor', { recursive: true });
cpSync('src', out, { recursive: true });
cpSync('node_modules/jszip/dist/jszip.min.js', out + '/vendor/jszip.min.js');
cpSync('node_modules/extpay/dist/ExtPay.js', out + '/vendor/ExtPay.js');
if (!existsSync(out + '/icons/128.png')) { console.error('Missing icons. Run: npm run assets'); process.exit(1); }

const manifest = JSON.parse(readFileSync('src/manifest.json', 'utf8'));
const files = d => readdirSync(d).flatMap(f => statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]);

async function zip(name, mf) {
  const z = new JSZip();
  for (const f of files(out)) {
    const rel = relative(out, f).replace(/\\/g, '/');
    z.file(rel, rel === 'manifest.json' ? JSON.stringify(mf, null, 2) : readFileSync(f));
  }
  writeFileSync('dist/' + name, await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  console.log('built dist/' + name);
}

await zip('chatsweep.zip', manifest);
// Firefox: event-page background instead of a service worker, plus a gecko id.
const ff = structuredClone(manifest);
ff.background = { scripts: ['vendor/ExtPay.js', 'background.js'] };
ff.browser_specific_settings = { gecko: { id: 'chatsweep@jamesd1816.github.io', strict_min_version: '115.0', data_collection_permissions: { required: ['none'] } } };
ff.name = 'ChatSweep: Bulk Delete for Grok & ChatGPT'; // Firefox max 45 chars
await zip('chatsweep-firefox.zip', ff);
