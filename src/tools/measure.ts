/**
 * Công cụ đo và xem thông tin.
 * Cách đặt điểm trên điện thoại: chạm → hiện con trỏ (có bắt điểm) + kính lúp;
 * kéo tay cầm bên dưới con trỏ để chỉnh; bấm "Đặt điểm" để xác nhận.
 */
import type { Tool, Viewer } from '../render/viewer';
import { pickEntity, type SnapResult, type SnapType } from '../geometry/snap';
import { pointInPolygon, polygonArea, polylineLength } from '../geometry/math';

export type Mode = 'inspect' | 'dist' | 'path' | 'area' | 'angle' | 'radius';

export interface Measurement {
  id: number;
  kind: 'dist' | 'path' | 'area' | 'angle' | 'radius';
  pts: number[];
  /** Giá trị tính sẵn (đơn vị bản vẽ / radian). */
  len?: number;
  dx?: number;
  dy?: number;
  angle?: number;
  area?: number;
  r?: number;
  arcLen?: number;
  /** Đo từ đối tượng (chạm vào hình kín / đường tròn). */
  fromEnt?: boolean;
}

export interface Cursor extends SnapResult {}

export interface MeasureCallbacks {
  onChange(): void;
  onPick(ent: number): void;
  onMessage(msg: string): void;
}

export const SNAP_DEFAULT: Record<SnapType, boolean> = {
  end: true, mid: true, center: true, quad: true, int: true, perp: true, tan: true, near: true, node: true, ins: false,
};

export const HANDLE_OFFSET = 70; // px: tay cầm nằm dưới điểm để ngón tay không che
export const HANDLE_R = 22;

export class MeasureTool implements Tool {
  mode: Mode = 'inspect';
  points: number[] = [];
  cursor: Cursor | null = null;
  results: Measurement[] = [];
  snaps: Record<SnapType, boolean> = { ...SNAP_DEFAULT };
  snapOn = true;
  /** Chạm là đặt điểm ngay (không cần bấm nút xác nhận). */
  quickPlace = false;
  /** Đang chờ chạm vào hình kín (đo diện tích theo đối tượng). */
  pickClosed = false;
  private dragging = false;
  private seq = 1;
  dark = true;

  allowDoubleTap = true;
  /** Dùng chuột: nhấp là đặt điểm, con trỏ đi theo chuột. */
  fine = false;

  constructor(private v: Viewer, private cb: MeasureCallbacks) {}

  setMode(m: Mode) {
    this.mode = m;
    this.points = [];
    this.cursor = null;
    this.pickClosed = false;
    this.allowDoubleTap = m === 'inspect';
    if (m !== 'inspect') this.v.setHighlight(-1);
    this.v.requestRender();
    this.cb.onChange();
  }

  /** Số điểm cần cho phép đo (0 = không giới hạn). */
  get needPoints(): number {
    return this.mode === 'dist' ? 2 : this.mode === 'angle' ? 3 : 0;
  }

  private snapRadiusWorld(px = 26) {
    return px / this.v.s;
  }

  snapAt(sx: number, sy: number): Cursor {
    const [x, y] = this.v.toWorld(sx, sy);
    if (!this.snapOn || !this.v.space) return { x, y, type: null, ent: -1 };
    const n = this.points.length;
    return this.v.snap(x, y, {
      enabled: this.snaps,
      radius: this.snapRadiusWorld(),
      from: n >= 2 ? [this.points[n - 2], this.points[n - 1]] : null,
    });
  }

  /* -------------------------- sự kiện chạm -------------------------- */

