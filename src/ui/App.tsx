import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { FG_COLOR, type Bounds, type Drawing, type EntInfo } from '../model/types';
import { Viewer } from '../render/viewer';
import { MeasureTool, SNAP_DEFAULT, SNAP_LABEL, type Measurement, type Mode } from '../tools/measure';
import type { SnapType } from '../geometry/snap';
import { loadDrawing } from '../parsers/load';
import { Units, fmtAngle, fmtNum, UNIT_LABEL, UNIT_MM, type DispUnit, type DrawUnit } from '../model/units';
import { cssColor } from '../model/aci';
import { DESKTOP, NATIVE, listenNativeFiles, nativeShareFile, onNativeBack } from '../native';
import { stripVn, type VnEnc } from '../text/vn';
import { runsToString } from '../text/mtext';
import { textWidth } from '../render/text';
import {
  deleteFile, fileId, getKV, getState, listRecent, loadFile, putKV, putState, saveFile, touchFile, type RecentFile,
} from '../storage/db';
import {
  APP_NAME, APP_VERSION, AUTHOR, DRAW_SHORTCUTS, ENT_NAME, ERR_DWG_HELP, MODE_HINT, MODE_HINT_MOUSE, MODE_NAME, SHORTCUTS, WEB_URL,
} from '../i18n/vi';
import { Sketch, type SketchData } from '../sketch/model';
import { CMDS, DrawTool, SketchView, niceNum, type Clip, type Cmd } from '../sketch/tool';
import { plotPdf, type PlotOptions } from '../export/pdf';
import { DimStylePanel, PLOT_DEFAULT, PlotPanel, PropsPanel, STD_COLORS, type PlotState } from './PropsPanel';
import { blankDxf, extractSketch, writeDxf } from '../sketch/dxf';
import { DrawBar, NewLayerForm } from './DrawBar';
import { CadBottom, CadTop, askTextHeight, type CadActions } from './CadShell';
import {
  IconAngle, IconArea, IconCamera, IconCheck, IconClose, IconCopy, IconCursor, IconDist, IconDownload, IconFile, IconFit,
  IconHelp, IconHome, IconInfo, IconKeyboard, IconLayers, IconList, IconMagnet, IconMinus, IconMonitor, IconMore,
  IconOpen, IconPath, IconPhone, IconPin, IconPlus, IconRadius, IconRuler, IconSearch, IconSend, IconSettings,
  IconSpark, IconTrash, IconUndo, IconNew, IconPen,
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
  /** Nền tối: đen tuyệt đối thay cho xám đậm. */
  black: boolean;
  /** Cỡ con trỏ chữ thập (% màn hình, 100 = hết màn hình). */
  cursorSize: number;
  /** Cỡ ô vuông chọn (px). */
  pickbox: number;
  /** Máy tính: kéo chuột trái = quét khung chọn; false = kéo để di chuyển bản vẽ. */
  dragSelect: boolean;
  ortho: boolean;
  polar: boolean;
  polarStep: number;
  /** Object snap tracking (F11). */
  otrack: boolean;
  /** Lưới (F7), bắt vào lưới (F9), bước lưới (0 = tự động). */
  grid: boolean;
  gridSnap: boolean;
  gridStep: number;
  /** Dynamic input (F12): hiện chữ đang gõ cạnh con trỏ. */
  dyn: boolean;
  /** Chuột phải mở menu (false = chuột phải là Enter). */
  rightMenu: boolean;
  /** Lệnh tắt riêng, mỗi dòng "tắt=lệnh". */
  aliases: string;
}

/** Đọc bảng lệnh tắt riêng: mỗi dòng "CC=COPY" (chấp nhận cả kiểu acad.pgp "CC, *COPY"). */
export function parseAliases(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of (text || '').split(/\n/)) {
    const m = line.replace(/;.*$/, '').match(/^\s*([^\s=,]+)\s*[=,]\s*\*?\s*(\S+)\s*$/);
    if (m) out[m[1].toLowerCase()] = m[2].toLowerCase();
  }
  return out;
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
  black: false,
  cursorSize: 5,
  pickbox: 5,
  dragSelect: true,
  ortho: false,
  polar: true,
  polarStep: 90,
  otrack: true,
  grid: false,
  gridSnap: false,
  gridStep: 0,
  dyn: true,
  rightMenu: false,
  aliases: '',
};

