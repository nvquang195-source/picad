/**
 * PiCAD Pro – các lệnh mở rộng (bản 3.2): BLOCK, INSERT, CHAMFER, BREAK, JOIN, LENGTHEN, PEDIT, ALIGN,
 * DIVIDE, MEASURE, DRAWORDER, ELLIPSE, SPLINE, XLINE, RAY, POINT, DONUT, REVCLOUD, MTEXT, DIMBASELINE.
 * Mỗi lệnh là một bảng hàm nhỏ; DrawTool gọi vào ở từng bước (xem các chỗ dùng EXT trong tool.ts).
 */
import type { Mat } from '../geometry/math';
import { TAU, arcArc, segArc } from '../geometry/math';
import type { CmdInfo, CmdOption, DrawTool, Picked } from './tool';
import { boundsOf, geomOf, rotateMat, scaleMat, transformShape, type GItem, type Shape } from './model';
import {
  alignMat, breakShape, chamferLines, ellipseShape, extendArc, joinShapes, lengthenShape, pathOf, pointShape, donutShape,
  revcloudShape, reversePline, splineShape,
} from './geom2';

export type ExtCmd =
  | 'block' | 'insert' | 'chamfer' | 'break' | 'join' | 'lengthen' | 'pedit' | 'align' | 'divide' | 'measure' | 'draworder'
  | 'ellipse' | 'spline' | 'xline' | 'ray' | 'point' | 'donut' | 'revcloud' | 'mtext' | 'dimbase';

export const EXT_INFO: Record<ExtCmd, CmdInfo> = {
  block: { name: 'BLOCK', label: 'Tạo block từ các đối tượng', short: 'Tạo block', alias: ['b', 'block', 'bmake'], group: 'edit' },
  insert: { name: 'INSERT', label: 'Chèn block', short: 'Chèn block', alias: ['i', 'insert', 'ddinsert'], group: 'draw' },
  chamfer: { name: 'CHAMFER', label: 'Vát góc', alias: ['cha', 'chamfer'], group: 'edit' },
  break: { name: 'BREAK', label: 'Ngắt đối tượng giữa hai điểm', short: 'Ngắt', alias: ['br', 'break'], group: 'edit' },
  join: { name: 'JOIN', label: 'Nối các đối tượng', short: 'Nối', alias: ['j', 'join'], group: 'edit' },
  lengthen: { name: 'LENGTHEN', label: 'Đổi độ dài', short: 'Đổi dài', alias: ['len', 'lengthen'], group: 'edit' },
  pedit: { name: 'PEDIT', label: 'Sửa polyline (đóng, mở, nối, đảo chiều)', short: 'Sửa pline', alias: ['pe', 'pedit'], group: 'edit' },
  align: { name: 'ALIGN', label: 'Căn chỉnh (di chuyển + xoay theo hai cặp điểm)', short: 'Căn chỉnh', alias: ['al', 'align'], group: 'edit' },
  divide: { name: 'DIVIDE', label: 'Chia đều đối tượng bằng các điểm', short: 'Chia đều', alias: ['div', 'divide'], group: 'edit' },
  measure: { name: 'MEASURE', label: 'Đặt điểm cách đều theo độ dài', short: 'Rải điểm', alias: ['me', 'measure'], group: 'edit' },
  draworder: { name: 'DRAWORDER', label: 'Thứ tự hiển thị trên / dưới', short: 'Trên/dưới', alias: ['dr', 'draworder'], group: 'edit' },
  ellipse: { name: 'ELLIPSE', label: 'Ellipse', alias: ['el', 'ellipse'], group: 'draw' },
  spline: { name: 'SPLINE', label: 'Đường cong spline', short: 'Spline', alias: ['spl', 'spline'], group: 'draw' },
  xline: { name: 'XLINE', label: 'Đường dựng hình (dài vô hạn)', short: 'Xline', alias: ['xl', 'xline'], group: 'draw' },
  ray: { name: 'RAY', label: 'Tia dựng hình', short: 'Ray', alias: ['ray'], group: 'draw' },
  point: { name: 'POINT', label: 'Điểm', alias: ['po', 'point'], group: 'draw' },
  donut: { name: 'DONUT', label: 'Vành khuyên / chấm tròn tô đặc', short: 'Donut', alias: ['do', 'donut'], group: 'draw' },
  revcloud: { name: 'REVCLOUD', label: 'Đám mây đánh dấu sửa đổi', short: 'Đám mây', alias: ['revcloud', 'rc'], group: 'draw' },
  mtext: { name: 'MTEXT', label: 'Chữ nhiều dòng', short: 'Chữ n.dòng', alias: ['mt', 'mtext'], group: 'draw' },
  dimbase: { name: 'DIMBASELINE', label: 'Kích thước chung gốc', short: 'KT chung gốc', alias: ['dba', 'dimbaseline', 'dimbase'], group: 'draw' },
};

