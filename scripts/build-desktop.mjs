// Đóng gói bản cài máy tính: node scripts/build-desktop.mjs [--win|--linux|--mac]
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const run = (c) => execSync(c, { stdio: 'inherit' });

run('npx vite build --mode desktop');
const app = 'desktop-out/app';
rmSync(app, { recursive: true, force: true });
mkdirSync(app + '/desktop', { recursive: true });
for (const f of ['main.cjs', 'preload.cjs', 'icon.png']) cpSync('desktop/' + f, `${app}/desktop/${f}`);
cpSync('desktop/electron-builder.json', app + '/electron-builder.json');
cpSync('dist-desktop', app + '/dist-desktop', { recursive: true });
writeFileSync(app + '/package.json', JSON.stringify({
  name: 'picad', productName: 'PiCAD', version: pkg.version, main: 'desktop/main.cjs',
  description: 'PiCAD – Xem và đo bản vẽ DWG/DXF', author: 'Nguyễn Văn Quang', license: 'UNLICENSED',
}, null, 2));
const target = process.argv[2] ?? '--win';
const ev = req('electron/package.json').version;
if (target !== '--win') {
  run(`npx electron-builder ${target} --config electron-builder.json --projectDir desktop-out/app -c.electronVersion=${ev} --publish never`);
  process.exit(0);
}
// Windows: electron-builder chỉ đóng gói thư mục chạy (win-unpacked, đã gắn icon + thông tin),
// bộ cài do NSIS dựng trực tiếp (không cần Wine trên Linux).
run(`npx electron-builder --win dir --config electron-builder.json --projectDir desktop-out/app -c.electronVersion=${ev} --publish never`);
const stage = 'desktop-out/stage';
rmSync(stage, { recursive: true, force: true });
cpSync('desktop-out/dist/win-unpacked', stage, { recursive: true });
// bớt ngôn ngữ giao diện Chromium không dùng tới
for (const f of readdirSync(stage + '/locales')) if (!['en-US.pak', 'vi.pak'].includes(f)) rmSync(`${stage}/locales/${f}`);
const out = `desktop-out/PiCAD-Setup-${pkg.version}.exe`;
const nsisDir = process.env.NSISDIR || findNsis();
const makensis = process.platform === 'win32' ? `"${nsisDir}\\makensis.exe"` : `NSISDIR="${nsisDir}" "${nsisDir}/linux/makensis"`;
run(`${makensis} -V2 -DVERSION=${pkg.version} -DSRC=../desktop-out/stage -DOUT=../${out} desktop/installer.nsi`);
// bản chạy không cần cài (giải nén là dùng)
rmSync(`desktop-out/PiCAD-${pkg.version}-Windows-portable.zip`, { force: true });
run(`cd desktop-out/stage && zip -qr ../PiCAD-${pkg.version}-Windows-portable.zip .`);
console.log('Xong:', out);

function findNsis() {
  const base = homedir() + '/.cache/electron-builder/nsis-3.0.4.1';
  const d = readdirSync(base).find((x) => x.startsWith('nsis-3.0.4.1'));
  if (!d) throw new Error('Không tìm thấy NSIS: đặt biến NSISDIR');
  return `${base}/${d}`;
}
