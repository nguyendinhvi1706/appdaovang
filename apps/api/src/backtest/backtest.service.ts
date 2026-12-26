import { HttpException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ComputeService, RunOptions, Stopped } from '../compute/compute.service';
import { pack } from '../compute/pack';
import { DataService } from '../data/data.service';
import { MarketService } from '../market/market.service';
import { RunBacktestDto } from './backtest.dto';
import { Trade } from './backtest.engine';
import { costsOf } from './costs';

/** TAI: đang tải nến, CHO: chờ lượt khác tính xong, TINH: đang tính */
type State = 'TAI' | 'CHO' | 'TINH' | 'XONG' | 'LOI' | 'DUNG';
type Job = { id: string; userId: string; state: State; progress: number; at: number; error?: string; result?: unknown; stop: AbortController };

const KEEP_MS = 60 * 60_000, KEEP_RESULTS = 5;
/** Nhiều hơn mức này thì không gửi hết về trình duyệt, điện thoại vẽ không nổi. Thống kê vẫn tính trên toàn bộ lệnh. */
const SHOW_TRADES = 300, SHOW_POINTS = 1500;
/** Tải từ nguồn giá thì tối đa chừng này nến, đọc từ kho thì không giới hạn */
const MAX_REMOTE = 50_000, LONG_RUN = 100_000;
const active = (j: Job) => ['TAI', 'CHO', 'TINH'].includes(j.state);

@Injectable()
export class BacktestService {
  private readonly log = new Logger(BacktestService.name);
  private jobs = new Map<string, Job>();
  constructor(private market: MarketService, private compute: ComputeService, private data: DataService) {}

  /** Bắt đầu một lượt chạy nền. Mỗi người một lượt: bấm chạy lần nữa thì bỏ lượt cũ. */
  start(userId: string, dto: RunBacktestDto) {
    for (const j of this.jobs.values()) if (j.userId === userId && active(j)) this.cancel(userId, j.id);
    this.prune();
    const job: Job = { id: randomUUID(), userId, state: 'TAI', progress: 0, at: Date.now(), stop: new AbortController() };
    this.jobs.set(job.id, job);
    this.run(dto, {
      signal: job.stop.signal,
      onPage: (p) => { job.progress = p; },
      onQueue: () => { job.state = 'CHO'; job.progress = 0; },
      onStart: () => { job.state = 'TINH'; },
      onProgress: (p) => { job.progress = p; },
    }).then((r) => { job.result = r; job.state = 'XONG'; job.progress = 1; }, (e) => {
      job.state = e instanceof Stopped ? 'DUNG' : 'LOI';
      job.error = e instanceof HttpException || e instanceof Stopped ? e.message : 'Có lỗi khi tính. Thử chạy lại.';
      if (job.state === 'LOI') this.log.warn(`Backtest ${dto.strategy} ${dto.interval} lỗi: ${e?.message ?? e}`);
    });
    return this.view(job);
  }

  get(userId: string, id: string) {
    const job = this.jobs.get(id);
    if (!job || job.userId !== userId) throw new NotFoundException('Không còn lượt chạy này vì máy chủ vừa khởi động lại. Bấm chạy lại.');
    return this.view(job);
  }

  cancel(userId: string, id: string) {
    const job = this.jobs.get(id);
    if (job && job.userId === userId && active(job)) { job.state = 'DUNG'; job.stop.abort(); }
    return { ok: true };
  }

  private view({ id, state, progress, error, result }: Job) {
    return { id, state, progress: Math.round(progress * 100), error, result };
  }

  /** Kết quả giữ trong RAM nên phải bỏ bớt lượt cũ */
  private prune() {
    const done = [...this.jobs.values()].filter((j) => !active(j)).sort((a, b) => b.at - a.at);
    done.forEach((j, i) => { if (i >= KEEP_RESULTS - 1 || Date.now() - j.at > KEEP_MS) this.jobs.delete(j.id); });
  }

