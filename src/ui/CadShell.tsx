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
  IconAngle, IconArea, IconCamera, IconCopy, IconCursor, IconCut, IconDimStyle, IconDist, IconDownload, IconFit, IconHelp, IconHome,
  IconInfo, IconKeyboard, IconLayers, IconNew, IconOpen, IconPath, IconPrint, IconProps, IconRadius, IconRedo, IconSave, IconSearch,
  IconSettings, IconText, IconUndo, IconZoomIn, IconZoomOut,
} from './icons';
import { LINETYPE_NAME } from '../sketch/render';
import { STD_COLORS } from './PropsPanel';

/** Tên nút trên ribbon (giữ tên lệnh tiếng Anh quen thuộc với người dùng CAD). */
const RB: Partial<Record<Cmd, string>> = {
  line: 'Line', pline: 'Polyline', rect: 'Rectangle', polygon: 'Polygon', circle: 'Circle', arc: 'Arc', text: 'Text',
  dimlin: 'Linear', dimali: 'Aligned', move: 'Move', copy: 'Copy', rotate: 'Rotate', mirror: 'Mirror', scale: 'Scale',
  offset: 'Offset', trim: 'Trim', extend: 'Extend', fillet: 'Fillet', explode: 'Explode', erase: 'Erase',
  stretch: 'Stretch', array: 'Array', hatch: 'Hatch', matchprop: 'Match', dimrad: 'Radius', dimdia: 'Diameter', dimang: 'Angular',
  dimcont: 'Continue', leader: 'Leader', paste: 'Paste', grip: 'Grip', window: 'Window', ed: 'Edit text',
  layiso: 'Isolate', layoff: 'Off', laylck: 'Lock', layulk: 'Unlock', laymcur: 'Make current',
  block: 'Create', insert: 'Insert', dimbase: 'Baseline', draworder: 'Order', revcloud: 'Rev cloud', mtext: 'Mtext', pedit: 'Edit pline',
};
const RB_NAME = new Proxy(RB, { get: (t, k) => t[k as Cmd] ?? (CMDS[k as Cmd] ? CMDS[k as Cmd].name[0] + CMDS[k as Cmd].name.slice(1).toLowerCase() : String(k)) }) as Record<Cmd, string>;

