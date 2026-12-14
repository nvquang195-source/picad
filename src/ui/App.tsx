import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { Drawing, EntInfo } from '../model/types';
import { Viewer } from '../render/viewer';
import { MeasureTool, SNAP_DEFAULT, SNAP_LABEL, type Measurement, type Mode } from '../tools/measure';
import type { SnapType } from '../geometry/snap';
import { loadDrawing } from '../parsers/load';
import { Units, fmtAngle, fmtNum, UNIT_LABEL, type DispUnit, type DrawUnit } from '../model/units';
import { cssColor } from '../model/aci';
import { DESKTOP, NATIVE, listenNativeFiles, nativeShareFile, onNativeBack } from '../native';
import { stripVn, type VnEnc } from '../text/vn';
import { runsToString } from '../text/mtext';
import { textWidth } from '../render/text';
import {
  deleteFile, fileId, getKV, getState, listRecent, loadFile, putKV, putState, saveFile, touchFile, type RecentFile,
} from '../storage/db';
import {
  APP_NAME, APP_VERSION, AUTHOR, ENT_NAME, ERR_DWG_HELP, MODE_HINT, MODE_HINT_MOUSE, MODE_NAME, SHORTCUTS, WEB_URL,
} from '../i18n/vi';
import {
  IconAngle, IconArea, IconCamera, IconCheck, IconClose, IconCopy, IconCursor, IconDist, IconDownload, IconFile, IconFit,
  IconHelp, IconHome, IconInfo, IconKeyboard, IconLayers, IconList, IconMagnet, IconMinus, IconMonitor, IconMore,
  IconOpen, IconPath, IconPhone, IconPin, IconPlus, IconRadius, IconRuler, IconSearch, IconSend, IconSettings,
  IconSpark, IconTrash, IconUndo,
} from './icons';

export interface Settings {
  dark: boolean;
  drawUnit: DrawUnit;
  dispUnit: DispUnit;
  decimals: number;
  scale: number;
  vnEnc: 'auto' | VnEnc;
  snaps: Record<SnapType, boolean>;
  snapOn: boolean;
  quickPlace: boolean;
  boldLines: boolean;
  showText: boolean;
}

const DEFAULT_SETTINGS: Settings = {
  dark: true,
  drawUnit: 'auto',
  dispUnit: 'mm',
  decimals: 1,
  scale: 1,
  vnEnc: 'auto',
  snaps: { ...SNAP_DEFAULT },
  snapOn: true,
  quickPlace: false,
  boldLines: false,
  showText: true,
};

type Panel = 'layers' | 'search' | 'settings' | 'about' | 'results' | 'more' | 'install' | 'shortcuts' | null;

interface CurrentFile { id: string; name: string; data: ArrayBuffer }

/* ------------------------------ môi trường ------------------------------ */

const UA = navigator.userAgent;
const IS_IOS = /iphone|ipad|ipod/i.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const IS_ANDROID = /android/i.test(UA);
/** Trình duyệt nhúng trong Zalo / Facebook / Messenger: không cài được app, hay lỗi file. */
const IN_APP_BROWSER = /zalo|fban|fbav|fb_iab|messenger|instagram|line\//i.test(UA);
const FINE_POINTER = matchMedia('(hover: hover) and (pointer: fine)').matches;
const STANDALONE = matchMedia('(display-mode: standalone)').matches || !!(navigator as { standalone?: boolean }).standalone;

/** Kênh báo thay đổi khung nhìn / con trỏ cho các thành phần nhỏ (thước tỉ lệ, toạ độ). */
const bus = new EventTarget();
function useBus(ev: string) {
  const [, bump] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    let raf = 0;
    const h = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; bump(0); }); };
    bus.addEventListener(ev, h);
    return () => { bus.removeEventListener(ev, h); cancelAnimationFrame(raf); };
  }, [ev]);
}

