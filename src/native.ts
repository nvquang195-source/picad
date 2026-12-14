/**
 * Tích hợp khi chạy trong app Android (Capacitor).
 * Trên web các hàm này không làm gì.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export const NATIVE = Capacitor.isNativePlatform();

/** Cầu nối do bản cài máy tính (Electron, desktop/preload.cjs) cung cấp. */
interface DesktopBridge { onFile(cb: (name: string, data: Uint8Array) => void): void }
/** Bản Windows gọn (desktop/lite, PiCAD.exe chạy máy chủ nội bộ 127.0.0.1:51730 + cửa sổ Edge). */
const LITE = location.hostname === '127.0.0.1' && location.port === '51730';
function makeLiteBridge(): DesktopBridge {
  // mở kết nối ngay khi tải trang: PiCAD.exe dựa vào kết nối này để biết cửa sổ còn mở
  const es = new EventSource('/__desktop/events');
  const early: { id: number; name: string }[] = [];
  let handler: ((f: { id: number; name: string }) => void) | null = null;
  es.addEventListener('file', (e) => {
    try {
      const f = JSON.parse((e as MessageEvent).data) as { id: number; name: string };
      if (handler) handler(f); else early.push(f);
    } catch { /* bỏ qua */ }
  });
  return {
    onFile(cb) {
      handler = async (f) => {
        try {
          const r = await fetch('/__desktop/file/' + f.id);
          if (r.ok) cb(f.name, new Uint8Array(await r.arrayBuffer()));
        } catch { /* bỏ qua */ }
      };
      early.splice(0).forEach(handler);
    },
  };
}
export const DESKTOP = (window as unknown as { picadDesktop?: DesktopBridge }).picadDesktop ?? (LITE ? makeLiteBridge() : null);

interface IntentFile { name?: string; path?: string; error?: string }
interface PicadIntentPlugin {
  /** File được mở/chia sẻ lúc khởi động app. */
  getPending(): Promise<IntentFile>;
  addListener(ev: 'file', cb: (f: IntentFile) => void): Promise<PluginListenerHandle>;
}
const PicadIntent = registerPlugin<PicadIntentPlugin>('PicadIntent');

/** Nhận file DWG/DXF do ứng dụng khác (Zalo, Quản lý file…) mở bằng PiCAD. */
export async function listenNativeFiles(
  onFile: (name: string, data: ArrayBuffer) => void,
  onError: (msg: string) => void,
): Promise<void> {
  if (DESKTOP) {
    // bản cài máy tính (Electron): file .dwg/.dxf mở bằng PiCAD từ Explorer
    DESKTOP.onFile((name, data) => onFile(name, data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer));
    return;
  }
  if (!NATIVE) return;
  const take = async (f: IntentFile) => {
    if (f.error) return onError(f.error);
    if (!f.path) return;
    try {
      const r = await fetch(Capacitor.convertFileSrc(f.path));
      if (!r.ok) throw new Error(String(r.status));
      onFile(f.name || 'ban-ve.dwg', await r.arrayBuffer());
    } catch (e) {
      onError('Không đọc được file được chia sẻ: ' + (e as Error).message);
    }
  };
  await PicadIntent.addListener('file', take);
  take(await PicadIntent.getPending());
}

function blobToBase64(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] ?? '');
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
}

/** Chia sẻ một file (ảnh, CSV…) qua bảng chia sẻ của Android. */
export async function nativeShareFile(blob: Blob, name: string, title = 'Chia sẻ từ PiCAD'): Promise<void> {
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([
    import('@capacitor/filesystem'),
    import('@capacitor/share'),
  ]);
  const r = await Filesystem.writeFile({ path: name, data: await blobToBase64(blob), directory: Directory.Cache });
  await Share.share({ title: name, files: [r.uri], dialogTitle: title });
}

/** Nút Back của Android: trả về true nếu đã xử lý (đóng bảng, về trang đầu…). */
export async function onNativeBack(handler: () => boolean): Promise<void> {
  if (!NATIVE) return;
  const { App } = await import('@capacitor/app');
  App.addListener('backButton', () => {
    if (!handler()) App.exitApp();
  });
}
