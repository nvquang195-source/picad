// Đóng gói bản máy tính.
//   node scripts/build-desktop.mjs            → bản Windows gọn (~15 MB, dùng Edge có sẵn): desktop/lite (Go)
//   node scripts/build-desktop.mjs --electron → bản Windows đầy đủ (~100 MB, kèm Chromium): desktop/main.cjs
//   node scripts/build-desktop.mjs --linux|--mac → bản Electron cho Linux / macOS
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const V = pkg.version;
const run = (c, opts = {}) => execSync(c, { stdio: 'inherit', ...opts });
const mode = process.argv[2] ?? '--lite';

run('npx vite build --mode desktop');
mkdirSync('desktop-out', { recursive: true });

if (mode === '--lite') {
  rmSync('desktop/lite/web', { recursive: true, force: true });
  cpSync('dist-desktop', 'desktop/lite/web', { recursive: true });
  const stage = 'desktop-out/stage-lite';
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  run(`go build -trimpath -ldflags "-s -w -H=windowsgui" -o ../../${stage}/PiCAD.exe .`, {
    cwd: 'desktop/lite', env: { ...process.env, GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' },
  });
  cpSync(`${stage}/PiCAD.exe`, `desktop-out/PiCAD-${V}-portable.exe`);
  makensis(stage, `desktop-out/PiCAD-Setup-${V}.exe`);
  console.log('Xong: desktop-out/PiCAD-Setup-' + V + '.exe');
  process.exit(0);
}

// ---------- bản Electron ----------
const app = 'desktop-out/app';
rmSync(app, { recursive: true, force: true });
mkdirSync(app + '/desktop', { recursive: true });
for (const f of ['main.cjs', 'preload.cjs', 'icon.png']) cpSync('desktop/' + f, `${app}/desktop/${f}`);
cpSync('desktop/electron-builder.json', app + '/electron-builder.json');
cpSync('dist-desktop', app + '/dist-desktop', { recursive: true });
writeFileSync(app + '/package.json', JSON.stringify({
  name: 'picad', productName: 'PiCAD', version: V, main: 'desktop/main.cjs',
  description: 'PiCAD – Xem và đo bản vẽ DWG/DXF', author: 'Nguyễn Văn Quang', license: 'UNLICENSED',
}, null, 2));
const ev = req('electron/package.json').version;
const eb = (t) => run(`npx electron-builder ${t} --config electron-builder.json --projectDir ${app} -c.electronVersion=${ev} --publish never`);
if (mode !== '--electron') { eb(mode); process.exit(0); }
// Windows: electron-builder chỉ đóng gói thư mục chạy (đã gắn icon + thông tin),
// bộ cài do NSIS dựng trực tiếp (không cần Wine trên Linux).
eb('--win dir');
const stage = 'desktop-out/stage';
rmSync(stage, { recursive: true, force: true });
cpSync('desktop-out/dist/win-unpacked', stage, { recursive: true });
for (const f of readdirSync(stage + '/locales')) if (!['en-US.pak', 'vi.pak'].includes(f)) rmSync(`${stage}/locales/${f}`);
makensis(stage, `desktop-out/PiCAD-Setup-${V}-full.exe`);

function makensis(src, out) {
  const nsisDir = process.env.NSISDIR || findNsis();
  const bin = process.platform === 'win32' ? `"${nsisDir}\\makensis.exe"` : `NSISDIR="${nsisDir}" "${nsisDir}/linux/makensis"`;
  run(`${bin} -V2 -DVERSION=${V} -DSRC=../${src} -DOUT=../${out} desktop/installer.nsi`);
}
function findNsis() {
  const base = homedir() + '/.cache/electron-builder/nsis-3.0.4.1';
  const d = readdirSync(base).find((x) => x.startsWith('nsis-3.0.4.1'));
  if (!d) throw new Error('Không tìm thấy NSIS: đặt biến NSISDIR (thư mục cài NSIS 3)');
  return `${base}/${d}`;
}
