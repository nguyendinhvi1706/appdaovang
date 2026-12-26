import { Logger } from '@nestjs/common';
import { ComputeService } from '../compute/compute.service';
import { pack } from '../compute/pack';
import { MacroService, SeriesPoint } from '../market/macro.service';
import { MarketService } from '../market/market.service';
import { PrismaService } from '../prisma/prisma.service';
import { aggregate, BtResult, evaluateOutcome } from './thesis-backtest';
import { ThesisDesk } from './thesis-desk';

/** Kiểm chứng bảng điểm luận điểm: backtest 2 năm chạy nền, và nhật ký ghi mỗi ngày một bản chụp để chấm về sau */
export class ThesisLab {
  private readonly logger = new Logger(ThesisLab.name);
  constructor(private prisma: PrismaService, private market: MarketService, private macro: MacroService, private compute: ComputeService, private desk: ThesisDesk) {}

  private btJob: { status: 'idle' | 'running' | 'done' | 'error'; step: string; progress: number; startedAt?: string; finishedAt?: string; error?: string } = { status: 'idle', step: '', progress: 0 };

  async status() {
    const row = await this.prisma.appSetting.findUnique({ where: { key: 'thesis-backtest:result' } }).catch(() => null);
    let result: (BtResult & { ranAt: string }) | null = null;
    if (row) { try { result = JSON.parse(row.value); } catch { /* bỏ qua */ } }
    return { job: this.btJob, result };
  }

  /** Chạy nền (vài phút): tải ~2 năm dữ liệu rồi chấm lại từng ngày. Gọi lại khi đang chạy chỉ trả trạng thái. */
  start() {
    if (this.btJob.status === 'running') return { job: this.btJob };
    this.btJob = { status: 'running', step: 'Bắt đầu', progress: 0, startedAt: new Date().toISOString() };
    this.run().catch((e) => {
      this.btJob = { ...this.btJob, status: 'error', error: String(e?.message ?? e), finishedAt: new Date().toISOString() };
      this.logger.error(`Backtest bảng điểm lỗi: ${e?.message ?? e}`);
    });
    return { job: this.btJob };
  }

  private async run() {
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const step = (s: string) => { this.btJob.step = s; this.logger.log(`[backtest] ${s}`); };
    if (!this.macro.fredConfigured) throw new Error('Chưa có FRED_API_KEY');

    // Tải có kiểm tra: thiếu dữ liệu (thường do giới hạn 8 lần gọi/phút) → nghỉ 65s rồi tải lại (đổi khoá
    // cache để không dùng lại bản thiếu); vẫn thiếu thì dừng hẳn — không ra kết quả sai mà không ai biết.
    const deep = async (sym: string, tf: '1h' | '4h' | '1d', bars: number, min: number) => {
      for (let k = 0; k < 3; k++) {
        const cs = await this.market.deepCandles(sym, tf, bars + k);
        if (cs.length >= min) return cs;
        this.logger.warn(`[backtest] ${sym} ${tf} chỉ có ${cs.length} nến (cần ≥ ${min}) — thử lại sau 65s`);
        step(`${sym} ${tf} tải thiếu (${cs.length} nến) — chờ 65s rồi tải lại`);
        await pause(65_000);
      }
      throw new Error(`Không tải đủ dữ liệu ${sym} ${tf} sau 3 lần — thử lại sau ít phút.`);
    };
    step('Tải nến H1 vàng (~2 năm, 3 trang)');
    const h1 = await deep('XAUUSD', '1h', 13000, 11500);
    await pause(9_000);
    step('Tải nến H4 vàng');
    const h4 = await deep('XAUUSD', '4h', 3600, 3000);
    await pause(9_000);
    step('Tải nến D1 vàng');
    const d1 = await deep('XAUUSD', '1d', 900, 600);
    step('Tải lợi suất 2Y và lợi suất thực 10Y từ FRED');
    const [y2, real10] = await Promise.all([this.macro.fredHistory('DGS2', 900), this.macro.fredHistory('DFII10', 900)]);

    // DXY: tính lại từ 6 cặp tiền D1
    const closes: Record<string, Map<string, number>> = {};
    for (const [s] of MacroService.DXY_W) {
      await pause(9_000);
      step(`Tải ${s} D1 để tính DXY`);
      const cs = await deep(s, '1d', 900, 600);
      closes[s] = new Map<string, number>(cs.map((c): [string, number] => [new Date(c.time * 1000).toISOString().slice(0, 10), c.close]));
    }
    const dxy: SeriesPoint[] = [...closes.EURUSD.keys()].sort()
      .filter((d) => MacroService.DXY_W.every(([s]) => closes[s].has(d)))
      .map((d) => ({ date: d, value: MacroService.dxyFrom(Object.fromEntries(MacroService.DXY_W.map(([s]) => [s, closes[s].get(d)!])))! }))
      .filter((p) => p.value);
    if (dxy.length < 400) throw new Error(`Chuỗi DXY chỉ có ${dxy.length} phiên (cần ≥ 400) — thử lại sau ít phút.`);

    step(`Chấm điểm lại từng ngày (H1 ${h1.length} nến, D1 ${d1.length}, DXY ${dxy.length} phiên)`);
    const data = () => ({ h1: pack(h1), h4: pack(h4), d1: pack(d1), y2, real10, dxy });
    const onProgress = (part: number) => { this.btJob.progress = Math.round(part * 100); };
    const result = await this.compute.run('thesis', data(), { onProgress });
    step('Mô phỏng setup "Theo luận điểm" từng giờ (quét + CHoCH → entry/SL/TP)');
    this.btJob.progress = 0;
    const setups = await this.compute.run('setups', data(), { onProgress });
    const value = JSON.stringify({ ...result, setups, ranAt: new Date().toISOString(), data: { h1: h1.length, h4: h4.length, d1: d1.length, y2: y2.length, real10: real10.length, dxy: dxy.length } });
    await this.prisma.appSetting.upsert({ where: { key: 'thesis-backtest:result' }, create: { key: 'thesis-backtest:result', value }, update: { value } });
    this.btJob = { ...this.btJob, status: 'done', step: 'Xong', progress: 100, finishedAt: new Date().toISOString() };
  }

