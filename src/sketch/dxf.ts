/**
 * Xuất bản vẽ ra DXF (ASCII, R12 – AutoCAD và mọi phần mềm CAD đều mở được) và đọc lại.
 * Nét vẽ thêm được nhúng kèm dạng JSON trong các dòng chú thích (mã 999) để PiCAD mở lại vẫn sửa được.
 */
import { ACI } from '../model/aci';
import { FG_COLOR, type LayerInfo, type Space } from '../model/types';
import { dimGeom, dimText, type SEnt, type SketchData } from './model';

const MARK = 'PiCAD-Pro sketch v1';
const JSON_TAG = 'PICAD-JSON:';
const BEGIN = 'PICAD-SKETCH-BEGIN';
const END = 'PICAD-SKETCH-END';

/** Số ACI gần màu RGB nhất (màu tiền cảnh → 7). */
export function nearestAci(c: number): number {
  if (c === FG_COLOR) return 7;
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
  let best = 7, bd = Infinity;
  for (let i = 1; i <= 255; i++) {
    const a = ACI[i];
    const d = ((a >> 16) & 255) - r, e = ((a >> 8) & 255) - g, f = (a & 255) - b;
    const dist = d * d + e * e + f * f;
    if (dist < bd) { bd = dist; best = i; }
  }
  return best;
}

/** Ký tự ngoài ASCII → \U+XXXX (cách DXF đời cũ ghi chữ Unicode). */
export function dxfText(s: string): string {
  let o = '';
  for (const ch of s.replace(/[\r\n]+/g, ' ')) {
    const c = ch.codePointAt(0)!;
    o += c < 128 && c >= 32 ? ch : c > 0xffff ? '?' : '\\U+' + c.toString(16).toUpperCase().padStart(4, '0');
  }
  return o;
}

const num = (v: number) => {
  if (!isFinite(v)) return '0';
  const s = v.toFixed(6).replace(/\.?0+$/, '');
  return s === '-0' || s === '' ? '0' : s;
};
const deg = (r: number) => num((((r * 180) / Math.PI) % 360 + 360) % 360);

export interface DxfOptions {
  data: SketchData;
  /** Layer của bản vẽ đang mở (để lấy màu). */
  layers: LayerInfo[];
  insunits: number;
  /** Xuất kèm bản vẽ gốc (dạng nét rời, đã phá khối). */
  base?: Space | null;
}

