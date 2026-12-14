/**
 * PiCAD Pro – bảng thuộc tính (Properties), kiểu kích thước (Dimension Style) và bảng in PDF.
 */
import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Bounds, Drawing } from '../model/types';
import { FG_COLOR } from '../model/types';
import { cssColor } from '../model/aci';
import { polygonArea, polylineLength, sweepOf } from '../geometry/math';
import { dimGeom, dimLabel, textString, withText, type Shape } from '../sketch/model';
import { LINETYPE_NAME } from '../sketch/render';
import { parseNum, type DrawTool } from '../sketch/tool';
import { PAPERS, plotLayout, type PlotOptions } from '../export/pdf';
import { NEW_LAYER } from './DrawBar';

/** Màu chuẩn (như bảng màu chỉ số 1–9 của CAD). */
export const STD_COLORS: [number, string][] = [
  [0xff0000, 'Đỏ (1)'], [0xffff00, 'Vàng (2)'], [0x00ff00, 'Xanh lá (3)'], [0x00ffff, 'Xanh lơ (4)'], [0x0000ff, 'Xanh dương (5)'],
  [0xff00ff, 'Tím (6)'], [FG_COLOR, 'Trắng/Đen (7)'], [0x808080, 'Xám (8)'], [0xc0c0c0, 'Xám nhạt (9)'], [0xff7f00, 'Cam (30)'],
];

const TYPE_NAME: Record<Shape['t'], string> = {
  line: 'Line – đường thẳng', pline: 'Polyline', circle: 'Circle – đường tròn', arc: 'Arc – cung tròn', text: 'Text – chữ',
  dim: 'Dimension – kích thước', group: 'Block – khối', fill: 'Hatch – vùng tô đặc',
};

const VARIES = '__varies__';
const f = (v: number) => {
  if (!isFinite(v)) return '';
  const a = Math.abs(v);
  return String(+v.toFixed(a >= 1000 ? 2 : a >= 1 ? 4 : 6));
};
const deg = (r: number) => ((r * 180) / Math.PI + 360) % 360;

function Row(p: { label: string; children: ComponentChildren }) {
  return <label class="pp-row"><span>{p.label}</span>{p.children}</label>;
}

function Num(p: { label: string; value: number; onSet?: (v: number) => void; min?: number }) {
  const txt = f(p.value);
  return (
    <Row label={p.label}>
      <input key={txt} class={p.onSet ? '' : 'ro'} defaultValue={txt} readOnly={!p.onSet} inputMode="decimal"
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        onChange={(e) => {
          const el = e.target as HTMLInputElement;
          const v = parseNum(el.value);
          if (v === null || (p.min !== undefined && v < p.min) || !p.onSet) { el.value = txt; return; }
          p.onSet(v);
        }} />
    </Row>
  );
}