type Panel = 'layers' | 'search' | 'settings' | 'about' | 'results' | 'more' | 'install' | 'shortcuts' | 'export' | 'newlayer'
  | 'props' | 'dimstyle' | 'plot' | 'qselect' | null;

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
  const sketchRef = useRef<Sketch | null>(null);
  const drawRef = useRef<DrawTool | null>(null);
  /** Đang nạp nét vẽ từ bộ nhớ (không lưu lại). */
  const sketchLoading = useRef(false);
  const sketchTimer = useRef(0);
  const [drawMode, setDrawMode] = useState(false);
  const [cmdText, setCmdText] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [tabs, setTabs] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    const dt = drawRef.current;
    if (dt && dt.typed !== cmdText) { dt.typed = cmdText; viewerRef.current?.requestRender(); }
  }, [cmdText]);
  /** Nội dung điền sẵn mà lệnh vừa yêu cầu (sửa chữ, ARRAY…) – để không bị xoá sau khi gửi lệnh. */
  const askSeed = useRef<string | null>(null);
  /** Bảng thuộc tính (máy tính: bảng nổi bên phải). */
  const [propsOpen, setPropsOpen] = useState(false);
  const [plot, setPlot] = useState<PlotState>(() => {
    try { const q = JSON.parse(localStorage.getItem('picad.pens') || 'null'); if (q && Array.isArray(q.pens) && q.pens.length === 8) return { ...PLOT_DEFAULT, usePens: !!q.usePens, pens: q.pens.map(Number) }; } catch { /* bỏ qua */ }
    return PLOT_DEFAULT;
  });
  useEffect(() => { try { localStorage.setItem('picad.pens', JSON.stringify({ usePens: !!plot.usePens, pens: plot.pens ?? null })); } catch { /* bỏ qua */ } }, [plot.usePens, plot.pens]);
  const [plotBusy, setPlotBusy] = useState(false);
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
  const [guide, setGuide] = useState<boolean | 'draw'>(false);
  const [dragOver, setDragOver] = useState(false);
  const [fine, setFine] = useState(FINE_POINTER);
  const toastTimer = useRef(0);
  const settingsLoaded = useRef(false);

  const showToast = (s: string, ms = 3500) => {
    if (cadRef.current) {
      // giao diện máy tính: mọi thông báo đi vào cửa sổ dòng lệnh như AutoCAD, không bật hộp nổi che bản vẽ
      const L = logRef.current;
      if (L[L.length - 1] !== s) log(s);
      bump(0);
      return;
    }
    setToast(s);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), ms);
  };

  const units = useMemo(() => new Units(settings, drawing?.insunits ?? 0), [settings, drawing]);

  /* Giao diện máy tính kiểu CAD (ribbon + dòng lệnh): chuột + cửa sổ đủ rộng. */
  const [wide, setWide] = useState(window.innerWidth >= 1000 && window.innerHeight >= 520);
  useEffect(() => {
    const f = () => setWide(window.innerWidth >= 1000 && window.innerHeight >= 520);
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);
  const cad = fine && wide && !!drawing;
  const cadRef = useRef(false);
  cadRef.current = cad;
  /** Ở giao diện CAD: tự vào chế độ lệnh vẽ (false = đang xem thông tin đối tượng gốc). */
  const [autoDraw, setAutoDraw] = useState(true);
  /** Lịch sử dòng lệnh. */
  const logRef = useRef<string[]>([]);
  const log = (line: string) => {
    const L = logRef.current;
    L.push(line);
    if (L.length > 200) L.splice(0, L.length - 200);
  };
  useEffect(() => {
    const dt = drawRef.current, vv = viewerRef.current;
    if (dt && dt.cad !== cad) { dt.cad = cad; vv?.requestRender(); }
    if (cad && autoDraw && !drawMode && !loading && vv && vv.drawing && vv.spaceIdx === 0 && toolRef.current?.mode === 'inspect') enterDraw(true);
  });

  /** Nút Back của Android / phím Esc: đóng bảng → bỏ chọn → về trang đầu. */
  const backRef = useRef<() => boolean>(() => false);
  backRef.current = () => {
    if (guide) { finishGuide(); return true; }
    if (panel) { setPanel(null); return true; }
    if (pick >= 0) { setPick(-1); viewerRef.current?.setHighlight(-1); return true; }
    if (drawMode) {
      if (cmdText) setCmdText('');
      else if (!drawRef.current?.cancel() && !cad) exitDraw();
      return true;
    }
    const t = toolRef.current;
    if (t && t.mode !== 'inspect') { if (!t.cancel()) setMode('inspect'); return true; }
    if (cad) { if (!autoDraw) setAutoDraw(true); return true; }
    if (drawing) { closeDrawing(); return true; }
    return false;
  };

  const panelShift = useRef<{ dx: number; dy: number } | null>(null);
  // vùng bản vẽ không bị thanh trên / thanh đo / thanh công cụ che → "Toàn bộ" căn giữa vùng này
  useLayoutEffect(() => {
    const upd = () => {
      const v = viewerRef.current;
      if (!v) return;
      const tb = document.querySelector('.topbar');
      const isCad = !!document.querySelector('.cad-top');
      // chưa có bản vẽ (trang đầu): giữ giá trị mặc định để lần "Toàn bộ" đầu tiên không bị che
      if (!tb && !isCad) { v.insets = { top: 68, bottom: 96 }; return; }
      // giao diện CAD: khung vẽ nằm giữa ribbon và dòng lệnh → toạ độ tính theo khung vẽ
      const host = isCad ? hostRef.current?.getBoundingClientRect() : null;
      const oy = host?.top ?? 0;
      const H = host?.height ?? window.innerHeight;
      const top = tb ? tb.getBoundingClientRect().bottom : 0;
      let bottom = H;
      for (const sel of ['.toolbar', '.measure', '.info-card']) {
        const r = document.querySelector(sel)?.getBoundingClientRect();
        // chỉ tính phần tử nằm ở nửa dưới màn hình (trên máy tính thanh đo nằm góc trên trái)
        if (r && r.height && r.top - oy > H * 0.45) bottom = Math.min(bottom, r.top - oy);
      }
      // máy tính: bảng đo / bảng vẽ nổi ở góc trên trái
      let left = 0;
      const pr = (document.querySelector('.measure') ?? document.querySelector('.info-card'))?.getBoundingClientRect();
      if (pr && pr.height && pr.top - oy < H * 0.45 && pr.width < window.innerWidth * 0.5) left = pr.right + 8;
      const next = { top: Math.round(top + 8), bottom: Math.round(H - bottom + 8), left: Math.round(left) };
      // bảng đo / bảng vẽ vừa hiện ra hoặc vừa đóng: dời bản vẽ để phần đang xem không bị che
      const has = !!pr && pr.height > 0;
      const sh = panelShift.current;
      if (has && !sh) {
        const tr = document.querySelector('.toolbar')?.getBoundingClientRect();
        const base = tr && tr.top - oy > H * 0.45 ? H - (tr.top - oy) + 8 : 8;
        const dx = left / 2, dy = Math.max(0, next.bottom - base) / 2;
        panelShift.current = { dx, dy };
        if (dx || dy) v.panBy(dx, -dy);
      } else if (!has && sh) {
        panelShift.current = null;
        if (sh.dx || sh.dy) v.panBy(-sh.dx, sh.dy);
      }
      v.insets = next;
    };
    upd();
    window.addEventListener('resize', upd);
    return () => window.removeEventListener('resize', upd);
  });

  // bàn phím ảo (điện thoại): báo cho CSS biết chiều cao để đưa ô nhập lệnh lên trên bàn phím
  useEffect(() => {
    const vp = window.visualViewport;
    if (!vp) return;
    const upd = () => {
      const kb = Math.max(0, window.innerHeight - vp.height - vp.offsetTop);
      const open = kb > 120;
      document.documentElement.style.setProperty('--kb', open ? `${Math.round(kb)}px` : '0px');
      document.documentElement.classList.toggle('kb-open', open);
    };
    vp.addEventListener('resize', upd);
    vp.addEventListener('scroll', upd);
    return () => { vp.removeEventListener('resize', upd); vp.removeEventListener('scroll', upd); };
  }, []);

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
    v.fine = FINE_POINTER;
    v.insets = { top: 64, bottom: 90 };
    const t = new MeasureTool(v, {
      onChange: () => bump(0),
      onPick: (e) => setPick(e),
      onMessage: (m) => showToast(m),
    });
    t.fine = FINE_POINTER;
    toolRef.current = t;
    v.tool = t;
    // PiCAD Pro: lớp nét vẽ thêm + công cụ lệnh
    const sk = new Sketch();
    const view = new SketchView(sk, v);
    const dt = new DrawTool(v, sk, view, {
      onChange: () => bump(0),
      onMessage: (m) => { if (!cadRef.current) log(m); showToast(m); },
      onAskText: (init) => { askSeed.current = init; setCmdText(init); },
      onClip: (c) => { putKV('clip', c); },
      onLayers: () => { saveViewState(); bump(0); },
      onMenu: (x, y) => { const r = v.glCanvas.getBoundingClientRect(); setMenu({ x: x + r.left, y: y + r.top }); },
    });
    getKV<Clip | null>('clip', null).then((c) => { if (c && Array.isArray(c.ents)) dt.clip = c; });
    dt.fine = FINE_POINTER;
    sketchRef.current = sk;
    drawRef.current = dt;
    v.layer = view;
    sk.onChange = () => {
      v.requestRender();
      bump(0);
      if (sketchLoading.current) return;
      v.setHidden(sk.hidden);
      clearTimeout(sketchTimer.current);
      sketchTimer.current = window.setTimeout(saveSketch, 500);
    };
    // để kiểm thử tự động
    (window as unknown as { __picad: unknown }).__picad = { viewer: v, tool: t, draw: dt, sketch: sk };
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
      settingsLoaded.current = true;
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
    v.black = settings.black;
    v.boldLines = settings.boldLines;
    v.showText = settings.showText;
    t.dark = settings.dark;
    t.snaps = settings.snaps;
    t.snapOn = settings.snapOn;
    t.quickPlace = settings.quickPlace;
    t.fmt = (m) => labelOf(m, units);
    const dt = drawRef.current;
    if (dt) {
      dt.dark = settings.dark;
      dt.view.dark = settings.dark;
      dt.snaps = settings.snaps;
      dt.snapOn = settings.snapOn;
      dt.quickPlace = settings.quickPlace;
      dt.cursorSize = settings.cursorSize;
      dt.pickbox = settings.pickbox;
      dt.dragSelect = settings.dragSelect;
      dt.ortho = settings.ortho;
      dt.polar = settings.polar;
      dt.polarStep = settings.polarStep;
      dt.otrack = settings.otrack;
      dt.grid = settings.grid;
      dt.gridSnap = settings.gridSnap;
      dt.gridStep = settings.gridStep;
      dt.dyn = settings.dyn;
      dt.menuOnRight = settings.rightMenu;
    }
    document.documentElement.dataset.theme = settings.dark ? 'dark' : 'light';
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', settings.dark ? '#0f1217' : '#ffffff');
    v.requestRender();
  }, [settings, units]);

  // Ortho / Polar đổi bằng F8, F10 hay thanh trạng thái → ghi nhớ cho lần mở sau (phải đứng sau hiệu ứng áp cài đặt ở trên)
  useEffect(() => {
    const dt = drawRef.current;
    if (!dt || !settingsLoaded.current) return;
    if (dt.ortho !== settings.ortho || dt.polar !== settings.polar || dt.polarStep !== settings.polarStep || dt.otrack !== settings.otrack
      || dt.grid !== settings.grid || dt.gridSnap !== settings.gridSnap || dt.dyn !== settings.dyn) {
      updateSettings({ ortho: dt.ortho, polar: dt.polar, polarStep: dt.polarStep, otrack: dt.otrack, grid: dt.grid, gridSnap: dt.gridSnap, dyn: dt.dyn });
    }
  });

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
      // file DXF do PiCAD Pro xuất: tách phần nét vẽ thêm ra để sửa tiếp
      let embedded: SketchData | null = null;
      if (/\.dxf$/i.test(name)) {
        const ex = extractSketch(data);
        if (ex) { data = ex.data; embedded = ex.sketch; }
      }
      const d = await loadDrawing(name, data, { vnEnc: s.vnEnc }, (st) => setLoading({ name, stage: st }));
      flushSketch();
      fileRef.current = { id, name, data };
      setTabs((t) => (t.some((q) => q.id === id) ? t.map((q) => (q.id === id ? { id, name } : q)) : [...t, { id, name }].slice(-12)));
      const v = viewerRef.current!;
      toolRef.current!.clear();
      toolRef.current!.setMode('inspect');
      leaveDraw();
      const sk = sketchRef.current!;
      const saved = (save ? embedded : null) ?? (await getKV<SketchData | null>('sketch:' + id, null)) ?? embedded;
      // layer do người dùng tạo phải có trong bản vẽ trước khi dựng khung nhìn
      for (const l of saved?.layers ?? []) {
        if (!d.layers.some((x) => x.name === l.name)) d.layers.push({ name: l.name, color: l.color, off: false, frozen: false });
      }
      for (const e of saved?.ents ?? []) {
        if (!d.layers.some((x) => x.name === e.layer)) d.layers.push({ name: e.layer, color: FG_COLOR, off: false, frozen: false });
      }
      if (!d.layers.length) d.layers.push({ name: '0', color: FG_COLOR, off: false, frozen: false });
      sketchLoading.current = true;
      const kept = sk.load(saved, d.spaces[0]?.ents.length ?? 0);
      sketchLoading.current = false;
      if (!d.layers.some((x) => x.name === sk.curLayer)) sk.curLayer = d.layers.some((x) => x.name === '0') ? '0' : d.layers[0].name;
      v.setDrawing(d);
      v.setHidden(sk.hidden);
      if (!kept) showToast('File gốc đã khác lần trước nên các chỗ bạn xoá / sửa trên bản vẽ gốc không khôi phục được. Hãy kiểm tra lại bản vẽ.', 8000);
      setPlot((p) => ({ ...PLOT_DEFAULT, usePens: p.usePens, pens: p.pens, unitMm: UNIT_MM[new Units(s, d.insunits ?? 0).drawUnit] ?? 1 }));
      if (embedded && save) putKV('sketch:' + id, sk.toJSON());
      const st = await getState(id);
      if (st) {
        const hidden = new Set(st.hidden);
        const locked = new Set(st.locked ?? []);
        d.layers.forEach((l, i) => {
          if (hidden.has(l.name)) v.layerVisible[i] = false;
          if (locked.has(l.name)) v.layerLocked[i] = true;
          const c = st.colors?.[l.name];
          if (typeof c === 'number') v.setLayerColor(i, c);
        });
        if (st.space > 0 && st.space < d.spaces.length) v.setSpace(st.space);
        const view = st.views?.[v.spaceIdx];
        if (view) v.setView(view);
      }
      setDrawing(d);
      if (save) await saveFile(id, name, data);
      else await touchFile(id);
      setRecent(await listRecent());
      const total = d.spaces.reduce((n, sp) => n + sp.batches.length + sp.texts.length, 0);
      if (!total && !sk.ents.length) { if (!embedded) showToast('Bản vẽ không có đối tượng nào hiển thị được.'); }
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
    const locked = v.drawing.layers.filter((_, i) => v.layerLocked[i] === true).map((l) => l.name);
    const colors: Record<string, number> = {};
    for (const l of v.drawing.layers) if (l.color0 !== undefined && l.color0 !== l.color) colors[l.name] = l.color;
    getState(f.id).then((old) => {
      putState(f.id, { space, views: { ...(old?.views ?? {}), [space]: view }, hidden, locked, colors });
    });
  }

  /** Lưu nét vẽ thêm của bản vẽ đang mở (tự động, ngay trên máy). */
  function saveSketch() {
    const f = fileRef.current, sk = sketchRef.current;
    if (f && sk) putKV('sketch:' + f.id, sk.toJSON());
  }

  /** Lưu ngay nếu còn thay đổi đang chờ. */
  function flushSketch() {
    if (!sketchTimer.current) return;
    clearTimeout(sketchTimer.current);
    sketchTimer.current = 0;
    saveSketch();
  }

  /** Bản vẽ trống để vẽ từ đầu. */
  async function newDrawing() {
    const n = (await getKV<number>('new-count', 0)) + 1;
    putKV('new-count', n);
    const name = `Ban ve moi ${n}.dxf`;
    const data = new TextEncoder().encode(blankDxf(4)).buffer as ArrayBuffer;
    await openBytes(name, data, fileId(name, data.byteLength, Date.now()), true);
    if (fileRef.current?.name === name) enterDraw();
  }

  function enterDraw(auto = false) {
    const vv = viewerRef.current, dt = drawRef.current, sk = sketchRef.current;
    if (!vv || !dt || !sk || !vv.drawing) return;
    if (vv.spaceIdx !== 0) { showToast('Chỉ vẽ được trong Model. Hãy chọn “Model” ở góc trên rồi bấm Vẽ.', 5000); return; }
    toolRef.current?.setMode('inspect');
    setPick(-1);
    vv.setHighlight(-1);
    if (!(sk.textH > 0)) {
      // cao chữ mặc định: theo chữ của bản vẽ gốc (trung vị), không có thì theo khung nhìn
      const hs = vv.drawing.spaces[0].texts.map((t) => t.h).filter((h) => h > 0).sort((a, b) => a - b);
      sk.textH = hs.length >= 3 ? +hs[hs.length >> 1].toPrecision(3) : niceNum(Math.min(vv.W, vv.H) / vv.s / 40);
    }
    dt.fine = fineRef.current;
    vv.tool = dt;
    setCmdText('');
    if (!auto) setPanel(null);
    setDrawMode(true);
    if (auto || cadRef.current) return;
    getKV<boolean>('guide-draw', false).then((seen) => {
      if (!seen) { putKV('guide-draw', true); setGuide('draw'); }
    });
  }

  /** Thoát chế độ vẽ (giữ nguyên các nét đã vẽ). */
  function leaveDraw() {
    const vv = viewerRef.current, dt = drawRef.current;
    if (dt) { dt.exit(true); dt.boxMode = false; dt.view.hot = -1; }
    if (vv && toolRef.current) vv.tool = toolRef.current;
    setCmdText('');
    setDrawMode(false);
  }
  const exitDraw = leaveDraw;

  function submitCmd() {
    const dt = drawRef.current;
    if (!dt) return;
    const before = dt.ask ? dt.ask.prompt + ':' : dt.cmd ? `${CMDS[dt.cmd].name} ${dt.prompt}:` : 'Command:';
    log(`${before} ${cmdText.trim()}`.trimEnd());
    // lệnh của ứng dụng (zoom, layer, đo, lưu…) – chỉ khi chưa ở trong lệnh vẽ nào
    let text = cmdText;
    if (!dt.cmd && !dt.ask) {
      const al = parseAliases(settings.aliases)[text.trim().toLowerCase()];
      if (al) text = al;
    }
    if (!dt.cmd && !dt.ask && appCommand(text.trim().toLowerCase())) { setCmdText(''); bump(0); return; }
    askSeed.current = null;
    const ok = dt.submit(text);
    // lệnh vừa mở câu hỏi mới có giá trị điền sẵn: giữ giá trị đó trong ô nhập
    if (askSeed.current !== null && dt.ask) setCmdText(askSeed.current);
    else if (ok || !cmdText.trim()) setCmdText('');
  }

  /** Lệnh gõ không thuộc nhóm vẽ/sửa. Trả về true nếu đã xử lý. */
  function appCommand(c: string): boolean {
    const vv = viewerRef.current;
    switch (c) {
      case 'z': case 'ze': case 'zoom': case 'za': vv?.zoomExtents(); return true;
      case 'la': case 'layer': setPanel('layers'); return true;
      case 'qselect': case 'qs': case 'filter': case 'fi': setPanel('qselect'); return true;
      case 'selectsimilar': case 'ss': {
        const dt = drawRef.current;
        if (dt) { const had = dt.selCount; const n = had ? dt.selectSimilar() : 0; showToast(had ? `Đã chọn thêm ${n} đối tượng cùng loại, cùng layer.` : 'Hãy chọn trước một đối tượng mẫu rồi gõ SELECTSIMILAR (SS).'); }
        return true;
      }
      case 'find': case 'search': setPanel('search'); return true;
      case 'grid': { const dt = drawRef.current; if (dt) { dt.grid = !dt.grid; showToast(dt.grid ? `Lưới: bật (bước ${dt.gridUnit()})` : 'Lưới: tắt'); vv?.requestRender(); } return true; }
      case 'snap': case 'sn': { const dt = drawRef.current; if (dt) { dt.gridSnap = !dt.gridSnap; showToast(dt.gridSnap ? `Bắt vào lưới: bật (bước ${dt.gridUnit()})` : 'Bắt vào lưới: tắt'); } return true; }
      case 'close': closeTab(fileRef.current?.id ?? ''); return true;
      case 'di': case 'dist': setMode('dist'); return true;
      case 'aa': case 'area': setMode('area'); return true;
      case 'li': case 'list': setAutoDraw(false); leaveDraw(); return true;
      case 'save': case 'saveas': case 'qsave': case 'dxfout': setPanel('export'); return true;
      case 'new': case 'qnew': newDrawing(); return true;
      case 'open': pickFile(); return true;
      case 're': case 'regen': vv?.requestRender(); return true;
      case 'st': case 'style': { const dt = drawRef.current; if (dt) askTextHeight(dt, setCmdText); return true; }
      case 'pr': case 'props': case 'properties': case 'ch': case 'mo': openProps(); return true;
      case 'plot': case 'print': case 'pdf': setPanel('plot'); return true;
      case 'd': case 'dimstyle': case 'ddim': case 'dst': setPanel('dimstyle'); return true;
      case 'op': case 'options': case 'config': case 'preferences': case 'os': case 'osnap': case 'ds': case 'dsettings': setPanel('settings'); return true;
      default: return false;
    }
  }

  /** Mở bảng thuộc tính: máy tính là bảng nổi bên phải, điện thoại là bảng trượt. */
  function openProps() {
    if (cadRef.current) setPropsOpen((o) => !o);
    else setPanel('props');
  }

  /** Vùng in theo lựa chọn (toạ độ bản vẽ). */
  function plotArea(kind: PlotState['area']): Bounds | null {
    const vv = viewerRef.current;
    if (!vv) return null;
    if (kind === 'window' && plot.window) return plot.window;
    if (kind === 'view') {
      const top = vv.insets.top, bottom = vv.insets.bottom, left = vv.insets.left ?? 0;
      const [x0, y1] = vv.toWorld(left, top), [x1, y0] = vv.toWorld(vv.W, vv.H - bottom);
      return { minX: x0, minY: y0, maxX: x1, maxY: y1 };
    }
    return vv.extents();
  }

  function pickPlotWindow() {
    const vv = viewerRef.current, dt = drawRef.current;
    if (!vv || !dt) return;
    if (vv.spaceIdx !== 0) { showToast('Chọn khung chỉ dùng được trong Model. Ở Layout hãy in “Toàn bộ bản vẽ”.', 5000); return; }
    if (vv.tool !== dt) enterDraw(true);
    if (vv.tool !== dt) return;
    setPanel(null);
    setCmdText('');
    dt.pickWindow((r) => {
      setPlot((p) => ({ ...p, area: 'window', window: r }));
      setPanel('plot');
    });
  }

  async function doPlot(o: PlotOptions) {
    const vv = viewerRef.current;
    if (!vv) return;
    setPlotBusy(true);
    await new Promise((r) => setTimeout(r, 50));
    try {
      const { blob, layout } = await plotPdf(vv, o);
      const n = layout.ratio >= 10 ? Math.round(layout.ratio) : +layout.ratio.toPrecision(3);
      setPanel(null);
      await shareFile(blob, `${baseName()}-${o.paper}-ti-le-1-${n}.pdf`, `Đã lưu file PDF khổ ${o.paper}, tỉ lệ 1:${n} vào thư mục Tải về.`);
    } catch (e) {
      showToast('Không tạo được PDF: ' + (e as Error).message, 6000);
    } finally {
      setPlotBusy(false);
    }
  }

  /** Áp kiểu kích thước hiện tại cho mọi kích thước đã vẽ. */
  function applyDimStyleAll() {
    const sk = sketchRef.current;
    if (!sk) return;
    const st = sk.dim;
    const ids = sk.ents.filter((e) => e.shape.t === 'dim').map((e) => e.id);
    sk.replace(ids, (e) => (e.shape.t === 'dim'
      ? [{ ...e.shape, h: sk.textH, ar: st.ar || undefined, pr: st.pr >= 0 ? st.pr : undefined, lf: st.lf !== 1 ? st.lf : undefined }]
      : null));
    showToast(`Đã áp kiểu cho ${ids.length} kích thước.`);
  }

  /** Nút lệnh trên ribbon. */
  function runCmd(c: Cmd) {
    const vv = viewerRef.current, dt = drawRef.current;
    if (!vv || !dt) return;
    setAutoDraw(true);
    if (vv.tool !== dt) enterDraw(true);
    if (vv.tool !== dt) return;
    setPanel(null);
    setCmdText('');
    log(`Command: ${CMDS[c].name}`);
    if (c === 'erase') dt.eraseSelected();
    else dt.start(c);
  }

  function switchSpace(i: number) {
    const vv = viewerRef.current;
    if (!vv) return;
    if (drawMode) leaveDraw();
    vv.setSpace(i);
    toolRef.current?.clear();
    bump(0);
    saveViewState();
  }

  function exportDxf(withBase: boolean) {
    const sk = sketchRef.current, d = viewerRef.current?.drawing;
    if (!sk || !d) return;
    setPanel(null);
    const vw = viewerRef.current;
    const dxf = writeDxf({
      data: sk.toJSON(), layers: d.layers, insunits: d.insunits, base: withBase ? d.spaces[0] : null,
      off: vw ? d.layers.filter((_, i) => vw.layerVisible[i] === false).map((l) => l.name) : [],
      locked: vw ? d.layers.filter((_, i) => vw.layerLocked[i] === true).map((l) => l.name) : [],
    });
    const hasBase = d.spaces[0].batches.length > 0 || d.spaces[0].texts.length > 0;
    const name = baseName() + (!hasBase ? '' : withBase ? '-picad' : '-net-ve-them') + '.dxf';
    shareFile(new Blob([dxf], { type: 'application/dxf' }), name, 'Đã lưu file DXF vào thư mục Tải về. Mở được bằng AutoCAD và PiCAD.');
  }

  /** Chuyển sang bản vẽ khác đang mở ở tab (bản hiện tại được lưu tự động trước khi chuyển). */
  async function switchTab(id: string) {
    if (fileRef.current?.id === id) return;
    const tb = tabs.find((q) => q.id === id);
    if (!tb) return;
    saveViewState();
    flushSketch();
    setLoading({ name: tb.name, stage: 'Đang mở…' });
    const f = await loadFile(id);
    if (!f) { setLoading(null); setTabs((t) => t.filter((q) => q.id !== id)); showToast('Không tìm thấy file đã lưu của tab này.'); return; }
    openBytes(f.name, f.data, id, false);
  }
  function closeTab(id: string) {
    const rest = tabs.filter((q) => q.id !== id);
    setTabs(rest);
    if (fileRef.current?.id !== id) return;
    if (rest.length) {
      const nx = rest[rest.length - 1];
      saveViewState(); flushSketch();
      loadFile(nx.id).then((f) => { if (f) openBytes(f.name, f.data, nx.id, false); else closeDrawing(); });
    } else closeDrawing();
  }

  function closeDrawing() {
    saveViewState();
    flushSketch();
    leaveDraw();
    sketchLoading.current = true;
    sketchRef.current?.load(null);
    sketchLoading.current = false;
    viewerRef.current?.setDrawing(null);
    toolRef.current?.clear();
    fileRef.current = null;
    setDrawing(null);
    setPanel(null);
    setPick(-1);
    listRecent().then(setRecent);
  }

  function finishGuide() {
    if (guide !== 'draw') putKV('guide-1.2', true);
    setGuide(false);
  }

  /* ----------------------------- thao tác ----------------------------- */

  const v = viewerRef.current;
  const tool = toolRef.current;
  const mode: Mode = tool?.mode ?? 'inspect';

  function setMode(m: Mode) {
    if (drawMode) leaveDraw();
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
    const inCmd = !!tgt?.classList?.contains('cmd-input');
    if (tgt && /^(INPUT|SELECT|TEXTAREA)$/.test(tgt.tagName) && !inCmd) {
      if (e.key === 'Escape') tgt.blur();
      return;
    }
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (ctrl && k === 'o') { e.preventDefault(); pickFile(); return; }
    const dt = drawRef.current;
    if (drawMode && dt && drawing && !guide && (!panel || inCmd)) {
      // chế độ vẽ: phím chữ/số đi vào dòng lệnh như AutoCAD
      if (e.key === 'Escape') { e.preventDefault(); backRef.current(); return; }
      if (e.key === 'F8') { e.preventDefault(); dt.ortho = !dt.ortho; if (dt.ortho) dt.polar = false; showToast(dt.ortho ? 'Ortho: bật' : 'Ortho: tắt', 1200); bump(0); return; }
      if (e.key === 'F7') { e.preventDefault(); dt.grid = !dt.grid; showToast(dt.grid ? `Lưới: bật (bước ${dt.gridUnit()})` : 'Lưới: tắt', 1200); viewerRef.current?.requestRender(); bump(0); return; }
      if (e.key === 'F9') { e.preventDefault(); dt.gridSnap = !dt.gridSnap; showToast(dt.gridSnap ? `Bắt vào lưới: bật (bước ${dt.gridUnit()})` : 'Bắt vào lưới: tắt', 1200); bump(0); return; }
      if (e.key === 'F12') { e.preventDefault(); dt.dyn = !dt.dyn; showToast(dt.dyn ? 'Dynamic input: bật' : 'Dynamic input: tắt', 1200); bump(0); return; }
      if (e.key === 'F11') { e.preventDefault(); dt.otrack = !dt.otrack; showToast(dt.otrack ? 'Object Snap Tracking: bật' : 'Object Snap Tracking: tắt', 1200); bump(0); return; }
      if (e.key === 'F10') { e.preventDefault(); dt.polar = !dt.polar; if (dt.polar) dt.ortho = false; showToast(dt.polar ? `Polar tracking: bật (${dt.polarStep}°)` : 'Polar tracking: tắt', 1200); bump(0); return; }
      if (ctrl && k === 'c' && !cmdText) { e.preventDefault(); dt.copyClip(); return; }
      if (ctrl && k === 'x' && !cmdText) { e.preventDefault(); dt.copyClip(true); return; }
      if (ctrl && k === 'v' && !cmdText) { e.preventDefault(); log('Command: PASTECLIP'); dt.start('paste'); return; }
      if (ctrl && k === '1') { e.preventDefault(); openProps(); return; }
      if (ctrl && k === 'p') { e.preventDefault(); setPanel('plot'); return; }
      if (e.key === 'F3') {
        e.preventDefault();
        updateSettings({ snapOn: !settings.snapOn });
        showToast(settings.snapOn ? 'Đã tắt bắt điểm' : 'Đã bật bắt điểm', 1200);
        return;
      }
      if (ctrl && k === 'z' && !cmdText) { e.preventDefault(); if (e.shiftKey) dt.redo(); else dt.undo(); return; }
      if (ctrl && k === 'y') { e.preventDefault(); dt.redo(); return; }
      if (ctrl && k === 'a' && !cmdText) { e.preventDefault(); dt.option('ALL'); return; }
      if (ctrl || e.altKey) return;
      if (e.key === 'Enter' || (e.key === ' ' && !dt.freeText && !dt.ask)) { e.preventDefault(); submitCmd(); return; }
      if (e.key === 'Delete' && !cmdText) { e.preventDefault(); dt.eraseSelected(); return; }
      if (!inCmd && e.key.length === 1) {
        // đưa con trỏ vào dòng lệnh, ký tự vừa gõ sẽ vào đó
        (document.querySelector('.cmd-input') as HTMLInputElement | null)?.focus();
      }
      return;
    }
    if (inCmd) return;
    if (e.key === 'Escape') { backRef.current(); return; }
    // đang mở một bảng (Options, layer, in PDF…): phím tắt không tác động xuống bản vẽ
    if (panel) return;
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
  const draw = drawRef.current;
  const sketch = sketchRef.current;

  const cadActions: CadActions = {
    run: runCmd,
    measure: (m) => setMode(m),
    inspect: () => { setAutoDraw(false); leaveDraw(); toolRef.current?.setMode('inspect'); setPanel(null); },
    newDrawing,
    open: pickFile,
    save: () => setPanel('export'),
    close: closeDrawing,
    undo: () => (drawMode ? draw?.undo() : tool?.undo()),
    redo: () => draw?.redo(),
    zoom: zoomBy,
    zoomExtents: () => viewerRef.current?.zoomExtents(),
    panel: (p) => togglePanel(p),
    guide: () => { setPanel(null); setGuide(true); },
    capture: shareImage,
    // xoay vòng: xám đậm → đen → trắng
    theme: () => updateSettings(!settings.dark ? { dark: true, black: false } : settings.black ? { dark: false } : { black: true }),
    textHeight: () => { if (draw) { if (viewerRef.current?.tool !== draw) enterDraw(true); askTextHeight(draw, setCmdText); } },
    setLayer: (name) => {
      if (!sketch || !draw) return;
      sketch.curLayer = name;
      if (draw.selCount) draw.applyProps({ layer: name });
      else sketch.touch();
      bump(0);
    },
    props: openProps,
    text: (s) => {
      const dt = drawRef.current;
      if (!dt) return;
      if (dt.cmd) dt.cancel();
      log(`Command: ${s.toUpperCase()}`);
      if (appCommand(s)) { bump(0); return; }
      if (viewerRef.current?.tool !== dt) enterDraw(true);
      dt.submit(s);
      bump(0);
    },
    copy: (cut) => draw?.copyClip(!!cut),
  };

  return (
    <div class={'app' + (fine ? ' fine' : ' touch') + (drawing ? ' has-drawing' : '') + (cad ? ' cad' : '')}>
      <div class={'viewer' + (mode !== 'inspect' || (drawMode && draw?.stage === 'pt') ? ' measuring' : '')} ref={hostRef} />

      {!drawing && (
        <Home
          recent={recent} fine={fine}
          onOpen={pickFile}
          onSample={openSample}
          onNew={newDrawing}
          onRecent={openRecent}
          onDelete={async (r) => { await deleteFile(r.id); putKV('sketch:' + r.id, null); setRecent(await listRecent()); }}
          onAbout={() => setPanel('about')}
          onInstall={() => setPanel('install')}
          onShareApp={shareApp}
        />
      )}

      {drawing && v && (
        <>
          {cad && draw && (
            <CadTop tool={draw} drawing={drawing} mode={mode} drawMode={drawMode} dark={settings.dark}
              results={tool?.results.length ?? 0} propsOpen={propsOpen} a={cadActions} />
          )}
          {cad && draw && drawMode && propsOpen && (
            <aside class="cad-props">
              <div class="cp-head"><b>Properties</b><button class="icon-btn small" onClick={() => setPropsOpen(false)} aria-label="Đóng" title="Đóng (Ctrl+1)"><IconClose /></button></div>
              <PropsPanel tool={draw} drawing={drawing} dark={settings.dark} onNewLayer={() => setPanel('newlayer')} onChange={() => { v.requestRender(); bump(0); }} />
            </aside>
          )}
          {cad && draw && (
            <CadBottomLive tool={draw} viewer={v} drawing={drawing} drawMode={drawMode} mode={mode} snapOn={settings.snapOn}
              unitLabel={UNIT_LABEL[units.drawUnit]} text={cmdText} setText={setCmdText} onSubmit={submitCmd} log={logRef.current}
              onSpace={switchSpace}
              onSnap={() => updateSettings({ snapOn: !settings.snapOn })}
              onOrtho={() => { draw.ortho = !draw.ortho; if (draw.ortho) draw.polar = false; bump(0); }}
              onPolar={() => { draw.polar = !draw.polar || draw.ortho; if (draw.polar) draw.ortho = false; bump(0); }}
              onChange={() => { v.requestRender(); bump(0); }} />
          )}

          {!cad && <header class="topbar">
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
                onChange={(e) => switchSpace(+(e.target as HTMLSelectElement).value)}>
                {drawing.spaces.map((s, i) => <option value={i}>{s.paper ? s.name : 'Model'}</option>)}
              </select>
            )}
            <button class="icon-btn" onClick={() => setPanel('search')} aria-label="Tìm chữ" title="Tìm chữ (Ctrl+F)"><IconSearch /></button>
            <button class="icon-btn" onClick={shareImage} aria-label="Chụp ảnh" title="Chụp ảnh màn hình"><IconCamera /></button>
          </header>}

          {!cad && drawMode && draw && (
            <DrawBar
              tool={draw} drawing={drawing} fine={fine} snapOn={settings.snapOn}
              text={cmdText} setText={setCmdText} onSubmit={submitCmd}
              onSnap={() => updateSettings({ snapOn: !settings.snapOn })}
              onExit={exitDraw} onExport={() => setPanel('export')} onNewLayer={() => setPanel('newlayer')}
              onChange={() => { v.requestRender(); bump(0); }}
              onProps={() => setPanel('props')} onPlot={() => setPanel('plot')} onDimStyle={() => setPanel('dimstyle')}
            />
          )}

          {!drawMode && mode !== 'inspect' && tool && (
            <MeasureBar
              tool={tool} live={live} units={units} fine={fine} settings={settings}
              onMode={setMode} onSettings={updateSettings}
              onResults={() => setPanel('results')}
            />
          )}

          {!drawMode && mode === 'inspect' && pick >= 0 && sp?.ents[pick] && (
            <InfoCard ent={sp.ents[pick]} layerName={drawing.layers[sp.ents[pick].layer]?.name ?? ''}
              units={units} onClose={() => { setPick(-1); v.setHighlight(-1); }} />
          )}

          <StatusBar viewer={v} units={units} />

          {!cad && <div class="zoom-ctl">
            <button class="icon-btn" onClick={() => zoomBy(1.4)} aria-label="Phóng to" title="Phóng to (+)"><IconPlus /></button>
            <button class="icon-btn" onClick={() => zoomBy(1 / 1.4)} aria-label="Thu nhỏ" title="Thu nhỏ (−)"><IconMinus /></button>
            <button class="icon-btn" onClick={() => v.zoomExtents()} aria-label="Toàn bộ" title="Xem toàn bộ (F)"><IconFit /></button>
          </div>}

          {!cad && <nav class="toolbar">
            <ToolBtn icon={<IconOpen />} label="Mở file" title="Mở file (Ctrl+O)" onClick={pickFile} />
            <ToolBtn icon={<IconRuler />} label="Đo" title="Đo (D)" active={!drawMode && mode !== 'inspect'}
              onClick={() => setMode(mode === 'inspect' || drawMode ? 'dist' : 'inspect')} />
            <ToolBtn icon={<IconPen />} label="Vẽ" title="Vẽ và sửa bằng lệnh như AutoCAD" active={drawMode}
              onClick={() => (drawMode ? exitDraw() : enterDraw())} />
            <ToolBtn icon={<IconLayers />} label="Layer" title="Layer (L)" active={panel === 'layers'}
              onClick={() => togglePanel('layers')} />
            <ToolBtn icon={<IconList />} label={`Kết quả${tool?.results.length ? ` (${tool.results.length})` : ''}`}
              cls="desk-only" active={panel === 'results'} onClick={() => togglePanel('results')} />
            <ToolBtn icon={<IconSettings />} label="Cài đặt" cls="desk-only" active={panel === 'settings'}
              onClick={() => togglePanel('settings')} />
            <ToolBtn icon={<IconMore />} label="Thêm" active={panel === 'more'} onClick={() => togglePanel('more')} />
          </nav>}
        </>
      )}

      {panel === 'more' && (
        <Sheet title="Chức năng" onClose={() => setPanel(null)}>
          <div class="menu">
            {drawing && !fine && <MenuItem icon={<IconFit />} label="Xem toàn bộ bản vẽ" onClick={() => { setPanel(null); viewerRef.current?.zoomExtents(); }} />}
            {drawing && <MenuItem icon={<IconSearch />} label="Tìm chữ trong bản vẽ" onClick={() => setPanel('search')} />}
            {drawing && <MenuItem icon={<IconDownload />} label={`Xuất file DXF${sketch?.ents.length ? ` (${sketch.ents.length} nét vẽ thêm)` : ''}`} onClick={() => setPanel('export')} />}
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
        <LayersPanel drawing={drawing} viewer={v} dark={settings.dark} sketch={sketch ?? null}
          onNew={sketch ? () => setPanel('newlayer') : undefined} onMessage={(m) => showToast(m)}
          extra={new Set([...(sketch?.ents.map((e) => e.layer) ?? []), ...(sketch?.layers.map((l) => l.name) ?? []), sketch?.curLayer ?? '0'])}
          onChange={() => { v.requestRender(); bump(0); saveViewState(); }}
          onClose={() => setPanel(null)} />
      )}

      {panel === 'search' && drawing && v && (
        <SearchPanel viewer={v} onClose={() => setPanel(null)} draw={draw} onMessage={showToast}
          onGo={(ent) => { tool?.setMode('inspect'); setPick(ent); if (!fine) setPanel(null); }} />
      )}

      {panel === 'qselect' && drawing && draw && (
        <QSelectPanel tool={draw} drawing={drawing} onClose={() => setPanel(null)}
          onDone={(n) => { showToast(`Đã chọn ${n} đối tượng.`); if (!drawMode) enterDraw(); v?.requestRender(); bump(0); if (!fine) setPanel(null); }} />
      )}
      {menu && draw && (
        <CtxMenu x={menu.x} y={menu.y} tool={draw} onClose={() => setMenu(null)} act={(k) => {
          setMenu(null);
          if (k === 'enter') draw.enter();
          else if (k === 'esc') backRef.current();
          else if (k === 'undo') draw.undo();
          else if (k === 'redo') draw.redo();
          else if (k === 'copy') draw.copyClip();
          else if (k === 'cut') draw.copyClip(true);
          else if (k === 'paste') draw.start('paste');
          else if (k === 'erase') draw.eraseSelected();
          else if (k === 'similar') appCommand('selectsimilar');
          else if (k === 'qselect') setPanel('qselect');
          else if (k === 'props') openProps();
          else if (k === 'zoom') v?.zoomExtents();
          else if (k === 'options') setPanel('settings');
          else if (k.startsWith('opt:')) draw.option(k.slice(4));
          else if (k.startsWith('cmd:')) draw.start(k.slice(4) as never);
          bump(0);
        }} />
      )}
      {cad && tabs.length > 0 && (
        <div class="file-tabs">
          {tabs.map((tb) => (
            <span class={'file-tab' + (fileRef.current?.id === tb.id ? ' on' : '')} title={tb.name} onClick={() => switchTab(tb.id)}>
              <span class="ellipsis">{tb.name}</span>
              <button aria-label="Đóng bản vẽ" title="Đóng bản vẽ này" onClick={(e) => { e.stopPropagation(); closeTab(tb.id); }}>×</button>
            </span>
          ))}
          <button class="file-tab add" title="Mở thêm bản vẽ (Ctrl+O)" onClick={pickFile}>+</button>
        </div>
      )}

      {panel === 'results' && tool && (
        <ResultsPanel tool={tool} units={units} onClose={() => setPanel(null)} onShare={shareImage} onCsv={exportCsv}
          onCopied={() => showToast('Đã chép kết quả đo.')} />
      )}

      {panel === 'settings' && (
        <SettingsPanel s={settings} insunits={drawing?.insunits ?? null} units={units} cad={cad}
          onChange={updateSettings} onClose={() => setPanel(null)} />
      )}

      {panel === 'about' && <About onClose={() => setPanel(null)} onShareApp={shareApp} onGuide={() => { setPanel(null); setGuide(true); }} />}
      {panel === 'install' && <InstallGuide onClose={() => setPanel(null)} install={installEvt} onShareApp={shareApp} />}
      {panel === 'shortcuts' && <Shortcuts onClose={() => setPanel(null)} />}

      {panel === 'export' && drawing && sketch && (
        <Sheet title="Xuất bản vẽ" onClose={() => setPanel(null)}>
          <div class="menu">
            {(drawing.spaces[0].batches.length > 0 || drawing.spaces[0].texts.length > 0) ? (
              <>
                <button class="row-btn" onClick={() => exportDxf(false)}>
                  <span class="rb-icon"><IconPen /></span>
                  <span><b>DXF – chỉ phần bạn vẽ / sửa</b><small>{sketch.ents.length} đối tượng bạn đã vẽ thêm hoặc đã sửa. File nhẹ, đúng toạ độ bản vẽ gốc.</small></span>
                </button>
                <button class="row-btn" onClick={() => exportDxf(true)}>
                  <span class="rb-icon"><IconFile /></span>
                  <span><b>DXF – cả bản vẽ (khuyên dùng)</b><small>Bản vẽ gốc sau khi đã xoá / sửa, kèm nét vẽ thêm. Block được phá thành nét rời; đường tròn, cung, chữ, vùng tô vẫn giữ.</small></span>
                </button>
              </>
            ) : (
              <button class="row-btn" onClick={() => exportDxf(false)}>
                <span class="rb-icon"><IconFile /></span>
                <span><b>File DXF</b><small>{sketch.ents.length} đối tượng. Mở được bằng AutoCAD và mọi phần mềm CAD.</small></span>
              </button>
            )}
            <button class="row-btn" onClick={() => setPanel('plot')}>
              <span class="rb-icon"><IconFile /></span>
              <span><b>PDF đúng tỉ lệ</b><small>Chọn khổ giấy A4–A0, vùng in và tỉ lệ 1:N để in.</small></span>
            </button>
            <button class="row-btn" onClick={shareImage}>
              <span class="rb-icon"><IconCamera /></span>
              <span><b>Ảnh PNG</b><small>Chụp khung nhìn hiện tại để gửi qua Zalo.</small></span>
            </button>
          </div>
          <p class="muted small">
            Mọi thay đổi được lưu tự động trên máy này. Mở lại file DXF đã xuất bằng PiCAD vẫn sửa tiếp được.
            Kích thước được xuất thành nét và chữ. PiCAD chưa ghi được file DWG — hãy mở file DXF bằng AutoCAD rồi “Save As” sang DWG nếu cần.
          </p>
        </Sheet>
      )}

      {panel === 'newlayer' && drawing && sketch && draw && (
        <Sheet title="Layer mới" onClose={() => setPanel(null)}>
          <NewLayerForm existing={drawing.layers.map((l) => l.name)} onCreate={(name, color) => {
            const c = color === 0xffffff ? FG_COLOR : color;
            draw.view.ensureLayer(name, c);
            sketch.layers.push({ name, color: c });
            sketch.curLayer = name;
            if (draw.selCount) draw.applyProps({ layer: name });
            else sketch.touch();
            setPanel(null);
          }} />
        </Sheet>
      )}

      {panel === 'props' && drawing && draw && v && (
        <Sheet title="Thuộc tính" onClose={() => setPanel(null)}>
          <PropsPanel tool={draw} drawing={drawing} dark={settings.dark} onNewLayer={() => setPanel('newlayer')} onChange={() => { v.requestRender(); bump(0); }} />
        </Sheet>
      )}

      {panel === 'dimstyle' && drawing && draw && v && (
        <Sheet title="Kiểu kích thước" onClose={() => setPanel(null)}>
          <DimStylePanel tool={draw} onChange={() => { v.requestRender(); bump(0); }} onApplyAll={applyDimStyleAll} />
        </Sheet>
      )}

      {panel === 'plot' && drawing && v && (
        <Sheet title="In ra PDF đúng tỉ lệ" onClose={() => setPanel(null)}>
          <PlotPanel state={plot} set={setPlot} areaOf={plotArea} busy={plotBusy} onPickWindow={pickPlotWindow} onPlot={doPlot} />
        </Sheet>
      )}

      {guide && <Guide fine={fine} draw={guide === 'draw'} onDone={finishGuide} />}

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

