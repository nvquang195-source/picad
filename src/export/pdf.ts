/**
 * Xuất PDF đúng tỉ lệ: trang có đúng kích thước khổ giấy (mm), bản vẽ được dựng thành ảnh độ phân giải cao
 * (chia mảnh để điện thoại cũng làm được) rồi đặt lên trang.
 */
import { penIndex } from '../model/aci';
import type { Bounds } from '../model/types';
import type { Viewer } from '../render/viewer';

export const PAPERS: Record<string, [number, number]> = {
  A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841], A0: [841, 1189],
};
/** Độ phân giải in (điểm ảnh / inch) theo khổ giấy – khổ lớn giảm bớt để file không quá nặng. */
const DPI: Record<string, number> = { A4: 300, A3: 300, A2: 240, A1: 200, A0: 150 };

export interface PlotOptions {
  paper: string;
  landscape: boolean;
  /** Vùng cần in (toạ độ bản vẽ). */
  area: Bounds;
  /** 0 = vừa khổ giấy; N = tỉ lệ 1:N. */
  scale: number;
  /** Một đơn vị bản vẽ dài bao nhiêu mm. */
  unitMm: number;
  /** In đen trắng (mọi màu thành đen). */
  mono: boolean;
  /** Lề giấy (mm) khi in vừa khổ. */
  margin?: number;
  /** Bề dày nét (mm) theo màu: [màu khác, đỏ, vàng, lục, lam nhạt, lam, tím, trắng/đen]; không có = đều nét 0,18 mm. */
  pens?: number[];
}

export interface PlotLayout {
  /** Khổ giấy (mm). */
  pw: number; ph: number;
  /** mm trên giấy cho một đơn vị bản vẽ. */
  k: number;
  /** Tỉ lệ thực 1:N. */
  ratio: number;
  /** Vùng bản vẽ ứng với cả trang giấy. */
  page: Bounds;
  /** Vùng cần in có nằm gọn trong trang không. */
  fits: boolean;
}

/** Tính bố cục in: tỉ lệ và vùng bản vẽ ứng với trang giấy (vùng in đặt giữa trang). */
export function plotLayout(o: PlotOptions): PlotLayout {
  const [a, b] = PAPERS[o.paper] ?? PAPERS.A4;
  const pw = o.landscape ? Math.max(a, b) : Math.min(a, b), ph = o.landscape ? Math.min(a, b) : Math.max(a, b);
  const w = Math.max(o.area.maxX - o.area.minX, 1e-9), h = Math.max(o.area.maxY - o.area.minY, 1e-9);
  const m = o.margin ?? 5;
  const k = o.scale > 0 ? o.unitMm / o.scale : Math.min((pw - 2 * m) / w, (ph - 2 * m) / h);
  const cx = (o.area.minX + o.area.maxX) / 2, cy = (o.area.minY + o.area.maxY) / 2;
  return {
    pw, ph, k, ratio: o.unitMm / k,
    page: { minX: cx - pw / k / 2, maxX: cx + pw / k / 2, minY: cy - ph / k / 2, maxY: cy + ph / k / 2 },
    fits: w * k <= pw + 1e-6 && h * k <= ph + 1e-6,
  };
}