export function App() {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Viewer | null>(null);
  const toolRef = useRef<MeasureTool | null>(null);
  const fileRef = useRef<CurrentFile | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [loading, setLoading] = useState<{ name: string; stage: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [pick, setPick] = useState(-1);
  const [toast, setToast] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentFile[]>([]);
  const [installEvt, setInstallEvt] = useState<{ prompt: () => void } | null>(null);
  const [guide, setGuide] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [fine, setFine] = useState(FINE_POINTER);
  const toastTimer = useRef(0);

  const showToast = (s: string, ms = 3500) => {
    setToast(s);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), ms);
  };

  const units = useMemo(() => new Units(settings, drawing?.insunits ?? 0), [settings, drawing]);

  /** Nút Back của Android / phím Esc: đóng bảng → bỏ chọn → về trang đầu. */
  const backRef = useRef<() => boolean>(() => false);
  backRef.current = () => {
    if (guide) { finishGuide(); return true; }
    if (panel) { setPanel(null); return true; }
    if (pick >= 0) { setPick(-1); viewerRef.current?.setHighlight(-1); return true; }
    const t = toolRef.current;
    if (t && t.mode !== 'inspect') { if (!t.cancel()) setMode('inspect'); return true; }
    if (drawing) { closeDrawing(); return true; }
    return false;
  };

  // vùng bản vẽ không bị thanh trên / thanh đo / thanh công cụ che → "Toàn bộ" căn giữa vùng này
  useLayoutEffect(() => {
    const upd = () => {
      const v = viewerRef.current;
      if (!v) return;
      const H = window.innerHeight;
      const tb = document.querySelector('.topbar');
      // chưa có bản vẽ (trang đầu): giữ giá trị mặc định để lần "Toàn bộ" đầu tiên không bị che
      if (!tb) { v.insets = { top: 68, bottom: 96 }; return; }
      const top = tb.getBoundingClientRect().bottom;
      let bottom = H;
      for (const sel of ['.toolbar', '.measure', '.info-card']) {
        const r = document.querySelector(sel)?.getBoundingClientRect();
        // chỉ tính phần tử nằm ở nửa dưới màn hình (trên máy tính thanh đo nằm góc trên trái)
        if (r && r.height && r.top > H * 0.45) bottom = Math.min(bottom, r.top);
      }
      v.insets = { top: Math.round(top + 8), bottom: Math.round(H - bottom + 8) };
    };
    upd();
    window.addEventListener('resize', upd);
    return () => window.removeEventListener('resize', upd);
  });

  /* ----------------------------- khởi tạo ----------------------------- */

  useEffect(() => {
    let v: Viewer;
    try {
      v = new Viewer(hostRef.current!);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    viewerRef.current = v;
    v.insets = { top: 64, bottom: 90 };
    const t = new MeasureTool(v, {
      onChange: () => bump(0),
      onPick: (e) => setPick(e),
      onMessage: (m) => showToast(m),
    });
    t.fine = FINE_POINTER;
    toolRef.current = t;
    v.tool = t;
    // để kiểm thử tự động
    (window as unknown as { __picad: unknown }).__picad = { viewer: v, tool: t };
    let saveTimer = 0;
    v.onViewChange = () => {
      bus.dispatchEvent(new Event('view'));
      clearTimeout(saveTimer);
      saveTimer = window.setTimeout(saveViewState, 800);
    };
    v.onHoverChange = () => {
      bus.dispatchEvent(new Event('hover'));
      if (v.fine !== fineRef.current) { fineRef.current = v.fine; setFine(v.fine); }
    };
    (async () => {
      const s = await getKV<Settings>('settings', DEFAULT_SETTINGS);
      setSettings({ ...DEFAULT_SETTINGS, ...s, snaps: { ...SNAP_DEFAULT, ...(s.snaps ?? {}) } });
      setRecent(await listRecent());
      await openLaunchedFiles();
      listenNativeFiles(
        (name, data) => openBytes(name, data, fileId(name, data.byteLength, Date.now()), true),
        (msg) => showToast(msg, 5000),
      );
      onNativeBack(() => backRef.current());
    })();
    // font chữ: vẽ lại khi đã tải xong
    document.fonts?.ready.then(() => v.requestRender());
    document.fonts?.load('16px Roboto', 'Bê tông cốt thép Ø').then(() => v.requestRender());
    const onInstall = (e: Event) => {
      e.preventDefault();
      setInstallEvt(e as unknown as { prompt: () => void });
    };
    window.addEventListener('beforeinstallprompt', onInstall);
    // kéo thả file vào cửa sổ (máy tính)
    const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes('Files');
    const onDragOver = (e: DragEvent) => { if (hasFiles(e)) { e.preventDefault(); setDragOver(true); } };
    const onDragLeave = (e: DragEvent) => { if (!e.relatedTarget) setDragOver(false); };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragOver(false);
      const f = e.dataTransfer?.files?.[0];
      if (f) openFileRef.current(f);
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    const onKey = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('beforeinstallprompt', onInstall);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
  const fineRef = useRef(FINE_POINTER);

  // áp dụng cài đặt cho khung nhìn
  useEffect(() => {
    const v = viewerRef.current, t = toolRef.current;
    if (!v || !t) return;
    v.dark = settings.dark;
    v.boldLines = settings.boldLines;
    v.showText = settings.showText;
    t.dark = settings.dark;
    t.snaps = settings.snaps;
    t.snapOn = settings.snapOn;
    t.quickPlace = settings.quickPlace;
    t.fmt = (m) => labelOf(m, units);
    document.documentElement.dataset.theme = settings.dark ? 'dark' : 'light';
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', settings.dark ? '#0f1217' : '#ffffff');
    v.requestRender();
  }, [settings, units]);

  const updateSettings = (patch: Partial<Settings>) => {
    setSettings((s) => {
      const n = { ...s, ...patch };
      putKV('settings', n);
      if (patch.vnEnc !== undefined && patch.vnEnc !== s.vnEnc && fileRef.current) {
        // đổi bảng mã chữ → đọc lại bản vẽ
        setTimeout(() => reopen(n), 0);
      }
      return n;
    });
  };

  /* ----------------------------- mở file ----------------------------- */

  async function openLaunchedFiles() {
    // Mở bằng PiCAD (file_handlers) trên máy tính
    const lq = (window as unknown as { launchQueue?: { setConsumer: (f: (p: { files: FileSystemFileHandle[] }) => void) => void } }).launchQueue;
    if (lq?.setConsumer) {
      lq.setConsumer(async (params) => {
        const h = params.files?.[0];
        if (h) openFile(await h.getFile());
      });
    }
    // Chia sẻ file từ ứng dụng khác (share_target) → service worker lưu tạm
    if (location.search.includes('share=1') && 'caches' in window) {
      history.replaceState(null, '', location.pathname);
      try {
        const c = await caches.open('picad-share');
        const r = await c.match('/__shared-file');
        if (r) {
          const name = decodeURIComponent(r.headers.get('X-File-Name') ?? 'ban-ve.dwg');
          const data = await r.arrayBuffer();
          await c.delete('/__shared-file');
          openBytes(name, data, fileId(name, data.byteLength, Date.now()), true);
        }
      } catch { /* bỏ qua */ }
    }
  }

  function pickFile() {
    inputRef.current?.click();
  }

  async function openFile(f: File) {
    if (!/\.(dwg|dxf)$/i.test(f.name)) showToast('PiCAD mở được file .dwg và .dxf — đang thử đọc file này…');
    setLoading({ name: f.name, stage: 'Đang đọc file…' });
    const data = await f.arrayBuffer();
    openBytes(f.name, data, fileId(f.name, f.size, f.lastModified), true);
  }
  const openFileRef = useRef(openFile);
  openFileRef.current = openFile;

  async function openSample() {
    setLoading({ name: 'mat-bang-mau.dxf', stage: 'Đang tải bản vẽ mẫu…' });
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}samples/mat-bang-mau.dxf`);
      if (!r.ok) throw new Error('Không tải được bản vẽ mẫu');
      openBytes('mat-bang-mau.dxf', await r.arrayBuffer(), 'sample-mat-bang-mau', true);
    } catch (e) {
      setLoading(null);
      showToast((e as Error).message);
    }
  }

  async function openBytes(name: string, data: ArrayBuffer, id: string, save: boolean, s: Settings = settings) {
    setError(null);
    setPanel(null);
    setPick(-1);
    setLoading({ name, stage: 'Đang đọc file…' });
    try {
      const d = await loadDrawing(name, data, { vnEnc: s.vnEnc }, (st) => setLoading({ name, stage: st }));
      fileRef.current = { id, name, data };
      const v = viewerRef.current!;
      toolRef.current!.clear();
      toolRef.current!.setMode('inspect');
      v.setDrawing(d);
      const st = await getState(id);
      if (st) {
        const hidden = new Set(st.hidden);
        d.layers.forEach((l, i) => { if (hidden.has(l.name)) v.layerVisible[i] = false; });
        if (st.space > 0 && st.space < d.spaces.length) v.setSpace(st.space);
        const view = st.views?.[v.spaceIdx];
        if (view) v.setView(view);
      }
      setDrawing(d);
      if (save) await saveFile(id, name, data);
      else await touchFile(id);
      setRecent(await listRecent());
      const total = d.spaces.reduce((n, sp) => n + sp.batches.length + sp.texts.length, 0);
      if (!total) showToast('Bản vẽ không có đối tượng nào hiển thị được.');
      else if (d.warnings.length) showToast(d.warnings[0], 6000);
      if (!(await getKV<boolean>('guide-1.2', false))) setGuide(true);
    } catch (e) {
      setError(`${(e as Error).message}\n\n${ERR_DWG_HELP}`);
    } finally {
      setLoading(null);
    }
  }

  async function reopen(s: Settings) {
    const f = fileRef.current;
    if (f) await openBytes(f.name, f.data, f.id, false, s);
  }

  async function openRecent(r: RecentFile) {
    setLoading({ name: r.name, stage: 'Đang mở…' });
    const f = await loadFile(r.id);
    if (!f) {
      setLoading(null);
      showToast('Không tìm thấy file đã lưu.');
      setRecent(await listRecent());
      return;
    }
    openBytes(f.name, f.data, r.id, false);
  }

  function saveViewState() {
    const v = viewerRef.current, f = fileRef.current;
    if (!v || !f || !v.drawing) return;
    // chụp trạng thái ngay (khi đóng bản vẽ, viewer bị xoá trước lúc getState trả về)
    const space = v.spaceIdx, view = v.getView();
    const hidden = v.drawing.layers.filter((_, i) => v.layerVisible[i] === false).map((l) => l.name);
    getState(f.id).then((old) => {
      putState(f.id, { space, views: { ...(old?.views ?? {}), [space]: view }, hidden });
    });
  }

  function closeDrawing() {
    saveViewState();
    viewerRef.current?.setDrawing(null);
    toolRef.current?.clear();
    fileRef.current = null;
    setDrawing(null);
    setPanel(null);
    setPick(-1);
    listRecent().then(setRecent);
  }

  function finishGuide() {
    setGuide(false);
    putKV('guide-1.2', true);
  }

  /* ----------------------------- thao tác ----------------------------- */

  const v = viewerRef.current;
  const tool = toolRef.current;
  const mode: Mode = tool?.mode ?? 'inspect';

  function setMode(m: Mode) {
    toolRef.current?.setMode(m);
    setPick(-1);
    setPanel(null);
  }

  const togglePanel = (p: Exclude<Panel, null>) => setPanel((cur) => (cur === p ? null : p));
  const zoomBy = (f: number) => { const vv = viewerRef.current; if (vv) vv.zoomAt(vv.W / 2, vv.H / 2, f); };

  /** Chia sẻ (điện thoại) hoặc tải về (máy tính) một file. */
  async function shareFile(blob: Blob, name: string, savedMsg: string) {
    if (NATIVE) {
      try {
        await nativeShareFile(blob, name);
      } catch (e) {
        if (!/cancel/i.test((e as Error).message)) showToast('Không chia sẻ được: ' + (e as Error).message);
      }
      return;
    }
    const file = new File([blob], name, { type: blob.type });
    if (!fine) {
      try {
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file], title: name });
          return;
        }
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    showToast(savedMsg);
  }

  async function shareImage() {
    setPanel(null);
    const blob = await viewerRef.current?.capture();
    if (!blob) return;
    shareFile(blob, baseName() + '-picad.png', 'Đã lưu ảnh vào thư mục Tải về.');
  }

  function exportCsv() {
    const t = toolRef.current;
    if (!t?.results.length) return;
    const csv = resultsCsv(t.results, units, fileRef.current?.name ?? '');
    shareFile(new Blob(['﻿' + csv], { type: 'text/csv' }), baseName() + '-ket-qua-do.csv', 'Đã lưu file CSV vào thư mục Tải về (mở được bằng Excel).');
  }

  const baseName = () => (fileRef.current?.name ?? 'ban-ve').replace(/\.(dwg|dxf)$/i, '');

  async function shareApp() {
    const url = NATIVE || DESKTOP || !location.protocol.startsWith('http') ? WEB_URL : location.href.split(/[?#]/)[0];
    const text = `PiCAD – xem bản vẽ DWG/DXF và đo khoảng cách, diện tích ngay trên điện thoại, máy tính. Mở link bằng Safari (iPhone) hoặc Chrome (Samsung/Android, máy tính) rồi bấm "Thêm vào màn hình chính".`;
    try {
      if (navigator.share) { await navigator.share({ title: 'PiCAD', text, url }); return; }
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      showToast('Đã chép link PiCAD — dán vào Zalo để gửi cho bạn bè.');
    } catch {
      showToast(url, 8000);
    }
  }

  /* ----------------------------- phím tắt ----------------------------- */

  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    const tgt = e.target as HTMLElement | null;
    if (tgt && /^(INPUT|SELECT|TEXTAREA)$/.test(tgt.tagName)) {
      if (e.key === 'Escape') tgt.blur();
      return;
    }
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (ctrl && k === 'o') { e.preventDefault(); pickFile(); return; }
    if (e.key === 'Escape') { backRef.current(); return; }
    const vv = viewerRef.current, t = toolRef.current;
    if (!drawing || !vv || !t || guide) return;
    if (ctrl && k === 'f') { e.preventDefault(); setPanel('search'); return; }
    if (ctrl && k === 'z') { e.preventDefault(); t.undo(); return; }
    if (ctrl || e.altKey) return;
    const modes: Record<string, Mode> = { d: 'dist', p: 'path', a: 'area', g: 'angle', r: 'radius', i: 'inspect' };
    if (e.key === 'Enter') t.enter();
    else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); t.undo(); }
    else if (e.key === 'F3') {
      e.preventDefault();
      updateSettings({ snapOn: !settings.snapOn });
      showToast(settings.snapOn ? 'Đã tắt bắt điểm' : 'Đã bật bắt điểm', 1500);
    }
    else if (modes[k]) setMode(modes[k]);
    else if (k === 'f') vv.zoomExtents();
    else if (k === '+' || k === '=') zoomBy(1.4);
    else if (k === '-' || k === '_') zoomBy(1 / 1.4);
    else if (k === 'l') togglePanel('layers');
  };

  /* ----------------------------- giao diện ----------------------------- */

  const live = tool?.live() ?? null;
  const sp = v?.space;

  return (
    <div class={'app' + (fine ? ' fine' : ' touch') + (drawing ? ' has-drawing' : '')}>
      <div class={'viewer' + (mode !== 'inspect' ? ' measuring' : '')} ref={hostRef} />

      {!drawing && (
        <Home
          recent={recent} fine={fine}
          onOpen={pickFile}
          onSample={openSample}
          onRecent={openRecent}
          onDelete={async (r) => { await deleteFile(r.id); setRecent(await listRecent()); }}
          onAbout={() => setPanel('about')}
          onInstall={() => setPanel('install')}
          onShareApp={shareApp}
        />
      )}

      {drawing && v && (
        <>
          <header class="topbar">
            <button class="icon-btn" onClick={closeDrawing} aria-label="Về trang đầu" title="Về trang đầu"><IconHome /></button>
            <div class="title">
              <div class="fname" title={drawing.fileName}>{drawing.fileName}</div>
              <div class="sub">
                {drawing.format} {drawing.version} · {UNIT_LABEL[units.drawUnit]}
                {settings.scale !== 1 ? ` · tỉ lệ ×${fmtNum(settings.scale, 3)}` : ''}
              </div>
            </div>
            {drawing.spaces.length > 1 && (
              <select class="space-sel" value={v.spaceIdx} title="Model / Layout"
                onChange={(e) => { v.setSpace(+(e.target as HTMLSelectElement).value); tool?.clear(); bump(0); saveViewState(); }}>
                {drawing.spaces.map((s, i) => <option value={i}>{s.paper ? s.name : 'Model'}</option>)}
              </select>
            )}
            <button class="icon-btn" onClick={() => setPanel('search')} aria-label="Tìm chữ" title="Tìm chữ (Ctrl+F)"><IconSearch /></button>
            <button class="icon-btn" onClick={shareImage} aria-label="Chụp ảnh" title="Chụp ảnh màn hình"><IconCamera /></button>
          </header>

          {mode !== 'inspect' && tool && (
            <MeasureBar
              tool={tool} live={live} units={units} fine={fine} settings={settings}
              onMode={setMode} onSettings={updateSettings}
              onResults={() => setPanel('results')}
            />
          )}

          {mode === 'inspect' && pick >= 0 && sp?.ents[pick] && (
            <InfoCard ent={sp.ents[pick]} layerName={drawing.layers[sp.ents[pick].layer]?.name ?? ''}
              units={units} onClose={() => { setPick(-1); v.setHighlight(-1); }} />
          )}

          <StatusBar viewer={v} units={units} />

          <div class="zoom-ctl">
            <button class="icon-btn" onClick={() => zoomBy(1.4)} aria-label="Phóng to" title="Phóng to (+)"><IconPlus /></button>
            <button class="icon-btn" onClick={() => zoomBy(1 / 1.4)} aria-label="Thu nhỏ" title="Thu nhỏ (−)"><IconMinus /></button>
            <button class="icon-btn" onClick={() => v.zoomExtents()} aria-label="Toàn bộ" title="Xem toàn bộ (F)"><IconFit /></button>
          </div>

          <nav class="toolbar">
            <ToolBtn icon={<IconOpen />} label="Mở file" title="Mở file (Ctrl+O)" onClick={pickFile} />
            <ToolBtn icon={<IconRuler />} label="Đo" title="Đo (D)" active={mode !== 'inspect'}
              onClick={() => setMode(mode === 'inspect' ? 'dist' : 'inspect')} />
            <ToolBtn icon={<IconLayers />} label="Layer" title="Layer (L)" active={panel === 'layers'}
              onClick={() => togglePanel('layers')} />
            <ToolBtn icon={<IconFit />} label="Toàn bộ" title="Xem toàn bộ (F)" cls="touch-only" onClick={() => v.zoomExtents()} />
            <ToolBtn icon={<IconList />} label={`Kết quả${tool?.results.length ? ` (${tool.results.length})` : ''}`}
              cls="desk-only" active={panel === 'results'} onClick={() => togglePanel('results')} />
            <ToolBtn icon={<IconSettings />} label="Cài đặt" cls="desk-only" active={panel === 'settings'}
              onClick={() => togglePanel('settings')} />
            <ToolBtn icon={<IconMore />} label="Thêm" active={panel === 'more'} onClick={() => togglePanel('more')} />
          </nav>
        </>
      )}

      {panel === 'more' && (
        <Sheet title="Chức năng" onClose={() => setPanel(null)}>
          <div class="menu">
            {drawing && <MenuItem icon={<IconSearch />} label="Tìm chữ trong bản vẽ" onClick={() => setPanel('search')} />}
            {drawing && <MenuItem icon={<IconList />} label={`Kết quả đo (${tool?.results.length ?? 0})`} onClick={() => setPanel('results')} />}
            {drawing && <MenuItem icon={<IconCamera />} label="Chụp ảnh bản vẽ & chia sẻ" onClick={shareImage} />}
            <MenuItem icon={<IconSettings />} label="Cài đặt" onClick={() => setPanel('settings')} />
            <MenuItem icon={<IconHelp />} label="Hướng dẫn sử dụng" onClick={() => { setPanel(null); setGuide(true); }} />
            {fine && <MenuItem icon={<IconKeyboard />} label="Phím tắt" onClick={() => setPanel('shortcuts')} />}
            {!NATIVE && !DESKTOP && <MenuItem icon={<IconPhone />} label="Cài PiCAD lên điện thoại / máy tính" onClick={() => setPanel('install')} />}
            {!NATIVE && <MenuItem icon={<IconSend />} label="Gửi PiCAD cho bạn bè" onClick={shareApp} />}
            <MenuItem icon={<IconInfo />} label="Giới thiệu PiCAD" onClick={() => setPanel('about')} />
            {drawing && <MenuItem icon={<IconHome />} label="Đóng bản vẽ" onClick={closeDrawing} />}
          </div>
        </Sheet>
      )}

      {panel === 'layers' && drawing && v && (
        <LayersPanel drawing={drawing} viewer={v} dark={settings.dark}
          onChange={() => { v.requestRender(); bump(0); saveViewState(); }}
          onClose={() => setPanel(null)} />
      )}

      {panel === 'search' && drawing && v && (
        <SearchPanel viewer={v} onClose={() => setPanel(null)}
          onGo={(ent) => { tool?.setMode('inspect'); setPick(ent); if (!fine) setPanel(null); }} />
      )}

      {panel === 'results' && tool && (
        <ResultsPanel tool={tool} units={units} onClose={() => setPanel(null)} onShare={shareImage} onCsv={exportCsv}
          onCopied={() => showToast('Đã chép kết quả đo.')} />
      )}

      {panel === 'settings' && (
        <SettingsPanel s={settings} insunits={drawing?.insunits ?? null} units={units}
          onChange={updateSettings} onClose={() => setPanel(null)} />
      )}

      {panel === 'about' && <About onClose={() => setPanel(null)} onShareApp={shareApp} onGuide={() => { setPanel(null); setGuide(true); }} />}
      {panel === 'install' && <InstallGuide onClose={() => setPanel(null)} install={installEvt} onShareApp={shareApp} />}
      {panel === 'shortcuts' && <Shortcuts onClose={() => setPanel(null)} />}

      {guide && <Guide fine={fine} onDone={finishGuide} />}

      {loading && (
        <div class="overlay">
          <div class="loading">
            <img src={`${import.meta.env.BASE_URL}icons/icon.svg`} width="48" height="48" alt="" class="logo" />
            <div class="l-text">
              <b class="ellipsis">{loading.name}</b>
              <span>{loading.stage}</span>
              <div class="bar"><i /></div>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div class="overlay" onClick={() => setError(null)}>
          <div class="dialog" onClick={(e) => e.stopPropagation()}>
            <div class="d-icon">!</div>
            <h3>Không mở được bản vẽ</h3>
            <p class="pre">{error}</p>
            <button class="btn primary" onClick={() => setError(null)}>Đã hiểu</button>
          </div>
        </div>
      )}

      {dragOver && (
        <div class="drop">
          <div><IconFile /><b>Thả file .dwg / .dxf vào đây</b><span>PiCAD đọc file ngay trên máy, không tải lên mạng</span></div>
        </div>
      )}

      {toast && <div class="toast" onClick={() => setToast(null)}>{toast}</div>}

      <input ref={inputRef} type="file" hidden
        accept={FINE_POINTER && !IS_IOS && !IS_ANDROID ? '.dwg,.dxf' : undefined}
        onChange={(e) => {
          const f = (e.target as HTMLInputElement).files?.[0];
          (e.target as HTMLInputElement).value = '';
          if (f) openFile(f);
        }} />
    </div>
  );
}

/* =============================== Thành phần =============================== */

function ToolBtn(p: { icon: JSX.Element; label: string; onClick: () => void; active?: boolean; cls?: string; title?: string }) {
  return (
    <button class={'tool-btn' + (p.active ? ' active' : '') + (p.cls ? ' ' + p.cls : '')} onClick={p.onClick} title={p.title ?? p.label}>
      {p.icon}
      <span>{p.label}</span>
    </button>
  );
}

function MenuItem(p: { icon: JSX.Element; label: string; onClick: () => void }) {
  return (
    <button class="menu-item" onClick={p.onClick}>
      <span class="mi-icon">{p.icon}</span><span>{p.label}</span>
    </button>
  );
}

function Sheet(p: { title: string; onClose: () => void; children: preact.ComponentChildren; tall?: boolean; wide?: boolean }) {
  return (
    <div class="sheet-wrap" onClick={p.onClose}>
      <div class={'sheet' + (p.tall ? ' tall' : '') + (p.wide ? ' wide' : '')} onClick={(e) => e.stopPropagation()}>
        <div class="grabber" />
        <div class="sheet-head">
          <h3>{p.title}</h3>
          <button class="icon-btn" onClick={p.onClose} aria-label="Đóng" title="Đóng (Esc)"><IconClose /></button>
        </div>
        <div class="sheet-body">{p.children}</div>
      </div>
    </div>
  );
}

function Logo(p: { size?: number }) {
  return <img src={`${import.meta.env.BASE_URL}icons/icon.svg`} width={p.size ?? 72} height={p.size ?? 72} alt="PiCAD" class="logo" />;
}

/* --------------------------------- Trang đầu --------------------------------- */

function Home(p: {
  recent: RecentFile[]; fine: boolean; onOpen: () => void; onSample: () => void; onRecent: (r: RecentFile) => void;
  onDelete: (r: RecentFile) => void; onAbout: () => void; onInstall: () => void; onShareApp: () => void;
}) {
  return (
    <div class="home">
      {IN_APP_BROWSER && (
        <div class="warn-banner">
          Bạn đang mở PiCAD bên trong Zalo/Facebook. Hãy bấm <b>⋯</b> → <b>Mở bằng trình duyệt</b>
          ({IS_IOS ? 'Safari' : 'Chrome'}) để cài app và mở file ổn định.
        </div>
      )}
      <div class="home-wrap">
        <section class="hero">
          <div class="brand">
            <Logo size={84} />
            <div>
              <h1>{APP_NAME} <span class="ver">{APP_VERSION}</span></h1>
              <p>Xem và đo bản vẽ DWG/DXF</p>
            </div>
          </div>
          <button class="btn primary big" onClick={p.onOpen}><IconOpen /> Mở bản vẽ</button>
          <p class="muted small center">
            {p.fine ? 'hoặc kéo thả file .dwg / .dxf vào cửa sổ này' : 'Chọn file từ Tệp, Zalo, Google Drive, Email…'}
          </p>
          <button class="btn ghost" onClick={p.onSample}><IconSpark /> Xem thử bản vẽ mẫu</button>
          <ul class="features">
            <li><IconFile /> DWG 2000 – 2018, DXF</li>
            <li><IconMagnet /> Tự bắt điểm như CAD</li>
            <li><IconArea /> Khoảng cách, diện tích, góc</li>
            <li><IconCheck /> Chữ TCVN3, VNI, Unicode</li>
            <li><IconPhone /> iPhone, Samsung, máy tính</li>
            <li><IconSpark /> Chạy không cần mạng</li>
          </ul>
        </section>

        <section class="side">
          <div class="card">
            <div class="card-head"><h2>Mở gần đây</h2>{p.recent.length > 0 && <span class="muted small">{p.recent.length} file</span>}</div>
            {p.recent.length === 0 ? (
              <p class="muted small empty">Chưa có bản vẽ nào. Bản vẽ đã mở sẽ được lưu ở đây để mở lại nhanh, kể cả khi không có mạng.</p>
            ) : (
              <div class="recent">
                {p.recent.map((r) => (
                  <div class="recent-item">
                    <button class="recent-open" onClick={() => p.onRecent(r)} title={r.name}>
                      <span class={'badge ' + (/\.dxf$/i.test(r.name) ? 'dxf' : 'dwg')}>{/\.dxf$/i.test(r.name) ? 'DXF' : 'DWG'}</span>
                      <span class="rname">{r.name}</span>
                      <span class="rmeta">{fmtSize(r.size)} · {fmtDate(r.opened)}</span>
                    </button>
                    <button class="icon-btn small" aria-label="Xoá khỏi danh sách" title="Xoá khỏi danh sách" onClick={() => p.onDelete(r)}><IconTrash /></button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {(!NATIVE || DESKTOP) && (
            <div class="card share-card">
              {!STANDALONE && !DESKTOP && (
                <button class="row-btn" onClick={p.onInstall}>
                  <span class="rb-icon">{p.fine ? <IconMonitor /> : <IconPhone />}</span>
                  <span><b>Cài PiCAD như ứng dụng</b><small>Có biểu tượng trên màn hình, mở nhanh, dùng offline</small></span>
                </button>
              )}
              <button class="row-btn" onClick={p.onShareApp}>
                <span class="rb-icon"><IconSend /></span>
                <span><b>Gửi PiCAD cho bạn bè</b><small>Chia sẻ link qua Zalo, Messenger, Email</small></span>
              </button>
            </div>
          )}
        </section>
      </div>

      <footer class="credit">
        <button class="link" onClick={p.onAbout}>Phần mềm do <b>{AUTHOR}</b> viết · phiên bản {APP_VERSION}</button>
      </footer>
    </div>
  );
}

/* --------------------------------- Thanh đo --------------------------------- */

const MODE_ICON: Record<Exclude<Mode, 'inspect'>, () => JSX.Element> = {
  dist: IconDist, path: IconPath, area: IconArea, angle: IconAngle, radius: IconRadius,
};

function MeasureBar(p: {
  tool: MeasureTool; live: Measurement | null; units: Units; fine: boolean; settings: Settings;
  onMode: (m: Mode) => void; onSettings: (s: Partial<Settings>) => void; onResults: () => void;
}) {
  const t = p.tool;
  const modes: Exclude<Mode, 'inspect'>[] = ['dist', 'path', 'area', 'angle', 'radius'];
  const n = t.points.length / 2;
  const last = t.results[t.results.length - 1];
  const shown = p.live ?? (n === 0 ? last : null);
  const r = shown ? readoutOf(shown, p.units) : null;
  const pointBased = t.mode !== 'radius' && !t.pickClosed;
  const hint = t.pickClosed
    ? (p.fine ? 'Nhấp' : 'Chạm') + ' vào bên trong hình kín (polyline kín, đường tròn, hatch).'
    : (p.fine ? MODE_HINT_MOUSE : MODE_HINT)[t.mode];
  const units: DispUnit[] = ['mm', 'cm', 'm'];
  const nextUnit = units[(units.indexOf(p.settings.dispUnit) + 1) % units.length];
  return (
    <div class="measure">
      <div class="seg">
        {modes.map((m) => {
          const I = MODE_ICON[m];
          return (
            <button class={'seg-btn' + (t.mode === m ? ' on' : '')} onClick={() => p.onMode(m)} title={MODE_NAME[m]}>
              <I /><span>{MODE_NAME[m]}</span>
            </button>
          );
        })}
      </div>

      <div class="m-main">
        <div class={'readout' + (r ? '' : ' empty')}>
          {r ? (
            <>
              <div class="r-big">{r.big}</div>
              {r.sub && <div class="r-sub">{r.sub}</div>}
            </>
          ) : (
            <div class="r-hint">{hint}</div>
          )}
        </div>
        <div class="m-side">
          <button class="chip-btn" onClick={() => p.onSettings({ dispUnit: nextUnit })} title="Đổi đơn vị hiển thị">
            {p.settings.dispUnit}
          </button>
          <button class={'chip-btn' + (p.settings.snapOn ? ' on' : '')} title="Bật/tắt bắt điểm (F3)"
            onClick={() => p.onSettings({ snapOn: !p.settings.snapOn })}>
            <IconMagnet />
          </button>
        </div>
      </div>

      {r && <div class="hint">{hint}</div>}
      {t.cursor?.type && !p.fine ? <div class="snap-tag">● {SNAP_LABEL[t.cursor.type]}</div> : null}

      <div class="actions">
        {pointBased && !p.fine && (
          <button class="btn primary" disabled={!t.cursor} onClick={() => t.place()}>
            <IconPin /> Đặt điểm{t.needPoints ? ` ${Math.min(n + 1, t.needPoints)}/${t.needPoints}` : n ? ` ${n + 1}` : ''}
          </button>
        )}
        {(t.mode === 'path' || t.mode === 'area') && !t.pickClosed && (
          <button class={'btn' + (p.fine ? ' grow' : '')} disabled={n < (t.mode === 'area' ? 3 : 2)} onClick={() => t.finish()}>
            <IconCheck /> Xong
          </button>
        )}
        {t.mode === 'area' && n === 0 && (
          <button class={'btn' + (t.pickClosed ? ' on' : '')} onClick={() => t.togglePickClosed()}>
            Chọn hình kín
          </button>
        )}
        <button class="btn icon" onClick={() => t.undo()} aria-label="Hoàn tác" title="Hoàn tác (Ctrl+Z)"><IconUndo /></button>
        <button class="btn" onClick={p.onResults} aria-label="Kết quả đo" title="Kết quả đo"><IconList /> {t.results.length}</button>
        <button class="btn icon" onClick={() => p.onMode('inspect')} aria-label="Thoát đo" title="Thoát đo (Esc)"><IconClose /></button>
      </div>
    </div>
  );
}

/** Nhãn ngắn hiển thị trên bản vẽ. */
function labelOf(m: Measurement, u: Units): string {
  switch (m.kind) {
    case 'dist': return u.fmtLen(m.len ?? 0);
    case 'path': return 'Σ ' + u.fmtLen(m.len ?? 0);
    case 'area': return u.fmtArea(m.area ?? 0);
    case 'angle': return fmtNum(((m.angle ?? 0) * 180) / Math.PI, 2) + '°';
    case 'radius': return 'R ' + u.fmtLen(m.r ?? 0);
  }
}

const deg = (a: number) => fmtNum(((((a * 180) / Math.PI) % 360) + 360) % 360, 2) + '°';

/** Số đo chính + phụ cho thanh đo. */
function readoutOf(m: Measurement, u: Units): { big: string; sub: string } {
  switch (m.kind) {
    case 'dist':
      return { big: u.fmtLen(m.len ?? 0), sub: `ΔX ${u.fmtLen(Math.abs(m.dx ?? 0))} · ΔY ${u.fmtLen(Math.abs(m.dy ?? 0))} · ${deg(m.angle ?? 0)}` };
    case 'path':
      return { big: 'Σ ' + u.fmtLen(m.len ?? 0), sub: `${m.pts.length / 2} điểm` };
    case 'area':
      return { big: u.fmtArea(m.area ?? 0), sub: `Chu vi ${u.fmtLen(m.len ?? 0)}` };
    case 'angle':
      return { big: fmtNum(((m.angle ?? 0) * 180) / Math.PI, 2) + '°', sub: fmtAngle(m.angle ?? 0) };
    case 'radius':
      return {
        big: 'R ' + u.fmtLen(m.r ?? 0),
        sub: `D ${u.fmtLen((m.r ?? 0) * 2)}` + (m.arcLen ? ` · dài ${u.fmtLen(m.arcLen)}` : ''),
      };
  }
}

/** Chi tiết số đo (danh sách kết quả, sao chép). */
function detailOf(m: Measurement, u: Units): string {
  switch (m.kind) {
    case 'dist':
      return `Dài: ${u.fmtLen(m.len ?? 0)}\nΔX ${u.fmtLen(Math.abs(m.dx ?? 0))} · ΔY ${u.fmtLen(Math.abs(m.dy ?? 0))} · ${deg(m.angle ?? 0)}`;
    case 'path':
      return `Tổng chiều dài: ${u.fmtLen(m.len ?? 0)}\nSố điểm: ${m.pts.length / 2}`;
    case 'area':
      return `Diện tích: ${u.fmtArea(m.area ?? 0)}\nChu vi: ${u.fmtLen(m.len ?? 0)}`;
    case 'angle':
      return `Góc: ${fmtAngle(m.angle ?? 0)}`;
    case 'radius':
      return `Bán kính R: ${u.fmtLen(m.r ?? 0)}\nĐường kính D: ${u.fmtLen((m.r ?? 0) * 2)}` +
        (m.arcLen ? `\nChiều dài: ${u.fmtLen(m.arcLen)}` : '');
  }
}

/** Bảng kết quả đo dạng CSV (mở bằng Excel). */
function resultsCsv(list: Measurement[], u: Units, file: string): string {
  const q = (s: string | number) => `"${String(s).replace(/"/g, '""')}"`;
  const num = (v: number | undefined, d = 3) => (v === undefined ? '' : fmtNum(v, d));
  const unit = u.s.dispUnit;
  const rows = [
    [q('Bản vẽ'), q(file)],
    [q('Thời gian'), q(new Date().toLocaleString('vi-VN'))],
    [],
    ['STT', 'Loại', `Chiều dài (${unit})`, 'Diện tích (m²)', 'Góc (°)', `Bán kính (${unit})`, `ΔX (${unit})`, `ΔY (${unit})`, 'Số điểm'].map(q),
  ];
  list.forEach((m, i) => {
    rows.push([
      String(i + 1), q(MODE_NAME[m.kind]),
      q(m.len !== undefined ? num(u.len(m.len)) : ''),
      q(m.area !== undefined ? num(u.areaM2(m.area), 4) : ''),
      q(m.kind === 'angle' ? num(((m.angle ?? 0) * 180) / Math.PI, 4) : ''),
      q(m.r !== undefined ? num(u.len(m.r)) : ''),
      q(m.dx !== undefined ? num(u.len(Math.abs(m.dx))) : ''),
      q(m.dy !== undefined ? num(u.len(Math.abs(m.dy))) : ''),
      String(m.fromEnt ? '' : m.pts.length / 2),
    ]);
  });
  // Excel tiếng Việt dùng dấu chấm phẩy làm dấu phân cách cột
  return rows.map((r) => r.join(';')).join('\r\n');
}

