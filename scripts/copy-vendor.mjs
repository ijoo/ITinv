// Salin file Bootstrap, Remix Icon, dan SweetAlert2 dari node_modules ke public/assets/vendor (dipakai halaman
// sebagai <link>/<script> biasa, sama seperti versi PHP). Dijalankan otomatis sebelum dev dan build.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public/assets/vendor');
const files = {
  'bootstrap/dist/css/bootstrap.min.css': 'bootstrap/bootstrap.min.css',
  'bootstrap/dist/js/bootstrap.bundle.min.js': 'bootstrap/bootstrap.bundle.min.js',
  'remixicon/fonts/remixicon.css': 'remixicon/remixicon.css',
  'remixicon/fonts/remixicon.woff2': 'remixicon/remixicon.woff2',
  'remixicon/fonts/remixicon.woff': 'remixicon/remixicon.woff',
  'remixicon/fonts/remixicon.ttf': 'remixicon/remixicon.ttf',
  'remixicon/fonts/remixicon.eot': 'remixicon/remixicon.eot',
  'remixicon/fonts/remixicon.svg': 'remixicon/remixicon.svg',
  'sweetalert2/dist/sweetalert2.all.min.js': 'sweetalert2/sweetalert2.all.min.js',
};
for (const [from, to] of Object.entries(files)) {
  mkdirSync(dirname(join(out, to)), { recursive: true });
  cpSync(join(root, 'node_modules', from), join(out, to));
}
// Satu file per jenis halaman, supaya urutan muat pasti (Bootstrap dulu, lalu skrip situs).
const bundles = {
  'app.js': ['vendor/bootstrap/bootstrap.bundle.min.js', 'vendor/sweetalert2/sweetalert2.all.min.js', 'js/popup.js', 'js/ipeka.js', 'js/inventory.js'],
  'print.js': ['js/handover.js'],
};
for (const [name, parts] of Object.entries(bundles)) {
  const text = parts.map((p) => '/* ' + p + ' */\n' + readFileSync(join(root, 'public/assets', p), 'utf8')).join('\n;\n');
  writeFileSync(join(out, name), text);
}
console.log('vendor: ' + Object.keys(files).length + ' file disalin, ' + Object.keys(bundles).length + ' bundel dibuat di public/assets/vendor');
