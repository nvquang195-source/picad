/**
 * PiCAD Pro – giao diện máy tính kiểu phần mềm CAD:
 * thanh tiêu đề + ribbon (Draw, Modify, Layers, Annotation, Utilities) ở trên,
 * cửa sổ dòng lệnh, tab Model/Layout và thanh trạng thái ở dưới.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren, JSX } from 'preact';
import type { Drawing } from '../model/types';
import { cssColor } from '../model/aci';
import type { Viewer } from '../render/viewer';
import type { Mode } from '../tools/measure';
import { CMDS, parseNum, type Cmd, type DrawTool } from '../sketch/tool';
import { CMD_ICON, NEW_LAYER } from './DrawBar';
import {
  IconAngle, IconArea, IconCamera, IconCursor, IconDist, IconDownload, IconFit, IconHelp, IconHome, IconInfo, IconKeyboard,
  IconLayers, IconNew, IconOpen, IconPath, IconRadius, IconRedo, IconSave, IconSearch, IconSettings, IconText, IconUndo,
  IconZoomIn, IconZoomOut,
} from './icons';

/** Tên nút trên ribbon (giữ tên lệnh tiếng Anh quen thuộc với người dùng CAD). */
const RB_NAME: Record<Cmd, string> = {
  line: 'Line', pline: 'Polyline', rect: 'Rectangle', polygon: 'Polygon', circle: 'Circle', arc: 'Arc', text: 'Text',
  dimlin: 'Linear', dimali: 'Aligned', move: 'Move', copy: 'Copy', rotate: 'Rotate', mirror: 'Mirror', scale: 'Scale',
  offset: 'Offset', trim: 'Trim', extend: 'Extend', fillet: 'Fillet', explode: 'Explode', erase: 'Erase',
};

export type CadTab = 'home' | 'annotate' | 'view' | 'output';

export interface CadActions {
  run(c: Cmd): void;
  measure(m: Mode): void;
  inspect(): void;
  newDrawing(): void;
  open(): void;
  save(): void;
  close(): void;
  undo(): void;
  redo(): void;
  zoom(f: number): void;
  zoomExtents(): void;
  panel(p: 'layers' | 'search' | 'settings' | 'shortcuts' | 'about' | 'results' | 'export' | 'newlayer'): void;
  guide(): void;
  capture(): void;
  theme(): void;
  textHeight(): void;
  setLayer(name: string): void;
}

function Big(p: { icon: JSX.Element; label: string; title: string; on?: boolean; onClick: () => void }) {
  return (
    <button class={'rb-big' + (p.on ? ' on' : '')} title={p.title} onClick={p.onClick}>
      {p.icon}<span>{p.label}</span>
    </button>
  );
}
function Small(p: { icon: JSX.Element; label: string; title: string; on?: boolean; onClick: () => void }) {
  return (
    <button class={'rb-small' + (p.on ? ' on' : '')} title={p.title} onClick={p.onClick}>
      {p.icon}<span>{p.label}</span>
    </button>
  );
}
function Panel(p: { name: string; children: ComponentChildren }) {
  return (
    <section class="rb-panel">
      <div class="rb-body">{p.children}</div>
      <div class="rb-name">{p.name}</div>
    </section>
  );
}