/** Dòng lệnh + thanh trạng thái: cập nhật toạ độ theo chuột. */
function CadBottomLive(p: Omit<Parameters<typeof CadBottom>[0], 'hover'>) {
  useBus('view');
  useBus('hover');
  return <CadBottom {...p} hover={p.viewer.hover} />;
}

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
  recent: RecentFile[]; fine: boolean; onOpen: () => void; onSample: () => void; onNew: () => void; onRecent: (r: RecentFile) => void;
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
              <h1>{APP_NAME} <span class="pro">Pro</span> <span class="ver">{APP_VERSION}</span></h1>
              <p>Xem, đo và vẽ bản vẽ DWG/DXF</p>
            </div>
          </div>
          <button class="btn primary big" onClick={p.onOpen}><IconOpen /> Mở bản vẽ</button>
          <p class="muted small center">
            {p.fine ? 'hoặc kéo thả file .dwg / .dxf vào cửa sổ này' : 'Chọn file từ Tệp, Zalo, Google Drive, Email…'}
          </p>
          <div class="row gap two">
            <button class="btn ghost" onClick={p.onNew}><IconNew /> Bản vẽ mới</button>
            <button class="btn ghost" onClick={p.onSample}><IconSpark /> Bản vẽ mẫu</button>
          </div>
          <ul class="features">
            <li><IconFile /> DWG 2000 – 2018, DXF</li>
            <li><IconPen /> Vẽ bằng lệnh như AutoCAD</li>
            <li><IconMagnet /> Tự bắt điểm như CAD</li>
            <li><IconArea /> Khoảng cách, diện tích, góc</li>
            <li><IconCheck /> Chữ TCVN3, VNI, Unicode</li>
            <li><IconPhone /> iPhone, Samsung, máy tính</li>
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