  onTap(sx: number, sy: number) {
    const sp = this.v.space;
    if (!sp) return;
    if (this.mode === 'inspect') {
      const idx = this.v.snapIndex();
      const [x, y] = this.v.toWorld(sx, sy);
      let ent = idx ? pickEntity(sp, idx, x, y, this.snapRadiusWorld(22), this.v.entVisible) : -1;
      if (ent < 0) ent = this.pickText(x, y);
      this.v.setHighlight(ent);
      this.cb.onPick(ent);
      return;
    }
    if (this.mode === 'radius') {
      const idx = this.v.snapIndex();
      const [x, y] = this.v.toWorld(sx, sy);
      const ent = idx ? pickEntity(sp, idx, x, y, this.snapRadiusWorld(22), this.v.entVisible) : -1;
      const e = ent >= 0 ? sp.ents[ent] : null;
      if (!e || (e.t !== 'CIRCLE' && e.t !== 'ARC') || typeof e.p?.r !== 'number' || !isFinite(e.p.r as number)) {
        this.cb.onMessage('Hãy chạm vào một đường tròn hoặc cung tròn.');
        return;
      }
      this.v.setHighlight(ent);
      this.addResult({
        kind: 'radius', pts: [e.p!.x as number, e.p!.y as number, x, y], r: e.p!.r as number,
        arcLen: e.p!.len as number, fromEnt: true,
      });
      return;
    }
    if (this.mode === 'area' && this.pickClosed) {
      const [x, y] = this.v.toWorld(sx, sy);
      const hit = this.pickClosedEnt(x, y);
      if (hit < 0) {
        this.cb.onMessage('Không tìm thấy hình kín tại chỗ chạm. Hãy chạm vào bên trong một polyline kín, đường tròn hoặc hatch.');
        return;
      }
      const e = sp.ents[hit];
      this.v.setHighlight(hit);
      const poly = e.poly!;
      this.addResult({
        kind: 'area', pts: poly.slice(),
        area: typeof e.p?.area === 'number' ? (e.p.area as number) : Math.abs(polygonArea(poly)),
        len: typeof e.p?.len === 'number' ? (e.p.len as number) : polylineLength(poly, true),
        fromEnt: true,
      });
      this.pickClosed = false;
      this.cb.onChange();
      return;
    }
    this.cursor = this.snapAt(sx, sy);
    if (this.quickPlace || this.fine) this.place();
    this.v.requestRender();
    this.cb.onChange();
  }

  /** Đang ở chế độ đặt điểm (khoảng cách, gấp khúc, diện tích, góc). */
  get pointMode(): boolean {
    return this.mode !== 'inspect' && this.mode !== 'radius' && !this.pickClosed;
  }

  onHover(sx: number, sy: number) {
    if (!this.fine || !this.pointMode) return;
    this.cursor = this.snapAt(sx, sy);
    this.v.requestRender();
    this.cb.onChange();
  }

  onHoverEnd() {
    if (!this.fine || !this.cursor) return;
    this.cursor = null;
    this.v.requestRender();
    this.cb.onChange();
  }

  /** Chuột phải / Enter: kết thúc phép đo nhiều điểm, hoặc huỷ các điểm đang đặt. */
  onSecondary() {
    this.enter();
  }

  enter() {
    const n = this.points.length / 2;
    if ((this.mode === 'path' && n >= 2) || (this.mode === 'area' && n >= 3)) this.finish();
    else this.cancel();
  }

  /** Huỷ các điểm đang đặt dở (Esc). Trả về true nếu có gì để huỷ. */
  cancel(): boolean {
    const had = this.points.length > 0 || this.pickClosed;
    this.points = [];
    this.pickClosed = false;
    if (!this.fine) this.cursor = null;
    this.v.requestRender();
    this.cb.onChange();
    return had;
  }

  onPointerDown(sx: number, sy: number): boolean {
    if (this.fine || !this.cursor || this.mode === 'inspect' || this.mode === 'radius') return false;
    const [cx, cy] = this.v.toScreen(this.cursor.x, this.cursor.y);
    if (Math.hypot(sx - cx, sy - (cy + HANDLE_OFFSET)) <= HANDLE_R + 10) {
      this.dragging = true;
      return true;
    }
    return false;
  }

