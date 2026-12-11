// Tạo màn hình chờ (splash) cho app Android: nền tối + icon PiCAD ở giữa
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
const res = 'android/app/src/main/res';
for (const d of fs.readdirSync(res)) {
  const f = path.join(res, d, 'splash.png');
  if (!fs.existsSync(f)) continue;
  const { width, height } = await sharp(f).metadata();
  const s = Math.round(Math.min(width, height) * 0.28);
  const icon = await sharp('public/icons/icon-512.png').resize(s, s).toBuffer();
  const out = await sharp({ create: { width, height, channels: 4, background: '#16191f' } })
    .composite([{ input: icon, gravity: 'center' }]).png().toBuffer();
  fs.writeFileSync(f, out);
}
console.log('Đã tạo splash');