export type CadTab = 'home' | 'more' | 'annotate' | 'view' | 'output';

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
  panel(p: 'layers' | 'search' | 'settings' | 'shortcuts' | 'about' | 'results' | 'export' | 'newlayer' | 'dimstyle' | 'plot' | 'qselect'): void;
  /** Bật / tắt bảng thuộc tính. */
  props(): void;
  copy(cut?: boolean): void;
  /** Chạy một lệnh gõ chữ (LAYON, QSELECT…). */
  text(s: string): void;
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
  tool: DrawTool; drawing: Drawing; mode: Mode; drawMode: boolean; dark: boolean; results: number; propsOpen: boolean; a: CadActions;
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
  // màu và kiểu nét: của đối tượng đang chọn, hoặc cho nét vẽ mới
  const selE = t.selCount ? t.selEnts(200) : [];
  const colKey = (c: number | undefined) => (c === undefined ? 'bylayer' : String(c));
  const colNow = selE.length ? (selE.every((e) => e.color === selE[0].color) ? colKey(selE[0].color) : '') : colKey(sk.curColor);
  const ltNow = selE.length ? (selE.every((e) => (e.lt ?? '') === (selE[0].lt ?? '')) ? selE[0].lt ?? '' : '*') : sk.curLt;
  const colorSel = (
    <label class="rb-layer" title="Màu (của đối tượng đang chọn, hoặc cho nét vẽ mới)">
      <i class="swatch" style={{ background: colNow && colNow !== 'bylayer' ? cssColor(Number(colNow), p.dark) : cur ? cssColor(cur.color, p.dark) : '#fff' }} />
      <select value={colNow} onChange={(e) => {
        const el = e.target as HTMLSelectElement;
        if (!el.value) return;
        const c = el.value === 'bylayer' ? undefined : Number(el.value);
        if (t.selCount) t.applyProps({ color: c }); else { sk.curColor = c; sk.touch(); }
        el.blur();
      }}>
        {colNow === '' && <option value="">*Nhiều màu*</option>}
        <option value="bylayer">ByLayer</option>
        {STD_COLORS.map(([c, n]) => <option value={String(c)}>{n}</option>)}
        {colNow && colNow !== 'bylayer' && !STD_COLORS.some(([c]) => String(c) === colNow) && <option value={colNow}>Màu riêng</option>}
      </select>
    </label>
  );
  const ltSel = (
    <label class="rb-layer" title="Kiểu nét (của đối tượng đang chọn, hoặc cho nét vẽ mới)">
      <span class="rb-lt">┄</span>
      <select value={ltNow} onChange={(e) => {
        const el = e.target as HTMLSelectElement;
        if (el.value === '*') return;
        if (t.selCount) t.applyProps({ lt: el.value || undefined }); else { sk.curLt = el.value; sk.touch(); }
        el.blur();
      }}>
        {ltNow === '*' && <option value="*">*Nhiều kiểu*</option>}
        {Object.entries(LINETYPE_NAME).map(([k, n]) => <option value={k}>{n.split(' ')[0]}</option>)}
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
        <button class="qa" onClick={() => a.panel('settings')} title="Options – cài đặt: màu nền, con trỏ, bắt điểm, đơn vị (OP)"><IconSettings /></button>
        <button class="qa" onClick={() => a.panel('shortcuts')} title="Lệnh tắt và phím tắt"><IconKeyboard /></button>
        <button class="qa" onClick={() => a.panel('about')} title="Giới thiệu PiCAD"><IconInfo /></button>
        <button class="qa" onClick={a.close} title="Đóng bản vẽ, về trang đầu"><IconHome /></button>
      </div>
      <nav class="cad-tabs">
        {([['home', 'Home'], ['more', 'Thêm lệnh'], ['annotate', 'Annotate'], ['view', 'View'], ['output', 'Output']] as [CadTab, string][]).map(([k, n]) => (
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
              <div class="rb-col k3">{cmdBtn('circle')}{cmdBtn('arc')}{cmdBtn('rect')}</div>
              <div class="rb-col k3">{cmdBtn('polygon')}{cmdBtn('hatch')}</div>
            </Panel>
            <Panel name="Modify">
              <div class="rb-col k2">{cmdBtn('move')}{cmdBtn('copy')}{cmdBtn('stretch')}</div>
              <div class="rb-col k2">{cmdBtn('rotate')}{cmdBtn('mirror')}{cmdBtn('scale')}</div>
              <div class="rb-col k2">{cmdBtn('trim')}{cmdBtn('extend')}{cmdBtn('fillet')}</div>
              <div class="rb-col k2">{cmdBtn('offset')}{cmdBtn('array')}{cmdBtn('explode')}</div>
              <div class="rb-col k2">{cmdBtn('erase')}</div>
            </Panel>
            <Panel name="Annotation">
              {cmdBtn('text', true)}
              <div class="rb-col k3">{cmdBtn('dimlin')}{cmdBtn('dimali')}{cmdBtn('dimcont')}</div>
              <div class="rb-col k3">{cmdBtn('dimrad')}{cmdBtn('dimang')}{cmdBtn('leader')}</div>
            </Panel>
            <Panel name="Layers">
              <Big icon={<IconLayers />} label="Layer" title="Bảng layer – bật/tắt, khoá, đổi màu, đổi tên, xoá layer (LA)" onClick={() => a.panel('layers')} />
              <div class="rb-col wide">{layerSel}{colorSel}{ltSel}</div>
              <div class="rb-col k1">{cmdBtn('layiso')}{cmdBtn('layoff')}{cmdBtn('laylck')}</div>
            </Panel>
            <Panel name="Properties">
              <div class="rb-col k3">
                <Small icon={<IconProps />} label="Properties" title="Bảng thuộc tính – layer, màu, kiểu nét, toạ độ, kích thước (PR, Ctrl+1)" on={p.propsOpen} onClick={a.props} />
                {cmdBtn('matchprop')}
              </div>
            </Panel>
            <Panel name="Clipboard">
              <div class="rb-col k1">
                {cmdBtn('paste')}
                <Small icon={<IconCopy />} label="Copy" title="COPYCLIP (Ctrl+C) – chép đối tượng đang chọn, dán được sang bản vẽ khác" onClick={() => a.copy()} />
                <Small icon={<IconCut />} label="Cut" title="CUTCLIP (Ctrl+X) – cắt đối tượng đang chọn" onClick={() => a.copy(true)} />
              </div>
            </Panel>
            <Panel name="Utilities">
              <Big icon={<IconDist />} label="Measure" title="Đo khoảng cách (DI)" on={!p.drawMode && p.mode === 'dist'} onClick={() => a.measure('dist')} />
              <div class="rb-col k1">
                {meas('path', IconPath, 'Đo tuyến', 'Đo chiều dài nhiều đoạn')}
                {meas('area', IconArea, 'Diện tích', 'Đo diện tích, chu vi (AA)')}
                {meas('angle', IconAngle, 'Góc', 'Đo góc')}
              </div>
              <div class="rb-col k1">
                {meas('radius', IconRadius, 'Bán kính', 'Đo bán kính, đường kính')}
                <Small icon={<IconCursor />} label="Thông tin" title="Nhấp vào đối tượng của bản vẽ gốc để xem thông tin (LIST)"
                  on={!p.drawMode && p.mode === 'inspect'} onClick={a.inspect} />
                <Small icon={<IconFit />} label="Extents" title="Xem toàn bộ bản vẽ (Z → E, hoặc nhấp đúp nút giữa)" onClick={a.zoomExtents} />
              </div>
            </Panel>
          </>
        )}
        {tab === 'more' && (
          <>
            <Panel name="Draw">
              <div class="rb-col">{cmdBtn('ellipse')}{cmdBtn('spline')}{cmdBtn('point')}</div>
              <div class="rb-col">{cmdBtn('xline')}{cmdBtn('ray')}{cmdBtn('donut')}</div>
              <div class="rb-col">{cmdBtn('revcloud')}{cmdBtn('mtext')}{cmdBtn('dimbase')}</div>
            </Panel>
            <Panel name="Modify">
              <div class="rb-col">{cmdBtn('chamfer')}{cmdBtn('break')}{cmdBtn('join')}</div>
              <div class="rb-col">{cmdBtn('lengthen')}{cmdBtn('pedit')}{cmdBtn('align')}</div>
              <div class="rb-col">{cmdBtn('divide')}{cmdBtn('measure')}{cmdBtn('draworder')}</div>
            </Panel>
            <Panel name="Block">
              {cmdBtn('insert', true)}
              {cmdBtn('block', true)}
            </Panel>
            <Panel name="Layers">
              <div class="rb-col">{cmdBtn('layiso')}{cmdBtn('layoff')}{cmdBtn('laylck')}</div>
              <div class="rb-col">
                <Small icon={<IconLayers />} label="Unisolate" title="LAYUNISO – hiện lại các layer đã ẩn khi cô lập" onClick={() => a.text('layuniso')} />
                <Small icon={<IconLayers />} label="All on" title="LAYON – hiện tất cả layer" onClick={() => a.text('layon')} />
                {cmdBtn('layulk')}
              </div>
              <div class="rb-col">{cmdBtn('laymcur')}</div>
            </Panel>
            <Panel name="Select">
              <div class="rb-col">
                <Small icon={<IconCursor />} label="Quick select" title="QSELECT – chọn nhanh theo loại đối tượng và layer" onClick={() => a.panel('qselect')} />
                <Small icon={<IconCopy />} label="Select similar" title="SELECTSIMILAR (SS) – chọn mọi đối tượng cùng loại, cùng layer với đối tượng đang chọn" onClick={() => a.text('selectsimilar')} />
                <Small icon={<IconSearch />} label="Find / replace" title="FIND – tìm chữ và thay thế" onClick={() => a.panel('search')} />
              </div>
            </Panel>
          </>
        )}
        {tab === 'annotate' && (
          <>
            <Panel name="Text">
              {cmdBtn('text', true)}
              {cmdBtn('ed', true)}
              <div class="rb-col wide">{textH}</div>
            </Panel>
            <Panel name="Dimensions">
              {cmdBtn('dimlin', true)}
              {cmdBtn('dimali', true)}
              <div class="rb-col">{cmdBtn('dimcont')}{cmdBtn('dimrad')}{cmdBtn('dimdia')}</div>
              <div class="rb-col">{cmdBtn('dimang')}</div>
              <Big icon={<IconDimStyle />} label="Dim Style" title="Kiểu kích thước: đầu mũi, số lẻ, hệ số (D, DIMSTYLE)" onClick={() => a.panel('dimstyle')} />
            </Panel>
            <Panel name="Leaders">
              {cmdBtn('leader', true)}
            </Panel>
            <Panel name="Hatch">
              {cmdBtn('hatch', true)}
            </Panel>
            <Panel name="Layers">
              <div class="rb-col wide">{layerSel}{colorSel}{ltSel}</div>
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
              <Big icon={<IconSettings />} label="Options" title="Options – màu nền, con trỏ, quét chọn, bắt điểm, đơn vị, tỉ lệ (OP)" onClick={() => a.panel('settings')} />
            </Panel>
            <Panel name="Giao diện">
              <Big icon={<IconSettings />} label="Màu nền" title="Đổi màu nền vùng vẽ: xám đậm → đen → trắng (chọn cụ thể trong Options)" onClick={a.theme} />
            </Panel>
          </>
        )}
        {tab === 'output' && (
          <>
            <Panel name="Plot">
              <Big icon={<IconPrint />} label="Plot PDF" title="In ra PDF đúng tỉ lệ: khổ giấy, vùng in, tỉ lệ 1:N (PLOT, Ctrl+P)" onClick={() => a.panel('plot')} />
            </Panel>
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
  onSpace: (i: number) => void; onSnap: () => void; onOrtho: () => void; onPolar: () => void; onChange: () => void;
}) {
  const t = p.tool, v = p.viewer;
  const inputRef = useRef<HTMLInputElement>(null);
  const histRef = useRef<HTMLDivElement>(null);
  const stage = t.stage;
  const focusKey = !p.drawMode ? '' : t.ask ? 'ask' + t.ask.prompt : stage === 'txt' || stage === 'val' ? t.cmd + stage : '';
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
        : t.selCount ? `Command: (đã chọn ${t.selCount} đối tượng)` : 'Command:';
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
          placeholder={p.drawMode && !t.cmd && !t.ask ? 'Type a command – gõ lệnh: L, PL, C, REC, H, M, CO, S, AR, TR, O, F, DLI, LE, PR, PLOT, OP…' : ''}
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
        <button class={'cad-toggle' + (t.polar && !t.ortho ? ' on' : '')} onClick={p.onPolar} title="Polar tracking – bám theo các góc chẵn khi vẽ (F10)">POLAR</button>
        <button class={'cad-toggle' + (t.grid ? ' on' : '')} onClick={() => { t.grid = !t.grid; p.viewer.requestRender(); p.onChange(); }} title="Lưới chấm (F7)">GRID</button>
        <button class={'cad-toggle' + (t.gridSnap ? ' on' : '')} onClick={() => { t.gridSnap = !t.gridSnap; p.onChange(); }} title="Bắt con trỏ vào lưới (F9)">SNAP</button>
        <button class={'cad-toggle' + (t.otrack ? ' on' : '')} onClick={() => { t.otrack = !t.otrack; p.onChange(); }} title="Object Snap Tracking – dừng chuột trên một điểm bắt rồi kéo ngang / đứng để dóng (F11)">OTRACK</button>
        <select class="cad-polar" value={String(t.polarStep)} title="Bước góc của Polar tracking"
          onChange={(e) => { t.polarStep = Number((e.target as HTMLSelectElement).value); t.polar = true; (e.target as HTMLSelectElement).blur(); p.onChange(); }}>
          {[90, 45, 30, 15].map((n) => <option value={String(n)}>{n}°</option>)}
        </select>
        <button class={'cad-toggle' + (p.snapOn ? ' on' : '')} onClick={p.onSnap} title="Bắt điểm (F3)">OSNAP</button>
        <span class="cad-chip" title="Đơn vị bản vẽ">{p.unitLabel}</span>
        <span class="cad-chip" title="Số đối tượng bạn đã vẽ thêm hoặc đã sửa">{t.sk.ents.length} đối tượng</span>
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
