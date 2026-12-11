import { useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import type { Drawing, EntInfo } from '../model/types';
import { Viewer } from '../render/viewer';
import { MeasureTool, SNAP_DEFAULT, SNAP_LABEL, type Measurement, type Mode } from '../tools/measure';
import type { SnapType } from '../geometry/snap';
import { loadDrawing } from '../parsers/load';
import { Units, fmtAngle, fmtNum, UNIT_LABEL, type DispUnit, type DrawUnit } from '../model/units';
import { cssColor } from '../model/aci';
import { NATIVE, listenNativeFiles, nativeShareImage, onNativeBack } from '../native';
import { stripVn, type VnEnc } from '../text/vn';
import { runsToString } from '../text/mtext';
import { textWidth } from '../render/text';
import {
  deleteFile, fileId, getKV, getState, listRecent, loadFile, putKV, putState, saveFile, touchFile, type RecentFile,
} from '../storage/db';
import { APP_NAME, APP_VERSION, AUTHOR, ENT_NAME, ERR_DWG_HELP, MODE_HINT, MODE_NAME } from '../i18n/vi';
import {
  IconBack, IconCheck, IconClose, IconFit, IconHome, IconInfo, IconLayers, IconList, IconMore, IconOpen, IconPin,
  IconRuler, IconSearch, IconSettings, IconShare, IconTrash, IconUndo,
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

type Panel = 'layers' | 'search' | 'settings' | 'about' | 'results' | 'more' | null;

interface CurrentFile { id: string; name: string; data: ArrayBuffer }

export function App() {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Viewer | null>(null);
  const toolRef = useRef<MeasureTool | null>(null);
  const fileRef = useRef<CurrentFile | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [pick, setPick] = useState(-1);
  const [toast, setToast] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentFile[]>([]);
  const [installEvt, setInstallEvt] = useState<any>(null); // eslint-disable-line @typescript-eslint/no-explicit-any
  const toastTimer = useRef(0);
  /** Nút Back của Android: đóng bảng đang mở → thoát chế độ đo → về trang đầu. */
  const backRef = useRef<() => boolean>(() => false);
  backRef.current = () => {
    if (panel) { setPanel(null); return true; }
    if (pick >= 0) { setPick(-1); viewerRef.current?.setHighlight(-1); return true; }
    if (drawing) { closeDrawing(); return true; }
    return false;
  };

  const showToast = (s: string, ms = 3500) => {
    setToast(s);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), ms);
  };

  const units = useMemo(() => new Units(settings, drawing?.insunits ?? 0), [settings, drawing]);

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
    v.insets = { top: 64, bottom: 76 };
    const t = new MeasureTool(v, {
      onChange: () => bump(0),
      onPick: (e) => setPick(e),
      onMessage: (m) => showToast(m),
    });
    toolRef.current = t;
    v.tool = t;
    // để kiểm thử tự động
    (window as any).__picad = { viewer: v, tool: t }; // eslint-disable-line @typescript-eslint/no-explicit-any
    let saveTimer = 0;
    v.onViewChange = () => {
      clearTimeout(saveTimer);
      saveTimer = window.setTimeout(saveViewState, 800);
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
    // font chữ trong bản vẽ: vẽ lại khi font đã tải xong
    document.fonts?.ready.then(() => v.requestRender());
    document.fonts?.load('16px Roboto', 'Bê tông cốt thép Ø').then(() => v.requestRender());
    const onInstall = (e: Event) => {
      e.preventDefault();
      setInstallEvt(e);
    };
    window.addEventListener('beforeinstallprompt', onInstall);
    return () => window.removeEventListener('beforeinstallprompt', onInstall);
  }, []);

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
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', settings.dark ? '#16191f' : '#ffffff');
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
    const lq = (window as any).launchQueue; // eslint-disable-line @typescript-eslint/no-explicit-any
    if (lq?.setConsumer) {
      lq.setConsumer(async (params: { files: FileSystemFileHandle[] }) => {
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

  async function openFile(f: File) {
    if (!/\.(dwg|dxf)$/i.test(f.name)) {
      showToast('Chỉ mở được file .dwg hoặc .dxf');
    }
    setLoading('Đang đọc file…');
    const data = await f.arrayBuffer();
    openBytes(f.name, data, fileId(f.name, f.size, f.lastModified), true);
  }

  async function openBytes(name: string, data: ArrayBuffer, id: string, save: boolean, s: Settings = settings) {
    setError(null);
    setPanel(null);
    setPick(-1);
    setLoading('Đang đọc file…');
    try {
      const d = await loadDrawing(name, data, { vnEnc: s.vnEnc }, (st) => setLoading(st));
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
    setLoading('Đang mở…');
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
    getState(f.id).then((old) => {
      const views = { ...(old?.views ?? {}), [v.spaceIdx]: v.getView() };
      putState(f.id, {
        space: v.spaceIdx,
        views,
        hidden: v.drawing!.layers.filter((_, i) => v.layerVisible[i] === false).map((l) => l.name),
      });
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

  /* ----------------------------- thao tác ----------------------------- */

  const v = viewerRef.current;
  const tool = toolRef.current;
  const mode: Mode = tool?.mode ?? 'inspect';

  const setMode = (m: Mode) => {
    tool?.setMode(m);
    setPick(-1);
    setPanel(null);
  };

  async function shareImage() {
    setPanel(null);
    const blob = await v?.capture();
    if (!blob) return;
    const name = (fileRef.current?.name ?? 'ban-ve').replace(/\.(dwg|dxf)$/i, '') + '-picad.png';
    if (NATIVE) {
      try {
        await nativeShareImage(blob, name);
      } catch (e) {
        if (!/cancel/i.test((e as Error).message)) showToast('Không chia sẻ được ảnh: ' + (e as Error).message);
      }
      return;
    }
    const file = new File([blob], name, { type: 'image/png' });
    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: name });
        return;
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    showToast('Đã lưu ảnh vào thư mục Tải về.');
  }

  /* ----------------------------- giao diện ----------------------------- */

  const live = tool?.live();
  const sp = v?.space;

  return (
    <div class="app">
      <div class="viewer" ref={hostRef} />

      {!drawing && (
        <Home
          recent={recent}
          onOpen={() => inputRef.current?.click()}
          onRecent={openRecent}
          onDelete={async (r) => { await deleteFile(r.id); setRecent(await listRecent()); }}
          onAbout={() => setPanel('about')}
          install={installEvt ? async () => { installEvt.prompt(); setInstallEvt(null); } : null}
        />
      )}

      {drawing && v && (
        <>
          <header class="topbar">
            <button class="icon-btn" onClick={closeDrawing} aria-label="Về màn hình chính"><IconHome /></button>
            <div class="title">
              <div class="fname">{drawing.fileName}</div>
              <div class="sub">
                {drawing.format} {drawing.version} · {UNIT_LABEL[units.drawUnit]}
                {settings.scale !== 1 ? ` · tỉ lệ ×${fmtNum(settings.scale, 3)}` : ''}
              </div>
            </div>
            {drawing.spaces.length > 1 && (
              <select class="space-sel" value={v.spaceIdx}
                onChange={(e) => { v.setSpace(+(e.target as HTMLSelectElement).value); tool?.clear(); bump(0); saveViewState(); }}>
                {drawing.spaces.map((s, i) => <option value={i}>{s.paper ? s.name : 'Model'}</option>)}
              </select>
            )}
          </header>

          {mode !== 'inspect' && (
            <MeasureBar
              tool={tool!} live={live ?? null} units={units}
              onMode={setMode}
              onResults={() => setPanel('results')}
            />
          )}

          {mode === 'inspect' && pick >= 0 && sp?.ents[pick] && (
            <InfoCard ent={sp.ents[pick]} layerName={drawing.layers[sp.ents[pick].layer]?.name ?? ''}
              units={units} onClose={() => { setPick(-1); v.setHighlight(-1); }} />
          )}

          <nav class="toolbar">
            <ToolBtn icon={<IconOpen />} label="Mở file" onClick={() => inputRef.current?.click()} />
            <ToolBtn icon={<IconRuler />} label="Đo" active={mode !== 'inspect'}
              onClick={() => setMode(mode === 'inspect' ? 'dist' : 'inspect')} />
            <ToolBtn icon={<IconLayers />} label="Layer" active={panel === 'layers'}
              onClick={() => setPanel(panel === 'layers' ? null : 'layers')} />
            <ToolBtn icon={<IconFit />} label="Toàn bộ" onClick={() => v.zoomExtents()} />
            <ToolBtn icon={<IconMore />} label="Thêm" active={panel === 'more'}
              onClick={() => setPanel(panel === 'more' ? null : 'more')} />
          </nav>
        </>
      )}

      {panel === 'more' && (
        <Sheet title="Chức năng" onClose={() => setPanel(null)}>
          <div class="menu">
            <MenuItem icon={<IconSearch />} label="Tìm chữ trong bản vẽ" onClick={() => setPanel('search')} />
            <MenuItem icon={<IconList />} label={`Kết quả đo (${tool?.results.length ?? 0})`} onClick={() => setPanel('results')} />
            <MenuItem icon={<IconShare />} label="Chụp màn hình & chia sẻ" onClick={shareImage} />
            <MenuItem icon={<IconSettings />} label="Cài đặt" onClick={() => setPanel('settings')} />
            <MenuItem icon={<IconInfo />} label="Giới thiệu PiCAD" onClick={() => setPanel('about')} />
            <MenuItem icon={<IconHome />} label="Đóng bản vẽ" onClick={closeDrawing} />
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
          onGo={(ent) => { tool?.setMode('inspect'); setPick(ent); setPanel(null); }} />
      )}

      {panel === 'results' && tool && (
        <ResultsPanel tool={tool} units={units} onClose={() => setPanel(null)} onShare={shareImage} />
      )}

      {panel === 'settings' && (
        <SettingsPanel s={settings} insunits={drawing?.insunits ?? null} units={units}
          onChange={updateSettings} onClose={() => setPanel(null)} />
      )}

      {panel === 'about' && <About onClose={() => setPanel(null)} />}

      {loading && (
        <div class="overlay">
          <div class="loading"><div class="spinner" /><div>{loading}</div></div>
        </div>
      )}

      {error && (
        <div class="overlay" onClick={() => setError(null)}>
          <div class="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>Không mở được bản vẽ</h3>
            <p class="pre">{error}</p>
            <button class="btn primary" onClick={() => setError(null)}>Đã hiểu</button>
          </div>
        </div>
      )}

      {toast && <div class="toast" onClick={() => setToast(null)}>{toast}</div>}

      <input ref={inputRef} type="file" hidden
        onChange={(e) => {
          const f = (e.target as HTMLInputElement).files?.[0];
          (e.target as HTMLInputElement).value = '';
          if (f) openFile(f);
        }} />
    </div>
  );
}

/* =============================== Thành phần =============================== */

function ToolBtn(p: { icon: preact.JSX.Element; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button class={'tool-btn' + (p.active ? ' active' : '')} onClick={p.onClick}>
      {p.icon}
      <span>{p.label}</span>
    </button>
  );
}

function MenuItem(p: { icon: preact.JSX.Element; label: string; onClick: () => void }) {
  return (
    <button class="menu-item" onClick={p.onClick}>
      {p.icon}<span>{p.label}</span>
    </button>
  );
}

function Sheet(p: { title: string; onClose: () => void; children: preact.ComponentChildren; tall?: boolean }) {
  return (
    <div class="sheet-wrap" onClick={p.onClose}>
      <div class={'sheet' + (p.tall ? ' tall' : '')} onClick={(e) => e.stopPropagation()}>
        <div class="sheet-head">
          <h3>{p.title}</h3>
          <button class="icon-btn" onClick={p.onClose} aria-label="Đóng"><IconClose /></button>
        </div>
        <div class="sheet-body">{p.children}</div>
      </div>
    </div>
  );
}

function Logo(p: { size?: number }) {
  return <img src={`${import.meta.env.BASE_URL}icons/icon.svg`} width={p.size ?? 72} height={p.size ?? 72} alt="PiCAD" class="logo" />;
}

function Home(p: {
  recent: RecentFile[]; onOpen: () => void; onRecent: (r: RecentFile) => void; onDelete: (r: RecentFile) => void;
  onAbout: () => void; install: (() => void) | null;
}) {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone; // eslint-disable-line @typescript-eslint/no-explicit-any
  return (
    <div class="home">
      <div class="home-inner">
        <div class="brand">
          <Logo size={88} />
          <div>
            <h1>{APP_NAME}</h1>
            <p>Xem bản vẽ DWG/DXF và đo trên điện thoại</p>
          </div>
        </div>
        <button class="btn primary big" onClick={p.onOpen}><IconOpen /> Mở bản vẽ</button>
        <p class="muted small center">File được đọc ngay trên máy, không tải lên mạng.</p>

        {p.recent.length > 0 && (
          <section class="recent">
            <h2>Mở gần đây</h2>
            {p.recent.map((r) => (
              <div class="recent-item">
                <button class="recent-open" onClick={() => p.onRecent(r)}>
                  <span class="badge">{/\.dxf$/i.test(r.name) ? 'DXF' : 'DWG'}</span>
                  <span class="rname">{r.name}</span>
                  <span class="rmeta">{fmtSize(r.size)} · {fmtDate(r.opened)}</span>
                </button>
                <button class="icon-btn small" aria-label="Xoá khỏi danh sách" onClick={() => p.onDelete(r)}><IconTrash /></button>
              </div>
            ))}
          </section>
        )}

        {!standalone && !NATIVE && (
          <section class="install">
            {p.install ? (
              <button class="btn" onClick={p.install}>Cài PiCAD lên màn hình chính</button>
            ) : ios ? (
              <p class="muted small">Cài như ứng dụng: bấm nút <b>Chia sẻ</b> của Safari → <b>Thêm vào MH chính</b>.</p>
            ) : (
              <p class="muted small">Cài như ứng dụng: menu ⋮ của Chrome → <b>Cài đặt ứng dụng</b> / <b>Thêm vào màn hình chính</b>.</p>
            )}
          </section>
        )}

        <footer class="credit">
          <button class="link" onClick={p.onAbout}>Phần mềm do <b>{AUTHOR}</b> viết · phiên bản {APP_VERSION}</button>
        </footer>
      </div>
    </div>
  );
}

function MeasureBar(p: {
  tool: MeasureTool; live: Measurement | null; units: Units; onMode: (m: Mode) => void; onResults: () => void;
}) {
  const t = p.tool;
  const modes: Mode[] = ['dist', 'path', 'area', 'angle', 'radius'];
  const n = t.points.length / 2;
  const last = t.results[t.results.length - 1];
  const shown = p.live ?? (n === 0 ? last : null);
  const pointBased = t.mode !== 'radius' && !t.pickClosed;
  return (
    <div class="measure">
      <div class="modes">
        {modes.map((m) => (
          <button class={'mode' + (t.mode === m ? ' on' : '')} onClick={() => p.onMode(m)}>{MODE_NAME[m]}</button>
        ))}
        <button class="mode close" onClick={() => p.onMode('inspect')} aria-label="Thoát đo"><IconClose /></button>
      </div>
      <div class="hint">
        {t.pickClosed ? 'Chạm vào bên trong hình kín (polyline kín, đường tròn, hatch).' : MODE_HINT[t.mode]}
        {t.cursor?.type ? <span class="snap-tag">{SNAP_LABEL[t.cursor.type]}</span> : null}
      </div>
      {shown && <div class="readout">{detailOf(shown, p.units)}</div>}
      <div class="actions">
        {pointBased && (
          <button class="btn primary" disabled={!t.cursor} onClick={() => t.place()}>
            <IconPin /> Đặt điểm{t.needPoints ? ` ${Math.min(n + 1, t.needPoints)}/${t.needPoints}` : n ? ` ${n + 1}` : ''}
          </button>
        )}
        {(t.mode === 'path' || t.mode === 'area') && !t.pickClosed && (
          <button class="btn" disabled={n < (t.mode === 'area' ? 3 : 2)} onClick={() => t.finish()}><IconCheck /> Xong</button>
        )}
        {t.mode === 'area' && n === 0 && (
          <button class={'btn' + (t.pickClosed ? ' on' : '')} onClick={() => t.togglePickClosed()}>
            Chọn hình kín
          </button>
        )}
        <button class="btn" onClick={() => t.undo()} aria-label="Hoàn tác"><IconUndo /></button>
        <button class="btn" onClick={p.onResults} aria-label="Kết quả đo"><IconList /> {t.results.length}</button>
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

/** Chi tiết số đo. */
function detailOf(m: Measurement, u: Units): string {
  switch (m.kind) {
    case 'dist':
      return `Dài: ${u.fmtLen(m.len ?? 0)}\nΔX ${u.fmtLen(Math.abs(m.dx ?? 0))} · ΔY ${u.fmtLen(Math.abs(m.dy ?? 0))} · ${fmtNum(((((m.angle ?? 0) * 180) / Math.PI) + 360) % 360, 2)}°`;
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
        <b>{ENT_NAME[e.t] ?? e.t}</b>
        <button class="icon-btn small" onClick={p.onClose} aria-label="Đóng"><IconClose /></button>
      </div>
      <table>
        {rows.map(([k, val]) => <tr><th>{k}</th><td class="pre">{val}</td></tr>)}
      </table>
    </div>
  );
}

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
  const setAll = (on: boolean) => {
    list.forEach(({ i }) => (v.layerVisible[i] = on));
    p.onChange();
  };
  return (
    <Sheet title={`Layer (${list.length})`} onClose={p.onClose} tall>
      <input class="search" placeholder="Tìm layer…" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      <div class="row gap">
        <button class="btn small" onClick={() => setAll(true)}>Bật tất cả</button>
        <button class="btn small" onClick={() => setAll(false)}>Tắt tất cả</button>
      </div>
      <div class="layer-list">
        {list.map(({ l, i }) => (
          <div class={'layer' + (v.layerVisible[i] === false ? ' off' : '')}>
            <label>
              <input type="checkbox" checked={v.layerVisible[i] !== false}
                onChange={(e) => { v.layerVisible[i] = (e.target as HTMLInputElement).checked; p.onChange(); }} />
              <span class="swatch" style={{ background: cssColor(l.color, p.dark) }} />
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

function ResultsPanel(p: { tool: MeasureTool; units: Units; onClose: () => void; onShare: () => void }) {
  const t = p.tool;
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const copy = async () => {
    const txt = t.results.map((m, i) => `${i + 1}. ${MODE_NAME[m.kind]}\n${detailOf(m, p.units)}`).join('\n\n');
    try {
      await navigator.clipboard.writeText(txt);
    } catch { /* bỏ qua */ }
  };
  return (
    <Sheet title={`Kết quả đo (${t.results.length})`} onClose={p.onClose} tall>
      {!t.results.length && <p class="muted">Chưa có kết quả nào. Bấm nút "Đo" ở thanh dưới để bắt đầu.</p>}
      <div class="row gap">
        <button class="btn small" disabled={!t.results.length} onClick={copy}>Sao chép</button>
        <button class="btn small" disabled={!t.results.length} onClick={p.onShare}><IconShare /> Chụp ảnh</button>
        <button class="btn small danger" disabled={!t.results.length} onClick={() => { t.clear(); bump(0); }}>Xoá tất cả</button>
      </div>
      {t.results.map((m, i) => (
        <div class="res-item">
          <div>
            <b>{i + 1}. {MODE_NAME[m.kind]}</b>
            <div class="pre">{detailOf(m, p.units)}</div>
          </div>
          <button class="icon-btn small" aria-label="Xoá" onClick={() => { t.remove(m.id); bump(0); }}><IconTrash /></button>
        </div>
      ))}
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
        <Toggle label="Nền tối (giống AutoCAD)" v={s.dark} on={(v) => p.onChange({ dark: v })} />
        <Toggle label="Nét đậm hơn" v={s.boldLines} on={(v) => p.onChange({ boldLines: v })} />
        <Toggle label="Hiện chữ" v={s.showText} on={(v) => p.onChange({ showText: v })} />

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
        <label class="field">
          <span>Đơn vị hiển thị</span>
          <select value={s.dispUnit} onChange={(e) => p.onChange({ dispUnit: (e.target as HTMLSelectElement).value as DispUnit })}>
            <option value="mm">mm</option>
            <option value="cm">cm</option>
            <option value="m">m</option>
          </select>
        </label>
        <label class="field">
          <span>Số chữ số thập phân</span>
          <select value={s.decimals} onChange={(e) => p.onChange({ decimals: +(e.target as HTMLSelectElement).value })}>
            {[0, 1, 2, 3, 4].map((d) => <option value={d}>{d}</option>)}
          </select>
        </label>
        <label class="field">
          <span>Hệ số tỉ lệ (chi tiết vẽ 1/2 → nhập 2)</span>
          <input type="number" inputMode="decimal" min="0" step="any" value={s.scale}
            onChange={(e) => { const v = parseFloat((e.target as HTMLInputElement).value.replace(',', '.')); if (v > 0) p.onChange({ scale: v }); }} />
        </label>

        <h4>Bắt điểm</h4>
        <Toggle label="Bật bắt điểm" v={s.snapOn} on={(v) => p.onChange({ snapOn: v })} />
        <div class="snaps">
          {(Object.keys(SNAP_LABEL) as SnapType[]).map((k) => (
            <label class="chip">
              <input type="checkbox" checked={s.snaps[k]} disabled={!s.snapOn}
                onChange={(e) => p.onChange({ snaps: { ...s.snaps, [k]: (e.target as HTMLInputElement).checked } })} />
              {SNAP_LABEL[k]}
            </label>
          ))}
        </div>
        <Toggle label="Chạm là đặt điểm ngay (không cần bấm “Đặt điểm”)" v={s.quickPlace} on={(v) => p.onChange({ quickPlace: v })} />

        <h4>Chữ tiếng Việt</h4>
        <label class="field">
          <span>Bảng mã chữ trong bản vẽ</span>
          <select value={s.vnEnc} onChange={(e) => p.onChange({ vnEnc: (e.target as HTMLSelectElement).value as Settings['vnEnc'] })}>
            <option value="auto">Tự động theo font (.VnTime → TCVN3, VNI-Times → VNI)</option>
            <option value="tcvn3">Luôn đọc là TCVN3 (ABC)</option>
            <option value="vni">Luôn đọc là VNI</option>
            <option value="none">Unicode (không chuyển)</option>
          </select>
        </label>
        <p class="muted small">Đổi bảng mã sẽ đọc lại bản vẽ đang mở.</p>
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

function About(p: { onClose: () => void }) {
  return (
    <Sheet title="Giới thiệu" onClose={p.onClose}>
      <div class="about">
        <Logo size={96} />
        <h2>{APP_NAME}</h2>
        <p>Phiên bản {APP_VERSION}</p>
        <p class="author">Tác giả: <b>{AUTHOR}</b></p>
        <p class="muted">
          Ứng dụng xem bản vẽ DWG/DXF và đo khoảng cách, diện tích, góc trên điện thoại.
          Dùng cho cá nhân và bạn bè. File được đọc ngay trên máy, không gửi lên mạng.
        </p>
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

void IconBack;