function LayersPanel(p: {
  drawing: Drawing; viewer: Viewer; dark: boolean; sketch: Sketch | null; extra?: Set<string>;
  onChange: () => void; onClose: () => void; onNew?: () => void; onMessage: (m: string) => void;
}) {
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(-1);
  const [name, setName] = useState('');
  const v = p.viewer, sk = p.sketch;
  const used = useMemo(() => {
    const s = new Set<number>();
    for (const sp of p.drawing.spaces) {
      for (const b of sp.batches) s.add(b.layer);
      for (const t of sp.texts) s.add(t.layer);
      for (const e of sp.ents) s.add(e.layer);
    }
    return s;
  }, [p.drawing]);
  const list = p.drawing.layers
    .map((l, i) => ({ l, i }))
    .filter(({ l, i }) => (used.has(i) || p.extra?.has(l.name)) && stripVn(l.name.toLowerCase()).includes(stripVn(q.toLowerCase())))
    .sort((a, b) => a.l.name.localeCompare(b.l.name, 'vi', { numeric: true }));
  const on = list.filter(({ i }) => v.layerVisible[i] !== false).length;
  const setAll = (vis: boolean) => {
    list.forEach(({ i }) => (v.layerVisible[i] = vis));
    p.onChange();
  };
  const rename = (i: number) => {
    const l = p.drawing.layers[i], n = name.trim();
    if (!n || n === l.name) return;
    if (/[<>\/\\":;?*|=,`]/.test(n)) { p.onMessage('Tên layer không được chứa các ký tự < > / \\ " : ; ? * | = , `'); return; }
    if (p.drawing.layers.some((x) => x.name.toLowerCase() === n.toLowerCase())) { p.onMessage(`Đã có layer “${n}”.`); return; }
    const old = l.name;
    l.name = n;
    sk?.renameLayer(old, n);
    p.onChange();
  };
  const remove = (i: number) => {
    const l = p.drawing.layers[i];
    if (used.has(i) || sk?.ents.some((e) => e.layer === l.name)) { p.onMessage('Layer còn đối tượng nên chưa xoá được. Hãy chuyển hoặc xoá các đối tượng trên layer này trước.'); return; }
    if (l.name === '0') { p.onMessage('Không xoá được layer 0.'); return; }
    if (i !== p.drawing.layers.length - 1 && used.size && [...used].some((u) => u > i)) { p.onMessage('Layer này có sẵn trong file gốc nên không xoá được.'); return; }
    p.drawing.layers.splice(i, 1);
    v.layerVisible.splice(i, 1);
    v.layerLocked.splice(i, 1);
    if (sk) {
      if (sk.curLayer === l.name) sk.curLayer = p.drawing.layers.some((x) => x.name === '0') ? '0' : p.drawing.layers[0].name;
      sk.removeLayer(l.name);
    }
    setEdit(-1);
    p.onChange();
  };
  return (
    <Sheet title={`Layer · ${on}/${list.length} đang hiện`} onClose={p.onClose} tall>
      <input class="search" placeholder="Tìm layer…" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      <div class="row gap wrap">
        <button class="btn small" onClick={() => setAll(true)}>Hiện tất cả</button>
        <button class="btn small" onClick={() => setAll(false)}>Ẩn tất cả</button>
        <button class="btn small" onClick={() => { v.layerLocked = v.layerLocked.map(() => false); p.onChange(); }}>Mở khoá tất cả</button>
        {p.onNew && <button class="btn small primary" onClick={p.onNew}>+ Layer mới</button>}
      </div>
      <div class="layer-list">
        {list.map(({ l, i }) => (
          <div class="layer-item">
            <div class={'layer' + (v.layerVisible[i] === false ? ' off' : '')}>
              <label>
                <input type="checkbox" checked={v.layerVisible[i] !== false} title="Hiện / ẩn layer"
                  onChange={(e) => { v.layerVisible[i] = (e.target as HTMLInputElement).checked; p.onChange(); }} />
                <span class="swatch" style={{ background: cssColor(l.color, p.dark) }} />
                <span class="lname">{l.name}{sk && sk.curLayer === l.name ? <em class="lcur"> · hiện hành</em> : null}</span>
              </label>
              <button class={'btn tiny lock' + (v.layerLocked[i] ? ' on' : '')} title={v.layerLocked[i] ? 'Đang khoá – bấm để mở khoá' : 'Khoá layer (vẫn hiện nhưng không chọn, không sửa được)'}
                onClick={() => { v.layerLocked[i] = !v.layerLocked[i]; p.onChange(); }}>{v.layerLocked[i] ? '🔒' : '🔓'}</button>
              <button class="btn tiny" title="Chỉ hiện layer này" onClick={() => {
                v.layerVisible = v.layerVisible.map((_, j) => j === i);
                p.onChange();
              }}>Chỉ hiện</button>
              <button class={'btn tiny' + (edit === i ? ' on' : '')} title="Đổi màu, đổi tên, đặt làm layer hiện hành, xoá"
                onClick={() => { setEdit(edit === i ? -1 : i); setName(l.name); }}>Sửa</button>
            </div>
            {edit === i && (
              <div class="layer-edit">
                <div class="swatches">
                  {STD_COLORS.map(([c, n]) => (
                    <button class={'sw' + (l.color === c ? ' on' : '')} title={n} style={{ background: cssColor(c, p.dark) }}
                      onClick={() => { v.setLayerColor(i, c); sk?.setLayerColor(l.name, c); p.onChange(); }} />
                  ))}
                </div>
                <div class="row gap">
                  <input class="search" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)}
                    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') rename(i); }} />
                  <button class="btn small" onClick={() => rename(i)}>Đổi tên</button>
                </div>
                <div class="row gap wrap">
                  {sk && <button class="btn small" disabled={sk.curLayer === l.name} onClick={() => { sk.curLayer = l.name; sk.touch(); p.onChange(); }}>Đặt làm layer hiện hành</button>}
                  <button class="btn small danger" onClick={() => remove(i)}>Xoá layer</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </Sheet>
  );
}

const QS_KINDS: [string, string][] = [['', 'Mọi loại'], ['line', 'Đường thẳng'], ['pline', 'Polyline'], ['circle', 'Đường tròn'], ['arc', 'Cung tròn'],
  ['text', 'Chữ'], ['dim', 'Kích thước'], ['fill', 'Tô đặc / hatch'], ['group', 'Block / khối']];

function QSelectPanel(p: { tool: DrawTool; drawing: Drawing; onClose: () => void; onDone: (n: number) => void }) {
  const [kind, setKind] = useState('');
  const [layer, setLayer] = useState('');
  const run = (add: boolean) => {
    const n = p.tool.quickSelect({ kind: kind || undefined, layer: layer || undefined }, add);
    p.onDone(add ? p.tool.selCount : n);
  };
  return (
    <Sheet title="Chọn nhanh (QSELECT)" onClose={p.onClose}>
      <label class="field">
        <span>Loại đối tượng</span>
        <select value={kind} onChange={(e) => setKind((e.target as HTMLSelectElement).value)}>
          {QS_KINDS.map(([k, n]) => <option value={k}>{n}</option>)}
        </select>
      </label>
      <label class="field">
        <span>Layer</span>
        <select value={layer} onChange={(e) => setLayer((e.target as HTMLSelectElement).value)}>
          <option value="">Mọi layer</option>
          {p.drawing.layers.map((l) => <option value={l.name}>{l.name}</option>)}
        </select>
      </label>
      <div class="row gap wrap">
        <button class="btn primary" onClick={() => run(false)}>Chọn</button>
        <button class="btn" onClick={() => run(true)}>Thêm vào đang chọn</button>
      </div>
      <p class="muted small">Chỉ chọn đối tượng đang hiện và không bị khoá layer. Sau khi chọn có thể dùng M, CO, E, đổi layer / màu ở bảng Properties… Lệnh <b>SS</b> (SELECTSIMILAR): chọn một đối tượng mẫu rồi gõ SS để chọn mọi đối tượng cùng loại, cùng layer.</p>
    </Sheet>
  );
}

function CtxMenu(p: { x: number; y: number; tool: DrawTool; onClose: () => void; act: (k: string) => void }) {
  const t = p.tool;
  const items: ([string, string] | null)[] = [];
  if (t.cmd) {
    items.push(['enter', 'Enter'], ['esc', 'Huỷ lệnh (Esc)']);
    const opts = t.stage !== 'sel' ? t.options : [];
    if (opts.length) items.push(null);
    for (const o of opts.slice(0, 8)) items.push(['opt:' + o.key, `${o.label} (${o.key})`]);
  } else {
    if (t.lastCmd) items.push(['cmd:' + t.lastCmd, `Lặp lại ${CMDS[t.lastCmd]?.name ?? ''}`]);
    if (t.selCount) items.push(['erase', 'Xoá (Delete)'], ['cmd:move', 'Di chuyển (M)'], ['cmd:copy', 'Sao chép (CO)'], ['cmd:rotate', 'Xoay (RO)'], null,
      ['copy', 'Chép (Ctrl+C)'], ['cut', 'Cắt (Ctrl+X)']);
    items.push(['paste', 'Dán (Ctrl+V)'], null);
    if (t.selCount) items.push(['similar', 'Chọn tương tự (SS)']);
    items.push(['qselect', 'Chọn nhanh… (QSELECT)'], ['props', 'Thuộc tính (Ctrl+1)'], null);
  }
  items.push(['undo', 'Hoàn tác (Ctrl+Z)'], ['redo', 'Làm lại (Ctrl+Y)'], ['zoom', 'Xem toàn bộ (Z)'], ['options', 'Options…']);
  const h = items.length * 28 + 12;
  const left = Math.min(p.x, window.innerWidth - 240), top = Math.max(4, Math.min(p.y, window.innerHeight - h));
  return (
    <div class="ctx-back" onPointerDown={p.onClose} onContextMenu={(e) => e.preventDefault()}>
      <div class="ctx-menu" style={{ left: left + 'px', top: top + 'px' }} onPointerDown={(e) => e.stopPropagation()}>
        {items.map((it) => (it ? <button onClick={() => p.act(it[0])}>{it[1]}</button> : <hr />))}
      </div>
    </div>
  );
}

function SearchPanel(p: { viewer: Viewer; onClose: () => void; onGo: (ent: number) => void; draw?: DrawTool | null; onMessage?: (m: string) => void }) {
  const [q, setQ] = useState('');
  const [to, setTo] = useState('');
  const [rep, setRep] = useState(false);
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
      {p.draw && p.viewer.spaceIdx === 0 && (rep ? (
        <div class="row gap wrap">
          <input class="search" placeholder="Thay bằng…" value={to} onInput={(e) => setTo((e.target as HTMLInputElement).value)} />
          <button class="btn small primary" disabled={!q.trim()} onClick={() => {
            const n = p.draw!.replaceText(q.trim(), to);
            p.viewer.requestRender();
            p.onMessage?.(n ? `Đã thay ${n} chỗ “${q.trim()}” → “${to}”. Ctrl+Z để hoàn tác.` : `Không có chữ một dòng nào chứa đúng “${q.trim()}” (thay chữ phân biệt dấu, không phân biệt hoa thường; chữ nhiều dòng sửa bằng ED).`);
          }}>Thay tất cả</button>
        </div>
      ) : <button class="btn small" onClick={() => setRep(true)}>Tìm và thay thế…</button>)}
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
  s: Settings; insunits: number | null; units: Units; cad?: boolean; onChange: (s: Partial<Settings>) => void; onClose: () => void;
}) {
  const s = p.s;
  return (
    <Sheet title={p.cad ? 'Options – Cài đặt' : 'Cài đặt'} onClose={p.onClose} tall>
      <div class="form">
        <h4>Hiển thị (Display)</h4>
        <div class="field">
          <span>Màu nền vùng vẽ</span>
          <div class="seg2">
            <button class={s.dark && s.black ? 'on' : ''} onClick={() => p.onChange({ dark: true, black: true })}>Đen</button>
            <button class={s.dark && !s.black ? 'on' : ''} onClick={() => p.onChange({ dark: true, black: false })}>Xám đậm</button>
            <button class={!s.dark ? 'on' : ''} onClick={() => p.onChange({ dark: false })}>Trắng</button>
          </div>
        </div>
        <Toggle label="Nét đậm hơn" v={s.boldLines} on={(v) => p.onChange({ boldLines: v })} />
        <Toggle label="Hiện chữ trong bản vẽ" v={s.showText} on={(v) => p.onChange({ showText: v })} />
        {p.cad && (
          <>
            <label class="field">
              <span>Cỡ con trỏ chữ thập (Crosshair size): <b>{s.cursorSize >= 100 ? 'hết màn hình' : s.cursorSize + '%'}</b></span>
              <input type="range" min="1" max="100" step="1" value={s.cursorSize}
                onInput={(e) => p.onChange({ cursorSize: Number((e.target as HTMLInputElement).value) })} />
            </label>
            <label class="field">
              <span>Cỡ ô vuông chọn (Pickbox): <b>{s.pickbox} px</b></span>
              <input type="range" min="2" max="12" step="1" value={s.pickbox}
                onInput={(e) => p.onChange({ pickbox: Number((e.target as HTMLInputElement).value) })} />
            </label>

            <h4>Chọn đối tượng (Selection)</h4>
            <Toggle label="Giữ chuột trái rồi kéo = quét khung chọn (kéo bản vẽ bằng nút giữa chuột)" v={s.dragSelect} on={(v) => p.onChange({ dragSelect: v })} />
            <p class="muted small">Kéo từ <b>trái sang phải</b>: chỉ chọn đối tượng nằm trọn trong khung (khung xanh dương). Kéo từ <b>phải sang trái</b>: chọn cả đối tượng chạm khung (khung xanh lá, nét đứt). Tắt mục này nếu máy không có nút giữa và bạn muốn kéo chuột trái để di chuyển bản vẽ — khi đó vẫn quét chọn được bằng cách nhấp hai lần.</p>

            <h4>Hỗ trợ vẽ (Drafting)</h4>
            <Toggle label="Ortho – chỉ vẽ ngang / đứng (F8)" v={s.ortho} on={(v) => p.onChange(v ? { ortho: true, polar: false } : { ortho: false })} />
            <Toggle label="Polar tracking – bám theo góc (F10)" v={s.polar} on={(v) => p.onChange(v ? { polar: true, ortho: false } : { polar: false })} />
            <Toggle label="Object Snap Tracking – dóng từ điểm bắt (F11)" v={s.otrack} on={(v) => p.onChange({ otrack: v })} />
            <p class="muted small">Dừng chuột khoảng ¼ giây trên một điểm bắt (hiện dấu +), rồi kéo ngang hoặc đứng: con trỏ bám theo đường dóng. Giữa lệnh có thể gõ <b>FROM</b> (lệch từ một điểm gốc), <b>M2P</b> (giữa hai điểm), hoặc <b>END, MID, CEN, INT, PER, TAN, NEA, QUA</b> để bắt một kiểu điểm cho lần nhấp kế tiếp.</p>
            <Toggle label="Lưới chấm (F7)" v={s.grid} on={(v) => p.onChange({ grid: v })} />
            <Toggle label="Bắt con trỏ vào lưới (F9)" v={s.gridSnap} on={(v) => p.onChange({ gridSnap: v })} />
            <label class="field">
              <span>Bước lưới (đơn vị bản vẽ, 0 = tự động theo cỡ chữ)</span>
              <input type="number" min="0" step="any" value={s.gridStep} onChange={(e) => { const n = Number((e.target as HTMLInputElement).value); p.onChange({ gridStep: n > 0 ? n : 0 }); }} />
            </label>
            <Toggle label="Dynamic input – hiện chữ đang gõ cạnh con trỏ (F12)" v={s.dyn} on={(v) => p.onChange({ dyn: v })} />
            <Toggle label="Chuột phải mở menu (tắt = chuột phải là Enter)" v={s.rightMenu} on={(v) => p.onChange({ rightMenu: v })} />
            <label class="field col">
              <span>Lệnh tắt riêng — mỗi dòng một lệnh, ví dụ <b>CC=COPY</b></span>
              <textarea rows={4} spellcheck={false} placeholder={'CC=COPY\nQ=LINE\nDD=DLI'} value={s.aliases}
                onChange={(e) => p.onChange({ aliases: (e.target as HTMLTextAreaElement).value })} />
            </label>
            <div class="field">
              <span>Bước góc Polar</span>
              <div class="seg2">
                {[90, 45, 30, 15].map((d) => (
                  <button class={s.polarStep === d ? 'on' : ''} onClick={() => p.onChange({ polarStep: d })}>{d}°</button>
                ))}
              </div>
            </div>
          </>
        )}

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

        <h4>Bắt điểm (Object Snap)</h4>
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

function Guide(p: { fine: boolean; draw?: boolean; onDone: () => void }) {
  const [i, setI] = useState(0);
  const steps: { icon: JSX.Element; title: string; body: JSX.Element }[] = p.draw ? (p.fine ? [
    { icon: <IconPen />, title: 'Vẽ bằng lệnh', body: <>Bấm nút lệnh hoặc <b>gõ tên lệnh</b> như AutoCAD: <kbd>L</kbd> <kbd>PL</kbd> <kbd>REC</kbd> <kbd>C</kbd> <kbd>A</kbd> <kbd>T</kbd> <kbd>DLI</kbd> rồi <kbd>Enter</kbd>. Nhấp chuột để đặt điểm, <b>chuột phải</b>/<kbd>Enter</kbd> để kết thúc.</> },
    { icon: <IconDist />, title: 'Nhập kích thước chính xác', body: <>Đưa chuột theo hướng cần vẽ rồi gõ <b>độ dài</b>, ví dụ <kbd>5000</kbd>. Hoặc gõ <kbd>3000,2000</kbd> (tương đối), <kbd>#x,y</kbd> (tuyệt đối), <kbd>5000&lt;45</kbd> (độ dài và góc). <kbd>F8</kbd> bật Ortho.</> },
    { icon: <IconCursor />, title: 'Chọn và sửa', body: <>Nhấp vào bất kỳ nét nào – <b>kể cả nét của bản vẽ có sẵn</b> – để chọn; nhấp chỗ trống rồi nhấp lần nữa để <b>chọn bằng khung</b>. Kéo <b>ô vuông xanh</b> để chỉnh hình, <b>nhấp đúp vào chữ</b> để sửa. Lệnh sửa: <kbd>M</kbd> <kbd>CO</kbd> <kbd>RO</kbd> <kbd>S</kbd> <kbd>AR</kbd> <kbd>O</kbd> <kbd>TR</kbd> <kbd>EX</kbd> <kbd>X</kbd>, <kbd>Delete</kbd> xoá, <kbd>Ctrl+Z</kbd> hoàn tác, <kbd>Ctrl+1</kbd> bảng thuộc tính.</> },
    { icon: <IconDownload />, title: 'Lưu và xuất file', body: <>Mọi thay đổi được <b>lưu tự động</b> trên máy. Bấm <b>Lưu</b> để xuất file <b>DXF</b> (cả bản vẽ đã sửa) mở bằng AutoCAD, hoặc <kbd>Ctrl+P</kbd> để <b>in PDF đúng tỉ lệ</b>. File gốc trên máy bạn không bị ghi đè.</> },
  ] : [
    { icon: <IconPen />, title: 'Vẽ trên điện thoại', body: <>Chọn lệnh (Đường thẳng, Chữ nhật, Đường tròn…), <b>chạm</b> gần vị trí cần vẽ, kéo <b>nút tròn</b> để chỉnh — PiCAD tự bắt điểm — rồi bấm <b>Đặt điểm</b>.</> },
    { icon: <IconDist />, title: 'Nhập kích thước chính xác', body: <>Sau điểm đầu, chạm để chỉ hướng rồi nhập <b>độ dài</b> vào ô, ví dụ <b>5000</b>, bấm <b>OK</b>. Bật <b>Ortho</b> để chỉ vẽ ngang/đứng. Nhập <b>3000,2000</b> để đi theo X, Y.</> },
    { icon: <IconCursor />, title: 'Chọn và sửa', body: <>Chạm vào bất kỳ nét nào – <b>kể cả nét của bản vẽ có sẵn</b> – để chọn, hoặc bật <b>Chọn vùng</b> rồi kéo khung. Thẻ <b>Sửa</b> (vuốt ngang để xem hết) có Di chuyển, Sao chép, Xoay, Kéo giãn, Cắt, Mảng, <b>Sửa chữ</b>, Thuộc tính, Xoá. Nút ↶ để hoàn tác.</> },
    { icon: <IconDownload />, title: 'Lưu và xuất file', body: <>Mọi thay đổi được <b>lưu tự động</b> trên máy. Bấm nút <b>tải xuống</b> để xuất file <b>DXF</b> gửi qua Zalo (mở được bằng AutoCAD), hoặc <b>In PDF</b> đúng tỉ lệ ở thẻ Vẽ. File gốc không bị ghi đè.</> },
  ]) : p.fine ? [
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
          <li><b>Cách 1 – file APK</b> (nếu được gửi file <code>PiCAD-{APP_VERSION}.apk</code>): mở file → cho phép <b>Cài ứng dụng không rõ nguồn gốc</b> → <b>Cài đặt</b>. Nếu Play Protect hỏi, chọn <b>Vẫn cài đặt</b>.</li>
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
  const table = (rows: [string, string][]) => (
    <table class="keys">
      {rows.map(([k, d]) => (
        <tr><td>{k.split(' / ').map((x, i) => <>{i > 0 && ' / '}<kbd>{x}</kbd></>)}</td><td>{d}</td></tr>
      ))}
    </table>
  );
  return (
    <Sheet title="Phím tắt và lệnh" onClose={p.onClose} tall>
      <h4 class="keys-h">Xem và đo</h4>
      {table(SHORTCUTS)}
      <h4 class="keys-h">Chế độ Vẽ (gõ lệnh rồi Enter)</h4>
      {table(DRAW_SHORTCUTS)}
    </Sheet>
  );
}

function About(p: { onClose: () => void; onShareApp: () => void; onGuide: () => void }) {
  return (
    <Sheet title="Giới thiệu" onClose={p.onClose} tall>
      <div class="about">
        <Logo size={96} />
        <h2>{APP_NAME} <span class="pro">Pro</span></h2>
        <p class="muted">Phiên bản {APP_VERSION}</p>
        <p class="author">Tác giả: <b>{AUTHOR}</b></p>
        <p class="muted">
          Xem bản vẽ DWG/DXF, đo khoảng cách, diện tích, góc và vẽ thêm bằng lệnh như AutoCAD — trên điện thoại và máy tính.
          File được đọc ngay trên máy, không gửi lên mạng.
        </p>
        <div class="row gap center-row">
          <button class="btn small" onClick={p.onGuide}><IconHelp /> Hướng dẫn</button>
          {!NATIVE && <button class="btn small" onClick={p.onShareApp}><IconSend /> Gửi cho bạn bè</button>}
        </div>
        <div class="news">
          <h4>Có gì mới ở bản Pro 3.2</h4>
          <ul>
            <li><b>Dóng điểm như AutoCAD</b>: Object Snap Tracking (F11), bắt tiếp tuyến, gõ FROM / M2P / END / MID / CEN… giữa lệnh.</li>
            <li><b>Layer đầy đủ</b>: khoá, đổi màu, đổi tên, xoá; LAYISO, LAYOFF, LAYLCK, LAYMCUR.</li>
            <li><b>Block</b>: BLOCK tạo block, INSERT chèn lại với tỉ lệ và góc xoay.</li>
            <li>Lệnh mới: <b>CHAMFER, BREAK, JOIN, LENGTHEN, PEDIT, ALIGN, DIVIDE, MEASURE, DRAWORDER, ELLIPSE, SPLINE, XLINE, RAY, POINT, DONUT, REVCLOUD, MTEXT, DIMBASELINE</b>; đường tròn 2P / 3P; cung cho tâm trước; kéo dài cung.</li>
            <li><b>HATCH</b> nhấp vào vùng kín tạo bởi các nét rời, tự trừ đảo bên trong; thêm mẫu ANSI32, ANSI37, lưới vuông, bê tông.</li>
            <li><b>Chọn nhanh</b> (QSELECT), chọn tương tự (SS), <b>tìm và thay chữ</b>.</li>
            <li><b>In theo bảng nét bút</b>: mỗi màu một bề dày nét (như CTB).</li>
            <li>Máy tính: <b>tab nhiều bản vẽ</b>, lưới (F7 / F9), menu chuột phải, lệnh tắt riêng, chữ đang gõ hiện cạnh con trỏ.</li>
          </ul>
          <h4>Bản Pro 3.1</h4>
          <ul>
            <li><b>Thông báo hiện gọn trong dòng lệnh</b> trên máy tính, không còn ô thông báo nổi che bản vẽ.</li>
            <li><b>Giữ chuột trái rồi kéo để quét chọn</b> như AutoCAD: trái → phải là Window, phải → trái là Crossing. Kéo bản vẽ bằng nút giữa chuột.</li>
            <li><b>Options</b> (bánh răng hoặc gõ OP): nền Đen / Xám đậm / Trắng, cỡ con trỏ chữ thập, cỡ ô chọn, Ortho / Polar, bắt điểm, đơn vị.</li>
          </ul>
          <h4>Bản Pro 3.0</h4>
          <ul>
            <li><b>Sửa được bản vẽ có sẵn</b>: chọn, xoá, di chuyển, sao chép, xoay, cắt, kéo dài, tạo song song ngay trên nét của file DWG/DXF; nhấp đúp để sửa chữ; block di chuyển / sao chép / phá khối được.</li>
            <li><b>Grip</b> (ô vuông xanh) để kéo chỉnh hình, <b>bảng thuộc tính</b> (layer, màu, kiểu nét, toạ độ), kiểu nét đứt / tâm / chấm.</li>
            <li>Lệnh mới: <b>STRETCH, ARRAY, HATCH, MATCHPROP</b>; kích thước <b>bán kính, đường kính, góc, nối tiếp</b>; <b>LEADER</b>; kiểu kích thước.</li>
            <li><b>In PDF đúng tỉ lệ</b>: khổ A4–A0, 1:N, in toàn bộ / khung nhìn / khung tự chọn.</li>
            <li><b>Chép – dán giữa các bản vẽ</b>, polar tracking (F10). Xuất DXF cả bản vẽ đã sửa.</li>
          </ul>
          <h4>Bản Pro 2.1</h4>
          <ul>
            <li><b>Giao diện máy tính kiểu AutoCAD</b>: ribbon Draw / Modify / Layers / Annotation / Utilities, cửa sổ dòng lệnh, tab Model / Layout, thanh trạng thái ORTHO – OSNAP, con trỏ chữ thập.</li>
            <li>Thêm lệnh <b>POLYGON</b> (POL) và <b>FILLET</b> (F); gõ Z, LA, DI, AA, SAVE, NEW, OPEN ngay ở dòng lệnh.</li>
          </ul>
          <h4>Bản Pro 2.0</h4>
          <ul>
            <li><b>Vẽ bằng lệnh như AutoCAD</b>: LINE, PLINE, RECTANG, CIRCLE, ARC, TEXT, kích thước (DIM).</li>
            <li><b>Sửa</b>: MOVE, COPY, ROTATE, MIRROR, SCALE, OFFSET, TRIM, EXTEND, EXPLODE, ERASE; hoàn tác / làm lại.</li>
            <li>Nhập toạ độ và độ dài chính xác, Ortho, bắt điểm vào cả bản vẽ gốc; chọn bằng khung.</li>
            <li>Layer đang vẽ, tạo layer mới; tạo <b>bản vẽ mới</b> từ đầu.</li>
            <li><b>Xuất file DXF</b> mở được bằng AutoCAD; nét vẽ lưu tự động trên máy.</li>
          </ul>
          <h4>Bản 1.2</h4>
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
