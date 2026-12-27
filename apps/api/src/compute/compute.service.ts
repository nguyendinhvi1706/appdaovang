import { HttpException, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { extname, join } from 'path';
import { Worker } from 'worker_threads';
import type { Input, Kind, Output } from './jobs';

const FILE = join(__dirname, `worker${extname(__filename)}`);
const LIMIT_MS = 15 * 60_000, MAX_WAITING = 6;
/** Máy chủ Render miễn phí có 512 MB và app đã dùng khoảng 150 MB. Tính quá tay thì chỉ luồng này chết, app vẫn sống. */
const MEMORY_MB = 200;
/** Vùng nhớ cho số liệu mới tạo. Để mặc định thì tốn thêm khoảng 30 MB, còn dưới 24 MB thì các chiến lược Setup chạy chậm gấp đôi. */
const YOUNG_MB = 24;

export type RunOptions = { onStart?: () => void; onProgress?: (part: number) => void; signal?: AbortSignal; limitMs?: number };
export class Stopped extends Error {}

type Task = RunOptions & { kind: Kind; input: any; done: (r: any) => void; fail: (e: Error) => void };

/**
 * Chạy phép tính nặng ở luồng riêng, mỗi lúc một lượt. Máy chủ chỉ có một phần mười CPU: tính ngay trên luồng chính thì
 * cả app đứng vài phút, lệnh phiên Mỹ cũng bị báo trễ.
 */
@Injectable()
export class ComputeService implements OnModuleDestroy {
  private readonly log = new Logger('Compute');
  private queue: Task[] = [];
  private running: { task: Task; stop: (e: Error) => void } | null = null;

  run<K extends Kind>(kind: K, input: Input<K>, opts: RunOptions = {}): Promise<Output<K>> {
    return new Promise((done, fail) => {
      if (opts.signal?.aborted) return fail(new Stopped('Đã dừng'));
      if (this.queue.length >= MAX_WAITING) return fail(new HttpException('Đang có nhiều lượt tính chờ sẵn. Thử lại sau ít phút.', 429));
      const task: Task = { ...opts, kind, input, done, fail };
      opts.signal?.addEventListener('abort', () => this.cancel(task), { once: true });
      this.queue.push(task);
      this.next();
    });
  }

  private cancel(task: Task) {
    if (this.running?.task === task) return this.running.stop(new Stopped('Đã dừng'));
    const i = this.queue.indexOf(task);
    if (i >= 0) { this.queue.splice(i, 1); task.fail(new Stopped('Đã dừng')); }
  }

  private next() {
    if (this.running) return;
    const task = this.queue.shift();
    if (!task) return;
    const { kind, input } = task, limit = task.limitMs ?? LIMIT_MS, from = Date.now();
    // Chuyển hẳn mảng lớn sang luồng kia thay vì chép thêm một bản
    const buffers = Object.values(input).filter((x): x is Float64Array | Uint8Array => x instanceof Float64Array || (x instanceof Uint8Array && x.byteLength === x.buffer.byteLength)).map((x) => x.buffer as ArrayBuffer);
    const worker = new Worker(FILE, { workerData: { kind, input }, transferList: buffers, resourceLimits: { maxOldGenerationSizeMb: MEMORY_MB, maxYoungGenerationSizeMb: YOUNG_MB }, env: {} });
    task.input = null; // luồng kia đã có bản riêng, giữ thêm ở đây chỉ tốn chỗ
    let ended = false;
    const end = (act: () => void) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      this.running = null;
      worker.terminate().catch(() => {});
      act();
      this.next();
    };
    const stop = (e: Error) => end(() => task.fail(e));
    const timer = setTimeout(() => {
      this.log.warn(`${kind} chạy quá ${limit / 60_000} phút, đã dừng`);
      stop(new HttpException(`Tính quá ${Math.round(limit / 60_000)} phút nên đã dừng. Chọn ít nến hơn rồi chạy lại.`, 408));
    }, limit);
    this.running = { task, stop };
    worker.on('online', () => task.onStart?.());
    worker.on('message', (m: { progress?: number; result?: any }) => {
      if (m.progress != null) return void task.onProgress?.(m.progress);
      this.log.log(`${kind} xong sau ${((Date.now() - from) / 1000).toFixed(1)} giây`);
      end(() => task.done(m.result));
    });
    worker.on('error', (e: any) => {
      this.log.error(`${kind} lỗi: ${e?.message ?? e}`);
      stop(e?.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new HttpException('Nhiều dữ liệu quá, máy chủ không đủ bộ nhớ. Chọn ít nến hơn rồi chạy lại.', 413) : new Error(e?.message ?? 'Lỗi khi tính'));
    });
    worker.on('exit', () => stop(new Error('Luồng tính dừng đột ngột')));
  }

  onModuleDestroy() {
    const e = new Stopped('Máy chủ đang khởi động lại');
    for (const t of this.queue.splice(0)) t.fail(e);
    this.running?.stop(e);
  }
}
