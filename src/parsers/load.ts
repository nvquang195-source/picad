import type { Drawing } from '../model/types';
import type { BuildOptions } from './build';
import type { LoadMessage, LoadRequest } from './worker';

let worker: Worker | null = null;
let seq = 0;

/** Đọc file bản vẽ trong Web Worker. */
export function loadDrawing(
  name: string, data: ArrayBuffer, opts: BuildOptions, onProgress: (stage: string) => void,
): Promise<Drawing> {
  worker ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const id = ++seq;
  const w = worker;
  return new Promise((resolve, reject) => {
    const onMsg = (ev: MessageEvent<LoadMessage>) => {
      const m = ev.data;
      if (m.id !== id) return;
      if (m.type === 'progress') onProgress(m.stage);
      else {
        w.removeEventListener('message', onMsg);
        w.removeEventListener('error', onErr);
        if (m.type === 'done') resolve(m.drawing);
        else reject(new Error(m.message));
      }
    };
    const onErr = (ev: ErrorEvent) => {
      w.removeEventListener('message', onMsg);
      w.removeEventListener('error', onErr);
      // worker có thể hỏng (ví dụ hết bộ nhớ) → tạo lại lần sau
      worker?.terminate();
      worker = null;
      reject(new Error(ev.message || 'Bộ đọc file gặp lỗi (có thể do file quá lớn so với bộ nhớ máy).'));
    };
    w.addEventListener('message', onMsg);
    w.addEventListener('error', onErr);
    const req: LoadRequest = { id, name, data, opts };
    w.postMessage(req);
  });
}