  onPointerMove(sx: number, sy: number) {
    if (!this.dragging) return;
    this.cursor = this.snapAt(sx, sy - HANDLE_OFFSET);
    this.v.requestRender();
    this.cb.onChange();
  }

  onPointerUp() {
    this.dragging = false;
    this.v.requestRender();
  }

  loupe() {
    if (this.fine || !this.cursor || this.mode === 'inspect' || this.mode === 'radius') return null;
    return { x: this.cursor.x, y: this.cursor.y };
  }

  /* --------------------------- thao tác --------------------------- */

  togglePickClosed() {
    this.pickClosed = !this.pickClosed;
    this.cursor = null;
    this.v.requestRender();
    this.cb.onChange();
  }

  /** Xác nhận điểm tại con trỏ. */
  place() {
    if (!this.cursor) return;
    this.points.push(this.cursor.x, this.cursor.y);
    this.cursor = null;
    const n = this.points.length / 2;
    if (this.needPoints && n >= this.needPoints) this.finish();
    this.v.requestRender();
    this.cb.onChange();
  }

  undo() {
    if (this.cursor) this.cursor = null;
    else if (this.points.length) this.points.splice(-2, 2);
    else if (this.results.length) this.results.pop();
    this.v.requestRender();
    this.cb.onChange();
  }

  /** Kết thúc phép đo nhiều điểm (đường gấp khúc, diện tích). */
  finish() {
    const p = this.points;
    const n = p.length / 2;
    if (this.mode === 'dist' && n >= 2) {
      const dx = p[2] - p[0], dy = p[3] - p[1];
      this.addResult({ kind: 'dist', pts: p.slice(0, 4), len: Math.hypot(dx, dy), dx, dy, angle: Math.atan2(dy, dx) });
    } else if (this.mode === 'path' && n >= 2) {
      this.addResult({ kind: 'path', pts: p.slice(), len: polylineLength(p) });
    } else if (this.mode === 'area' && n >= 3) {
      this.addResult({ kind: 'area', pts: p.slice(), area: Math.abs(polygonArea(p)), len: polylineLength(p, true) });
    } else if (this.mode === 'angle' && n >= 3) {
      // đỉnh góc là điểm thứ nhất
      const a1 = Math.atan2(p[3] - p[1], p[2] - p[0]);
      const a2 = Math.atan2(p[5] - p[1], p[4] - p[0]);
      let a = Math.abs(a2 - a1);
      if (a > Math.PI) a = 2 * Math.PI - a;
      this.addResult({ kind: 'angle', pts: p.slice(0, 6), angle: a });
    } else if (n > 0) {
      this.cb.onMessage(this.mode === 'area' ? 'Cần ít nhất 3 điểm để tính diện tích.' : 'Cần ít nhất 2 điểm.');
      return;
    }
    this.points = [];
    this.cursor = null;
    this.v.requestRender();
    this.cb.onChange();
  }

  private addResult(m: Omit<Measurement, 'id'>) {
    this.results.push({ ...m, id: this.seq++ });
    this.points = [];
    this.v.requestRender();
    this.cb.onChange();
  }

  remove(id: number) {
    this.results = this.results.filter((r) => r.id !== id);
    this.v.requestRender();
    this.cb.onChange();
  }

  clear() {
    this.results = [];
    this.points = [];
    this.cursor = null;
    this.v.setHighlight(-1);
    this.v.requestRender();
    this.cb.onChange();
  }