export function CadTop(p: {
  tool: DrawTool; drawing: Drawing; mode: Mode; drawMode: boolean; dark: boolean; results: number; a: CadActions;
}) {
  const [tab, setTab] = useState<CadTab>('home');
  const t = p.tool, sk = t.sk, a = p.a;
  const cmdBtn = (c: Cmd, big = false) => {
    const I = CMD_ICON[c];
    const title = `${CMDS[c].name} (${CMDS[c].alias[0].toUpperCase()}) – ${CMDS[c].label}`;
    const on = p.drawMode && t.cmd === c;
    return big
      ? <Big icon={<I />} label={RB_NAME[c]} title={title} on={on} onClick={() => a.run(c)} />
      : <Small icon={<I />} label={RB_NAME[c]} title={title} on={on} onClick={() => a.run(c)} />;
  };
  const layers = p.drawing.layers.map((l) => l.name).filter((n, i, arr) => arr.indexOf(n) === i)
    .sort((x, y) => x.localeCompare(y, 'vi', { numeric: true }));
  const cur = p.drawing.layers.find((l) => l.name === sk.curLayer);
  const meas = (m: Mode, I: () => JSX.Element, label: string, title: string) => (
    <Small icon={<I />} label={label} title={title} on={!p.drawMode && p.mode === m} onClick={() => a.measure(m)} />
  );
  const layerSel = (
    <label class="rb-layer" title="Layer hiện hành (đổi layer cho đối tượng đang chọn)">
      <i class="swatch" style={{ background: cur ? cssColor(cur.color, p.dark) : '#fff' }} />
      <select value={sk.curLayer} onChange={(e) => {
        const el = e.target as HTMLSelectElement;
        if (el.value === NEW_LAYER) { el.value = sk.curLayer; a.panel('newlayer'); return; }
        a.setLayer(el.value);
        el.blur();
      }}>
        {layers.map((n) => <option value={n}>{n}</option>)}
        <option value={NEW_LAYER}>＋ Layer mới…</option>
      </select>
    </label>
  );
  const textH = (
    <button class="rb-small" onClick={a.textHeight} title="Chiều cao chữ và kích thước">
      <IconText /><span>Cao chữ: {sk.textH >= 100 ? Math.round(sk.textH) : +sk.textH.toFixed(2)}</span>
    </button>
  );

  return (
    <header class="cad-top" onMouseDown={(e) => { if (!/^(SELECT|OPTION|INPUT)$/.test((e.target as HTMLElement).tagName)) e.preventDefault(); }}>
      <div class="cad-title">
        <span class="cad-logo" title="PiCAD Pro">π</span>
        <button class="qa" onClick={a.newDrawing} title="Bản vẽ mới (NEW)"><IconNew /></button>
        <button class="qa" onClick={a.open} title="Mở file (Ctrl+O)"><IconOpen /></button>
        <button class="qa" onClick={a.save} title="Lưu ra file DXF (SAVE)"><IconSave /></button>
        <button class="qa" onClick={a.undo} title="Hoàn tác (Ctrl+Z)"><IconUndo /></button>
        <button class="qa" onClick={a.redo} title="Làm lại (Ctrl+Y)"><IconRedo /></button>
        <div class="cad-name ellipsis"><b>PiCAD Pro</b>&nbsp;&nbsp;{p.drawing.fileName}</div>
        <button class="qa" onClick={() => a.panel('search')} title="Tìm chữ (Ctrl+F)"><IconSearch /></button>
        <button class="qa" onClick={() => a.panel('settings')} title="Cài đặt"><IconSettings /></button>
        <button class="qa" onClick={() => a.panel('shortcuts')} title="Lệnh tắt và phím tắt"><IconKeyboard /></button>
        <button class="qa" onClick={() => a.panel('about')} title="Giới thiệu PiCAD"><IconInfo /></button>
        <button class="qa" onClick={a.close} title="Đóng bản vẽ, về trang đầu"><IconHome /></button>
      </div>
      <nav class="cad-tabs">
        {([['home', 'Home'], ['annotate', 'Annotate'], ['view', 'View'], ['output', 'Output']] as [CadTab, string][]).map(([k, n]) => (
          <button class={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{n}</button>
        ))}
        <span class="grow" />
        <button onClick={a.guide}><IconHelp /> Hướng dẫn</button>
      </nav>
      <div class="ribbon">
        {tab === 'home' && (
          <>
            <Panel name="Draw">
              {cmdBtn('line', true)}
              {cmdBtn('pline', true)}
              <div class="rb-col">{cmdBtn('circle')}{cmdBtn('arc')}{cmdBtn('rect')}</div>
              <div class="rb-col">{cmdBtn('polygon')}{cmdBtn('text')}</div>
            </Panel>
            <Panel name="Modify">
              <div class="rb-col">{cmdBtn('move')}{cmdBtn('copy')}{cmdBtn('erase')}</div>
              <div class="rb-col">{cmdBtn('rotate')}{cmdBtn('mirror')}{cmdBtn('scale')}</div>
              <div class="rb-col">{cmdBtn('trim')}{cmdBtn('extend')}{cmdBtn('fillet')}</div>
              <div class="rb-col">{cmdBtn('offset')}{cmdBtn('explode')}</div>
            </Panel>
            <Panel name="Layers">
              <Big icon={<IconLayers />} label="Layer" title="Bảng layer – bật/tắt layer (LA)" onClick={() => a.panel('layers')} />
              <div class="rb-col wide">{layerSel}{textH}</div>
            </Panel>
            <Panel name="Annotation">
              {cmdBtn('text', true)}
              <div class="rb-col">{cmdBtn('dimlin')}{cmdBtn('dimali')}</div>
            </Panel>
            <Panel name="Utilities">
              <Big icon={<IconDist />} label="Measure" title="Đo khoảng cách (DI)" on={!p.drawMode && p.mode === 'dist'} onClick={() => a.measure('dist')} />
              <div class="rb-col">
                {meas('path', IconPath, 'Đo tuyến', 'Đo chiều dài nhiều đoạn')}
                {meas('area', IconArea, 'Diện tích', 'Đo diện tích, chu vi (AA)')}
                {meas('angle', IconAngle, 'Góc', 'Đo góc')}
              </div>
              <div class="rb-col">
                {meas('radius', IconRadius, 'Bán kính', 'Đo bán kính, đường kính')}
                <Small icon={<IconCursor />} label="Thông tin" title="Nhấp vào đối tượng của bản vẽ gốc để xem thông tin (LIST)"
                  on={!p.drawMode && p.mode === 'inspect'} onClick={a.inspect} />
              </div>
            </Panel>
            <Panel name="View">
              <Big icon={<IconFit />} label="Extents" title="Xem toàn bộ bản vẽ (Z → E)" onClick={a.zoomExtents} />
              <div class="rb-col">
                <Small icon={<IconZoomIn />} label="Zoom in" title="Phóng to" onClick={() => a.zoom(1.4)} />
                <Small icon={<IconZoomOut />} label="Zoom out" title="Thu nhỏ" onClick={() => a.zoom(1 / 1.4)} />
              </div>
            </Panel>
          </>
        )}
        {tab === 'annotate' && (
          <>
            <Panel name="Text">
              {cmdBtn('text', true)}
              <div class="rb-col wide">{textH}</div>
            </Panel>
            <Panel name="Dimensions">
              {cmdBtn('dimlin', true)}
              {cmdBtn('dimali', true)}
            </Panel>
            <Panel name="Layers">
              <div class="rb-col wide">{layerSel}</div>
            </Panel>
          </>
        )}
        {tab === 'view' && (
          <>
            <Panel name="Navigate">
              <Big icon={<IconFit />} label="Extents" title="Xem toàn bộ bản vẽ (Z → E)" onClick={a.zoomExtents} />
              <Big icon={<IconZoomIn />} label="Zoom in" title="Phóng to" onClick={() => a.zoom(1.4)} />
              <Big icon={<IconZoomOut />} label="Zoom out" title="Thu nhỏ" onClick={() => a.zoom(1 / 1.4)} />
            </Panel>
            <Panel name="Palettes">
              <Big icon={<IconLayers />} label="Layer" title="Bảng layer (LA)" onClick={() => a.panel('layers')} />
              <Big icon={<IconSearch />} label="Tìm chữ" title="Tìm chữ trong bản vẽ (Ctrl+F)" onClick={() => a.panel('search')} />
              <Big icon={<IconSettings />} label="Cài đặt" title="Đơn vị, tỉ lệ, bắt điểm, giao diện" onClick={() => a.panel('settings')} />
            </Panel>
            <Panel name="Giao diện">
              <Big icon={<IconSettings />} label={p.dark ? 'Nền sáng' : 'Nền tối'} title="Đổi nền sáng / tối" onClick={a.theme} />
            </Panel>
          </>
        )}
        {tab === 'output' && (
          <>
            <Panel name="Export">
              <Big icon={<IconSave />} label="DXF" title="Xuất file DXF (mở được bằng AutoCAD)" onClick={a.save} />
              <Big icon={<IconCamera />} label="Ảnh PNG" title="Chụp khung nhìn hiện tại" onClick={a.capture} />
            </Panel>
            <Panel name="Kết quả đo">
              <Big icon={<IconDownload />} label={`Kết quả (${p.results})`} title="Danh sách kết quả đo, xuất CSV" onClick={() => a.panel('results')} />
            </Panel>
          </>
        )}
      </div>
    </header>
  );
}

export function CadBottom(p: {
  tool: DrawTool; viewer: Viewer; drawing: Drawing; drawMode: boolean; mode: Mode; snapOn: boolean; unitLabel: string;
  text: string; setText: (s: string) => void; onSubmit: () => void; log: string[]; hover: [number, number] | null;
  onSpace: (i: number) => void; onSnap: () => void; onOrtho: () => void; onChange: () => void;
}) {
  const t = p.tool, v = p.viewer;
  const inputRef = useRef<HTMLInputElement>(null);
  const histRef = useRef<HTMLDivElement>(null);
  const stage = t.stage;
  const focusKey = !p.drawMode ? '' : t.ask ? 'ask' : stage === 'txt' || stage === 'val' ? t.cmd + stage : '';
  useEffect(() => {
    if (focusKey) { inputRef.current?.focus(); inputRef.current?.select(); }
  }, [focusKey]);
  useEffect(() => {
    const el = histRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  });
  const paper = v.spaceIdx !== 0;
  const info = p.drawMode && t.cmd ? CMDS[t.cmd] : null;
  const prompt = !p.drawMode
    ? (paper ? 'Layout chỉ để xem và đo. Chọn tab Model để vẽ.' : p.mode === 'inspect' ? 'Nhấp vào đối tượng để xem thông tin. Esc để quay lại vẽ.' : 'Đang đo. Esc để quay lại vẽ.')
    : t.ask ? t.ask.prompt
      : info ? `${info.name}  ${t.prompt}`
        : t.sel.size ? `Command: (đã chọn ${t.sel.size} đối tượng)` : 'Command:';
  const opts = p.drawMode ? t.options : [];
  const h = p.hover;
  const num = (x: number) => x.toFixed(Math.abs(x) >= 1000 ? 2 : 4);
  return (
    <footer class="cad-bottom">
      <div class="cad-hist" ref={histRef}>
        {p.log.slice(-40).map((l) => <div>{l}</div>)}
      </div>
      <form class="cad-cmdline" onSubmit={(e) => { e.preventDefault(); p.onSubmit(); }}
        onClick={() => inputRef.current?.focus()}>
        <span class="cad-caret">›_</span>
        <span class="cad-prompt">{prompt}</span>
        {opts.length > 0 && (
          <span class="cad-opts">[
            {opts.map((o, i) => (
              <>
                {i > 0 && '/'}
                <button type="button" class={o.on ? 'on' : ''} onClick={(e) => { e.stopPropagation(); t.option(o.key); }}
                  title={`Gõ ${o.key} rồi Enter`}>{o.label}(<u>{o.key}</u>)</button>
              </>
            ))}
            ]:</span>
        )}
        <input ref={inputRef} class="cmd-input" value={p.text} disabled={!p.drawMode}
          placeholder={p.drawMode && !t.cmd && !t.ask ? 'Type a command – gõ lệnh: L, PL, C, REC, M, CO, TR, O, F…' : ''}
          autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck={false}
          onInput={(e) => p.setText((e.target as HTMLInputElement).value)} />
      </form>
      <div class="cad-status">
        <div class="cad-spaces">
          {p.drawing.spaces.map((s, i) => (
            <button class={v.spaceIdx === i ? 'on' : ''} onClick={() => p.onSpace(i)} title={s.paper ? s.name : 'Model'}>
              {s.paper ? s.name : 'Model'}
            </button>
          ))}
        </div>
        <span class="grow" />
        <span class="cad-coords">{h ? `${num(h[0])}, ${num(h[1])}, 0.0000` : ''}</span>
        <span class="cad-chip">{paper ? 'PAPER' : 'MODEL'}</span>
        <button class={'cad-toggle' + (t.ortho ? ' on' : '')} onClick={p.onOrtho} title="Ortho – chỉ vẽ ngang/đứng (F8)">ORTHO</button>
        <button class={'cad-toggle' + (p.snapOn ? ' on' : '')} onClick={p.onSnap} title="Bắt điểm (F3)">OSNAP</button>
        <span class="cad-chip" title="Đơn vị bản vẽ">{p.unitLabel}</span>
        <span class="cad-chip" title="Số nét bạn đã vẽ thêm">{t.sk.ents.length} đối tượng</span>
      </div>
    </footer>
  );
}

/** Hỏi chiều cao chữ qua dòng lệnh. */
export function askTextHeight(t: DrawTool, setText: (s: string) => void) {
  const sk = t.sk;
  setText(String(sk.textH));
  t.askValue('Nhập chiều cao chữ và kích thước (đơn vị bản vẽ)', String(sk.textH), (s) => {
    const n = parseNum(s);
    if (n === null || !(n > 0)) return 'Hãy nhập một số lớn hơn 0.';
    sk.textH = n;
    sk.touch();
    return null;
  });
}
