import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('.');
const dist = path.join(root, 'dist');
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

// 1. Bundle JS avec esbuild
const res = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2020'],
  outfile: path.join(dist, 'app.js'),
  metafile: true,
});
const hash = Date.now().toString(36).slice(-7);
fs.renameSync(path.join(dist, 'app.js'), path.join(dist, 'app.' + hash + '.js'));

// 2. HTML + styles + assets statiques
const tpl = fs.readFileSync('index.template.html', 'utf8');
fs.writeFileSync(path.join(dist, 'index.html'), tpl.replace(/__BUILD_HASH__/g, hash).replace('app.js?v=', 'app.' + hash + '.js?v='));

function copyDir(src, dst) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}
copyDir('public', dist);
fs.renameSync(path.join(dist, 'styles.css'), path.join(dist, 'styles.' + hash + '.css'));

// Crédits & licences aussi dans /CREDITS.txt
fs.writeFileSync(path.join(dist, 'CREDITS.txt'), fs.readFileSync('CREDITS.txt', 'utf8'));
fs.writeFileSync(path.join(dist, 'avatars', 'LICENSE-ROCKETBOX.md'), fs.readFileSync('public/avatars/LICENSE-ROCKETBOX.md', 'utf8'));

function duBytes(dir) {
  let sum = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    sum += e.isDirectory() ? duBytes(p) : fs.statSync(p).size;
  }
  return sum;
}
console.log('BUILD OK', hash, 'app.js bytes:', fs.statSync(path.join(dist, 'app.' + hash + '.js')).size);
console.log('DIST TOTAL BYTES:', duBytes(dist), 'MiB:', (duBytes(dist) / 1048576).toFixed(2), 'MB:', (duBytes(dist) / 1e6).toFixed(2));
