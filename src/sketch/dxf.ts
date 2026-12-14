/**
 * Xuất bản vẽ ra DXF (ASCII, R12 – AutoCAD và mọi phần mềm CAD đều mở được) và đọc lại.
 * Nét vẽ thêm được nhúng kèm dạng JSON trong các dòng chú thích (mã 999) để PiCAD mở lại vẫn sửa được.
 */
import { ACI } from '../model/aci';
import { FG_COLOR, type LayerInfo, type Space } from '../model/types';
import { BaseIndex } from './base';
import { dimGeom, dimLabel, type SEnt, type Shape, type SketchData } from './model';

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
  /** Xuất kèm bản vẽ gốc (đã phá khối; bỏ qua các đối tượng đã xoá / đã sửa). */
  base?: Space | null;
  /** Tên các layer đang tắt / đang khoá (ghi vào bảng LAYER). */
  off?: string[];
  locked?: string[];
}

/** Kiểu nét của PiCAD → tên và mẫu LTYPE của DXF (độ dài tính theo đơn vị bản vẽ, nhân với cao chữ). */
const DXF_LT: Record<string, { name: string; desc: string; pat: number[] }> = {
  dashed: { name: 'DASHED', desc: 'Dashed __ __ __', pat: [0.5, -0.25] },
  hidden: { name: 'HIDDEN', desc: 'Hidden _ _ _ _', pat: [0.25, -0.125] },
  center: { name: 'CENTER', desc: 'Center ____ _ ____', pat: [1.25, -0.25, 0.25, -0.25] },
  dot: { name: 'DOT', desc: 'Dot . . . .', pat: [0, -0.25] },
};

interface Sty { layer: string; color: number; lt: string }