export function PropsPanel(p: { tool: DrawTool; drawing: Drawing; dark: boolean; onNewLayer: () => void; onChange: () => void }) {
  const t = p.tool, sk = t.sk;
  const total = t.selCount;
  const ents = t.selEnts(2000);
  const one = total === 1 ? ents[0] : null;
  const common = <T,>(get: (e: (typeof ents)[number]) => T): T | typeof VARIES | undefined => {
    if (!ents.length) return undefined;
    const v = get(ents[0]);
    return ents.every((e) => get(e) === v) ? v : VARIES;
  };
  const layers = p.drawing.layers.map((l) => l.name).filter((n, i, a) => a.indexOf(n) === i)
    .sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }));

  const layer = total ? common((e) => e.layer) : sk.curLayer;
  const colorKey = (c: number | undefined) => (c === undefined ? 'bylayer' : String(c));
  const color = total ? common((e) => colorKey(e.color)) : colorKey(sk.curColor);
  const lt = total ? common((e) => e.lt ?? '') : sk.curLt;
  const stdKeys = new Set(STD_COLORS.map(([c]) => String(c)));
  const layerCol = (name: string | undefined) => p.drawing.layers.find((l) => l.name === name)?.color ?? FG_COLOR;
  const swatch = color === VARIES || color === undefined ? 'transparent'
    : cssColor(color === 'bylayer' ? layerCol(layer === VARIES ? undefined : layer) : Number(color), p.dark);

  const setLayer = (name: string) => {
    if (total) t.applyProps({ layer: name });
    else { sk.curLayer = name; sk.touch(); }
    p.onChange();
  };
  const setColor = (key: string) => {
    const c = key === 'bylayer' ? undefined : Number(key);
    if (total) t.applyProps({ color: c });
    else { sk.curColor = c; sk.touch(); }
    p.onChange();
  };
  const setLt = (v: string) => {
    if (total) t.applyProps({ lt: v || undefined });
    else { sk.curLt = v; sk.touch(); }
    p.onChange();
  };
  const edit = (fn: (s: Shape) => Shape | null) => { t.editShapes(fn); p.onChange(); };

  const counts = new Map<string, number>();
  for (const e of ents) counts.set(e.shape.t, (counts.get(e.shape.t) ?? 0) + 1);
  const s = one?.shape;

  return (
    <div class="pp">
      <div class="pp-head">
        {total === 0 ? <><b>Chưa chọn đối tượng</b><small>Thuộc tính dưới đây áp dụng cho nét vẽ mới.</small></>
          : one && s ? <><b>{TYPE_NAME[s.t]}</b>{s.t === 'group' && s.name ? <small>{s.name} · {s.items.length} phần tử</small> : null}</>
            : <><b>{total} đối tượng</b><small>{[...counts].map(([k, n]) => `${n} ${TYPE_NAME[k as Shape['t']].split(' ')[0]}`).join(' · ')}{total > ents.length ? ' …' : ''}</small></>}
      </div>

      <div class="pp-sec">Chung</div>
      <Row label="Layer">
        <select value={layer === VARIES ? VARIES : layer} onChange={(e) => {
          const el = e.target as HTMLSelectElement;
          if (el.value === NEW_LAYER) { el.value = String(layer); p.onNewLayer(); return; }
          if (el.value !== VARIES) setLayer(el.value);
        }}>
          {layer === VARIES && <option value={VARIES}>*Nhiều giá trị*</option>}
          {layers.map((n) => <option value={n}>{n}</option>)}
          <option value={NEW_LAYER}>＋ Layer mới…</option>
        </select>
      </Row>
      <Row label="Màu">
        <i class="pp-sw" style={{ background: swatch }} />
        <select value={color === VARIES ? VARIES : color} onChange={(e) => { const v = (e.target as HTMLSelectElement).value; if (v !== VARIES) setColor(v); }}>
          {color === VARIES && <option value={VARIES}>*Nhiều giá trị*</option>}
          <option value="bylayer">ByLayer – theo layer</option>
          {STD_COLORS.map(([c, n]) => <option value={String(c)}>{n}</option>)}
          {color !== undefined && color !== VARIES && color !== 'bylayer' && !stdKeys.has(color) && (
            <option value={color}>Màu riêng #{Number(color).toString(16).padStart(6, '0')}</option>
          )}
        </select>
      </Row>
      <Row label="Kiểu nét">
        <select value={lt === VARIES ? VARIES : lt ?? ''} onChange={(e) => { const v = (e.target as HTMLSelectElement).value; if (v !== VARIES) setLt(v); }}>
          {lt === VARIES && <option value={VARIES}>*Nhiều giá trị*</option>}
          {Object.entries(LINETYPE_NAME).map(([k, n]) => <option value={k}>{n}</option>)}
        </select>
      </Row>
      {total === 0 && (
        <Num label="Cao chữ" value={sk.textH} min={1e-9} onSet={(v) => { if (v > 0) { sk.textH = v; sk.touch(); p.onChange(); } }} />
      )}

      {s && <div class="pp-sec">Hình học</div>}
      {s?.t === 'line' && (
        <>
          <Num label="Đầu X" value={s.x1} onSet={(v) => edit((q) => (q.t === 'line' ? { ...q, x1: v } : null))} />
          <Num label="Đầu Y" value={s.y1} onSet={(v) => edit((q) => (q.t === 'line' ? { ...q, y1: v } : null))} />
          <Num label="Cuối X" value={s.x2} onSet={(v) => edit((q) => (q.t === 'line' ? { ...q, x2: v } : null))} />
          <Num label="Cuối Y" value={s.y2} onSet={(v) => edit((q) => (q.t === 'line' ? { ...q, y2: v } : null))} />
          <Num label="Chiều dài" value={Math.hypot(s.x2 - s.x1, s.y2 - s.y1)} min={1e-12} onSet={(v) => edit((q) => {
            if (q.t !== 'line') return null;
            const L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1);
            return L > 0 ? { ...q, x2: q.x1 + ((q.x2 - q.x1) * v) / L, y2: q.y1 + ((q.y2 - q.y1) * v) / L } : null;
          })} />
          <Num label="Góc (°)" value={deg(Math.atan2(s.y2 - s.y1, s.x2 - s.x1))} onSet={(v) => edit((q) => {
            if (q.t !== 'line') return null;
            const L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1), a = (v * Math.PI) / 180;
            return { ...q, x2: q.x1 + L * Math.cos(a), y2: q.y1 + L * Math.sin(a) };
          })} />
        </>
      )}
      {s?.t === 'circle' && (
        <>
          <Num label="Tâm X" value={s.cx} onSet={(v) => edit((q) => (q.t === 'circle' ? { ...q, cx: v } : null))} />
          <Num label="Tâm Y" value={s.cy} onSet={(v) => edit((q) => (q.t === 'circle' ? { ...q, cy: v } : null))} />
          <Num label="Bán kính" value={s.r} min={1e-12} onSet={(v) => edit((q) => (q.t === 'circle' ? { ...q, r: v } : null))} />
          <Num label="Đường kính" value={2 * s.r} min={1e-12} onSet={(v) => edit((q) => (q.t === 'circle' ? { ...q, r: v / 2 } : null))} />
          <Num label="Chu vi" value={2 * Math.PI * s.r} />
          <Num label="Diện tích" value={Math.PI * s.r * s.r} />
        </>
      )}
      {s?.t === 'arc' && (
        <>
          <Num label="Tâm X" value={s.cx} onSet={(v) => edit((q) => (q.t === 'arc' ? { ...q, cx: v } : null))} />
          <Num label="Tâm Y" value={s.cy} onSet={(v) => edit((q) => (q.t === 'arc' ? { ...q, cy: v } : null))} />
          <Num label="Bán kính" value={s.r} min={1e-12} onSet={(v) => edit((q) => (q.t === 'arc' ? { ...q, r: v } : null))} />
          <Num label="Góc đầu (°)" value={deg(s.a0)} onSet={(v) => edit((q) => (q.t === 'arc' ? { ...q, a0: (v * Math.PI) / 180 } : null))} />
          <Num label="Góc cuối (°)" value={deg(s.a1)} onSet={(v) => edit((q) => (q.t === 'arc' ? { ...q, a1: (v * Math.PI) / 180 } : null))} />
          <Num label="Chiều dài cung" value={s.r * sweepOf(s.a0, s.a1)} />
        </>
      )}
      {s?.t === 'pline' && (
        <>
          <Num label="Số đỉnh" value={s.pts.length / 2} />
          <Row label="Khép kín">
            <select value={s.closed ? '1' : '0'} onChange={(e) => edit((q) => (q.t === 'pline' ? { ...q, closed: (e.target as HTMLSelectElement).value === '1' } : null))}>
              <option value="0">Không</option><option value="1">Có</option>
            </select>
          </Row>
          <Num label="Chiều dài" value={polylineLength(s.pts, s.closed)} />
          {s.closed && <Num label="Diện tích" value={Math.abs(polygonArea(s.pts))} />}
        </>
      )}
      {s?.t === 'text' && (
        <>
          <Row label="Nội dung">
            <input key={textString(s)} defaultValue={textString(s)}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
              onChange={(e) => { const v = (e.target as HTMLInputElement).value; if (v.trim()) edit((q) => (q.t === 'text' ? withText(q, v) : null)); }} />
          </Row>
          <Num label="Cao chữ" value={s.h} min={1e-12} onSet={(v) => edit((q) => {
            if (q.t !== 'text') return null;
            const k = v / q.h;
            return q.ex
              ? { ...q, h: v, ex: { ...q.ex, lines: q.ex.lines.map((l) => l.map((r) => ({ ...r, h: r.h * k }))), lineH: q.ex.lineH * k, fit: undefined } }
              : { ...q, h: v };
          })} />
          <Num label="Góc xoay (°)" value={deg(s.rot)} onSet={(v) => edit((q) => (q.t === 'text' ? { ...q, rot: (v * Math.PI) / 180 } : null))} />
          <Num label="Vị trí X" value={s.x} onSet={(v) => edit((q) => (q.t === 'text' ? { ...q, x: v } : null))} />
          <Num label="Vị trí Y" value={s.y} onSet={(v) => edit((q) => (q.t === 'text' ? { ...q, y: v } : null))} />
        </>
      )}
      {s?.t === 'dim' && (
        <>
          <Num label="Số đo" value={dimGeom(s).len} />
          <Row label="Chữ hiển thị">
            <input key={s.tx ?? ''} defaultValue={s.tx ?? ''} placeholder={dimLabel(s)}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
              onChange={(e) => { const v = (e.target as HTMLInputElement).value.trim(); edit((q) => (q.t === 'dim' ? { ...q, tx: v || undefined } : null)); }} />
          </Row>
          <Num label="Cao chữ" value={s.h} min={1e-12} onSet={(v) => edit((q) => (q.t === 'dim' ? { ...q, h: v } : null))} />
          <Row label="Đầu mũi">
            <select value={String(s.ar ?? 0)} onChange={(e) => { const v = Number((e.target as HTMLSelectElement).value); edit((q) => (q.t === 'dim' ? { ...q, ar: v || undefined } : null)); }}>
              <option value="0">Gạch chéo</option><option value="1">Mũi tên</option><option value="2">Chấm tròn</option>
            </select>
          </Row>
        </>
      )}
      {s?.t === 'group' && <div class="pp-note">Khối di chuyển, xoay, sao chép như một đối tượng. Dùng lệnh <b>X</b> (Explode) để phá khối rồi sửa từng nét.</div>}
      {s?.t === 'fill' && <Num label="Số tam giác" value={s.pts.length / 6} />}
      {total > 0 && <div class="pp-note">Kéo các ô vuông xanh trên bản vẽ để chỉnh hình. Esc để bỏ chọn.</div>}
    </div>
  );
}

