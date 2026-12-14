/** PiCAD Pro – bảng lệnh vẽ: nút lệnh, câu nhắc, dòng lệnh, layer hiện hành. */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { Drawing } from '../model/types';
import { cssColor } from '../model/aci';
import { SNAP_LABEL } from '../tools/measure';
import { CMDS, parseNum, type Cmd, type DrawTool } from '../sketch/tool';
import {
  IconArc, IconBox, IconCheck, IconFillet, IconPolygon, IconCircle, IconClose, IconDim, IconDimAli, IconDownload, IconDup, IconExplode, IconExtend,
  IconLine, IconMagnet, IconMirror, IconMove, IconOffset, IconOrtho, IconPin, IconPline, IconPlus, IconRect, IconRedo,
  IconRotate, IconScale, IconText, IconTrash, IconTrim, IconUndo,
  IconArray, IconBox as IconWindow, IconCopy, IconDimAng, IconDimCont, IconDimDia, IconDimRad, IconHatch, IconLeader, IconMatch, IconPaste,
  IconPrint, IconProps, IconStretch, IconTextEdit,
} from './icons';

export const CMD_ICON: Record<Cmd, () => JSX.Element> = {
  polygon: IconPolygon, fillet: IconFillet,
  line: IconLine, pline: IconPline, rect: IconRect, circle: IconCircle, arc: IconArc, text: IconText,
  dimlin: IconDim, dimali: IconDimAli, move: IconMove, copy: IconDup, rotate: IconRotate, mirror: IconMirror,
  scale: IconScale, offset: IconOffset, trim: IconTrim, extend: IconExtend, explode: IconExplode, erase: IconTrash,
  stretch: IconStretch, array: IconArray, hatch: IconHatch, matchprop: IconMatch, dimrad: IconDimRad, dimdia: IconDimDia,
  dimang: IconDimAng, dimcont: IconDimCont, leader: IconLeader, paste: IconPaste, grip: IconStretch, window: IconWindow, ed: IconTextEdit,
};

export const NEW_LAYER = '__picad_new_layer__';

const DRAW: Cmd[] = ['line', 'pline', 'rect', 'circle', 'arc', 'polygon', 'hatch', 'text', 'leader', 'paste'];
const DIM: Cmd[] = ['dimlin', 'dimali', 'dimcont', 'dimrad', 'dimdia', 'dimang'];
const EDIT: Cmd[] = ['move', 'copy', 'rotate', 'mirror', 'scale', 'stretch', 'offset', 'trim', 'extend', 'fillet', 'array', 'explode', 'ed', 'matchprop', 'erase'];

/** Màu gợi ý khi tạo layer mới (RGB). */
export const LAYER_COLORS = [0xff0000, 0xffff00, 0x00ff00, 0x00ffff, 0x0000ff, 0xff00ff, 0xffffff, 0xff7f00, 0x808080];