  /** Giá trị tạm thời (đang đo) để hiển thị. */
  live(): Measurement | null {
    const p = this.cursor ? [...this.points, this.cursor.x, this.cursor.y] : this.points;
    const n = p.length / 2;
    if (n < 2) return null;
    switch (this.mode) {
      case 'dist': {
        const dx = p[2] - p[0], dy = p[3] - p[1];
        return { id: 0, kind: 'dist', pts: p, len: Math.hypot(dx, dy), dx, dy, angle: Math.atan2(dy, dx) };
      }
      case 'path': return { id: 0, kind: 'path', pts: p, len: polylineLength(p) };
      case 'area': return { id: 0, kind: 'area', pts: p, area: n >= 3 ? Math.abs(polygonArea(p)) : 0, len: polylineLength(p, n >= 3) };
      case 'angle': {
        if (n < 3) return null;
        const a1 = Math.atan2(p[3] - p[1], p[2] - p[0]);
        const a2 = Math.atan2(p[5] - p[1], p[4] - p[0]);
        let a = Math.abs(a2 - a1);
        if (a > Math.PI) a = 2 * Math.PI - a;
        return { id: 0, kind: 'angle', pts: p, angle: a };
      }
    }
    return null;
  }

  private pickText(x: number, y: number): number {
    const sp = this.v.space!;
    const r = this.snapRadiusWorld(30);
    let best = -1, bd = r;
    for (const t of sp.texts) {
      if (!this.v.layerVisible[t.layer]) continue;
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < bd || (d < t.h * 6 && d < bd * 4 && best < 0)) {
        bd = d;
        best = t.ent;
      }
    }
    return best;
  }

  private pickClosedEnt(x: number, y: number): number {
    const sp = this.v.space!;
    let best = -1, bestA = Infinity;
    sp.ents.forEach((e, i) => {
      if (!e.poly || e.poly.length < 6 || !this.v.layerVisible[e.layer]) return;
      if (!pointInPolygon(x, y, e.poly)) return;
      const a = Math.abs(polygonArea(e.poly));
      if (a < bestA) {
        bestA = a;
        best = i;
      }
    });
    return best;
  }

  /* ------------------------------ vẽ ------------------------------ */

  drawOverlay(ctx: CanvasRenderingContext2D, v: Viewer) {
    const accent = this.dark ? '#ffd23f' : '#d6336c';
    const label = (x: number, y: number, s: string) => drawLabel(ctx, x, y, s, this.dark);
    for (const r of this.results) this.drawMeasure(ctx, v, r, accent, label, false);
    const live = this.live();
    // các điểm đã đặt
    if (this.points.length) {
      const m: Measurement = live ?? { id: 0, kind: this.mode as Measurement['kind'], pts: this.points };
      this.drawMeasure(ctx, v, m, '#4dabf7', label, true);
    }
    if (this.cursor && this.mode !== 'inspect') {
      const [cx, cy] = v.toScreen(this.cursor.x, this.cursor.y);
      drawCrosshair(ctx, cx, cy, this.dark);
      if (this.cursor.type) drawSnapMarker(ctx, cx, cy, this.cursor.type);
      if (this.fine) {
        // máy tính: ghi tên kiểu bắt điểm cạnh con trỏ
        if (this.cursor.type) drawTip(ctx, cx + 14, cy + 14, SNAP_LABEL[this.cursor.type], this.dark);
        return;
      }
      // tay cầm để kéo chỉnh điểm
      ctx.save();
      ctx.strokeStyle = '#4dabf7';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, cy + 8);
      ctx.lineTo(cx, cy + HANDLE_OFFSET - HANDLE_R);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(77,171,247,0.35)';
      ctx.strokeStyle = '#4dabf7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy + HANDLE_OFFSET, HANDLE_R, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✥', cx, cy + HANDLE_OFFSET + 1);
      ctx.restore();
    }
  }

  drawLoupe(ctx: CanvasRenderingContext2D, _v: Viewer, map: (x: number, y: number) => [number, number]) {
    if (!this.cursor) return;
    const [x, y] = map(this.cursor.x, this.cursor.y);
    const n = this.points.length;
    if (n >= 2) {
      const [px, py] = map(this.points[n - 2], this.points[n - 1]);
      ctx.save();
      ctx.strokeStyle = '#4dabf7';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.restore();
    }
    if (this.cursor.type) drawSnapMarker(ctx, x, y, this.cursor.type, 1.2);
  }

  private drawMeasure(
    ctx: CanvasRenderingContext2D, v: Viewer, m: Measurement, color: string,
    label: (x: number, y: number, s: string) => void, live: boolean,
  ) {
    const pts = m.pts;
    const S: [number, number][] = [];
    for (let i = 0; i < pts.length; i += 2) S.push(v.toScreen(pts[i], pts[i + 1]));
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    if (m.kind === 'radius') {
      const [cx, cy] = S[0];
      const r = (m.r ?? 0) * v.s;
      const ang = Math.atan2(S[1][1] - cy, S[1][0] - cx);
      const ex = cx + r * Math.cos(ang), ey = cy + r * Math.sin(ang);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      dot(ctx, cx, cy);
      arrow(ctx, cx, cy, ex, ey);
      ctx.restore();
      label((cx + ex) / 2, (cy + ey) / 2, this.fmt?.(m) ?? '');
      return;
    }
    if (m.kind === 'area' && S.length >= 3) {
      ctx.globalAlpha = 0.18;
      ctx.beginPath();
      S.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.beginPath();
    if (m.kind === 'angle') {
      if (S.length >= 2) { ctx.moveTo(...S[0]); ctx.lineTo(...S[1]); }
      if (S.length >= 3) { ctx.moveTo(...S[0]); ctx.lineTo(...S[2]); }
    } else {
      S.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (m.kind === 'area' && S.length >= 3 && !m.fromEnt) ctx.closePath();
    }
    if (live) ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (!m.fromEnt) for (const [x, y] of S) dot(ctx, x, y);
    if (m.kind === 'angle' && S.length >= 3) {
      const a1 = Math.atan2(S[1][1] - S[0][1], S[1][0] - S[0][0]);
      const a2 = Math.atan2(S[2][1] - S[0][1], S[2][0] - S[0][0]);
      let d = a2 - a1;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      ctx.beginPath();
      ctx.arc(S[0][0], S[0][1], 28, a1, a1 + d, d < 0);
      ctx.stroke();
    }
    ctx.restore();
    const txt = this.fmt?.(m) ?? '';
    if (!txt) return;
    if (m.kind === 'dist' && S.length >= 2) label((S[0][0] + S[1][0]) / 2, (S[0][1] + S[1][1]) / 2, txt);
    else if (m.kind === 'angle' && S.length >= 1) label(S[0][0] + 20, S[0][1] - 26, txt);
    else if (m.kind === 'area' && S.length >= 3) {
      let cx = 0, cy = 0;
      for (const [x, y] of S) { cx += x; cy += y; }
      label(cx / S.length, cy / S.length, txt);
    } else if (S.length >= 2) label(S[S.length - 1][0], S[S.length - 1][1] - 18, txt);
  }

  /** Hàm định dạng nhãn (do giao diện cung cấp, theo đơn vị đang chọn). */
  fmt?: (m: Measurement) => string;
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.beginPath();
  ctx.arc(x, y, 3.5, 0, Math.PI * 2);
  ctx.fill();
}