/* ------------------------------ Thanh trạng thái ------------------------------ */

function StatusBar(p: { viewer: Viewer; units: Units }) {
  useBus('view');
  useBus('hover');
  const v = p.viewer, u = p.units;
  // thước tỉ lệ: độ dài "tròn" gần 110 px
  const perWorld = u.len(1); // đơn vị hiển thị / đơn vị bản vẽ
  const want = (110 / v.s) * perWorld;
  let scale: { px: number; label: string } | null = null;
  if (isFinite(want) && want > 0) {
    const e = Math.pow(10, Math.floor(Math.log10(want)));
    const n = [5, 2, 1].map((k) => k * e).find((x) => x <= want) ?? e;
    const px = (n / perWorld) * v.s;
    const du = u.s.dispUnit;
    const label = du === 'mm' && n >= 1000 ? `${fmtNum(n / 1000, n >= 10000 ? 0 : 1)} m` : `${fmtNum(n, n < 1 ? 2 : 0)} ${du}`;
    scale = { px, label };
  }
  const h = v.hover;
  return (
    <div class="status">
      {scale && (
        <div class="scale" title="Thước tỉ lệ">
          <i style={{ width: `${scale.px}px` }} /><span>{scale.label}</span>
        </div>
      )}
      {h && (
        <div class="coords">X {fmtNum(h[0], 2)} · Y {fmtNum(h[1], 2)}</div>
      )}
    </div>
  );
}

