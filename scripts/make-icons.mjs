// Tạo icon PiCAD: ký hiệu toán học π vẽ như hình học CAD,
// kèm con trỏ chữ thập, ô bắt điểm và đường kích thước.
import sharp from 'sharp';
import fs from 'fs';

function svg({ fullBleed = false, scale = 1 } = {}) {
  const s = 512;
  const c = s / 2;
  const tr = `translate(${c} ${c}) scale(${scale}) translate(${-c} ${-c})`;
  const grid = [];
  for (let i = 32; i < s; i += 32) {
    const major = i % 128 === 0;
    grid.push(`<path d="M${i} 0V${s}M0 ${i}H${s}" stroke="${major ? '#2f3b4d' : '#232c39'}" stroke-width="${major ? 2 : 1.2}"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" width="${s}" height="${s}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1f2733"/>
      <stop offset="1" stop-color="#10141b"/>
    </linearGradient>
    <linearGradient id="pi" x1="100" y1="120" x2="400" y2="400" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ff6b4a"/>
      <stop offset="0.55" stop-color="#e8302a"/>
      <stop offset="1" stop-color="#b3141c"/>
    </linearGradient>
    <clipPath id="clip"><rect width="${s}" height="${s}" rx="${fullBleed ? 0 : 112}"/></clipPath>
    <filter id="sh" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#000" flood-opacity="0.45"/>
    </filter>
  </defs>
  <g clip-path="url(#clip)">
    <rect width="${s}" height="${s}" fill="url(#bg)"/>
    ${grid.join('\n    ')}
  </g>
  <g transform="${tr}">
    <!-- π -->
    <g filter="url(#sh)" fill="none" stroke="url(#pi)" stroke-width="46" stroke-linecap="round" stroke-linejoin="round">
      <path d="M108 190 Q120 150 172 152 L398 152"/>
      <path d="M198 164 C200 250 192 320 150 382"/>
      <path d="M320 164 L320 330 Q320 384 372 376"/>
    </g>
    <!-- đường kích thước (dimension) -->
    <g stroke="#5fd4e6" stroke-width="8" stroke-linecap="round" fill="none">
      <path d="M150 412 V462 M372 404 V462"/>
      <path d="M134 446 H388"/>
      <path d="M138 460 L162 432 M360 460 L384 432" stroke-width="9"/>
    </g>
    <!-- con trỏ chữ thập + ô bắt điểm -->
    <g stroke="#ffffff" stroke-width="7" stroke-linecap="round">
      <path d="M398 76 V124 M398 180 V226 M326 152 H372 M424 152 H468"/>
    </g>
    <rect x="378" y="132" width="40" height="40" fill="none" stroke="#3ddc63" stroke-width="7"/>
  </g>
</svg>`;
}

const out = 'public/icons';
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(`${out}/icon.svg`, svg());
const png = (opts, size, file) => sharp(Buffer.from(svg(opts)), { density: 144 }).resize(size, size).png().toFile(`${out}/${file}`);
await png({}, 512, 'icon-512.png');
await png({}, 192, 'icon-192.png');
await png({}, 32, 'favicon-32.png');
await png({ fullBleed: true, scale: 0.8 }, 512, 'icon-maskable-512.png');
await png({ fullBleed: true, scale: 0.9 }, 180, 'apple-touch-icon.png');
console.log('Đã tạo icon trong', out);

// Icon cho app Android (Capacitor), nếu đã có thư mục android/
const res = 'android/app/src/main/res';
if (fs.existsSync(res)) {
  const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [d, k] of Object.entries(dens)) {
    const dir = `${res}/mipmap-${d}`;
    fs.mkdirSync(dir, { recursive: true });
    const r = (opts, size, file) => sharp(Buffer.from(svg(opts)), { density: 144 }).resize(size, size).png().toFile(`${dir}/${file}`);
    await r({ fullBleed: true, scale: 0.9 }, Math.round(48 * k), 'ic_launcher.png');
    await r({}, Math.round(48 * k), 'ic_launcher_round.png');
    // lớp trước của icon thích ứng: 108dp, vùng an toàn 66dp ở giữa
    await r({ fullBleed: true, scale: 0.64 }, Math.round(108 * k), 'ic_launcher_foreground.png');
  }
  fs.writeFileSync(`${res}/values/ic_launcher_background.xml`,
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#16191F</color>\n</resources>\n');
  console.log('Đã tạo icon Android trong', res);
}
