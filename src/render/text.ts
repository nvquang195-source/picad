import type { TextItem, TextRun } from '../model/types';
import { cssColor } from '../model/aci';
import type { Mat } from '../geometry/math';

/** Kích thước chữ chuẩn khi đo (px) ứng với chiều cao chữ hoa = h của CAD. */
const F = 100;
/** Tỉ lệ chiều cao chữ hoa / cỡ chữ của font không chân (Roboto ≈ 0.711). */
const CAP = 0.711;
export const FONT_FAMILY = "Roboto, 'Be Vietnam Pro', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";

interface Cache {
  /** Các dòng sau khi xuống dòng tự động. */
  lines: TextRun[][];
  /** Bề rộng từng dòng (đơn vị: F = chiều cao chữ). */
  widths: number[];
}

const cache = new WeakMap<TextItem, Cache>();
let measureCtx: CanvasRenderingContext2D | null = null;

function mctx(): CanvasRenderingContext2D {
  if (!measureCtx) {
    const c = document.createElement('canvas');
    measureCtx = c.getContext('2d')!;
  }
  return measureCtx;
}

const fontFor = (px: number) => `${px.toFixed(2)}px ${FONT_FAMILY}`;

/** Bề rộng một đoạn chữ theo đơn vị F (F = chiều cao h của chữ gốc). */
function runWidth(r: TextRun, baseH: number): number {
  const ctx = mctx();
  const k = r.h / baseH;
  ctx.font = fontFor((F * k) / CAP);
  return ctx.measureText(r.t).width;
}

function layout(item: TextItem): Cache {
  let c = cache.get(item);
  if (c) return c;
  let lines = item.lines;
  if (item.wrap > 0 && item.m) {
    const maxW = (item.wrap / item.h) * F / (item.wf || 1);
    lines = [];
    for (const line of item.lines) wrapLine(line, maxW, item.h, lines);
  }
  const widths = lines.map((l) => l.reduce((s, r) => s + runWidth(r, item.h), 0));
  c = { lines, widths };
  cache.set(item, c);
  return c;
}

function wrapLine(line: TextRun[], maxW: number, baseH: number, out: TextRun[][]) {
  let cur: TextRun[] = [];
  let curW = 0;
  const pushWord = (word: string, r: TextRun) => {
    const piece: TextRun = { ...r, t: word };
    const w = runWidth(piece, baseH);
    if (curW + w > maxW * 1.02 && cur.length && word.trim()) {
      out.push(cur);
      cur = [];
      curW = 0;
      piece.t = word.replace(/^\s+/, '');
    }
    const last = cur[cur.length - 1];
    if (last && last.h === piece.h && last.c === piece.c) last.t += piece.t;
    else cur.push(piece);
    curW += runWidth(piece, baseH);
  };
  for (const r of line) {
    const words = r.t.split(/(?=\s)/);
    for (const w of words) pushWord(w, r);
  }
  out.push(cur);
}

/** Bán kính bao quanh chữ (đơn vị bản vẽ) để lọc theo khung nhìn. */
export function textRadius(item: TextItem): number {
  let chars = 0;
  for (const l of item.lines) chars = Math.max(chars, l.reduce((s, r) => s + r.t.length, 0));
  let w = item.fit ?? chars * item.h * 0.9 * (item.wf || 1);
  if (item.wrap > 0) w = Math.min(w, item.wrap);
  const n = item.wrap > 0 ? Math.max(item.lines.length, Math.ceil((chars * item.h * 0.9) / item.wrap)) : item.lines.length;
  const H = (n - 1) * item.lineH + item.h * 1.3;
  return Math.hypot(w, H) * 1.1;
}

export interface TextDrawOpts {
  dark: boolean;
  layerVisible: boolean[];
  /** Không vẽ chữ nhỏ hơn số px này. */
  minPx: number;
  highlight?: number;
  /** Màu hiển thị theo layer (khi người dùng đã đổi màu layer). */
  colorOf?: (layer: number, color: number) => number;
}

/**
 * Vẽ các chữ lên canvas 2D.
 * T: ma trận thế giới → màn hình (px CSS, trục y hướng xuống).
 * Trả về số chữ đã vẽ.
 */
export function drawTexts(ctx: CanvasRenderingContext2D, items: TextItem[], T: Mat, dpr: number, o: TextDrawOpts): number {
  const k = Math.sqrt(Math.abs(T.a * T.d - T.b * T.c));
  let drawn = 0;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  for (const it of items) {
    if (!o.layerVisible[it.layer]) continue;
    const px = it.h * k;
    if (px < o.minPx) continue;
    const L = layout(it);
    const cos = Math.cos(it.rot), sin = Math.sin(it.rot);
    // hướng u (dọc chữ) và v (lên trên) trên màn hình
    const ux = T.a * cos + T.c * sin, uy = T.b * cos + T.d * sin;
    const vx = -(T.a * -sin + T.c * cos), vy = -(T.b * -sin + T.d * cos); // canvas y xuống = -v
    const sx = T.a * it.x + T.c * it.y + T.e, sy = T.b * it.x + T.d * it.y + T.f;
    const unit = it.h / F; // 1 đơn vị canvas = unit (đơn vị bản vẽ)
    const maxW = Math.max(...L.widths, 1);
    let wf = it.wf || 1;
    if (it.fit && L.widths[0] > 0) wf = (it.fit / unit) / L.widths[0];
    ctx.setTransform(
      dpr * ux * unit * wf, dpr * uy * unit * wf,
      dpr * vx * unit, dpr * vy * unit,
      dpr * sx, dpr * sy,
    );
    const n = L.lines.length;
    const lh = (it.lineH / it.h) * F;
    let y0: number;
    if (it.m) {
      const total = (n - 1) * lh + F;
      y0 = it.va === 3 ? F : it.va === 2 ? F - total / 2 : F - total;
    } else {
      y0 = it.va === 0 ? 0 : it.va === 1 ? -0.3 * F : it.va === 2 ? F / 2 : F;
    }
    const base = cssColor(o.colorOf ? o.colorOf(it.layer, it.color) : it.color, o.dark);
    for (let i = 0; i < n; i++) {
      const w = L.widths[i];
      let x = it.ha === 0 ? 0 : it.ha === 1 ? -w / 2 : -w;
      if (it.m && it.wrap > 0 && it.ha !== 0) {
        // căn trong khung MTEXT
        x = it.ha === 1 ? -w / 2 : -w;
      }
      void maxW;
      const y = y0 + i * lh;
      for (const r of L.lines[i]) {
        const kk = r.h / it.h;
        ctx.font = fontFor((F * kk) / CAP);
        ctx.fillStyle = it.ent === o.highlight ? '#ff9f1a' : r.c !== undefined ? cssColor(r.c, o.dark) : base;
        ctx.fillText(r.t, x, y);
        x += ctx.measureText(r.t).width;
      }
    }
    drawn++;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return drawn;
}

/** Bề rộng chữ (đơn vị bản vẽ) để phóng tới khi tìm kiếm. */
export function textWidth(item: TextItem): number {
  const L = layout(item);
  return (Math.max(...L.widths, 0) * item.h / F) * (item.wf || 1);
}