export function DrawBar(p: {
  tool: DrawTool; drawing: Drawing; fine: boolean; snapOn: boolean;
  text: string; setText: (s: string) => void; onSubmit: () => void;
  onSnap: () => void; onExit: () => void; onExport: () => void; onNewLayer: () => void; onChange: () => void;
  onProps: () => void; onPlot: () => void; onDimStyle: () => void;
}) {
  const t = p.tool, sk = t.sk;
  const [tab, setTab] = useState<'draw' | 'dim' | 'edit'>('draw');
  const inputRef = useRef<HTMLInputElement>(null);
  const idle = !t.cmd && !t.ask;
  const stage = t.stage;
  const showInput = p.fine || !!t.ask || stage === 'pt' || stage === 'val' || stage === 'txt';
  const numeric = !t.freeText && !t.ask?.text && (!!t.ask || stage === 'pt' || stage === 'val');
  const selN = t.selCount;

  // bước nhập chữ / nhập số: tự đưa con trỏ vào ô nhập
  const focusKey = t.ask ? 'ask' + t.ask.prompt : stage === 'txt' || stage === 'val' ? t.cmd + stage : '';
  useEffect(() => {
    if (focusKey) { inputRef.current?.focus(); inputRef.current?.select(); }
  }, [focusKey]);

  const insert = (ch: string) => {
    const el = inputRef.current;
    const a = el?.selectionStart ?? p.text.length, b = el?.selectionEnd ?? p.text.length;
    p.setText(p.text.slice(0, a) + ch + p.text.slice(b));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(a + ch.length, a + ch.length); });
  };

  const layers = p.drawing.layers.map((l) => l.name).filter((n, i, a) => a.indexOf(n) === i)
    .sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }));
  const cur = p.drawing.layers.find((l) => l.name === sk.curLayer);

  const askHeight = () => {
    p.setText(String(sk.textH));
    t.askValue('Nhập chiều cao chữ và kích thước (đơn vị bản vẽ)', String(sk.textH), (s) => {
      const n = parseNum(s);
      if (n === null || !(n > 0)) return 'Hãy nhập một số lớn hơn 0.';
      sk.textH = n;
      sk.touch();
      return null;
    });
  };

  const placeholder = t.ask ? 'Nhập giá trị' : t.freeText ? 'Nội dung chữ' : stage === 'val' ? 'Nhập số'
    : stage === 'pt' ? (t.pts.length ? 'Độ dài · x,y · @dx,dy · dài<góc' : 'Toạ độ x,y (hoặc chạm vào bản vẽ)')
      : p.fine ? 'Gõ lệnh: L, PL, REC, POL, C, A, T, DLI, M, CO, RO, MI, SC, O, TR, EX, F, X, E' : '';

  const info = t.cmd ? CMDS[t.cmd] : null;
  const Ic = t.cmd ? CMD_ICON[t.cmd] : null;
  const list = tab === 'draw' ? DRAW : tab === 'dim' ? DIM : EDIT;

  return (
    <div class="measure draw">
      {idle ? (
        <>
          <div class="d-top">
            <div class="seg2 d-tabs">
              <button class={tab === 'draw' ? 'on' : ''} onClick={() => setTab('draw')}>Vẽ</button>
              <button class={tab === 'dim' ? 'on' : ''} onClick={() => setTab('dim')}>K.thước</button>
              <button class={tab === 'edit' ? 'on' : ''} onClick={() => setTab('edit')}>Sửa{selN ? ` (${selN})` : ''}</button>
            </div>
            <label class="d-layer" title="Layer đang vẽ (đổi layer cho đối tượng đang chọn)">
              <i class="swatch" style={{ background: cur ? cssColor(cur.color, true) : '#fff' }} />
              <select value={sk.curLayer} onChange={(e) => {
                const val = (e.target as HTMLSelectElement).value;
                if (val === NEW_LAYER) { (e.target as HTMLSelectElement).value = sk.curLayer; p.onNewLayer(); return; }
                sk.curLayer = val;
                if (t.selCount) t.applyProps({ layer: val });
                else sk.touch();
                p.onChange();
              }}>
                {layers.map((n) => <option value={n}>{n}</option>)}
                <option value={NEW_LAYER}>＋ Layer mới…</option>
              </select>
            </label>
            <button class="chip-btn d-h" onClick={askHeight} title="Chiều cao chữ và kích thước">
              <IconText /><span>{fmtShort(sk.textH)}</span>
            </button>
          </div>
          <div class="cmd-grid">
            {list.map((c) => {
              const I = CMD_ICON[c];
              return (
                <button class="cmd-btn" onClick={() => (c === 'erase' ? t.eraseSelected() : t.start(c))}
                  title={`${CMDS[c].label} (${CMDS[c].alias[0].toUpperCase()})`}>
                  <I /><span>{p.fine ? CMDS[c].label : CMDS[c].short ?? CMDS[c].label}</span>
                </button>
              );
            })}
            {tab === 'dim' && (
              <button class="cmd-btn" onClick={p.onDimStyle} title="Kiểu kích thước"><IconSettingsDim /><span>Kiểu KT</span></button>
            )}
            {tab === 'edit' && (
              <>
                <button class="cmd-btn" onClick={() => t.copyClip()} title="Chép (Ctrl+C) – dán được sang bản vẽ khác"><IconCopy /><span>Chép</span></button>
                <button class="cmd-btn" onClick={p.onProps} title="Thuộc tính: layer, màu, kiểu nét, toạ độ"><IconProps /><span>Thuộc tính</span></button>
              </>
            )}
            {tab === 'draw' && (
              <button class="cmd-btn" onClick={p.onPlot} title="In ra PDF đúng tỉ lệ"><IconPrint /><span>In PDF</span></button>
            )}
          </div>
        </>
      ) : (
        <div class="cmd-head">
          {Ic && <span class="ch-icon"><Ic /></span>}
          <b>{info ? info.name : 'Nhập giá trị'}</b>
          {info && <span class="muted">{info.label}</span>}
          <span class="grow" />
          <button class="icon-btn small" onClick={() => (t.ask ? t.cancel() : t.exit())} aria-label="Thoát lệnh" title="Thoát lệnh (Esc)"><IconClose /></button>
        </div>
      )}

      <div class="prompt">{t.prompt}</div>

      {t.options.length > 0 && (
        <div class="opts">
          {t.options.map((o) => (
            <button class={'btn tiny' + (o.on ? ' on' : '')} onClick={() => t.option(o.key)}>{o.label}</button>
          ))}
        </div>
      )}

      {showInput && (
        <form class="cmd-line" onSubmit={(e) => { e.preventDefault(); p.onSubmit(); }}>
          <input ref={inputRef} class="cmd-input" value={p.text} placeholder={placeholder}
            inputMode={numeric && !p.fine ? 'decimal' : 'text'} enterkeyhint="done"
            autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck={false}
            onInput={(e) => p.setText((e.target as HTMLInputElement).value)} />
          {numeric && !p.fine && stage === 'pt' && (
            <div class="keys-row">
              {[',', '.', '-', '@', '<'].map((k) => (
                <button type="button" class="key" onClick={() => insert(k)}>{k}</button>
              ))}
            </div>
          )}
          <button class="btn primary ok" type="submit">OK</button>
        </form>
      )}

      {t.cursor?.type && !p.fine ? <div class="snap-tag">● {SNAP_LABEL[t.cursor.type]}</div> : null}

      <div class="actions">
        {stage === 'pt' && !p.fine && (
          <button class="btn primary" disabled={!t.cursor} onClick={() => t.place()}><IconPin /> Đặt điểm</button>
        )}
        {t.canFinish && (
          stage === 'pt' && !p.fine
            ? <button class="btn icon" onClick={() => t.enter()} aria-label="Xong" title="Kết thúc"><IconCheck /></button>
            : <button class="btn grow" onClick={() => t.enter()} title="Kết thúc (Enter)"><IconCheck /> Xong</button>
        )}
        {(stage === '' || stage === 'sel') && !t.ask && (
          <button class={'btn' + (t.boxMode ? ' on' : '') + (t.canFinish || !p.fine ? ' icon' : ' grow')}
            aria-label="Chọn vùng" title="Kéo khung để chọn nhiều đối tượng"
            onClick={() => { t.boxMode = !t.boxMode; p.onChange(); }}>
            <IconBox />{!t.canFinish && p.fine && <span class="lbl"> Chọn vùng</span>}
          </button>
        )}
        {idle && selN > 0 && (
          <button class="btn icon danger" onClick={() => t.eraseSelected()} aria-label="Xoá" title="Xoá đối tượng đang chọn (Delete)"><IconTrash /></button>
        )}
        <button class={'btn icon' + (t.ortho ? ' on' : '')} onClick={() => { t.ortho = !t.ortho; p.onChange(); }}
          aria-label="Ortho" title="Ortho – chỉ vẽ ngang/đứng (F8)"><IconOrtho /></button>
        <button class={'btn icon' + (p.snapOn ? ' on' : '')} onClick={p.onSnap} aria-label="Bắt điểm" title="Bắt điểm (F3)"><IconMagnet /></button>
        <button class="btn icon" onClick={() => t.undo()} aria-label="Hoàn tác" title="Hoàn tác (Ctrl+Z)"><IconUndo /></button>
        {(p.fine || stage !== 'pt') && (
          <button class="btn icon" disabled={!sk.canRedo} onClick={() => t.redo()} aria-label="Làm lại" title="Làm lại (Ctrl+Y)"><IconRedo /></button>
        )}
        {!p.fine && <span class="grow" />}
        {idle && <button class="btn icon" onClick={p.onExport} aria-label="Xuất file" title="Xuất file DXF"><IconDownload /></button>}
        {idle && <button class="btn icon" onClick={p.onExit} aria-label="Thoát vẽ" title="Thoát chế độ vẽ (Esc)"><IconClose /></button>}
      </div>
    </div>
  );
}