  // ---- Nhật ký forward test: mỗi ngày giao dịch lúc ≥ 06:30 UTC (13:30 giờ VN) lưu 1 bản chụp ----
  private lastLogDate: string | null = null;

  async tick() {
    const now = new Date();
    const wd = now.getUTCDay();
    const today = now.toISOString().slice(0, 10);
    if (wd === 0 || wd === 6) return; // cuối tuần thị trường đóng
    if (now.getUTCHours() * 60 + now.getUTCMinutes() < 6 * 60 + 30) return;
    if (this.lastLogDate === today) return; // RAM: không chạm DB khi đã ghi hôm nay
    const users = await this.prisma.user.findMany({ select: { id: true } });
    for (const u of users) {
      try {
        const t = await this.desk.thesis(u.id, 'XAUUSD');
        await this.prisma.thesisLog.upsert({
          where: { userId_symbol_tradeDate: { userId: u.id, symbol: 'XAUUSD', tradeDate: today } },
          create: {
            userId: u.id, symbol: 'XAUUSD', tradeDate: today, price: t.price, dir: t.dir, score: t.score, grade: t.grade,
            standAside: t.mustStandAside, invalidation: t.plan?.invalidation ?? null, target: t.plan?.target ?? null,
            factors: t.factors.map((f) => ({ key: f.key, state: f.state, score: f.score })) as any,
          },
          update: {}, // đã có bản chụp hôm nay → giữ nguyên (không ghi đè bằng dữ liệu muộn hơn)
        });
      } catch (e) {
        this.logger.warn(`Nhật ký luận điểm (${u.id}): ${(e as Error).message}`);
      }
    }
    await this.resolve().catch((e) => this.logger.warn(`Chấm nhật ký: ${e?.message ?? e}`));
    this.lastLogDate = today;
    this.logger.log(`Đã ghi nhật ký luận điểm ngày ${today} cho ${users.length} người dùng`);
  }

  /** Chấm các bản chụp đủ 1/3/5 ngày giao dịch bằng nến H1 (500 nến ≈ 3 tuần, đủ cho 5 ngày) */
  private async resolve() {
    const pending = await this.prisma.thesisLog.findMany({ where: { resolvedAt: null }, take: 200 });
    if (!pending.length) return;
    const h1 = await this.market.candles('XAUUSD', '1h');
    for (const l of pending) {
      const T = Math.floor(l.createdAt.getTime() / 1000);
      const ev = evaluateOutcome(h1, T, l.price, (l.dir as any) ?? null, l.invalidation, l.target);
      await this.prisma.thesisLog.update({
        where: { id: l.id },
        data: { ret1: ev.ret1, ret3: ev.ret3, ret5: ev.ret5, outcome: ev.outcome, resolvedAt: ev.complete ? new Date() : null },
      });
    }
  }

  async log(userId: string) {
    const logs = await this.prisma.thesisLog.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 120 });
    const done = logs.filter((l) => l.ret5 != null);
    const grades = ['MẠNH', 'TRUNG BÌNH', 'KHÔNG CÓ LUẬN ĐIỂM'];
    const byGrade = Object.fromEntries(grades.map((g) => [g, aggregate(done.filter((l) => l.grade === g && !l.standAside) as any)]));
    const traded = aggregate(done.filter((l) => l.grade !== 'KHÔNG CÓ LUẬN ĐIỂM' && !l.standAside) as any);
    return { logs: logs.slice(0, 40), total: logs.length, resolved: done.length, byGrade, traded };
  }
}