  /** Tải nến rồi tính ở luồng riêng. Gọi thẳng thì chờ tới khi xong (web phiên bản cũ dùng cách này). */
  async run(dto: RunBacktestDto, opts: RunOptions & { onPage?: (part: number) => void; onQueue?: () => void } = {}) {
    // Dữ liệu SÂU (nhiều tháng/năm) thay vì 500 nến: cỡ mẫu nhỏ là lý do khiến mọi kết quả backtest
    // trước đây vô nghĩa về mặt thống kê (2-9 lệnh mỗi lần chạy, khoảng tin cậy chứa cả số 0).
    // Vàng thì đọc từ kho nến, mã khác hoặc kho chưa sẵn sàng thì tải từ nguồn giá.
    const n = dto.maxBars ?? 20000, stored = await this.data.forBacktest(dto.symbol, dto.interval, n);
    const candles = stored ? null : await this.market.deepCandles(dto.symbol, dto.interval, Math.min(n, MAX_REMOTE), opts.onPage);
    if (candles && candles.length < 60) {
      throw new ServiceUnavailableException(`Không đủ dữ liệu nến cho ${dto.symbol} (${dto.interval}).`);
    }
    opts.onQueue?.();
    const costs = costsOf(dto.symbol), cfg = { ...dto, costs };
    const { data, ...result } = await this.compute.run('backtest', stored ? { ...stored, interval: dto.interval, maxBars: n, cfg } : { candles: pack(candles!), cfg },
      { ...opts, ...(n > LONG_RUN ? { limitMs: 40 * 60_000 } : {}) });
    const { from, to, price } = data;

    // ---- Kiểm chứng ngoài mẫu: chia đôi theo THỜI GIAN ----
    // Đây là hàng rào chống tự lừa mình quan trọng nhất. Nếu một chiến lược (hoặc một lần "điều
    // chỉnh tham số") chỉ ăn may trên dữ liệu quá khứ, nó sẽ đẹp ở nửa đầu và sụp ở nửa sau. Lợi thế
    // thật thì phải xuất hiện ở CẢ HAI nửa. Chỉ nhìn kết quả tổng là cách chắc chắn để bị đánh lừa.
    const mid = from + (to - from) / 2;
    const half = (list: Trade[]) => {
      if (list.length < 2) return { trades: list.length, winRate: 0, expectancyR: 0, profitFactor: null as number | null };
      const w = list.filter((t) => t.r > 0);
      const gp = w.reduce((s, t) => s + t.pnl, 0);
      const gl = Math.abs(list.filter((t) => t.r <= 0).reduce((s, t) => s + t.pnl, 0));
      return {
        trades: list.length,
        winRate: +((w.length / list.length) * 100).toFixed(1),
        expectancyR: +(list.reduce((s, t) => s + t.r, 0) / list.length).toFixed(3),
        profitFactor: gl > 0 ? +(gp / gl).toFixed(2) : null,
      };
    };

    return {
      config: { ...dto }, // để mở lại trang vẫn biết kết quả này của cấu hình nào
      symbol: dto.symbol.toUpperCase(),
      interval: dto.interval,
      candleCount: data.count,
      source: stored ? 'kho' : 'nguon',
      periodDays: Math.round((to - from) / 86400),
      periodFrom: from,
      periodTo: to,
      candles: data.tail, // biểu đồ chỉ cần đoạn cuối, thống kê vẫn tính trên toàn bộ
      split: { firstHalf: half(result.trades.filter((t) => t.entryTime < mid)), secondHalf: half(result.trades.filter((t) => t.entryTime >= mid)) },
      // Phí quy ra giá hiện tại, để hiện cho người dùng
      costs: { spread: costs.spreadBp * 1e-4 * price, slip: costs.slipBp * 1e-4 * price },
      ...result,
      trades: result.trades.slice(-SHOW_TRADES),
      equity: thin(result.equity, SHOW_POINTS),
    };
  }
}

/** Bớt điểm trên đường vốn, luôn giữ điểm đầu và điểm cuối */
function thin<T>(list: T[], max: number): T[] {
  if (list.length <= max) return list;
  const step = (list.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => list[Math.round(i * step)]);
}
