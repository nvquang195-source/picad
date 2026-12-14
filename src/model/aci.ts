import { FG_COLOR } from './types';

/** Bảng màu ACI (AutoCAD Color Index) 0..255 → RGB 24 bit. */
export const ACI: number[] = buildAci();

function buildAci(): number[] {
  const t = new Array<number>(256).fill(0xffffff);
  const rgb = (r: number, g: number, b: number) => ((r & 255) << 16) | ((g & 255) << 8) | (b & 255);
  t[0] = 0;
  t[1] = rgb(255, 0, 0);
  t[2] = rgb(255, 255, 0);
  t[3] = rgb(0, 255, 0);
  t[4] = rgb(0, 255, 255);
  t[5] = rgb(0, 0, 255);
  t[6] = rgb(255, 0, 255);
  t[7] = rgb(255, 255, 255);
  t[8] = rgb(128, 128, 128);
  t[9] = rgb(192, 192, 192);
  const levels = [255, 165, 127, 76, 38];
  for (let i = 10; i <= 249; i++) {
    const hue = Math.floor((i - 10) / 10) * 15;
    const j = (i - 10) % 10;
    const v = levels[j >> 1];
    const [hr, hg, hb] = hsvFull(hue);
    const f = (c: number) => (j % 2 === 0 ? Math.floor(v * c) : Math.floor(v * (0.5 + 0.5 * c)));
    t[i] = rgb(f(hr), f(hg), f(hb));
  }
  const grays = [51, 91, 132, 173, 214, 255];
  for (let i = 0; i < 6; i++) t[250 + i] = rgb(grays[i], grays[i], grays[i]);
  return t;
}

function hsvFull(h: number): [number, number, number] {
  const x = (h % 60) / 60;
  switch (Math.floor(h / 60) % 6) {
    case 0: return [1, x, 0];
    case 1: return [1 - x, 1, 0];
    case 2: return [0, 1, x];
    case 3: return [0, 1 - x, 1];
    case 4: return [x, 0, 1];
    default: return [1, 0, 1 - x];
  }
}

/** Đổi ACI sang màu nội bộ (ACI 7 → màu tiền cảnh). */
export function aciColor(i: number): number {
  i = Math.abs(i | 0);
  if (i === 7 || i < 1 || i > 255) return FG_COLOR;
  return ACI[i];
}

/** Đổi màu nội bộ sang chuỗi CSS theo nền đang dùng. */
/** Trên nền sáng, làm tối các màu quá sáng (vàng, xanh lơ, trắng...) để còn đọc được. */
function adapt(c: number, darkBg: boolean): number {
  c &= 0xffffff;
  if (darkBg) return c;
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  if (lum <= 150) return c;
  if (lum > 235 && Math.max(r, g, b) - Math.min(r, g, b) < 24) return 0; // trắng/xám rất sáng → đen
  const k = 150 / lum;
  return (Math.round(r * k) << 16) | (Math.round(g * k) << 8) | Math.round(b * k);
}

/** Số bút 1..7 nếu màu là một trong bảy màu chuẩn (đỏ, vàng, lục, lam nhạt, lam, tím, trắng/đen); 0 = màu khác. */
export function penIndex(c: number): number {
  if (c === FG_COLOR || c === 0xffffff || c === 0) return 7;
  for (let i = 1; i <= 6; i++) if (ACI[i] === c) return i;
  return 0;
}

export function cssColor(c: number, darkBg: boolean): string {
  if (c === FG_COLOR) return darkBg ? '#ffffff' : '#000000';
  return '#' + adapt(c, darkBg).toString(16).padStart(6, '0');
}

export function rgbFloat(c: number, darkBg: boolean): [number, number, number] {
  if (c === FG_COLOR) {
    const v = darkBg ? 1 : 0;
    return [v, v, v];
  }
  const a = adapt(c, darkBg);
  return [((a >> 16) & 255) / 255, ((a >> 8) & 255) / 255, (a & 255) / 255];
}