export interface Ext {
  /** Lệnh cần chọn đối tượng trước. */
  sel?: boolean;
  /** Bước đầu tiên (mặc định 'pt'). */
  stage?: 'pt' | 'pick' | 'val';
  /** Lệnh chỉ chạy bằng câu hỏi: bỏ câu hỏi = thoát lệnh. */
  askOnly?: boolean;
  begin?(t: DrawTool): void;
  prompt(t: DrawTool, n: number, tap: string): string;
  options?(t: DrawTool, n: number): CmdOption[];
  /** Trả về true nếu đã xử lý lựa chọn. */
  option?(t: DrawTool, key: string, n: number): boolean;
  point?(t: DrawTool, x: number, y: number, n: number): void;
  pick?(t: DrawTool, x: number, y: number): void;
  preview?(t: DrawTool, x: number, y: number, n: number): Shape[];
  /** Giá trị gõ ở bước 'val': true = nhận, chuỗi = báo lỗi. */
  value?(t: DrawTool, s: string): boolean | string;
  /** Một số gõ ở bước đặt điểm (ví dụ bán kính). */
  num?(t: DrawTool, s: string): boolean | string;
  /** Enter: true = đã xử lý (không thoát lệnh). */
  enter?(t: DrawTool): boolean;
  /** Nội dung chữ ở bước 'txt'. */
  text?(t: DrawTool, s: string): void;
  /** Bước hiện tại có áp Ortho / Polar theo điểm trước không. */
  dir?(t: DrawTool): boolean;
}

const num = (s: string): number | null => {
  const v = Number(s.trim().replace(',', '.'));
  return s.trim() && isFinite(v) ? v : null;
};
const f = (v: number) => String(+v.toPrecision(8));
const say = (t: DrawTool, m: string) => t.cb.onMessage(m);
const move = (dx: number, dy: number): Mat => ({ a: 1, b: 0, c: 0, d: 1, e: dx, f: dy });
const line = (x1: number, y1: number, x2: number, y2: number): Shape => ({ t: 'line', x1, y1, x2, y2 });
const ptSize = (t: DrawTool) => (t.sk.textH > 0 ? t.sk.textH * 0.5 : 1);
/** Độ dài "rất xa" để vẽ đường dựng hình. */
const farLen = (t: DrawTool) => {
  const b = t.v.extents();
  const d = b ? Math.hypot(b.maxX - b.minX, b.maxY - b.minY) : 0;
  return Math.max(d * 20, (t.sk.textH || 1) * 4000, 1000 / t.v.s);
};
const onlyKinds = (pk: Picked | null, kinds: Shape['t'][]) => !!pk && kinds.includes(pk.e.shape.t);

/** Đặt block đã định nghĩa (toạ độ quanh gốc 0,0) vào (x,y) với tỉ lệ và góc xoay. */
function placeBlock(items: GItem[], name: string, x: number, y: number, k: number, deg: number): Shape {
  let s: Shape = { t: 'group', name, items };
  if (k !== 1) s = transformShape(s, scaleMat(0, 0, k));
  if (deg) s = transformShape(s, rotateMat(0, 0, (deg * Math.PI) / 180));
  return transformShape(s, move(x, y));
}

/** Giao điểm của đường tròn chứa cung với mọi nét biên (để kéo dài cung). */
export function circleHits(a: { cx: number; cy: number; r: number }, cutters: { segs: number[]; arcs: { cx: number; cy: number; r: number; a0: number; a1: number }[] }[]): [number, number][] {
  const full = { cx: a.cx, cy: a.cy, r: a.r, a0: 0, a1: TAU };
  const out: [number, number][] = [];
  for (const g of cutters) {
    for (let i = 0; i < g.segs.length; i += 4) for (const p of segArc(g.segs[i], g.segs[i + 1], g.segs[i + 2], g.segs[i + 3], full)) out.push(p);
    for (const b of g.arcs) for (const p of arcArc(full, b)) out.push(p);
  }
  return out;
}
export { extendArc };