/* --------------------------------- Thẻ thông tin --------------------------------- */

function InfoCard(p: { ent: EntInfo; layerName: string; units: Units; onClose: () => void }) {
  const e = p.ent, u = p.units;
  const rows: [string, string][] = [];
  rows.push(['Layer', p.layerName]);
  if (e.b) rows.push(['Thuộc block', e.b]);
  const pr = e.p ?? {};
  const L = (k: string, label: string) => typeof pr[k] === 'number' && isFinite(pr[k] as number) && rows.push([label, u.fmtLen(pr[k] as number)]);
  if (typeof pr.text === 'string') rows.push(['Nội dung', pr.text]);
  if (typeof pr.meas === 'number') rows.push(['Giá trị đo', u.fmtLen(pr.meas)]);
  L('len', e.t === 'CIRCLE' ? 'Chu vi' : 'Chiều dài');
  L('dx', 'ΔX');
  L('dy', 'ΔY');
  if (typeof pr.ang === 'number') rows.push(['Góc', fmtAngle((pr.ang * Math.PI) / 180)]);
  L('r', 'Bán kính');
  L('dia', 'Đường kính');
  if (typeof pr.arcang === 'number') rows.push(['Góc ở tâm', fmtNum(pr.arcang, 3) + '°']);
  if (typeof pr.area === 'number') rows.push(['Diện tích', u.fmtArea(pr.area)]);
  if (typeof pr.nv === 'number') rows.push(['Số đỉnh', String(pr.nv)]);
  if (typeof pr.closed === 'number') rows.push(['Kín', pr.closed ? 'Có' : 'Không']);
  L('h', 'Cao chữ');
  if (typeof pr.pat === 'string' && pr.pat) rows.push(['Mẫu', pr.pat]);
  if (typeof pr.x === 'number') rows.push(['Toạ độ', `X ${fmtNum(pr.x, 3)}\nY ${fmtNum(pr.y as number, 3)}`]);
  return (
    <div class="info-card">
      <div class="info-head">
        <span class="ih-icon"><IconCursor /></span>
        <b>{ENT_NAME[e.t] ?? e.t}</b>
        <button class="icon-btn small" onClick={p.onClose} aria-label="Đóng"><IconClose /></button>
      </div>
      <table>
        {rows.map(([k, val]) => <tr><th>{k}</th><td class="pre">{val}</td></tr>)}
      </table>
    </div>
  );
}

