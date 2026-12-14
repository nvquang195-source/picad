/** Vẽ các đối tượng sửa được (PiCAD Pro) lên canvas 2D. */
import { sweepOf } from '../geometry/math';
import { FONT_FAMILY, drawTexts } from '../render/text';
import type { Bounds, TextItem } from '../model/types';
import { boundsOf, dimGeom, dimLabel, textBox, type SEnt, type Shape } from './model';

export type MapFn = (x: number, y: number) => [number, number];

/** Tỉ lệ chiều cao chữ hoa / cỡ chữ (như bộ vẽ chữ của bản vẽ gốc). */
const CAP = 0.711;

/** Mẫu nét đứt (px màn hình). */
export const LINETYPES: Record<string, number[]> = {
  dashed: [9, 5],
  hidden: [4, 4],
  center: [16, 4, 3, 4],
  dot: [1.5, 4.5],
};
export const LINETYPE_NAME: Record<string, string> = {
  '': 'Continuous – nét liền', dashed: 'DASHED – nét đứt', hidden: 'HIDDEN – nét khuất', center: 'CENTER – nét tâm', dot: 'DOT – nét chấm',
};

/** Thêm đường bao của đối tượng vào path hiện tại (không gồm chữ, vùng tô). */
export function pathShape(ctx: CanvasRenderingContext2D, s: Shape, map: MapFn, scale: number) {
  switch (s.t) {
    case 'line': {
      const [x1, y1] = map(s.x1, s.y1), [x2, y2] = map(s.x2, s.y2);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      break;
    }
    case 'pline': {
      const p = s.pts;
      if (p.length < 4) break;
      const [x0, y0] = map(p[0], p[1]);
      ctx.moveTo(x0, y0);
      for (let i = 2; i < p.length; i += 2) {
        const [x, y] = map(p[i], p[i + 1]);
        ctx.lineTo(x, y);
      }
      if (s.closed) ctx.closePath();
      break;
    }
    case 'circle': {
      const [cx, cy] = map(s.cx, s.cy);
      const r = s.r * scale;
      ctx.moveTo(cx + r, cy);
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      break;
    }
    case 'arc': {
      const [cx, cy] = map(s.cx, s.cy);
      const r = s.r * scale;
      const sw = sweepOf(s.a0, s.a1);
      ctx.moveTo(cx + r * Math.cos(s.a0), cy - r * Math.sin(s.a0));
      // trục y màn hình hướng xuống nên góc đổi dấu, chiều vẽ ngược lại
      ctx.arc(cx, cy, r, -s.a0, -(s.a0 + sw), true);
      break;
    }
    case 'dim': {
      const g = dimGeom(s).segs;
      for (let i = 0; i < g.length; i += 4) {
        const [x1, y1] = map(g[i], g[i + 1]), [x2, y2] = map(g[i + 2], g[i + 3]);
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      break;
    }
    case 'group':
      for (const it of s.items) pathShape(ctx, it.s, map, scale);
      break;
    case 'fill': case 'text':
      break;
  }
}

/** Thêm các tam giác của vùng tô vào path hiện tại. */
export function pathFill(ctx: CanvasRenderingContext2D, s: Shape, map: MapFn) {
  if (s.t === 'group') { for (const it of s.items) pathFill(ctx, it.s, map); return; }
  if (s.t !== 'fill' && s.t !== 'dim') return;
  const p = s.t === 'dim' ? dimGeom(s).fills : s.pts;
  for (let i = 0; i + 5 < p.length; i += 6) {
    const [x1, y1] = map(p[i], p[i + 1]), [x2, y2] = map(p[i + 2], p[i + 3]), [x3, y3] = map(p[i + 4], p[i + 5]);
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.closePath();
  }
}

/** Vẽ chữ của đối tượng theo cách đơn giản (dùng cho hình xem trước). */
export function fillShapeText(ctx: CanvasRenderingContext2D, s: Shape, map: MapFn, scale: number) {
  if (s.t === 'group') { for (const it of s.items) fillShapeText(ctx, it.s, map, scale); return; }
  if (s.t !== 'text' && s.t !== 'dim') return;
  const px = (s.h * scale) / CAP;
  if (px < 2.5) return;
  let x: number, y: number, rot: number, str: string;
  if (s.t === 'text') {
    if (s.ex) {
      // chữ có định dạng: vẽ khung thay cho chữ khi xem trước
      const b = textBox(s);
      ctx.beginPath();
      for (let i = 0; i < 8; i += 2) { const [bx, by] = map(b[i], b[i + 1]); if (i) ctx.lineTo(bx, by); else ctx.moveTo(bx, by); }
      ctx.closePath();
      ctx.stroke();
      return;
    }
    [x, y] = map(s.x, s.y);
    rot = s.rot;
    str = s.s;
    ctx.textAlign = 'left';
  } else {
    const g = dimGeom(s);
    [x, y] = map(g.tx, g.ty);
    rot = g.rot;
    str = dimLabel(s);
    ctx.textAlign = 'center';
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-rot);
  ctx.font = `${px}px ${FONT_FAMILY}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(str, 0, 0);
  ctx.restore();
}

export interface SketchDrawOpts {
  /** Màu CSS của layer (null = layer đang ẩn). */
  colorOf(layer: string): string | null;
  /** Màu RGB / FG_COLOR → CSS. */
  css(color: number): string;
  /** Màu (số) của layer – để vẽ chữ. */
  layerColor(layer: string): number;
  dark: boolean;
  selected?: Set<number>;
  /** Đối tượng đang rê chuột qua. */
  hot?: number;
  /** Vùng đang nhìn (toạ độ bản vẽ) – bỏ qua đối tượng nằm ngoài. */
  view?: Bounds;
  /** Bề dày nét (px CSS) theo màu – dùng khi in theo bảng nét bút. */
  widthOf?(color: number): number;
}

interface Bucket { css: string; lt: string; w: number; paths: Shape[]; fills: Shape[] }

const textItems = new WeakMap<Shape, TextItem>();

function textItem(s: Extract<Shape, { t: 'text' }>, color: number): TextItem {
  let it = textItems.get(s);
  if (!it) {
    const ex = s.ex;
    it = {
      x: s.x, y: s.y, rot: s.rot, h: s.h,
      lines: ex ? ex.lines : [[{ t: s.s, h: s.h }]],
      ha: ex?.ha ?? 0, va: ex?.va ?? 0, wrap: ex?.wrap ?? 0, lineH: ex?.lineH ?? s.h * 1.6, wf: ex?.wf ?? 1,
      fit: ex?.fit, m: ex?.m, layer: 0, color, ent: -1,
    };
    textItems.set(s, it);
  }
  it.color = color;
  return it;
}

const dimFills = new WeakMap<Shape, Shape>();
function dimFill(s: Shape, f: number[]): Shape {
  let o = dimFills.get(s);
  if (!o) { o = { t: 'fill', pts: f }; dimFills.set(s, o); }
  return o;
}

/** Vẽ toàn bộ đối tượng; gom theo màu và kiểu nét để ít lệnh vẽ. */
export function drawSketch(ctx: CanvasRenderingContext2D, ents: SEnt[], map: MapFn, scale: number, o: SketchDrawOpts) {
  if (!ents.length) return;
  const buckets = new Map<string, Bucket>();
  const texts: TextItem[] = [];
  const dims: { s: Shape; css: string }[] = [];
  const sel: SEnt[] = [];
  const vw = o.view;
  const minSize = 0.6 / scale;
  const put = (s: Shape, css: string, lt: string, color: number) => {
    if (s.t === 'group') {
      for (const it of s.items) {
        if (it.c === undefined) put(it.s, css, lt, color);
        else put(it.s, o.css(it.c), lt, it.c);
      }
      return;
    }
    if (s.t === 'text') { texts.push(textItem(s, color)); return; }
    const key = css + '|' + lt;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { css, lt, w: o.widthOf ? o.widthOf(color) : 1.2, paths: [], fills: [] }));
    if (s.t === 'fill') b.fills.push(s);
    else {
      b.paths.push(s);
      if (s.t === 'dim') {
        dims.push({ s, css });
        const f = dimGeom(s).fills;
        if (f.length) b.fills.push(dimFill(s, f));
      }
    }
  };
  for (const e of ents) {
    const lc = o.colorOf(e.layer);
    if (!lc) continue;
    const b = boundsOf(e.shape);
    if (vw && (b.maxX < vw.minX || b.minX > vw.maxX || b.maxY < vw.minY || b.minY > vw.maxY)) continue;
    const isSel = o.selected?.has(e.id) || e.id === o.hot;
    if (isSel) sel.push(e);
    // quá nhỏ trên màn hình: vẽ một chấm
    if (!isSel && b.maxX - b.minX < minSize && b.maxY - b.minY < minSize && e.shape.t !== 'text') {
      const css = e.color !== undefined ? o.css(e.color) : lc;
      put({ t: 'line', x1: b.minX, y1: b.minY, x2: b.maxX, y2: b.maxY }, css, '', 0);
      continue;
    }
    if (e.color !== undefined) put(e.shape, o.css(e.color), e.lt ?? '', e.color);
    else put(e.shape, lc, e.lt ?? '', o.layerColor(e.layer));
  }
  ctx.save();
  ctx.lineWidth = 1.2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
  for (const b of buckets.values()) {
    ctx.strokeStyle = b.css;
    ctx.fillStyle = b.css;
    if (b.fills.length) {
      ctx.beginPath();
      for (const s of b.fills) pathFill(ctx, s, map);
      ctx.fill();
    }
    if (b.paths.length) {
      ctx.setLineDash(LINETYPES[b.lt] ?? []);
      ctx.lineWidth = b.w;
      ctx.beginPath();
      for (const s of b.paths) pathShape(ctx, s, map, scale);
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);
  for (const d of dims) {
    ctx.fillStyle = d.css;
    fillShapeText(ctx, d.s, map, scale);
  }
  if (texts.length) {
    const [e, f] = map(0, 0);
    const dpr = ctx.getTransform().a || 1;
    ctx.save();
    drawTexts(ctx, texts, { a: scale, b: 0, c: 0, d: -scale, e, f }, dpr, { dark: o.dark, layerVisible: [true], minPx: 2.5 });
    ctx.restore();
  }
  if (sel.length) {
    // đối tượng đang chọn: nét đứt màu cam + khung quanh chữ
    ctx.strokeStyle = '#ff9f1a';
    ctx.fillStyle = 'rgba(255,159,26,0.28)';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    for (const e of sel) pathSelection(ctx, e.shape, map, scale);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    for (const e of sel) pathFill(ctx, e.shape, map);
    ctx.fill();
    ctx.fillStyle = '#ff9f1a';
    for (const e of sel) if (e.shape.t === 'dim') fillShapeText(ctx, e.shape, map, scale);
  }
  ctx.restore();
}

/** Đường bao dùng để tô sáng đối tượng đang chọn (nét + khung chữ). */
export function pathSelection(ctx: CanvasRenderingContext2D, s: Shape, map: MapFn, scale: number) {
  if (s.t === 'group') { for (const it of s.items) pathSelection(ctx, it.s, map, scale); return; }
  if (s.t === 'text') {
    const b = textBox(s);
    for (let i = 0; i < 8; i += 2) { const [x, y] = map(b[i], b[i + 1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.closePath();
    return;
  }
  pathShape(ctx, s, map, scale);
}

/** Bề rộng thật của chữ (đơn vị bản vẽ), đo bằng font đang dùng. */
export function textWidth(ctx: CanvasRenderingContext2D, s: string, h: number): number {
  ctx.save();
  ctx.font = `100px ${FONT_FAMILY}`;
  const w = ctx.measureText(s).width;
  ctx.restore();
  return (w / 100) * (h / CAP);
}