export function writeDxf(o: DxfOptions): string {
  const out: string[] = [];
  const g = (code: number, v: string | number) => { out.push(String(code), typeof v === 'number' ? num(v) : v); };
  const colorByName = new Map<string, number>();
  for (const l of o.layers) if (!colorByName.has(l.name)) colorByName.set(l.name, l.color);
  for (const l of o.data.layers) if (!colorByName.has(l.name)) colorByName.set(l.name, l.color);

  // layer cần khai báo
  const used = new Set<string>(['0']);
  for (const e of o.data.ents) used.add(e.layer);
  for (const l of o.data.layers) used.add(l.name);
  const base = o.base ?? null;
  if (base) {
    for (const b of base.batches) if (b.lines.length) used.add(o.layers[b.layer]?.name ?? '0');
    for (const t of base.texts) used.add(o.layers[t.layer]?.name ?? '0');
  }

  // nhúng dữ liệu để PiCAD mở lại còn sửa được
  out.push('999', MARK);
  const json = JSON.stringify({ sketch: o.data, insunits: o.insunits })
    .replace(/[\u0080-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  for (let i = 0; i < json.length; i += 200) out.push('999', JSON_TAG + json.slice(i, i + 200));

  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1009');
  g(0, 'ENDSEC');

  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LTYPE'); g(70, '1');
  g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, '0'); g(3, 'Solid line'); g(72, '65'); g(73, '0'); g(40, '0.0');
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, String(used.size));
  for (const name of used) {
    g(0, 'LAYER'); g(2, dxfText(name)); g(70, '0');
    g(62, String(nearestAci(colorByName.get(name) ?? FG_COLOR))); g(6, 'CONTINUOUS');
  }
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'STYLE'); g(70, '1');
  g(0, 'STYLE'); g(2, 'STANDARD'); g(70, '0'); g(40, '0.0'); g(41, '1.0'); g(50, '0.0'); g(71, '0'); g(42, '2.5'); g(3, 'arial.ttf'); g(4, '');
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');

  g(0, 'SECTION'); g(2, 'ENTITIES');
  const line = (layer: string, x1: number, y1: number, x2: number, y2: number, color = 0) => {
    g(0, 'LINE'); g(8, layer); if (color) g(62, String(color));
    g(10, x1); g(20, y1); g(30, '0'); g(11, x2); g(21, y2); g(31, '0');
  };
  const pline = (layer: string, pts: number[], closed: boolean, color = 0) => {
    g(0, 'POLYLINE'); g(8, layer); if (color) g(62, String(color));
    g(66, '1'); g(10, '0'); g(20, '0'); g(30, '0'); g(70, closed ? '1' : '0');
    for (let i = 0; i < pts.length; i += 2) { g(0, 'VERTEX'); g(8, layer); g(10, pts[i]); g(20, pts[i + 1]); g(30, '0'); }
    g(0, 'SEQEND'); g(8, layer);
  };
  /** ha: 0 trái, 1 giữa, 2 phải; va: 0 chân chữ, 1 đáy, 2 giữa, 3 đỉnh. */
  const text = (layer: string, x: number, y: number, h: number, rot: number, s: string, ha = 0, va = 0, wf = 1, color = 0) => {
    if (!s.trim() || !(h > 0)) return;
    g(0, 'TEXT'); g(8, layer); if (color) g(62, String(color));
    g(10, x); g(20, y); g(30, '0'); g(40, h); g(1, dxfText(s));
    if (rot) g(50, deg(rot));
    if (Math.abs(wf - 1) > 1e-6) g(41, wf);
    g(7, 'STANDARD');
    if (ha || va) { g(72, String(ha)); g(11, x); g(21, y); g(31, '0'); if (va) g(73, String(va)); }
  };

  if (base) {
    for (const b of base.batches) {
      const L = b.lines;
      if (!L.length) continue;
      const li = o.layers[b.layer];
      const layer = dxfText(li?.name ?? '0');
      const color = li && li.color === b.color ? 0 : nearestAci(b.color);
      // gộp các đoạn nối tiếp nhau thành polyline cho file gọn
      let chain: number[] = [];
      const flush = () => {
        if (chain.length === 4) line(layer, chain[0], chain[1], chain[2], chain[3], color);
        else if (chain.length > 4) pline(layer, chain, false, color);
        chain = [];
      };
      for (let i = 0; i + 3 < L.length; i += 4) {
        const n = chain.length;
        if (n && L[i] === L[i - 2] && L[i + 1] === L[i - 1]) chain.push(L[i + 2] + base.ox, L[i + 3] + base.oy);
        else {
          flush();
          chain.push(L[i] + base.ox, L[i + 1] + base.oy, L[i + 2] + base.ox, L[i + 3] + base.oy);
        }
      }
      flush();
    }
    for (const t of base.texts) {
      const li = o.layers[t.layer];
      const layer = dxfText(li?.name ?? '0');
      const color = li && li.color === t.color ? 0 : nearestAci(t.color);
      const n = t.lines.length;
      const lh = t.lineH || t.h * 1.5;
      // dòng đầu tiên lệch lên bao nhiêu so với điểm neo
      const up = t.va === 2 ? ((n - 1) / 2) * lh : t.va <= 1 ? (n - 1) * lh : 0;
      const nx = -Math.sin(t.rot), ny = Math.cos(t.rot);
      t.lines.forEach((runs, i) => {
        const s = runs.map((r) => r.t).join('');
        const h = runs.reduce((m, r) => Math.max(m, r.h), 0) || t.h;
        const off = up - i * lh;
        text(layer, t.x + nx * off, t.y + ny * off, h, t.rot, s, t.ha, t.va, t.wf || 1, color);
      });
    }
  }

  out.push('999', BEGIN);
  for (const e of o.data.ents) writeEnt(e, dxfText(e.layer), line, pline, text, g);
  out.push('999', END);
  g(0, 'ENDSEC');
  g(0, 'EOF');
  return out.join('\r\n') + '\r\n';
}