export function writeDxf(o: DxfOptions): string {
  const out: string[] = [];
  const g = (code: number, v: string | number) => { out.push(String(code), typeof v === 'number' ? num(v) : v); };
  const colorByName = new Map<string, number>();
  for (const l of o.layers) if (!colorByName.has(l.name)) colorByName.set(l.name, l.color);
  for (const l of o.data.layers) if (!colorByName.has(l.name)) colorByName.set(l.name, l.color);

  const base = o.base ?? null;
  const hidden = new Set<number>(base && o.data.baseN === base.ents.length ? o.data.hidden ?? [] : []);
  const bi = base && base.ents.length ? new BaseIndex(base, o.layers) : null;

  // layer cần khai báo
  const used = new Set<string>(['0']);
  for (const e of o.data.ents) used.add(e.layer);
  for (const l of o.data.layers) used.add(l.name);
  if (base) {
    for (const b of base.batches) if (b.lines.length || b.tris.length) used.add(o.layers[b.layer]?.name ?? '0');
    for (const t of base.texts) used.add(o.layers[t.layer]?.name ?? '0');
  }

  // nhúng dữ liệu để PiCAD mở lại còn sửa được (danh sách ẩn không cần nữa: file đã bỏ các đối tượng đó)
  out.push('999', MARK);
  const { hidden: _h, baseN: _n, ...clean } = o.data;
  void _h; void _n;
  const json = JSON.stringify({ sketch: clean, insunits: o.insunits })
    .replace(/[\u0080-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  for (let i = 0; i < json.length; i += 200) out.push('999', JSON_TAG + json.slice(i, i + 200));

  // tỉ lệ mẫu nét đứt: theo cao chữ đang dùng (≈ 2,5 mm trên giấy)
  const ltScale = (o.data.textH && o.data.textH > 0 ? o.data.textH : 2.5) * 2;
  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1009');
  g(9, '$LTSCALE'); g(40, ltScale);
  g(0, 'ENDSEC');

  g(0, 'SECTION'); g(2, 'TABLES');
  const lts = Object.values(DXF_LT);
  g(0, 'TABLE'); g(2, 'LTYPE'); g(70, String(1 + lts.length));
  g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, '0'); g(3, 'Solid line'); g(72, '65'); g(73, '0'); g(40, '0.0');
  for (const l of lts) {
    g(0, 'LTYPE'); g(2, l.name); g(70, '0'); g(3, l.desc); g(72, '65'); g(73, String(l.pat.length));
    g(40, l.pat.reduce((a, b) => a + Math.abs(b), 0));
    for (const p of l.pat) g(49, p);
  }
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, String(used.size));
  for (const name of used) {
    g(0, 'LAYER'); g(2, dxfText(name)); g(70, o.locked?.includes(name) ? '4' : '0');
    g(62, String((o.off?.includes(name) ? -1 : 1) * nearestAci(colorByName.get(name) ?? FG_COLOR))); g(6, 'CONTINUOUS');
  }
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'STYLE'); g(70, '1');
  g(0, 'STYLE'); g(2, 'STANDARD'); g(70, '0'); g(40, '0.0'); g(41, '1.0'); g(50, '0.0'); g(71, '0'); g(42, '2.5'); g(3, 'arial.ttf'); g(4, '');
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');

  g(0, 'SECTION'); g(2, 'ENTITIES');
  const head = (type: string, st: Sty) => {
    g(0, type); g(8, st.layer);
    if (st.lt && DXF_LT[st.lt]) g(6, DXF_LT[st.lt].name);
    if (st.color) g(62, String(st.color));
  };
  const line = (st: Sty, x1: number, y1: number, x2: number, y2: number) => {
    head('LINE', st);
    g(10, x1); g(20, y1); g(30, '0'); g(11, x2); g(21, y2); g(31, '0');
  };
  const pline = (st: Sty, pts: number[], closed: boolean) => {
    head('POLYLINE', st);
    g(66, '1'); g(10, '0'); g(20, '0'); g(30, '0'); g(70, closed ? '1' : '0');
    for (let i = 0; i < pts.length; i += 2) { g(0, 'VERTEX'); g(8, st.layer); g(10, pts[i]); g(20, pts[i + 1]); g(30, '0'); }
    g(0, 'SEQEND'); g(8, st.layer);
  };
  /** ha: 0 trái, 1 giữa, 2 phải; va: 0 chân chữ, 1 đáy, 2 giữa, 3 đỉnh. */
  const text = (st: Sty, x: number, y: number, h: number, rot: number, str: string, ha = 0, va = 0, wf = 1) => {
    if (!str.trim() || !(h > 0)) return;
    head('TEXT', { ...st, lt: '' });
    g(10, x); g(20, y); g(30, '0'); g(40, h); g(1, dxfText(str));
    if (rot) g(50, deg(rot));
    if (Math.abs(wf - 1) > 1e-6) g(41, wf);
    g(7, 'STANDARD');
    if (ha || va) { g(72, String(ha)); g(11, x); g(21, y); g(31, '0'); if (va) g(73, String(va)); }
  };
  const solid = (st: Sty, p: ArrayLike<number>, i: number) => {
    head('SOLID', { ...st, lt: '' });
    g(10, p[i]); g(20, p[i + 1]); g(30, '0'); g(11, p[i + 2]); g(21, p[i + 3]); g(31, '0');
    g(12, p[i + 4]); g(22, p[i + 5]); g(32, '0'); g(13, p[i + 4]); g(23, p[i + 5]); g(33, '0');
  };
  /** Chữ nhiều dòng / có căn lề: mỗi dòng một TEXT. */
  const textEx = (st: Sty, s: Extract<Shape, { t: 'text' }>) => {
    const ex = s.ex;
    if (!ex) { text(st, s.x, s.y, s.h, s.rot, s.s); return; }
    const n = ex.lines.length;
    const lh = ex.lineH || s.h * 1.5;
    // dòng đầu tiên lệch lên bao nhiêu so với điểm neo
    const up = ex.va === 2 ? ((n - 1) / 2) * lh : ex.va <= 1 ? (n - 1) * lh : 0;
    const nx = -Math.sin(s.rot), ny = Math.cos(s.rot);
    ex.lines.forEach((runs, i) => {
      const str = runs.map((r) => r.t).join('');
      const h = runs.reduce((m, r) => Math.max(m, r.h), 0) || s.h;
      const off = up - i * lh;
      text(st, s.x + nx * off, s.y + ny * off, h, s.rot, str, ex.ha, ex.va, ex.wf || 1);
    });
  };
  const shape = (s: Shape, st: Sty) => {
    switch (s.t) {
      case 'line': line(st, s.x1, s.y1, s.x2, s.y2); break;
      case 'pline': if (s.pts.length >= 4) pline(st, s.pts, s.closed); break;
      case 'circle':
        head('CIRCLE', st); g(10, s.cx); g(20, s.cy); g(30, '0'); g(40, s.r);
        break;
      case 'arc':
        head('ARC', st); g(10, s.cx); g(20, s.cy); g(30, '0'); g(40, s.r); g(50, deg(s.a0)); g(51, deg(s.a1));
        break;
      case 'text': textEx(st, s); break;
      case 'fill':
        for (let i = 0; i + 5 < s.pts.length; i += 6) solid(st, s.pts, i);
        break;
      case 'group':
        for (const it of s.items) shape(it.s, it.c === undefined ? st : { ...st, color: aciFor(it.c, st.layer) });
        break;
      case 'dim': {
        // kích thước xuất dạng nét + chữ (mở ở đâu cũng giống nhau)
        const d = dimGeom(s);
        const plain = { ...st, lt: '' };
        for (let i = 0; i < d.segs.length; i += 4) line(plain, d.segs[i], d.segs[i + 1], d.segs[i + 2], d.segs[i + 3]);
        for (let i = 0; i + 5 < d.fills.length; i += 6) solid(plain, d.fills, i);
        text(plain, d.tx, d.ty, s.h, d.rot, dimLabel(s), 1, 0);
        break;
      }
    }
  };
  /** Mã màu ACI cho đối tượng: 0 = theo layer. */
  const aciFor = (c: number | undefined, layerName: string): number => {
    if (c === undefined) return 0;
    return colorByName.get(layerName) === c ? 0 : nearestAci(c);
  };
  const ent = (e: Omit<SEnt, 'id'>) => {
    shape(e.shape, { layer: dxfText(e.layer), color: aciFor(e.color, e.layer), lt: e.lt ?? '' });
  };

  if (base && bi) {
    // từng đối tượng của bản vẽ gốc (khối đã phá thành nét rời), bỏ các đối tượng đã xoá hoặc đã sửa
    const n = base.ents.length;
    for (let i = 0; i < n; i++) {
      if (bi.key(i) !== i) continue;
      if (bi.unit(i).some((u) => hidden.has(u))) continue;
      if (!bi.hasGeom(i) && bi.unit(i).every((u) => !bi.hasGeom(u))) continue;
      ent(bi.proto(i));
    }
    // nét không thuộc đối tượng nào (hiếm)
    for (const b of base.batches) {
      const L = b.lines, E = b.lineEnt;
      const li = o.layers[b.layer];
      const st: Sty = { layer: dxfText(li?.name ?? '0'), color: li && li.color === b.color ? 0 : nearestAci(b.color), lt: '' };
      for (let i = 0; i + 3 < L.length; i += 4) {
        if (E && E[i >> 2] >= 0) continue;
        line(st, L[i] + base.ox, L[i + 1] + base.oy, L[i + 2] + base.ox, L[i + 3] + base.oy);
      }
    }
  }

  out.push('999', BEGIN);
  for (const e of o.data.ents) ent(e);
  out.push('999', END);
  g(0, 'ENDSEC');
  g(0, 'EOF');
  return out.join('\r\n') + '\r\n';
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