/* ------------------------------ kiểu kích thước ------------------------------ */

export function DimStylePanel(p: { tool: DrawTool; onChange: () => void; onApplyAll: () => void }) {
  const sk = p.tool.sk, st = sk.dim;
  const set = (patch: Partial<typeof st>) => { sk.dim = { ...st, ...patch }; sk.touch(); p.onChange(); };
  const nDims = sk.ents.filter((e) => e.shape.t === 'dim').length;
  return (
    <div class="pp wide">
      <Row label="Đầu mũi">
        <select value={String(st.ar)} onChange={(e) => set({ ar: Number((e.target as HTMLSelectElement).value) })}>
          <option value="0">Gạch chéo (kiến trúc, kết cấu)</option><option value="1">Mũi tên đặc (cơ khí)</option><option value="2">Chấm tròn</option>
        </select>
      </Row>
      <Num label="Cao chữ / cỡ mũi" value={sk.textH} min={1e-9} onSet={(v) => { if (v > 0) { sk.textH = v; sk.touch(); p.onChange(); } }} />
      <Row label="Số lẻ">
        <select value={String(st.pr)} onChange={(e) => set({ pr: Number((e.target as HTMLSelectElement).value) })}>
          <option value="-1">Tự động (8000 · 12.5)</option><option value="0">0</option><option value="1">0.0</option>
          <option value="2">0.00</option><option value="3">0.000</option>
        </select>
      </Row>
      <Num label="Hệ số nhân số đo" value={st.lf} min={1e-12} onSet={(v) => { if (v > 0) set({ lf: v }); }} />
      <div class="pp-note">
        Hệ số nhân dùng khi vẽ theo tỉ lệ khác 1:1 (ví dụ vẽ bằng mét nhưng ghi kích thước bằng mm → nhập 1000).
        Kiểu này áp dụng cho kích thước vẽ <b>từ bây giờ</b>.
      </div>
      <button class="btn small" disabled={!nDims} onClick={p.onApplyAll}>Áp dụng cho {nDims} kích thước đã vẽ</button>
    </div>
  );
}