async function deflate(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('deflate');
    const buf = await new Response(new Blob([data as BlobPart]).stream().pipeThrough(cs)).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

interface Img { x: number; y: number; w: number; h: number; data: Uint8Array; gray: boolean; filter: string }

/** Ghép các ảnh thành file PDF một trang. Toạ độ ảnh tính bằng điểm ảnh từ góc trên trái; trang rộng pxW × pxH điểm ảnh. */
export function buildPdf(pwMm: number, phMm: number, pxW: number, pxH: number, imgs: Img[]): Blob {
  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const offs: number[] = [];
  let pos = 0;
  const put = (x: string | Uint8Array) => {
    const u = typeof x === 'string' ? enc.encode(x) : x;
    parts.push(u as BlobPart);
    pos += u.length;
  };
  const obj = (n: number, body: string, stream?: Uint8Array) => {
    offs[n] = pos;
    put(`${n} 0 obj\n${body}\n`);
    if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); }
    put('endobj\n');
  };
  const W = (pwMm * 72) / 25.4, H = (phMm * 72) / 25.4;
  const f = (v: number) => v.toFixed(3);
  put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const first = 5;
  let content = '';
  imgs.forEach((im, i) => {
    const x = (im.x / pxW) * W, w = (im.w / pxW) * W, h = (im.h / pxH) * H;
    const y = H - ((im.y + im.h) / pxH) * H;
    content += `q ${f(w)} 0 0 ${f(h)} ${f(x)} ${f(y)} cm /Im${i} Do Q\n`;
  });
  const xobj = imgs.map((_, i) => `/Im${i} ${first + i} 0 R`).join(' ');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(W)} ${f(H)}] /Contents 4 0 R /Resources << /XObject << ${xobj} >> >> >>`);
  const cbytes = enc.encode(content);
  obj(4, `<< /Length ${cbytes.length} >>`, cbytes);
  imgs.forEach((im, i) => {
    obj(first + i, `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace ${im.gray ? '/DeviceGray' : '/DeviceRGB'} `
      + `/BitsPerComponent 8 /Filter /${im.filter} /Length ${im.data.length} >>`, im.data);
  });
  const n = first + imgs.length;
  const xref = pos;
  let x = `xref\n0 ${n}\n0000000000 65535 f \n`;
  for (let i = 1; i < n; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
  put(x);
  put(`trailer\n<< /Size ${n} /Root 1 0 R /Info << /Producer (PiCAD Pro) >> >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

/** Dựng bản vẽ thành PDF đúng tỉ lệ. */
export async function plotPdf(v: Viewer, o: PlotOptions): Promise<{ blob: Blob; layout: PlotLayout; dpi: number }> {
  const L = plotLayout(o);
  const dpi = DPI[o.paper] ?? 200;
  const pxW = Math.round((L.pw / 25.4) * dpi), pxH = Math.round((L.ph / 25.4) * dpi);
  // nét dày khoảng 0,18 mm trên giấy
  const k = Math.max(1, Math.round((dpi * 0.18) / 25.4));
  const pens = o.pens;
  const penPx = pens ? (c: number) => Math.max(1, ((pens[penIndex(c)] ?? 0.18) * dpi) / 25.4) : null;
  const raw: { x: number; y: number; w: number; h: number; bytes: Uint8Array; canvasJpeg?: Promise<Uint8Array> }[] = [];
  const canDeflate = typeof CompressionStream !== 'undefined';
  v.renderTiles(L.page, pxW, pxH, k, 2048, (c, x, y, w, h) => {
    const ctx = c.getContext('2d')!;
    const d = ctx.getImageData(0, 0, w, h).data;
    if (o.mono) {
      // mọi màu → đen; độ đậm = kênh tối nhất (nét khử răng cưa vẫn mịn)
      const g = new Uint8Array(w * h);
      for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = Math.min(d[i], d[i + 1], d[i + 2]);
      raw.push({ x, y, w, h, bytes: g });
    } else if (canDeflate) {
      const rgb = new Uint8Array(w * h * 3);
      for (let i = 0, j = 0; j < rgb.length; i += 4, j += 3) { rgb[j] = d[i]; rgb[j + 1] = d[i + 1]; rgb[j + 2] = d[i + 2]; }
      raw.push({ x, y, w, h, bytes: rgb });
    } else {
      const url = c.toDataURL('image/jpeg', 0.92);
      const bin = atob(url.slice(url.indexOf(',') + 1));
      const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      raw.push({ x, y, w, h, bytes: u });
    }
  }, penPx);
  const imgs: Img[] = [];
  for (const r of raw) {
    if (!o.mono && !canDeflate) { imgs.push({ x: r.x, y: r.y, w: r.w, h: r.h, data: r.bytes, gray: false, filter: 'DCTDecode' }); continue; }
    const z = await deflate(r.bytes);
    if (z) imgs.push({ x: r.x, y: r.y, w: r.w, h: r.h, data: z, gray: o.mono, filter: 'FlateDecode' });
    else {
      // không nén được: ghi thô dạng ASCIIHex (hiếm gặp – trình duyệt rất cũ)
      let hex = '';
      for (let i = 0; i < r.bytes.length; i++) hex += r.bytes[i].toString(16).padStart(2, '0');
      imgs.push({ x: r.x, y: r.y, w: r.w, h: r.h, data: new TextEncoder().encode(hex + '>'), gray: o.mono, filter: 'ASCIIHexDecode' });
    }
  }
  return { blob: buildPdf(L.pw, L.ph, pxW, pxH, imgs), layout: L, dpi };
}