export const EXT: Partial<Record<string, Ext>> = {
  /* ------------------------------ BLOCK / INSERT ------------------------------ */
  block: {
    sel: true, stage: 'val', askOnly: true,
    begin(t) {
      let k = t.sk.blocks.length + 1;
      while (t.sk.blocks.some((b) => b.name.toLowerCase() === `block${k}`)) k++;
      t.askValue('Tên block', `Block${k}`, (s) => {
        const name = s.trim();
        if (!name) return 'Hãy nhập tên block.';
        t.ext.name = name;
        t.stage = 'pt';
        return null;
      }, { text: true });
    },
    prompt: () => 'Điểm chèn (điểm gốc) của block',
    point(t, x, y) {
      const src = t.selEnts();
      if (!src.length) { t.exit(true); return; }
      const first = src[0];
      const abs: GItem[] = src.map((e) => {
        const c = e.color !== undefined ? e.color : e.layer !== first.layer ? t.view.layerColor(e.layer) : undefined;
        return c === undefined ? { s: e.shape } : { s: e.shape, c };
      });
      const name: string = t.ext.name;
      const m = move(-x, -y);
      t.sk.defineBlock(name, abs.map((it) => ({ ...it, s: transformShape(it.s, m) })));
      t.sk.batch(() => {
        if (!t.materialize()) return;
        t.sk.remove([...t.sel]);
        t.sk.addEnts([{ layer: first.layer, shape: { t: 'group', name, items: abs } }]);
      });
      say(t, `Đã tạo block “${name}” gồm ${src.length} đối tượng. Dùng lệnh INSERT (I) để chèn thêm.`);
      t.exit(true);
    },
  },
  insert: {
    stage: 'val', askOnly: true,
    begin(t) {
      const list = t.sk.blocks;
      if (!list.length) { say(t, 'Bản vẽ chưa có block nào do bạn tạo. Chọn các đối tượng rồi dùng lệnh BLOCK (B) trước; block có sẵn trong file thì dùng COPY.'); t.exit(); return; }
      const last: string = t.mem.insName && list.some((b) => b.name === t.mem.insName) ? t.mem.insName : list[list.length - 1].name;
      t.askValue(`Tên block cần chèn (${list.length} block)`, last, (s) => {
        const b = list.find((q) => q.name.toLowerCase() === s.trim().toLowerCase());
        if (!b) return `Không có block “${s.trim()}”. Các block: ${list.map((q) => q.name).join(', ')}.`;
        t.mem.insName = b.name;
        t.ext.def = b;
        t.stage = 'pt';
        return null;
      }, { text: true, opts: list.slice(-8).map((b) => ({ key: b.name, label: b.name })) });
    },
    prompt: (t) => `Điểm chèn block “${t.ext.def?.name ?? ''}” (tỉ lệ ${f(t.mem.insK ?? 1)}, xoay ${f(t.mem.insA ?? 0)}°)`,
    options: (t) => [{ key: 'S', label: `Tỉ lệ ${f(t.mem.insK ?? 1)}` }, { key: 'R', label: `Xoay ${f(t.mem.insA ?? 0)}°` }],
    option(t, key) {
      if (key === 'S') t.askNum('Hệ số tỉ lệ của block', t.mem.insK ?? 1, (v) => (v > 0 ? null : 'Tỉ lệ phải lớn hơn 0.'), (v) => { t.mem.insK = v; });
      else if (key === 'R') t.askNum('Góc xoay (độ, ngược chiều kim đồng hồ)', t.mem.insA ?? 0, () => null, (v) => { t.mem.insA = v; });
      else return false;
      return true;
    },
    point(t, x, y) {
      const d = t.ext.def;
      if (d) t.sk.add([placeBlock(d.items, d.name, x, y, t.mem.insK ?? 1, t.mem.insA ?? 0)]);
    },
    preview: (t, x, y) => (t.ext.def ? [placeBlock(t.ext.def.items, t.ext.def.name, x, y, t.mem.insK ?? 1, t.mem.insA ?? 0)] : []),
  },

  /* ------------------------------ sửa ------------------------------ */
  chamfer: {
    stage: 'pick',
    prompt: (t, _n, tap) => (t.ext.a ? `${tap} vào đường thẳng thứ hai` : `${tap} vào đường thẳng thứ nhất (vát ${f(t.mem.cd1 ?? 0)} × ${f(t.mem.cd2 ?? 0)})`),
    options: () => [{ key: 'D', label: 'Khoảng vát' }],
    option(t, key) {
      if (key !== 'D') return false;
      t.askNum('Khoảng vát trên đường thứ nhất', t.mem.cd1 ?? 0, (v) => (v >= 0 ? null : 'Hãy nhập số từ 0 trở lên.'), (v) => {
        t.mem.cd1 = v;
        t.askNum('Khoảng vát trên đường thứ hai', v, (w) => (w >= 0 ? null : 'Hãy nhập số từ 0 trở lên.'), (w) => { t.mem.cd2 = w; });
      });
      return true;
    },
    pick(t, x, y) {
      const pk = t.pickAny(x, y);
      if (!pk || pk.e.shape.t !== 'line') { say(t, 'Vát góc làm được với hai đường thẳng (phá polyline, block bằng X trước).'); return; }
      const a: Picked | undefined = t.ext.a;
      if (!a || (a.id === pk.id && a.key === pk.key)) { t.ext.a = pk; t.ext.pa = [x, y]; return; }
      const r = chamferLines(a.e.shape as any, t.ext.pa, pk.e.shape, [x, y], t.mem.cd1 ?? 0, t.mem.cd2 ?? 0);
      t.ext = {};
      if (typeof r === 'string') { say(t, r); return; }
      t.sk.batch(() => {
        t.swap(a, r.c ? [r.l1, r.c] : [r.l1]);
        t.swap(pk, [r.l2]);
      });
    },
  },
  break: {
    stage: 'pick',
    prompt: (t, _n, tap) => (t.stage === 'pick' ? `${tap} vào đối tượng tại điểm ngắt thứ nhất`
      : t.ext.first ? 'Điểm ngắt thứ nhất' : 'Điểm ngắt thứ hai — hoặc @ để tách làm đôi tại điểm thứ nhất'),
    options: (t) => (t.stage === 'pt' ? [{ key: 'F', label: 'Chọn lại điểm đầu' }, { key: '@', label: 'Tách tại điểm đầu' }] : []),
    option(t, key) {
      if (t.stage !== 'pt') return false;
      if (key === 'F') { t.ext.first = true; return true; }
      if (key === '@') { EXT.break!.point!(t, t.ext.p1[0], t.ext.p1[1], 0); return true; }
      return false;
    },
    pick(t, x, y) {
      const pk = t.pickAny(x, y);
      if (!onlyKinds(pk, ['line', 'arc', 'circle', 'pline'])) { say(t, 'Chỉ ngắt được đường thẳng, polyline, cung và đường tròn.'); return; }
      t.ext.pk = pk;
      t.ext.p1 = [x, y];
      t.stage = 'pt';
    },
    point(t, x, y) {
      if (t.ext.first) { t.ext.p1 = [x, y]; t.ext.first = false; return; }
      const pk: Picked = t.ext.pk;
      const r = breakShape(pk.e.shape, t.ext.p1[0], t.ext.p1[1], x, y);
      if (!r) say(t, pk.e.shape.t === 'circle' ? 'Đường tròn cần hai điểm ngắt khác nhau.' : 'Không ngắt được ở vị trí này.');
      else t.swap(pk, r);
      t.restart();
    },
  },
  join: {
    sel: true,
    begin(t) {
      let made = 0, n = 0;
      t.sk.batch(() => {
        if (!t.materialize()) return;
        const ents = [...t.sel].map((id) => t.sk.get(id)!).filter((e) => e && (e.shape.t === 'line' || e.shape.t === 'arc' || (e.shape.t === 'pline' && !e.shape.closed)));
        n = ents.length;
        if (n < 2) return;
        const r = joinShapes(ents.map((e) => e.shape), t.snapRadiusWorld(0.5));
        made = r.joined;
        if (!made) return;
        const { id: _id, shape: _s, ...props } = ents[0];
        t.sk.remove(ents.map((e) => e.id));
        t.sk.addEnts(r.out.map((shape) => ({ ...props, shape })));
      });
      say(t, n < 2 ? 'Hãy chọn ít nhất hai đường thẳng / polyline / cung để nối.' : made ? `Đã nối ${made} chỗ.` : 'Các đối tượng không chạm đầu nhau (hoặc không thẳng hàng) nên không nối được.');
      t.exit(true);
    },
    prompt: () => '',
  },
  lengthen: {
    stage: 'pick',
    prompt: (t, _n, tap) => {
      const m = t.mem.lenMode ?? 'de', v = t.mem.lenVal;
      if (v === undefined) return 'Chọn cách đổi độ dài: DE thêm bớt · T tổng độ dài · P phần trăm';
      return `${tap} gần đầu cần đổi (${m === 'de' ? 'thêm ' + f(v) : m === 't' ? 'tổng dài ' + f(v) : f(v) + ' %'})`;
    },
    options: () => [{ key: 'DE', label: 'Thêm / bớt' }, { key: 'T', label: 'Tổng dài' }, { key: 'P', label: 'Phần trăm' }],
    option(t, key) {
      const ask = (mode: string, q: string, init: number) => t.askNum(q, init, (v) => (mode === 'de' ? (v !== 0 ? null : 'Hãy nhập số khác 0.') : v > 0 ? null : 'Hãy nhập số lớn hơn 0.'), (v) => { t.mem.lenMode = mode; t.mem.lenVal = v; });
      if (key === 'DE') ask('de', 'Độ dài thêm vào (số âm = bớt đi)', t.mem.lenMode === 'de' ? t.mem.lenVal ?? 100 : 100);
      else if (key === 'T') ask('t', 'Tổng độ dài mới', t.mem.lenMode === 't' ? t.mem.lenVal ?? 1000 : 1000);
      else if (key === 'P') ask('p', 'Phần trăm so với độ dài hiện tại (100 = giữ nguyên)', t.mem.lenMode === 'p' ? t.mem.lenVal ?? 150 : 150);
      else return false;
      return true;
    },
    pick(t, x, y) {
      if (t.mem.lenVal === undefined) { say(t, 'Chọn DE, T hoặc P và nhập giá trị trước.'); return; }
      const pk = t.pickAny(x, y);
      if (!pk) { say(t, 'Hãy nhấp vào một đường thẳng hoặc cung.'); return; }
      const r = lengthenShape(pk.e.shape, x, y, t.mem.lenMode ?? 'de', t.mem.lenVal);
      if (typeof r === 'string') say(t, r);
      else t.swap(pk, [r]);
    },
  },
  pedit: {
    stage: 'pick',
    prompt: (t, _n, tap) => (t.ext.id === undefined ? `${tap} vào polyline (hoặc đường thẳng để đổi thành polyline)`
      : t.ext.join ? `${tap} vào đường thẳng / polyline chạm đầu để nối vào — Enter để xong` : 'Chọn: C đóng · O mở · J nối thêm · R đảo chiều — Enter để xong'),
    options(t) {
      if (t.ext.id === undefined) return [];
      const e = t.sk.get(t.ext.id);
      const closed = e?.shape.t === 'pline' && e.shape.closed;
      return [closed ? { key: 'O', label: 'Mở' } : { key: 'C', label: 'Đóng' }, { key: 'J', label: 'Nối thêm', on: !!t.ext.join }, { key: 'R', label: 'Đảo chiều' }];
    },
    option(t, key) {
      const e = t.ext.id !== undefined ? t.sk.get(t.ext.id) : undefined;
      if (!e || e.shape.t !== 'pline') return false;
      const s = e.shape;
      if (key === 'C' || key === 'O') {
        if (s.pts.length < 6) { say(t, 'Polyline cần ít nhất 3 đỉnh để đóng.'); return true; }
        t.ext.id = t.sk.replace([e.id], () => [{ ...s, closed: key === 'C' }])[0];
      } else if (key === 'R') t.ext.id = t.sk.replace([e.id], () => [reversePline(s)])[0];
      else if (key === 'J') t.ext.join = !t.ext.join;
      else return false;
      return true;
    },
    pick(t, x, y) {
      const pk = t.pickAny(x, y);
      if (t.ext.id === undefined) {
        if (!onlyKinds(pk, ['pline', 'line'])) { say(t, 'Hãy nhấp vào một polyline hoặc đường thẳng.'); return; }
        const s = pk!.e.shape;
        const pl: Shape = s.t === 'line' ? { t: 'pline', pts: [s.x1, s.y1, s.x2, s.y2], closed: false } : s;
        t.ext.id = pk!.id >= 0 && s.t === 'pline' ? pk!.id : t.swap(pk!, [pl])[0];
        t.clearSel();
        t.sel.add(t.ext.id);
        return;
      }
      if (!t.ext.join) { say(t, 'Chọn J (Nối thêm) rồi nhấp vào nét cần nối, hoặc Enter để xong.'); return; }
      const cur = t.sk.get(t.ext.id);
      if (!cur || !pk || pk.id === cur.id || !onlyKinds(pk, ['pline', 'line'])) { say(t, 'Hãy nhấp vào một đường thẳng hoặc polyline khác.'); return; }
      const r = joinShapes([cur.shape, pk.e.shape], t.snapRadiusWorld(0.5));
      if (r.joined !== 1 || r.out.length !== 1) { say(t, 'Nét này không chạm đầu polyline đang sửa.'); return; }
      t.sk.batch(() => {
        t.swap(pk, []);
        t.ext.id = t.sk.replace([cur.id], () => [r.out[0]])[0];
      });
      t.clearSel();
      t.sel.add(t.ext.id);
    },
  },
  align: {
    sel: true,
    prompt: (_t, n) => ['Điểm nguồn thứ nhất', 'Điểm đích thứ nhất', 'Điểm nguồn thứ hai — Enter nếu chỉ cần di chuyển', 'Điểm đích thứ hai'][n] ?? '',
    options: (t, n) => (n >= 2 ? [{ key: 'S', label: 'Co giãn theo hai điểm đích', on: !!t.mem.alignScale }] : []),
    option(t, key) { if (key !== 'S') return false; t.mem.alignScale = !t.mem.alignScale; return true; },
    point(t, x, y, n) {
      const P = t.pts;
      P.push(x, y);
      if (n < 3) return;
      t.applyMat(alignMat([P[0], P[1]], [P[2], P[3]], [P[4], P[5]], [P[6], P[7]], !!t.mem.alignScale));
      t.exit(true);
    },
    enter(t) {
      const P = t.pts;
      if (P.length >= 4) t.applyMat(alignMat([P[0], P[1]], [P[2], P[3]], null, null, false));
      t.exit(true);
      return true;
    },
    preview(t, x, y, n) {
      const P = t.pts, out: Shape[] = [];
      for (let i = 0; i + 3 < P.length; i += 4) out.push(line(P[i], P[i + 1], P[i + 2], P[i + 3]));
      if (n % 2 === 1) out.push(line(P[2 * n - 2], P[2 * n - 1], x, y));
      return out;
    },
  },
  divide: {
    stage: 'pick',
    prompt: (t, _n, tap) => (t.stage === 'pick' ? `${tap} vào đối tượng cần chia đều` : 'Nhập số đoạn (2 trở lên)'),
    pick(t, x, y) {
      const pk = t.pickAny(x, y);
      if (!pk || !pathOf(pk.e.shape)) { say(t, 'Chỉ chia được đường thẳng, polyline, cung và đường tròn.'); return; }
      t.ext.pk = pk;
      t.stage = 'val';
    },
    value(t, s) {
      const n = num(s);
      if (n === null || n < 2 || n > 5000 || n !== Math.floor(n)) return 'Hãy nhập số nguyên từ 2 đến 5000.';
      const P = pathOf((t.ext.pk as Picked).e.shape)!;
      const out: Shape[] = [];
      for (let i = P.closed ? 0 : 1; i < n; i++) { const p = P.at((P.len * i) / n); out.push(pointShape(p[0], p[1], ptSize(t))); }
      t.sk.add(out);
      say(t, `Đã đặt ${out.length} điểm chia (bắt điểm vào các dấu + bằng Giao điểm / Điểm mút).`);
      t.exit();
      return true;
    },
  },
  measure: {
    stage: 'pick',
    prompt: (t, _n, tap) => (t.stage === 'pick' ? `${tap} vào đối tượng, gần đầu bắt đầu đo` : 'Nhập độ dài mỗi đoạn'),
    pick(t, x, y) {
      const pk = t.pickAny(x, y);
      const P = pk ? pathOf(pk.e.shape) : null;
      if (!pk || !P) { say(t, 'Chỉ rải điểm được trên đường thẳng, polyline, cung và đường tròn.'); return; }
      t.ext.pk = pk;
      t.ext.rev = !P.closed && P.param(x, y) > P.len / 2;
      t.stage = 'val';
    },
    value(t, s) {
      const d = num(s);
      const P = pathOf((t.ext.pk as Picked).e.shape)!;
      if (d === null || !(d > 0)) return 'Hãy nhập một độ dài lớn hơn 0.';
      if (P.len / d > 5000) return 'Độ dài quá nhỏ (trên 5000 điểm).';
      const out: Shape[] = [];
      for (let q = d; q < P.len - P.len * 1e-9; q += d) { const p = P.at(t.ext.rev ? P.len - q : q); out.push(pointShape(p[0], p[1], ptSize(t))); }
      t.sk.add(out);
      say(t, `Đã đặt ${out.length} điểm, cách nhau ${f(d)}.`);
      t.exit();
      return true;
    },
  },
  draworder: {
    sel: true, stage: 'val', askOnly: true,
    begin(t) {
      t.askValue('Thứ tự hiển thị: F = đưa lên trên cùng, B = đưa xuống dưới cùng', 'F', (s) => {
        const k = s.trim().toUpperCase();
        if (k !== 'F' && k !== 'B') return 'Hãy gõ F hoặc B.';
        t.sk.batch(() => { if (t.materialize()) t.sk.reorder([...t.sel], k === 'F'); });
        say(t, k === 'F' ? 'Đã đưa lên trên cùng.' : 'Đã đưa xuống dưới các nét vẽ thêm khác (nét của bản vẽ gốc luôn nằm dưới).');
        t.exit(true);
        return null;
      }, { text: true, opts: [{ key: 'F', label: 'Lên trên' }, { key: 'B', label: 'Xuống dưới' }] });
    },
    prompt: () => '',
  },

  /* ------------------------------ vẽ ------------------------------ */
  ellipse: {
    prompt: (t, n) => (t.ext.c
      ? ['Tâm ellipse', 'Đầu trục thứ nhất', 'Nửa trục thứ hai — nhập độ dài hoặc chọn điểm'][n]
      : ['Đầu thứ nhất của trục', 'Đầu thứ hai của trục', 'Nửa trục còn lại — nhập độ dài hoặc chọn điểm'][n]) ?? '',
    options: (t, n) => (n === 0 ? [{ key: 'C', label: 'Cho tâm trước', on: !!t.ext.c }] : []),
    option(t, key, n) { if (key !== 'C' || n) return false; t.ext.c = !t.ext.c; return true; },
    dir: (t) => t.pts.length === 2,
    point(t, x, y, n) {
      const P = t.pts;
      if (n < 2) { if (!n || Math.hypot(x - P[0], y - P[1]) > 1e-9) P.push(x, y); return; }
      const [cx, cy, ax, ay] = ellAxis(t);
      const s = ellipseShape(cx, cy, ax, ay, Math.hypot(x - cx, y - cy));
      if (s) t.sk.add([s]);
      t.restart();
    },
    num(t, str) {
      if (t.pts.length !== 4) return false;
      const b = num(str);
      if (b === null || !(b > 0)) return 'Nửa trục phải lớn hơn 0.';
      const [cx, cy, ax, ay] = ellAxis(t);
      const s = ellipseShape(cx, cy, ax, ay, b);
      if (s) t.sk.add([s]);
      t.restart();
      return true;
    },
    preview(t, x, y, n) {
      const P = t.pts;
      if (n === 1) return [line(P[0], P[1], x, y)];
      if (n !== 2) return [];
      const [cx, cy, ax, ay] = ellAxis(t);
      const s = ellipseShape(cx, cy, ax, ay, Math.hypot(x - cx, y - cy), 64);
      return s ? [s] : [];
    },
  },
  spline: {
    prompt: (_t, n) => (n === 0 ? 'Điểm đầu của spline' : n === 1 ? 'Điểm tiếp theo' : 'Điểm tiếp theo — Enter để kết thúc'),
    options: (_t, n) => [...(n >= 3 ? [{ key: 'C', label: 'Đóng' }] : []), ...(n >= 1 ? [{ key: 'U', label: 'Lùi điểm' }] : [])],
    option(t, key, n) {
      if (key === 'U' && n >= 1) { t.pts.splice(-2, 2); return true; }
      if (key === 'C' && n >= 3) { const s = splineShape(t.pts.slice(), true); if (s) t.sk.add([s]); t.restart(); return true; }
      return false;
    },
    dir: (t) => t.pts.length >= 2,
    point(t, x, y, n) {
      const P = t.pts;
      if (!n || Math.hypot(x - P[2 * n - 2], y - P[2 * n - 1]) > 1e-9) P.push(x, y);
    },
    enter(t) {
      if (t.pts.length >= 4) { const s = splineShape(t.pts.slice()); if (s) t.sk.add([s]); t.restart(); return true; }
      return false;
    },
    preview(t, x, y, n) {
      if (!n) return [];
      const s = splineShape([...t.pts, x, y]);
      return s ? [s] : [];
    },
  },
  xline: {
    prompt: (t, n) => (t.ext.m ? `Điểm mà đường ${t.ext.m === 'H' ? 'ngang' : 'đứng'} đi qua` : n === 0 ? 'Điểm thứ nhất mà đường đi qua' : 'Điểm thứ hai (xác định hướng)'),
    options: (t, n) => (n === 0 ? [{ key: 'H', label: 'Ngang', on: t.ext.m === 'H' }, { key: 'V', label: 'Đứng', on: t.ext.m === 'V' }] : []),
    option(t, key, n) { if (n || (key !== 'H' && key !== 'V')) return false; t.ext.m = t.ext.m === key ? undefined : key; return true; },
    dir: (t) => t.pts.length === 2,
    point(t, x, y, n) {
      const L = farLen(t);
      if (t.ext.m) { t.sk.add([t.ext.m === 'H' ? line(x - L, y, x + L, y) : line(x, y - L, x, y + L)]); return; }
      const P = t.pts;
      if (!n) { P.push(x, y); return; }
      const d = Math.hypot(x - P[0], y - P[1]);
      if (!(d > 1e-9)) return;
      const ux = (x - P[0]) / d, uy = (y - P[1]) / d;
      t.sk.add([line(P[0] - ux * L, P[1] - uy * L, P[0] + ux * L, P[1] + uy * L)]);
    },
    preview(t, x, y, n) {
      const L = farLen(t);
      if (t.ext.m) return [t.ext.m === 'H' ? line(x - L, y, x + L, y) : line(x, y - L, x, y + L)];
      if (!n) return [];
      const P = t.pts, d = Math.hypot(x - P[0], y - P[1]);
      if (!(d > 1e-9)) return [];
      const ux = (x - P[0]) / d, uy = (y - P[1]) / d;
      return [line(P[0] - ux * L, P[1] - uy * L, P[0] + ux * L, P[1] + uy * L)];
    },
  },
  ray: {
    prompt: (_t, n) => (n === 0 ? 'Điểm gốc của tia' : 'Điểm mà tia đi qua'),
    dir: (t) => t.pts.length === 2,
    point(t, x, y, n) {
      const P = t.pts;
      if (!n) { P.push(x, y); return; }
      const d = Math.hypot(x - P[0], y - P[1]);
      if (!(d > 1e-9)) return;
      const L = farLen(t);
      t.sk.add([line(P[0], P[1], P[0] + ((x - P[0]) / d) * L, P[1] + ((y - P[1]) / d) * L)]);
    },
    preview(t, x, y, n) {
      if (!n) return [];
      const P = t.pts, d = Math.hypot(x - P[0], y - P[1]);
      if (!(d > 1e-9)) return [];
      const L = farLen(t);
      return [line(P[0], P[1], P[0] + ((x - P[0]) / d) * L, P[1] + ((y - P[1]) / d) * L)];
    },
  },
  point: {
    prompt: () => 'Vị trí điểm',
    point(t, x, y) { t.sk.add([pointShape(x, y, ptSize(t))]); },
  },
  donut: {
    stage: 'val',
    begin(t) {
      if (t.ext.ready || t.ask) return;
      const h = t.sk.textH || 1;
      t.askNum('Đường kính trong (0 = chấm tròn đặc)', t.mem.doI ?? 0, (v) => (v >= 0 ? null : 'Hãy nhập số từ 0 trở lên.'), (i) => {
        t.askNum('Đường kính ngoài', t.mem.doO ?? Math.max(h, i * 2), (v) => (v > i ? null : 'Đường kính ngoài phải lớn hơn đường kính trong.'), (o) => {
          t.mem.doI = i; t.mem.doO = o;
          t.ext.ready = true;
          t.stage = 'pt';
        });
      });
    },
    askOnly: true,
    prompt: (t) => `Tâm (đường kính ${f(t.mem.doI ?? 0)} / ${f(t.mem.doO ?? 0)}) — Enter để xong`,
    point(t, x, y) { const s = donutShape(x, y, (t.mem.doI ?? 0) / 2, (t.mem.doO ?? 1) / 2); if (s) t.sk.add([s]); },
    preview: (t, x, y) => [{ t: 'circle', cx: x, cy: y, r: (t.mem.doO ?? 1) / 2 }],
  },
  revcloud: {
    prompt: (t, n) => (n === 0 ? `Góc thứ nhất của khung đám mây (cung dài ${f(cloudArc(t))})` : 'Góc đối diện'),
    options: (_t, n) => (n === 0 ? [{ key: 'A', label: 'Độ dài cung' }] : []),
    option(t, key) {
      if (key !== 'A') return false;
      t.askNum('Độ dài mỗi cung của đám mây', cloudArc(t), (v) => (v > 0 ? null : 'Hãy nhập số lớn hơn 0.'), (v) => { t.mem.cloud = v; });
      return true;
    },
    point(t, x, y, n) {
      const P = t.pts;
      if (!n) { P.push(x, y); return; }
      if (Math.abs(x - P[0]) < 1e-9 || Math.abs(y - P[1]) < 1e-9) return;
      const s = revcloudShape([P[0], P[1], x, P[1], x, y, P[0], y], cloudArc(t));
      if (s) t.sk.add([s]);
      t.restart();
    },
    preview(t, x, y, n) {
      if (!n) return [];
      const P = t.pts;
      const s = revcloudShape([P[0], P[1], x, P[1], x, y, P[0], y], cloudArc(t));
      return s ? [s] : [];
    },
  },
  mtext: {
    prompt: (t, n) => (t.stage === 'txt' ? 'Nhập nội dung (xuống dòng gõ \\P) rồi bấm OK' : n === 0 ? `Góc thứ nhất của khung chữ (cao chữ ${f(t.sk.textH)})` : 'Góc đối diện (bề rộng khung để tự xuống dòng)'),
    point(t, x, y, n) {
      const P = t.pts;
      if (!n) { P.push(x, y); return; }
      P.push(x, y);
      t.stage = 'txt';
    },
    text(t, str) {
      const P = t.pts, h = t.sk.textH || 1;
      const s = str.trim();
      if (s && P.length >= 4) {
        const lines = s.split(/\\P|\n/i).map((q) => [{ t: q, h }]);
        const w = Math.abs(P[2] - P[0]);
        t.sk.add([{
          t: 'text', x: Math.min(P[0], P[2]), y: Math.max(P[1], P[3]), h, rot: 0, s,
          ex: { lines, ha: 0, va: 3, wrap: w > h ? w : 0, lineH: h * 1.6, wf: 1, m: true },
        }]);
      }
      t.restart();
    },
    enter(t) { if (t.stage === 'txt') { t.restart(); return true; } return false; },
    preview(t, x, y, n) {
      const P = t.pts;
      if (n === 1) return [{ t: 'pline', pts: [P[0], P[1], x, P[1], x, y, P[0], y], closed: true }];
      if (n === 2) return [{ t: 'pline', pts: [P[0], P[1], P[2], P[1], P[2], P[3], P[0], P[3]], closed: true }];
      return [];
    },
  },
  dimbase: {
    begin(t) { if (!t.findLastDim()) { say(t, 'Chưa có kích thước thẳng nào để lấy gốc. Dùng DLI hoặc DAL trước.'); t.exit(); } },
    prompt: () => 'Điểm gốc thứ hai của kích thước chung gốc — Enter để xong',
    point(t, x, y) {
      const d = baseDim(t, x, y);
      if (d) { t.sk.add([d]); t.lastDim = d as any; }
    },
    preview(t, x, y) { const d = baseDim(t, x, y); return d ? [d] : []; },
  },
};

function ellAxis(t: DrawTool): [number, number, number, number] {
  const P = t.pts;
  return t.ext.c ? [P[0], P[1], P[2], P[3]] : [(P[0] + P[2]) / 2, (P[1] + P[3]) / 2, P[2], P[3]];
}

const cloudArc = (t: DrawTool): number => t.mem.cloud ?? (t.sk.textH > 0 ? t.sk.textH * 2 : 1);

/** Kích thước chung gốc với kích thước thẳng gần nhất, đường kích thước lùi ra ngoài một bậc. */
function baseDim(t: DrawTool, x: number, y: number): Shape | null {
  const d = t.findLastDim();
  if (!d || Math.hypot(x - d.x1, y - d.y1) < 1e-9) return null;
  // pháp tuyến của đường kích thước, hướng từ điểm gốc ra phía đường kích thước
  let nx = -Math.sin(d.ang), ny = Math.cos(d.ang);
  if ((d.px - d.x1) * nx + (d.py - d.y1) * ny < 0) { nx = -nx; ny = -ny; }
  const step = d.h * 2.6;
  return { ...d, x2: x, y2: y, px: d.px + nx * step, py: d.py + ny * step, tx: undefined };
}

void boundsOf; void geomOf;