function arrow(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
  const a = Math.atan2(y1 - y0, x1 - x0);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - 10 * Math.cos(a - 0.35), y1 - 10 * Math.sin(a - 0.35));
  ctx.lineTo(x1 - 10 * Math.cos(a + 0.35), y1 - 10 * Math.sin(a + 0.35));
  ctx.closePath();
  ctx.fill();
}

export function drawLabel(ctx: CanvasRenderingContext2D, x: number, y: number, s: string, dark: boolean) {
  ctx.save();
  ctx.font = "600 13px 'Be Vietnam Pro', system-ui, -apple-system, Roboto, sans-serif";
  const lines = s.split('\n');
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 12;
  const h = lines.length * 16 + 6;
  ctx.fillStyle = dark ? 'rgba(20,22,28,0.88)' : 'rgba(255,255,255,0.92)';
  ctx.strokeStyle = dark ? '#ffd23f' : '#d6336c';
  ctx.lineWidth = 1;
  const bx = x - w / 2, by = y - h / 2;
  ctx.beginPath();
  ctx.roundRect?.(bx, by, w, h, 6) ?? ctx.rect(bx, by, w, h);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = dark ? '#fff' : '#111';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  lines.forEach((l, i) => ctx.fillText(l, x, by + 4 + i * 16));
  ctx.restore();
}

