import { ConflictException, HttpException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import type { EvalRun, ModelVersion, Prisma } from '@prisma/client';
import { publicError } from '../common/public-error';
import { ComputeService, Stopped } from '../compute/compute.service';
import { ny } from '../daily/us-open';
import { DAY, dayOf, isOpen, lastClosed, sessionsBack } from '../data/calendar';
import { DataService } from '../data/data.service';
import { PrismaService } from '../prisma/prisma.service';
import { forecastCsv, ruleCsv } from './csv';
import type { Evaluation, Scored } from './evaluate';
import { Forecast, forecastOf, Live, liveOf } from './forecast';
import { judge, Verdict } from './judge';
import { keyOf, Model } from './model';
import { ACTIVE, MODELS, PEEKED, printOf } from './registry';
import type { Row } from './score';
import { GAP, SPLITS } from './split';
import { DATA_TO, dayNo, worldOf } from './world';

const CODE = (process.env.RENDER_GIT_COMMIT ?? 'local').slice(0, 7), MANUAL = 3, RETRY = 30 * 60_000;
/** Sổ ghi những lần tự chấm bị đứt ngang, và đứt mấy lần thì thôi */
const CUT = 'models:cut', MAX_CUT = 3;
/** Điểm chạy thật tính trên nhiều nhất chừng này phiên gần đây, để mỗi lần tính chỉ phải mở vài khối nến */
const LIVE_MAX = 250, LOOK = 75;
const COLUMNS = { id: true, body: true, times: true, createdAt: true, lastAt: true } as const;
const vnDay = (t: number) => new Date(t + 7 * 3600_000).toISOString().slice(0, 10);

/** Phần của một lần chấm được lưu lại. rows nằm cột riêng vì nặng, chỉ đọc khi xuất CSV. */
type Body = Omit<Scored, 'rows'> & { self: Evaluation['self']; data: Evaluation['data'] };
/** first: chấm lần đầu. at: lần gần nhất. same: mọi lần chấm đều ra y hệt nhau. */
type Kept = { id: string; at: Date; first: Date; times: number; same: boolean; body: Body };
type Job = { by: 'TU_DONG' | 'TAY'; startedAt: number; part: number };

/**
 * Chấm các mô hình trên kho nến và giữ sổ điểm. Bản nào chưa có điểm thì tự chấm một lần lúc máy chủ rảnh, tính ở luồng riêng.
 * Chỉ đọc nến và ghi hai bảng của mình, không có đường nào tới lệnh hay bot. Sổ điểm nằm trong RAM nên mở trang không đánh thức database.
 */
@Injectable()
export class EvaluationService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(EvaluationService.name);
  private timers: NodeJS.Timeout[] = [];
  private ready: Promise<void> | null = null;
  private kept = new Map<string, Kept>(); // bản nào có điểm nào, chỉ giữ lần chấm mới nhất
  private opened = new Map<string, Set<string>>(); // những công thức đã được xem điểm kiểm thử, kể cả bản sau này bị bỏ
  private job: Job | null = null;
  private error: string | null = null;
  private wait = 0;
  private fails = 0;
  private hand: number[] = []; // giờ của những lần bấm tay
  private near: { key: string; closed: ReturnType<typeof worldOf> } | null = null;

  constructor(private prisma: PrismaService, private data: DataService, private compute: ComputeService) {}

  onApplicationBootstrap() {
    const run = () => this.tick().catch((e) => this.log.warn(e?.message ?? e));
    // Để máy chủ khởi động xong, kho nến mở xong và agent chạy xong lượt đầu rồi mới tới việc nặng này
    this.timers = [setTimeout(() => { run(); this.timers.push(setInterval(run, 60_000)); }, 4 * 60_000)];
  }
  onModuleDestroy() { this.timers.forEach((t) => clearInterval(t)); }

  private restore(): Promise<void> {
    return (this.ready ??= (async () => {
      const rows = await this.prisma.evalRun.findMany({ orderBy: { lastAt: 'asc' }, select: { ...COLUMNS, version: true } });
      this.kept = new Map(); this.opened = new Map();
      for (const r of rows) { this.open(r.version); this.remember(r); }
    })().catch((e) => { this.ready = null; throw e; }));
  }
  private open(v: { name: string; version: string; hash: string }) { this.opened.set(v.name, (this.opened.get(v.name) ?? new Set()).add(`${v.version}:${v.hash}`)); }
  /** Tập kiểm thử của một mô hình đã bị mở bao nhiêu lần. Chấm lại cùng một bản không tính, vì không cho biết thêm điều gì. */
  private opens(id: string) { return (PEEKED[id] ?? 0) + (this.opened.get(id)?.size ?? 0); }
  /** Đưa vào theo thứ tự cũ tới mới, dòng sau thay dòng trước */
  private remember(r: Pick<EvalRun, 'id' | 'body' | 'times' | 'createdAt' | 'lastAt'> & { version: ModelVersion }) {
    const key = `${r.version.name}@${r.version.version}`, old = this.kept.get(key), m = MODELS.find((x) => keyOf(x) === key);
    if (!m || r.version.hash !== printOf(m)) return; // công thức đã khác thì điểm cũ không còn nói về bản này
    this.kept.set(key, { id: r.id, at: r.lastAt, first: old && old.first < r.createdAt ? old.first : r.createdAt, times: r.times, same: !old || (old.same && old.id === r.id), body: r.body as unknown as Body });
  }
  private get missing() { return MODELS.filter((m) => !this.kept.has(keyOf(m))); }

  /** Quanh giờ ra lệnh phiên Mỹ và hai giờ agent chạy thì không làm việc nặng, vì cả máy chủ chỉ có một phần mười CPU */
  private busy(now: number): string | null {
    const m = ny(now).min, vn = ((now + 7 * 3600) % DAY) / 60;
    if (!isOpen(now)) return null;
    if (m >= 555 && m < 660) return 'Đang quanh giờ ra lệnh phiên Mỹ, máy chủ dành sức cho lệnh. Chấm lại sau 11 giờ sáng New York.';
    return (vn >= 805 && vn < 830) || (vn >= 1255 && vn < 1280) ? 'Các agent sắp chạy hoặc đang chạy. Thử lại sau 20 phút.' : null;
  }

  private async tick() {
    if (this.job || Date.now() < this.wait) return;
    await this.restore();
    if (!this.missing.length || this.busy(Date.now() / 1000)) return;
    if (!(await this.data.hasHistory())) { this.wait = Date.now() + 5 * 60_000; return; } // kho chưa nạp xong hoặc đang tắt
    // Ghi sổ trước khi chấm. Nếu chính việc này làm máy chủ hết bộ nhớ và bị tắt ngang thì phải biết đường dừng, đừng tắt đi bật lại cả ngày.
    const what = this.missing.map((m) => `${keyOf(m)}:${printOf(m)}`).join(' '), old = (await this.prisma.appSetting.findUnique({ where: { key: CUT } }))?.value.split('|'), n = old?.[0] === what ? +old[1] : 0;
    if (n >= MAX_CUT) { this.wait = Infinity; this.error = `Tự chấm ${n} lần đều bị đứt giữa chừng, có thể vì máy chủ thiếu bộ nhớ. Bấm Chấm lại để thử lần nữa.`; return; }
    await this.note(`${what}|${n + 1}`);
    if (await this.run('TU_DONG')) await this.note(`${what}|0`).catch(() => {});
  }
  private note(value: string) { return this.prisma.appSetting.upsert({ where: { key: CUT }, create: { key: CUT, value }, update: { value } }); }

  /** Chấm lại tất cả, kết quả ghi thành một dòng mới. Chấm trên cùng dữ liệu thì phải ra đúng kết quả cũ. */
  async again() {
    await this.restore();
    const now = Date.now(), no = this.busy(now / 1000);
    if (this.job) throw new ConflictException('Đang chấm, đợi xong đã.');
    if (no) throw new ConflictException(no);
    this.hand = this.hand.filter((t) => vnDay(t) === vnDay(now));
    if (this.hand.length >= MANUAL) throw new HttpException(`Hôm nay đã chấm lại đủ ${MANUAL} lần.`, 429);
    this.hand.push(now);
    this.run('TAY').catch(() => {});
    return { ok: true };
  }

  /** Trả về true khi đã chạy tới cùng, dù được hay lỗi. False: bị dừng giữa chừng vì máy chủ đang tắt. */
  private async run(by: Job['by']): Promise<boolean> {
    const job: Job = (this.job = { by, startedAt: Date.now(), part: 0 });
    this.error = null;
    try {
      const e = await this.score((x) => { job.part = x; });
      if (!e) { this.error = 'Kho nến chưa sẵn sàng nên chưa chấm được.'; return true; }
      if (e.self.missed.length) throw new Error(`Bộ dò rò rỉ bỏ sót mô hình gian lận: ${e.self.missed.join(', ')}`);
      for (const s of e.scores) { const m = MODELS.find((x) => keyOf(x) === keyOf(s))!; this.open({ name: m.id, version: m.version, hash: printOf(m) }); }
      for (const s of e.scores) await this.save(s, e, Date.now() - job.startedAt);
      this.fails = 0;
      this.log.log(`Đã chấm ${e.scores.length} mô hình sau ${((Date.now() - job.startedAt) / 1000).toFixed(0)} giây, dữ liệu ${e.data.hash}`);
    } catch (e: any) {
      if (e instanceof Stopped) return false;
      this.wait = Date.now() + Math.min(DAY * 1000, RETRY * 4 ** this.fails++); // lỗi hoài thì thử thưa dần
      this.error = publicError(String(e?.message ?? e));
      this.log.error(`Chấm mô hình lỗi: ${e?.message ?? e}`);
    } finally { this.job = null; }
    return true;
  }

  /** Đọc cả kho rồi giao luôn cho luồng riêng, ở đây không giữ lại bản nào vì mỗi bản nặng 15 MB */
  private async score(onProgress: (part: number) => void): Promise<Evaluation | null> {
    const input = await this.data.history(DATA_TO).then((raw) => raw && { ...raw, to: DATA_TO, splits: SPLITS });
    return input && this.compute.run('evaluate', input, { onProgress });
  }

  private async save({ rows, ...s }: Scored, e: Evaluation, ms: number) {
    const m = MODELS.find((x) => keyOf(x) === keyOf(s))!, key = { name: m.id, version: m.version, model: 'code', hash: printOf(m) };
    const body: Body = { ...s, self: e.self, data: e.data }, verdict = judge({ ...s, rows: [] } as Scored, this.opens(m.id)).verdict;
    const params = m.kind === 'DU_BAO' ? { heSo: m.params } : undefined, version = await this.prisma.modelVersion.upsert({ where: { name_version_model_hash: key }, create: { ...key, params }, update: {} });
    const one = { versionId: version.id, dataHash: e.data.hash, print: s.print }, row = await this.prisma.evalRun.upsert({
      where: { versionId_dataHash_print: one }, update: { times: { increment: 1 }, lastAt: new Date(Date.now()), code: CODE, ms },
      create: { ...one, dataTo: new Date(DATA_TO * 1000), opened: true, verdict, body: body as unknown as Prisma.InputJsonObject, rows: rows as Prisma.InputJsonArray, code: CODE, ms },
      select: COLUMNS,
    });
    this.remember({ ...row, version });
  }

  // ---------- Dự báo ----------
  /** Các phiên đã đóng, đủ để dự báo và chấm điểm chạy thật. Mỗi phiên mới đóng mới phải đọc lại. */
  private async closed() {
    const now = Date.now() / 1000, last = lastClosed(now).day, key = `${last}`;
    if (this.near?.key === key) return this.near.closed;
    const from = Math.max(dayOf(sessionsBack(now, LIVE_MAX + 45)), Math.min(dayNo(ACTIVE.born) - 65, dayOf(sessionsBack(now, LOOK))));
    const got = await this.data.sessions(from), closed = got ? worldOf(got.d1, got.m15) : [];
    if (closed.length && closed[closed.length - 1].day === last) this.near = { key, closed }; // phiên vừa đóng chưa đủ nến thì lần sau đọc lại
    return closed;
  }
  /** held: mô hình đang dùng bị chặn, không đạt, hoặc chạy thật kém hẳn cách đơn giản (LECH), nên không được hiện con số nó đoán */
  private async forecast(): Promise<{ next: Forecast | null; live: Live | null; held: Verdict | 'LECH' | null }> {
    const closed = await this.closed(), live = closed.length ? liveOf(closed) : null, held = this.heldBy(this.verdict(), live);
    return { next: held || !live ? null : forecastOf(closed, Date.now() / 1000, await this.data.running()), live, held };
  }

  // ---------- Cho giao diện ----------
  async overview() {
    await this.restore();
    const now = Date.now(), forecast = await this.forecast().catch((e) => { this.log.warn(`Dự báo lỗi: ${e?.message ?? e}`); return { next: null, live: null, held: null }; }), any = [...this.kept.values()].sort((a, b) => +b.at - +a.at)[0];
    return {
      now: Math.floor(now / 1000), ...forecast,
      job: this.job, error: this.error, manual: { used: this.hand.filter((t) => vnDay(t) === vnDay(now)).length, limit: MANUAL, no: this.busy(now / 1000) },
      data: any ? any.body.data : null, self: any ? any.body.self : null, splits: SPLITS, gap: GAP,
      models: [...new Set(MODELS.map((m) => m.id))].map((id) => {
        const list = MODELS.filter((m) => m.id === id), opens = this.opens(id);
        return { id, name: list[0].name, kind: list[0].kind, opens, versions: list.map((m) => this.view(m, opens)).reverse() };
      }),
    };
  }
  /** Mô hình đang dùng còn tin được không, cho phần giám sát */
  async watch(): Promise<{ held: Verdict | 'LECH' | null; live: Live | null }> {
    await this.restore();
    const verdict = this.verdict(), closed = await this.closed(), live = closed.length ? liveOf(closed) : null;
    return { live, held: this.heldBy(verdict, live) };
  }
  private verdict() { const k = this.kept.get(keyOf(ACTIVE)); return k && judge({ ...k.body, rows: [] } as unknown as Scored, this.opens(ACTIVE.id)).verdict; }
  private heldBy(v: Verdict | undefined, live: Live | null) { return v === 'BI_CHAN' || v === 'KEM' ? v : live?.brake.stop ? ('LECH' as const) : null; }
  private view(m: Model, opens: number) {
    const k = this.kept.get(keyOf(m)), base = { version: m.version, how: m.how, tried: m.tried, born: m.born, active: m === ACTIVE || m.kind === 'LUAT' };
    if (!k) return { ...base, score: null };
    const { self: _, data: __, print, params: ___, ...body } = k.body as Body & { params?: unknown }, { verdict, luck } = judge({ ...k.body, rows: [] } as unknown as Scored, opens), info = { at: k.at, first: k.first, times: k.times, same: k.same, print, verdict, luck };
    // Có dấu hiệu nhìn trước thì chỉ được hiện lý do, không được hiện điểm
    return { ...base, score: verdict === 'BI_CHAN' ? { ...info, probes: body.probes } : { ...info, ...body } };
  }

  async csv(id: string): Promise<string> {
    await this.restore();
    const list = MODELS.filter((m) => m.id === id && this.kept.has(keyOf(m)) && this.kept.get(keyOf(m))!.body.probes.every((p) => p.pass));
    if (!list.length) throw new NotFoundException('Mô hình này chưa có điểm để xuất.');
    const got = new Map((await this.prisma.evalRun.findMany({ where: { id: { in: list.map((m) => this.kept.get(keyOf(m))!.id) } }, select: { id: true, rows: true } })).map((r) => [r.id, r.rows as Row[]]));
    const rows = list.map((m) => ({ version: m.version, rows: got.get(this.kept.get(keyOf(m))!.id) ?? [] }));
    return list[0].kind === 'LUAT' ? ruleCsv(rows[rows.length - 1].rows) : forecastCsv(rows);
  }

  /** Tóm tắt cho /api/health, chỉ đọc RAM */
  brief() {
    return { dangCham: this.job ? `${Math.round(this.job.part * 100)}%` : null, loi: this.error, ban: Object.fromEntries([...this.kept].map(([k, v]) => [k, `${judge({ ...v.body, rows: [] } as unknown as Scored, this.opens(k.split('@')[0])).verdict satisfies Verdict} ${v.body.kind === 'LUAT' ? `${(v.body as any).all.mine.n} lenh ${(v.body as any).all.mine.sum}R` : `${v.body.edge.gain}%`} x${v.times}`])) };
  }
}