/* ------------------------------ in PDF ------------------------------ */

export interface PlotState {
  paper: string; landscape: boolean; area: 'extents' | 'view' | 'window'; scale: number; unitMm: number; mono: boolean;
  window: Bounds | null;
  /** In theo bảng nét bút (bề dày theo màu). */
  usePens?: boolean;
  /** mm: [màu khác, đỏ, vàng, lục, lam nhạt, lam, tím, trắng/đen] */
  pens?: number[];
}

export const PEN_DEFAULT = [0.13, 0.13, 0.25, 0.18, 0.3, 0.35, 0.5, 0.18];
const PEN_NAME = ['Màu khác', '1 Đỏ', '2 Vàng', '3 Lục', '4 Lam nhạt', '5 Lam', '6 Tím', '7 Trắng / đen'];
const PEN_CSS = ['#888', '#ff0000', '#e6c800', '#00c000', '#00c8c8', '#0000ff', '#ff00ff', '#000'];
const PEN_W = [0.05, 0.09, 0.13, 0.15, 0.18, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5, 0.6, 0.7, 0.8, 1, 1.2, 1.4, 2];

export const PLOT_DEFAULT: PlotState = { paper: 'A3', landscape: true, area: 'extents', scale: 0, unitMm: 1, mono: true, window: null };
const SCALES = [0, 1, 2, 5, 10, 20, 25, 50, 100, 125, 150, 200, 250, 500, 1000, 2000];