export function drawTip(ctx: CanvasRenderingContext2D, x: number, y: number, s: string, dark: boolean) {
  ctx.save();
  ctx.font = "600 12px 'Be Vietnam Pro', system-ui, -apple-system, sans-serif";
  const w = ctx.measureText(s).width + 12;
  ctx.fillStyle = dark ? 'rgba(57,211,83,0.92)' : 'rgba(25,135,60,0.92)';
  ctx.beginPath();
  ctx.roundRect?.(x, y, w, 20, 5) ?? ctx.rect(x, y, w, 20);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText(s, x + 6, y + 10.5);
  ctx.restore();
}

export function drawCrosshair(ctx: CanvasRenderingContext2D, x: number, y: number, dark: boolean) {
  ctx.save();
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.9)' : 'rgba(0,0,0,0.85)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x - 40, y); ctx.lineTo(x - 6, y);
  ctx.moveTo(x + 6, y); ctx.lineTo(x + 40, y);
  ctx.moveTo(x, y - 40); ctx.lineTo(x, y - 6);
  ctx.moveTo(x, y + 6); ctx.lineTo(x, y + 40);
  ctx.stroke();
  ctx.strokeRect(x - 5, y - 5, 10, 10);
  ctx.restore();
}

/** Ký hiệu bắt điểm giống AutoCAD. */
export function drawSnapMarker(ctx: CanvasRenderingContext2D, x: number, y: number, t: SnapType, k = 1) {
  const r = 8 * k;
  ctx.save();
  ctx.strokeStyle = '#39d353';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  switch (t) {
    case 'end':
      ctx.rect(x - r, y - r, 2 * r, 2 * r);
      break;
    case 'mid':
      ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x - r, y + r * 0.8); ctx.closePath();
      break;
    case 'center':
      ctx.arc(x, y, r, 0, Math.PI * 2);
      break;
    case 'quad':
      ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
      break;
    case 'int':
      ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r);
      ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r);
      break;
    case 'perp':
      ctx.moveTo(x - r, y - r); ctx.lineTo(x - r, y + r); ctx.lineTo(x + r, y + r);
      ctx.moveTo(x - r, y); ctx.lineTo(x, y); ctx.lineTo(x, y + r);
      break;
    case 'tan':
      ctx.arc(x, y + r * 0.25, r * 0.75, 0, Math.PI * 2);
      ctx.moveTo(x - r, y - r * 0.5); ctx.lineTo(x + r, y - r * 0.5);
      break;
    case 'near':
      ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y - r); ctx.lineTo(x - r, y + r); ctx.lineTo(x + r, y + r); ctx.closePath();
      break;
    case 'node':
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.moveTo(x - r * 0.7, y - r * 0.7); ctx.lineTo(x + r * 0.7, y + r * 0.7);
      ctx.moveTo(x + r * 0.7, y - r * 0.7); ctx.lineTo(x - r * 0.7, y + r * 0.7);
      break;
    case 'ins':
      ctx.rect(x - r, y - r, r * 1.2, r * 1.2);
      ctx.rect(x - r * 0.2, y - r * 0.2, r * 1.2, r * 1.2);
      break;
  }
  ctx.stroke();
  ctx.restore();
}

export const SNAP_LABEL: Record<SnapType, string> = {
  end: 'Điểm mút', mid: 'Trung điểm', center: 'Tâm', quad: 'Góc phần tư', int: 'Giao điểm',
  perp: 'Vuông góc', tan: 'Tiếp tuyến', near: 'Điểm gần nhất', node: 'Điểm nút', ins: 'Điểm chèn',
};
