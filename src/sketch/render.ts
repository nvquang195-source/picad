/** Vẽ các đối tượng vẽ thêm (PiCAD Pro) lên canvas 2D. */
import { sweepOf } from '../geometry/math';
import { FONT_FAMILY } from '../render/text';
import { dimGeom, dimText, type SEnt, type Shape } from './model';

export type MapFn = (x: number, y: number) => [number, number];

/** Tỉ lệ chiều cao chữ hoa / cỡ chữ (như bộ vẽ chữ của bản vẽ gốc). */
const CAP = 0.711;

/** Thêm đường bao của đối tượng vào path hiện tại (không gồm chữ). */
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
    case 'text':
      break;
  }
}

/** Vẽ chữ của đối tượng (TEXT hoặc số kích thước). */
export function fillShapeText(ctx: CanvasRenderingContext2D, s: Shape, map: MapFn, scale: number) {
  if (s.t !== 'text' && s.t !== 'dim') return;
  const px = (s.h * scale) / CAP;
  if (px < 2.5) return;
  let x: number, y: number, rot: number, str: string;
  if (s.t === 'text') {
    [x, y] = map(s.x, s.y);
    rot = s.rot;
    str = s.s;
    ctx.textAlign = 'left';
  } else {
    const g = dimGeom(s);
    [x, y] = map(g.tx, g.ty);
    rot = g.rot;
    str = dimText(g.len);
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
  selected?: Set<number>;
  /** Đối tượng đang rê chuột qua. */
  hot?: number;
}

/** Vẽ toàn bộ đối tượng; gom theo màu để ít lệnh vẽ. */
export function drawSketch(ctx: CanvasRenderingContext2D, ents: SEnt[], map: MapFn, scale: number, o: SketchDrawOpts) {
  if (!ents.length) return;
  const groups = new Map<string, SEnt[]>();
  const sel: SEnt[] = [];
  for (const e of ents) {
    const c = o.colorOf(e.layer);
    if (!c) continue;
    if (o.selected?.has(e.id) || e.id === o.hot) sel.push(e);
    let g = groups.get(c);
    if (!g) groups.set(c, (g = []));
    g.push(e);
  }
  ctx.save();
  ctx.lineWidth = 1.4;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const [c, list] of groups) {
    ctx.strokeStyle = c;
    ctx.fillStyle = c;
    ctx.beginPath();
    for (const e of list) pathShape(ctx, e.shape, map, scale);
    ctx.stroke();
    for (const e of list) fillShapeText(ctx, e.shape, map, scale);
  }
  if (sel.length) {
    // đối tượng đang chọn: nét đứt màu cam + khung quanh chữ
    ctx.strokeStyle = '#ff9f1a';
    ctx.fillStyle = '#ff9f1a';
    ctx.lineWidth = 2.6;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    for (const e of sel) {
      pathShape(ctx, e.shape, map, scale);
      if (e.shape.t === 'text') {
        const s = e.shape;
        const w = textWidth(ctx, s.s, s.h);
        const c = Math.cos(s.rot), sn = Math.sin(s.rot);
        const q = (u: number, v: number) => map(s.x + u * c - v * sn, s.y + u * sn + v * c);
        const pts = [q(0, -s.h * 0.25), q(w, -s.h * 0.25), q(w, s.h * 1.15), q(0, s.h * 1.15)];
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.closePath();
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);
    for (const e of sel) fillShapeText(ctx, e.shape, map, scale);
  }
  ctx.restore();
}

/** Bề rộng thật của chữ (đơn vị bản vẽ), đo bằng font đang dùng. */
export function textWidth(ctx: CanvasRenderingContext2D, s: string, h: number): number {
  ctx.save();
  ctx.font = `100px ${FONT_FAMILY}`;
  const w = ctx.measureText(s).width;
  ctx.restore();
  return (w / 100) * (h / CAP);
}