const IconSettingsDim = IconDimCont;

const fmtShort = (v: number) => (v >= 100 ? String(Math.round(v)) : String(+v.toFixed(2)));

/** Hộp tạo layer mới. */
export function NewLayerForm(p: { existing: string[]; onCreate: (name: string, color: number) => void }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(LAYER_COLORS[0]);
  const trimmed = name.trim();
  const dup = p.existing.some((n) => n.toLowerCase() === trimmed.toLowerCase());
  return (
    <form class="new-layer" onSubmit={(e) => { e.preventDefault(); if (trimmed && !dup) p.onCreate(trimmed, color); }}>
      <input class="search" placeholder="Tên layer (ví dụ: Ghi chú, Sửa đổi)" value={name} maxLength={60} autofocus
        onInput={(e) => setName((e.target as HTMLInputElement).value)} />
      <div class="swatches">
        {LAYER_COLORS.map((c) => (
          <button type="button" class={'sw' + (c === color ? ' on' : '')} style={{ background: cssColor(c, true) }}
            onClick={() => setColor(c)} aria-label={'Màu ' + c.toString(16)} />
        ))}
      </div>
      {dup && <p class="muted small">Đã có layer tên này.</p>}
      <button class="btn primary big" type="submit" disabled={!trimmed || dup}><IconPlus /> Tạo layer</button>
    </form>
  );
}