function writeEnt(
  e: SEnt, layer: string,
  line: (layer: string, x1: number, y1: number, x2: number, y2: number) => void,
  pline: (layer: string, pts: number[], closed: boolean) => void,
  text: (layer: string, x: number, y: number, h: number, rot: number, s: string, ha?: number, va?: number) => void,
  g: (code: number, v: string | number) => void,
) {
  const s = e.shape;
  switch (s.t) {
    case 'line': line(layer, s.x1, s.y1, s.x2, s.y2); break;
    case 'pline': if (s.pts.length >= 4) pline(layer, s.pts, s.closed); break;
    case 'circle':
      g(0, 'CIRCLE'); g(8, layer); g(10, s.cx); g(20, s.cy); g(30, '0'); g(40, s.r);
      break;
    case 'arc':
      g(0, 'ARC'); g(8, layer); g(10, s.cx); g(20, s.cy); g(30, '0'); g(40, s.r); g(50, deg(s.a0)); g(51, deg(s.a1));
      break;
    case 'text': text(layer, s.x, s.y, s.h, s.rot, s.s); break;
    case 'dim': {
      // kích thước xuất dạng nét + chữ (mở ở đâu cũng giống nhau)
      const d = dimGeom(s);
      for (let i = 0; i < d.segs.length; i += 4) line(layer, d.segs[i], d.segs[i + 1], d.segs[i + 2], d.segs[i + 3]);
      text(layer, d.tx, d.ty, s.h, d.rot, dimText(d.len), 1, 0);
      break;
    }
  }
}

/** DXF trống cho "Bản vẽ mới". */
export function blankDxf(insunits = 4): string {
  return writeDxf({ data: { v: 1, ents: [], layers: [] }, layers: [], insunits });
}

export interface Extracted {
  /** DXF còn lại (bản vẽ gốc), đã bỏ phần nét vẽ thêm. */
  data: ArrayBuffer;
  sketch: SketchData;
}

/**
 * Nếu file là DXF do PiCAD xuất: tách phần nét vẽ thêm (để sửa tiếp) khỏi phần bản vẽ gốc.
 * Trả về null với file DXF thường.
 */
export function extractSketch(data: ArrayBuffer): Extracted | null {
  const head = new TextDecoder('latin1').decode(new Uint8Array(data, 0, Math.min(data.byteLength, 64)));
  if (!head.includes(MARK)) return null;
  const lines = new TextDecoder('latin1').decode(data).split(/\r?\n/);
  const keep: string[] = [];
  let json = '';
  let skip = false;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim(), val = lines[i + 1];
    if (code === '999') {
      const v = val.trim();
      if (v.startsWith(JSON_TAG)) json += v.slice(JSON_TAG.length);
      else if (v === BEGIN) skip = true;
      else if (v === END) skip = false;
      continue;
    }
    if (!skip) keep.push(code, val);
  }
  let parsed: { sketch: SketchData; insunits?: number };
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (!parsed?.sketch || !Array.isArray(parsed.sketch.ents)) return null;
  let txt = keep.join('\n') + '\n';
  const u = Number(parsed.insunits) || 0;
  if (u > 0) txt = txt.replace('$ACADVER\n1\nAC1009\n', `$ACADVER\n1\nAC1009\n9\n$INSUNITS\n70\n${u}\n`);
  const bytes = new Uint8Array(txt.length);
  for (let i = 0; i < txt.length; i++) bytes[i] = txt.charCodeAt(i) & 255;
  return { data: bytes.buffer, sketch: parsed.sketch };
}