/* --------------------------------- Các bảng --------------------------------- */

function LayersPanel(p: { drawing: Drawing; viewer: Viewer; dark: boolean; onChange: () => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const v = p.viewer;
  const used = useMemo(() => {
    const s = new Set<number>();
    for (const sp of p.drawing.spaces) {
      for (const b of sp.batches) s.add(b.layer);
      for (const t of sp.texts) s.add(t.layer);
    }
    return s;
  }, [p.drawing]);
  const list = p.drawing.layers
    .map((l, i) => ({ l, i }))
    .filter(({ l, i }) => used.has(i) && stripVn(l.name.toLowerCase()).includes(stripVn(q.toLowerCase())))
    .sort((a, b) => a.l.name.localeCompare(b.l.name, 'vi', { numeric: true }));
  const on = list.filter(({ i }) => v.layerVisible[i] !== false).length;
  const setAll = (vis: boolean) => {
    list.forEach(({ i }) => (v.layerVisible[i] = vis));
    p.onChange();
  };
  return (
    <Sheet title={`Layer · ${on}/${list.length} đang hiện`} onClose={p.onClose} tall>
      <input class="search" placeholder="Tìm layer…" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      <div class="row gap">
        <button class="btn small" onClick={() => setAll(true)}>Hiện tất cả</button>
        <button class="btn small" onClick={() => setAll(false)}>Ẩn tất cả</button>
      </div>
      <div class="layer-list">
        {list.map(({ l, i }) => (
          <div class={'layer' + (v.layerVisible[i] === false ? ' off' : '')}>
            <label>
              <input type="checkbox" checked={v.layerVisible[i] !== false}
                onChange={(e) => { v.layerVisible[i] = (e.target as HTMLInputElement).checked; p.onChange(); }} />
              <span class="swatch" style={{ background: cssColor(l.color, true) }} />
              <span class="lname">{l.name}</span>
            </label>
            <button class="btn tiny" onClick={() => {
              v.layerVisible = v.layerVisible.map((_, j) => j === i);
              p.onChange();
            }}>Chỉ hiện</button>
          </div>
        ))}
      </div>
    </Sheet>
  );
}

function SearchPanel(p: { viewer: Viewer; onClose: () => void; onGo: (ent: number) => void }) {
  const [q, setQ] = useState('');
  const sp = p.viewer.space;
  const results = useMemo(() => {
    if (!sp || q.trim().length < 1) return [];
    const k = stripVn(q.trim().toLowerCase());
    const out: { t: (typeof sp.texts)[number]; s: string }[] = [];
    for (const t of sp.texts) {
      const s = runsToString(t.lines).replace(/\n/g, ' ');
      if (stripVn(s.toLowerCase()).includes(k)) {
        out.push({ t, s });
        if (out.length >= 300) break;
      }
    }
    return out;
  }, [q, sp]);
  return (
    <Sheet title="Tìm chữ" onClose={p.onClose} tall>
      <input class="search" autoFocus placeholder="Ví dụ: C1, D300x600, thép…" value={q}
        onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      <p class="muted small">{q ? `${results.length}${results.length >= 300 ? '+' : ''} kết quả` : 'Tìm không phân biệt hoa thường và dấu.'}</p>
      <div class="results">
        {results.map(({ t, s }) => (
          <button class="result" onClick={() => {
            const w = Math.max(textWidth(t), t.h * 4);
            p.viewer.zoomTo({ minX: t.x - w, minY: t.y - w * 0.6, maxX: t.x + w, maxY: t.y + w * 0.6 });
            p.viewer.setHighlight(t.ent);
            p.onGo(t.ent);
          }}>{s}</button>
        ))}
      </div>
    </Sheet>
  );
}

function ResultsPanel(p: {
  tool: MeasureTool; units: Units; onClose: () => void; onShare: () => void; onCsv: () => void; onCopied: () => void;
}) {
  const t = p.tool;
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const copy = async () => {
    const txt = t.results.map((m, i) => `${i + 1}. ${MODE_NAME[m.kind]}\n${detailOf(m, p.units)}`).join('\n\n');
    try {
      await navigator.clipboard.writeText(txt);
      p.onCopied();
    } catch { /* bỏ qua */ }
  };
  const has = t.results.length > 0;
  return (
    <Sheet title={`Kết quả đo (${t.results.length})`} onClose={p.onClose} tall={t.results.length > 4}>
      {!has && (
        <div class="empty-state">
          <IconRuler />
          <p>Chưa có kết quả nào.<br />Bấm <b>Đo</b> ở thanh dưới để bắt đầu.</p>
        </div>
      )}
      {has && (
        <div class="row gap">
          <button class="btn small" onClick={copy}><IconCopy /> Sao chép</button>
          <button class="btn small" onClick={p.onCsv}><IconDownload /> Xuất Excel (CSV)</button>
          <button class="btn small" onClick={p.onShare}><IconCamera /> Chụp ảnh</button>
          <button class="btn small danger" onClick={() => { t.clear(); bump(0); }}><IconTrash /> Xoá hết</button>
        </div>
      )}
      {t.results.map((m, i) => {
        const r = readoutOf(m, p.units);
        const I = MODE_ICON[m.kind];
        return (
          <div class="res-item">
            <span class="res-no">{i + 1}</span>
            <div class="res-body">
              <div class="res-kind"><I /> {MODE_NAME[m.kind]}</div>
              <div class="res-big">{r.big}</div>
              {r.sub && <div class="muted small">{r.sub}</div>}
            </div>
            <button class="icon-btn small" aria-label="Xoá" title="Xoá" onClick={() => { t.remove(m.id); bump(0); }}><IconTrash /></button>
          </div>
        );
      })}
    </Sheet>
  );
}

function SettingsPanel(p: {
  s: Settings; insunits: number | null; units: Units; onChange: (s: Partial<Settings>) => void; onClose: () => void;
}) {
  const s = p.s;
  return (
    <Sheet title="Cài đặt" onClose={p.onClose} tall>
      <div class="form">
        <h4>Hiển thị</h4>
        <div class="seg2">
          <button class={s.dark ? 'on' : ''} onClick={() => p.onChange({ dark: true })}>Nền tối</button>
          <button class={!s.dark ? 'on' : ''} onClick={() => p.onChange({ dark: false })}>Nền sáng</button>
        </div>
        <Toggle label="Nét đậm hơn" v={s.boldLines} on={(v) => p.onChange({ boldLines: v })} />
        <Toggle label="Hiện chữ trong bản vẽ" v={s.showText} on={(v) => p.onChange({ showText: v })} />

        <h4>Đơn vị và tỉ lệ</h4>
        <label class="field">
          <span>Đơn vị bản vẽ</span>
          <select value={s.drawUnit} onChange={(e) => p.onChange({ drawUnit: (e.target as HTMLSelectElement).value as DrawUnit })}>
            <option value="auto">Tự động theo file{p.insunits !== null ? ` (${UNIT_LABEL[p.units.drawUnit]})` : ''}</option>
            <option value="mm">Milimét (mm)</option>
            <option value="cm">Xentimét (cm)</option>
            <option value="dm">Đềximét (dm)</option>
            <option value="m">Mét (m)</option>
            <option value="in">Inch</option>
            <option value="ft">Feet</option>
          </select>
        </label>
        <div class="field">
          <span>Đơn vị hiển thị</span>
          <div class="seg2">
            {(['mm', 'cm', 'm'] as DispUnit[]).map((d) => (
              <button class={s.dispUnit === d ? 'on' : ''} onClick={() => p.onChange({ dispUnit: d })}>{d}</button>
            ))}
          </div>
        </div>
        <div class="field">
          <span>Số chữ số thập phân</span>
          <div class="seg2">
            {[0, 1, 2, 3].map((d) => (
              <button class={s.decimals === d ? 'on' : ''} onClick={() => p.onChange({ decimals: d })}>{d}</button>
            ))}
          </div>
        </div>
        <label class="field">
          <span>Hệ số tỉ lệ (chi tiết vẽ 1/2 → nhập 2)</span>
          <input type="number" inputMode="decimal" min="0" step="any" value={s.scale}
            onChange={(e) => { const v = parseFloat((e.target as HTMLInputElement).value.replace(',', '.')); if (v > 0) p.onChange({ scale: v }); }} />
        </label>

        <h4>Bắt điểm</h4>
        <Toggle label="Bật bắt điểm (F3)" v={s.snapOn} on={(v) => p.onChange({ snapOn: v })} />
        <div class="snaps">
          {(Object.keys(SNAP_LABEL) as SnapType[]).map((k) => (
            <label class={'chip' + (s.snaps[k] ? ' on' : '')}>
              <input type="checkbox" checked={s.snaps[k]} disabled={!s.snapOn}
                onChange={(e) => p.onChange({ snaps: { ...s.snaps, [k]: (e.target as HTMLInputElement).checked } })} />
              {SNAP_LABEL[k]}
            </label>
          ))}
        </div>
        <Toggle label="Điện thoại: chạm là đặt điểm ngay (không cần bấm “Đặt điểm”)" v={s.quickPlace} on={(v) => p.onChange({ quickPlace: v })} />

        <h4>Chữ tiếng Việt</h4>
        <label class="field">
          <span>Bảng mã chữ trong bản vẽ</span>
          <select value={s.vnEnc} onChange={(e) => p.onChange({ vnEnc: (e.target as HTMLSelectElement).value as Settings['vnEnc'] })}>
            <option value="auto">Tự động – khuyên dùng (theo font và nội dung chữ)</option>
            <option value="tcvn3">Luôn đọc là TCVN3 (ABC, .VnTime)</option>
            <option value="vni">Luôn đọc là VNI (VNI-Times)</option>
            <option value="none">Unicode (không chuyển)</option>
          </select>
        </label>
        <p class="muted small">Chế độ tự động nhận cả chữ TCVN3/VNI gõ bằng font thường (Arial, romans…) và file DWG đời cũ dùng bảng mã Windows 1258. Đổi bảng mã sẽ đọc lại bản vẽ đang mở.</p>
      </div>
    </Sheet>
  );
}

function Toggle(p: { label: string; v: boolean; on: (v: boolean) => void }) {
  return (
    <label class="toggle">
      <span>{p.label}</span>
      <input type="checkbox" checked={p.v} onChange={(e) => p.on((e.target as HTMLInputElement).checked)} />
      <i />
    </label>
  );
}

/* --------------------------------- Hướng dẫn --------------------------------- */

function Guide(p: { fine: boolean; onDone: () => void }) {
  const [i, setI] = useState(0);
  const steps: { icon: JSX.Element; title: string; body: JSX.Element }[] = p.fine ? [
    { icon: <IconFit />, title: 'Xem bản vẽ', body: <>Lăn chuột để <b>phóng to/thu nhỏ</b>, kéo chuột để <b>di chuyển</b>. Nhấp đúp hoặc phím <kbd>F</kbd> để xem toàn bộ.</> },
    { icon: <IconDist />, title: 'Đo bằng chuột', body: <>Bấm <b>Đo</b> (phím <kbd>D</kbd>), rồi <b>nhấp</b> vào hai điểm. PiCAD tự bắt điểm mút, giao điểm, tâm… như CAD.</> },
    { icon: <IconArea />, title: 'Diện tích & gấp khúc', body: <>Nhấp các đỉnh, <b>chuột phải</b> hoặc <kbd>Enter</kbd> để kết thúc. Hoặc <b>Chọn hình kín</b> rồi nhấp vào trong hình. <kbd>Esc</kbd> để huỷ.</> },
    { icon: <IconKeyboard />, title: 'Phím tắt', body: <><kbd>D</kbd> khoảng cách · <kbd>A</kbd> diện tích · <kbd>G</kbd> góc · <kbd>R</kbd> bán kính · <kbd>L</kbd> layer · <kbd>Ctrl+F</kbd> tìm chữ. Xem đủ ở <b>Thêm → Phím tắt</b>.</> },
  ] : [
    { icon: <IconFit />, title: 'Xem bản vẽ', body: <>Kéo <b>1 ngón</b> để di chuyển, chụm <b>2 ngón</b> để phóng to. Chạm <b>2 lần</b> để xem toàn bộ.</> },
    { icon: <IconDist />, title: 'Đo chính xác', body: <>Bấm <b>Đo</b>, chạm gần điểm cần đo — PiCAD tự bắt điểm. Kéo <b>nút tròn</b> bên dưới để chỉnh, kính lúp phóng to ×4, rồi bấm <b>Đặt điểm</b>.</> },
    { icon: <IconArea />, title: 'Diện tích nhanh', body: <>Chọn <b>Diện tích</b> → <b>Chọn hình kín</b> → chạm vào trong polyline kín, đường tròn hoặc hatch. Có cả gấp khúc, góc, bán kính.</> },
    { icon: <IconCamera />, title: 'Gửi kết quả', body: <>Bấm biểu tượng <b>máy ảnh</b> để chụp bản vẽ kèm số đo và gửi qua Zalo. Mục <b>Kết quả</b> xuất được file Excel.</> },
  ];
  const s = steps[i];
  const last = i === steps.length - 1;
  return (
    <div class="overlay guide-wrap">
      <div class="guide">
        <div class="g-icon">{s.icon}</div>
        <div class="g-step">Bước {i + 1}/{steps.length}</div>
        <h3>{s.title}</h3>
        <p>{s.body}</p>
        <div class="dots">{steps.map((_, j) => <i class={j === i ? 'on' : ''} />)}</div>
        <div class="row g-actions">
          <button class="btn ghost" onClick={p.onDone}>Bỏ qua</button>
          <button class="btn primary" onClick={() => (last ? p.onDone() : setI(i + 1))}>{last ? 'Bắt đầu dùng' : 'Tiếp'}</button>
        </div>
      </div>
    </div>
  );
}

function InstallGuide(p: { onClose: () => void; install: { prompt: () => void } | null; onShareApp: () => void }) {
  const [tab, setTab] = useState<'ios' | 'android' | 'pc'>(IS_IOS ? 'ios' : IS_ANDROID ? 'android' : 'pc');
  return (
    <Sheet title="Cài PiCAD như ứng dụng" onClose={p.onClose} tall>
      {p.install && (
        <button class="btn primary big" onClick={() => p.install!.prompt()}><IconDownload /> Cài PiCAD ngay</button>
      )}
      <div class="seg2 tabs">
        <button class={tab === 'ios' ? 'on' : ''} onClick={() => setTab('ios')}>iPhone / iPad</button>
        <button class={tab === 'android' ? 'on' : ''} onClick={() => setTab('android')}>Samsung / Android</button>
        <button class={tab === 'pc' ? 'on' : ''} onClick={() => setTab('pc')}>Máy tính</button>
      </div>
      {tab === 'ios' && (
        <ol class="steps">
          <li>Mở link PiCAD bằng <b>Safari</b>. Nếu đang trong Zalo: bấm <b>⋯</b> → <b>Mở bằng trình duyệt</b>.</li>
          <li>Bấm nút <b>Chia sẻ</b> (ô vuông có mũi tên lên) ở thanh dưới của Safari.</li>
          <li>Kéo xuống, chọn <b>Thêm vào MH chính</b> → <b>Thêm</b>.</li>
          <li>Mở PiCAD từ biểu tượng trên màn hình chính → <b>Mở bản vẽ</b> → chọn file trong <b>Tệp</b>.</li>
          <li>File nhận qua Zalo: mở file trong Zalo → <b>Chia sẻ</b> → <b>Lưu vào Tệp</b>, rồi mở trong PiCAD.</li>
        </ol>
      )}
      {tab === 'android' && (
        <ol class="steps">
          <li><b>Cách 1 – file APK</b> (nếu được gửi file <code>PiCAD-1.2.0.apk</code>): mở file → cho phép <b>Cài ứng dụng không rõ nguồn gốc</b> → <b>Cài đặt</b>. Nếu Play Protect hỏi, chọn <b>Vẫn cài đặt</b>.</li>
          <li><b>Cách 2 – từ link</b>: mở link bằng <b>Chrome</b> hoặc <b>Samsung Internet</b> → menu <b>⋮</b> (hoặc <b>≡</b>) → <b>Thêm vào màn hình chính</b> / <b>Cài đặt ứng dụng</b>.</li>
          <li>Mở file từ Zalo, <b>File của bạn</b> (My Files): chọn <b>Mở bằng</b> hoặc <b>Chia sẻ</b> → <b>PiCAD</b>.</li>
        </ol>
      )}
      {tab === 'pc' && (
        <ol class="steps">
          <li>Mở link PiCAD bằng <b>Chrome</b> hoặc <b>Edge</b> (Windows, macOS).</li>
          <li>Bấm biểu tượng <b>Cài đặt</b> (màn hình có mũi tên) ở bên phải thanh địa chỉ → <b>Cài đặt</b>. PiCAD sẽ có biểu tượng trên Desktop/Start như phần mềm thường.</li>
          <li>Kéo thả file <b>.dwg / .dxf</b> vào cửa sổ để mở. Dùng chuột: lăn để phóng to, nhấp để đặt điểm, chuột phải để kết thúc.</li>
          <li>Safari trên Mac: menu <b>Tệp → Thêm vào Dock</b>.</li>
        </ol>
      )}
      <p class="muted small">PiCAD đọc file ngay trên máy, không tải bản vẽ lên mạng. Sau lần mở đầu tiên, app dùng được cả khi không có mạng.</p>
      <button class="btn" onClick={p.onShareApp}><IconSend /> Gửi link PiCAD cho bạn bè</button>
    </Sheet>
  );
}

function Shortcuts(p: { onClose: () => void }) {
  return (
    <Sheet title="Phím tắt" onClose={p.onClose} tall>
      <table class="keys">
        {SHORTCUTS.map(([k, d]) => (
          <tr><td>{k.split(' / ').map((x, i) => <>{i > 0 && ' / '}<kbd>{x}</kbd></>)}</td><td>{d}</td></tr>
        ))}
      </table>
    </Sheet>
  );
}

function About(p: { onClose: () => void; onShareApp: () => void; onGuide: () => void }) {
  return (
    <Sheet title="Giới thiệu" onClose={p.onClose} tall>
      <div class="about">
        <Logo size={96} />
        <h2>{APP_NAME}</h2>
        <p class="muted">Phiên bản {APP_VERSION}</p>
        <p class="author">Tác giả: <b>{AUTHOR}</b></p>
        <p class="muted">
          Xem bản vẽ DWG/DXF và đo khoảng cách, diện tích, góc trên điện thoại và máy tính.
          File được đọc ngay trên máy, không gửi lên mạng.
        </p>
        <div class="row gap center-row">
          <button class="btn small" onClick={p.onGuide}><IconHelp /> Hướng dẫn</button>
          {!NATIVE && <button class="btn small" onClick={p.onShareApp}><IconSend /> Gửi cho bạn bè</button>}
        </div>
        <div class="news">
          <h4>Có gì mới ở bản 1.2</h4>
          <ul>
            <li>Giao diện mới, rõ ràng hơn; dùng tốt trên iPhone, Samsung và máy tính.</li>
            <li>Không còn lỗi font: tự nhận chữ TCVN3/VNI kể cả khi gõ bằng font thường, đọc đúng file DWG đời cũ dùng bảng mã 1258.</li>
            <li>Máy tính: đo bằng chuột, phím tắt, kéo thả file, nút phóng to, toạ độ con trỏ.</li>
            <li>Thước tỉ lệ, đổi nhanh đơn vị mm/cm/m, bật/tắt bắt điểm ngay trên thanh đo.</li>
            <li>Xuất kết quả đo ra Excel (CSV), bản vẽ mẫu, hướng dẫn cài đặt.</li>
          </ul>
        </div>
        <p class="muted small">
          Bộ đọc DWG dùng thư viện mã nguồn mở LibreDWG (giấy phép GPL-3.0).
          AutoCAD là thương hiệu của Autodesk; PiCAD không liên quan tới Autodesk.
        </p>
      </div>
    </Sheet>
  );
}

function fmtSize(b: number) {
  return b > 1048576 ? `${fmtNum(b / 1048576, 1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
}

function fmtDate(t: number) {
  const d = new Date(t);
  return d.toLocaleDateString('vi-VN') + ' ' + d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}