export function PlotPanel(p: {
  state: PlotState; set: (s: PlotState) => void; areaOf: (kind: PlotState['area']) => Bounds | null;
  busy: boolean; onPickWindow: () => void; onPlot: (o: PlotOptions) => void;
}) {
  const st = p.state;
  const [custom, setCustom] = useState(!SCALES.includes(st.scale));
  const area = p.areaOf(st.area);
  const pens = st.pens ?? PEN_DEFAULT;
  const o: PlotOptions | null = area ? { paper: st.paper, landscape: st.landscape, area, scale: st.scale, unitMm: st.unitMm, mono: st.mono, pens: st.usePens ? pens : undefined } : null;
  const L = o ? plotLayout(o) : null;
  const up = (patch: Partial<PlotState>) => p.set({ ...st, ...patch });
  const ratio = L ? (L.ratio >= 10 ? Math.round(L.ratio * 10) / 10 : +L.ratio.toPrecision(3)) : 0;
  return (
    <div class="pp wide">
      <Row label="Khổ giấy">
        <select value={st.paper} onChange={(e) => up({ paper: (e.target as HTMLSelectElement).value })}>
          {Object.entries(PAPERS).map(([k, [a, b]]) => <option value={k}>{k} ({a} × {b} mm)</option>)}
        </select>
      </Row>
      <Row label="Chiều giấy">
        <select value={st.landscape ? '1' : '0'} onChange={(e) => up({ landscape: (e.target as HTMLSelectElement).value === '1' })}>
          <option value="1">Ngang</option><option value="0">Dọc</option>
        </select>
      </Row>
      <Row label="Vùng in">
        <select value={st.area} onChange={(e) => {
          const v = (e.target as HTMLSelectElement).value as PlotState['area'];
          if (v === 'window' && !st.window) { p.onPickWindow(); return; }
          up({ area: v });
        }}>
          <option value="extents">Toàn bộ bản vẽ (Extents)</option>
          <option value="view">Khung nhìn hiện tại (Display)</option>
          <option value="window">Khung tự chọn (Window)</option>
        </select>
      </Row>
      {st.area === 'window' && <button class="btn small" onClick={p.onPickWindow}>Chọn lại khung trên bản vẽ…</button>}
      <Row label="Tỉ lệ in">
        <select value={custom ? 'custom' : String(st.scale)} onChange={(e) => {
          const v = (e.target as HTMLSelectElement).value;
          if (v === 'custom') { setCustom(true); if (!st.scale) up({ scale: Math.max(1, Math.round(ratio)) }); return; }
          setCustom(false);
          up({ scale: Number(v) });
        }}>
          {SCALES.map((n) => <option value={String(n)}>{n === 0 ? 'Vừa khổ giấy (Fit)' : `1:${n}`}</option>)}
          <option value="custom">Tỉ lệ khác…</option>
        </select>
      </Row>
      {custom && <Num label="1 : N, với N =" value={st.scale || 1} min={1e-9} onSet={(v) => { if (v > 0) up({ scale: v }); }} />}
      <Row label="Đơn vị bản vẽ">
        <select value={String(st.unitMm)} onChange={(e) => up({ unitMm: Number((e.target as HTMLSelectElement).value) })}>
          <option value="1">1 đơn vị = 1 mm</option><option value="10">1 đơn vị = 1 cm</option>
          <option value="1000">1 đơn vị = 1 m</option><option value="25.4">1 đơn vị = 1 inch</option>
        </select>
      </Row>
      <Row label="Màu nét">
        <select value={st.mono ? '1' : '0'} onChange={(e) => up({ mono: (e.target as HTMLSelectElement).value === '1' })}>
          <option value="1">Đen trắng (monochrome)</option><option value="0">Giữ màu của bản vẽ</option>
        </select>
      </Row>
      <Row label="Bề dày nét">
        <select value={st.usePens ? '1' : '0'} onChange={(e) => up({ usePens: (e.target as HTMLSelectElement).value === '1' })}>
          <option value="0">Đều nét 0,18 mm</option><option value="1">Theo màu (bảng nét bút)</option>
        </select>
      </Row>
      {st.usePens && (
        <div class="pens">
          {PEN_NAME.map((_, k) => { const i = (k + 1) % 8; return (
            <label class="pen">
              <i style={{ background: PEN_CSS[i] }} /><span>{PEN_NAME[i]}</span>
              <select value={String(pens[i])} onChange={(e) => { const a = pens.slice(); a[i] = Number((e.target as HTMLSelectElement).value); up({ pens: a }); }}>
                {(PEN_W.includes(pens[i]) ? PEN_W : [...PEN_W, pens[i]]).map((w) => <option value={String(w)}>{w.toFixed(2).replace('.', ',')} mm</option>)}
              </select>
            </label>
          ); })}
          <div class="pp-note">Giống bảng CTB của AutoCAD: màu nào in nét dày bấy nhiêu. Màu được xét là màu hiển thị của đối tượng (theo layer hoặc màu riêng).</div>
        </div>
      )}
      {L && area ? (
        <div class={'pp-note' + (L.fits ? '' : ' warn')}>
          Tỉ lệ thực: <b>1:{ratio}</b> · vùng in {f((area.maxX - area.minX) * L.k)} × {f((area.maxY - area.minY) * L.k)} mm trên giấy {L.pw} × {L.ph} mm.
          {!L.fits && <><br />Vùng in lớn hơn khổ giấy — phần ngoài mép giấy sẽ bị cắt. Hãy chọn khổ lớn hơn hoặc tỉ lệ nhỏ hơn.</>}
        </div>
      ) : <div class="pp-note warn">Bản vẽ chưa có gì để in.</div>}
      <button class="btn primary" disabled={!o || p.busy} onClick={() => o && p.onPlot(o)}>{p.busy ? 'Đang tạo PDF…' : 'Xuất file PDF'}</button>
      <div class="pp-note">File PDF có đúng khổ giấy và tỉ lệ đã chọn — khi in chọn “Kích thước thực / Actual size 100%”, không chọn “Vừa trang”.</div>
    </div>
  );
}
