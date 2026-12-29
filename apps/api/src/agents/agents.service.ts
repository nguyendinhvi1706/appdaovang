import { ConflictException, HttpException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import type { AgentRun, AgentStep, AnalysisReport, ModelVersion, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { MEASURED } from '../analysis/measured';
import type { Analysis } from '../analysis/types';
import { publicError } from '../common/public-error';
import { DAY } from '../data/calendar';
import { DataService } from '../data/data.service';
import { CalEvent, MacroService } from '../market/macro.service';
import { MarketService } from '../market/market.service';
import { PrismaService } from '../prisma/prisma.service';
import type { AgentId, StepLog } from './agent';
import { AgentBrain, DAILY_CALLS } from './brain';
import { DataAgent } from './data.agent';
import { Agents, orchestrate, ORDER, RunResult } from './orchestrator';
import { PROMPT_HASH, PROMPT_VERSION } from './prompts';
import type { Line } from './history.service';
import type { Report } from './report';
import { ReportAgent } from './report.agent';
import { ResearchAgent } from './research.agent';
import { ReviewAgent } from './review.agent';
import { attemptOf, currentSlot, nextSlot, restUntil, vnDay } from './schedule';
import { TechnicalAgent } from './technical.agent';
import { eventRows, statusRows } from './today';
import { ValidationAgent, ValidationOut } from './validation.agent';

const OFF = 'agents:off', VERSION = (process.env.RENDER_GIT_COMMIT ?? 'local').slice(0, 7);
/** Trần thời gian của cả lượt, và số lượt bấm tay mỗi ngày */
const RUN_MS = 5 * 60_000, MANUAL = 3;
/** Lượt ghi "đang chạy" mà lâu hơn chừng này thì máy chủ chạy nó đã tắt ngang */
const DEAD_MS = RUN_MS + 60_000;
const SHOWN = 30, FORGET_DAYS = 180;
/** Một lượt gọi AI nhiều nhất ba lần: một cho tin, hai cho báo cáo */
const ONE_RUN = 3;
/** Số báo cáo giữ trong RAM, và số báo cáo cũ hiện ở trang Hôm nay */
const KEPT = 14, OLDER = 5;
/** Lịch tin chưa về trong chừng này thì hiện bản đang có, để trang Hôm nay không phải đợi */
const CALENDAR_WAIT = 2500;
const hm = (t: number) => new Date((t + 7 * 3600) * 1000).toISOString().slice(11, 16);

type Trigger = 'LICH' | 'TAY' | 'DAU';
type StepRow = Omit<AgentStep, 'id' | 'runId' | 'startedAt'> & { startedAt: Date };
type Detail = { run: AgentRun; steps: StepRow[] };
type Running = { id: string; trigger: Trigger; startedAt: number; agent: AgentId | null; done: number };
/** calls, tokens: lượng AI cả lượt đã dùng. version, model: bản lời dặn và model đã viết. */
type Kept = { id: string; createdAt: Date; verdict: string; calls: number; tokens: number; version: string; model: string; body: Report };

/**
 * Chạy các agent theo lịch hoặc khi có người bấm, ghi nhật ký và báo cáo. Chỉ đọc giá, vĩ mô, tin tức và ghi bốn bảng của mình.
 * Các lượt và báo cáo gần đây nằm trong RAM, nên mở trang Hôm nay, trang Agent hay hỏi giờ chạy mỗi phút đều không đánh thức database.
 */
@Injectable()
export class AgentsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(AgentsService.name);
  private timers: NodeJS.Timeout[] = [];
  private ready: Promise<void> | null = null;
  private off = false;
  private rows: AgentRun[] = []; // mới nhất trước
  private last: Detail | null = null; // lượt gần nhất chạy xong
  private running: Running | null = null;
  private reports: Kept[] = []; // mới nhất trước
  private week: CalEvent[] | null = null;
  private warming = false;
  /** Sổ lịch sử gắn vào hai chỗ này: có báo cáo mới thì chép thêm một dòng, và cho biết phần nhận định có đang bị phanh không */
  onReport: (l: Line) => void = () => {};
  doubt: () => string | null = () => null;
  readonly brain = new AgentBrain();
  readonly agents: Agents;

  constructor(private prisma: PrismaService, private data: DataService, private macro: MacroService, private market: MarketService) {
    this.agents = {
      data: new DataAgent({ closed: (until, n) => data.closed(until, n), cross: () => data.cross(), macro: () => macro.snapshot() }),
      technical: new TechnicalAgent(), research: new ResearchAgent({ news: () => market.news() }, this.brain),
      validation: new ValidationAgent(), report: new ReportAgent(this.brain), review: new ReviewAgent(),
    };
  }

  onApplicationBootstrap() {
    const run = () => this.tick().catch((e) => this.log.warn(e?.message ?? e));
    // Sau 90 giây thì kho nến đã mở xong và chỉ số đô la đã tính xong, lượt đầu mới có đủ số liệu
    this.timers = [setTimeout(() => { run(); this.timers.push(setInterval(run, 60_000)); }, 90_000)];
  }
  onModuleDestroy() { this.timers.forEach((t) => clearInterval(t)); }

  private restore(): Promise<void> {
    return (this.ready ??= (async () => {
      const midnight = new Date(Date.parse(`${vnDay(Date.now() / 1000)}T00:00:00Z`) - 7 * 3600_000);
      const [off, rows, last, reports, asked] = await Promise.all([
        this.prisma.appSetting.findMany({ where: { key: { in: [OFF] } } }),
        this.prisma.agentRun.findMany({ orderBy: { startedAt: 'desc' }, take: SHOWN }),
        this.prisma.agentRun.findFirst({ where: { status: 'XONG' }, orderBy: { startedAt: 'desc' }, include: { steps: { orderBy: { n: 'asc' } } } }),
        this.prisma.analysisReport.findMany({ orderBy: { createdAt: 'desc' }, take: KEPT, include: { version: true } }),
        this.prisma.agentStep.aggregate({ _sum: { calls: true }, where: { startedAt: { gte: midnight } } }),
      ]);
      this.off = off[0]?.value === '1';
      this.rows = rows;
      this.reports = reports.map(kept);
      this.brain.recall(asked._sum.calls ?? 0);
      if (last) { const { steps, ...run } = last; this.last = { run, steps }; }
    })().catch((e) => { this.ready = null; throw e; }));
  }

  // ---------- Lịch ----------
  private async tick() {
    await this.restore();
    await this.sweep();
    const now = Date.now() / 1000;
    if (this.off || this.running || restUntil(now) || !this.data.settled) return; // kho nến đang nạp dở thì đợi nạp xong đã
    const slot = currentSlot(now), key = slot && attemptOf(slot, this.rows, now);
    if (key) await this.start('LICH', key).catch((e) => { if (e?.code === 'P2002') this.ready = null; else throw e; }); // máy chủ kia đã nhận mốc này: đọc lại sổ
    // Chưa có báo cáo nào, hoặc bản đang hiện do lời dặn cũ viết, thì viết luôn một bản mới. Mỗi bản code chỉ thử một lần, để hỏng thì không chạy đi chạy lại.
    // Đã có bản cũ mà hôm nay không còn đủ lượt AI cho một bài thì để tới lúc đủ, kẻo bản code viết đè lên bản AI viết.
    else if (this.reports[0]?.version !== PROMPT_VERSION && !this.rows.some((r) => r.version === VERSION || r.status === 'CHAY') && (!this.reports.length || this.brain.room(ONE_RUN))) await this.start('DAU');
  }
  /** Render có thể tắt máy chủ bất cứ lúc nào: lượt dở dang được đánh dấu lỗi, mốc giờ đó sẽ được chạy lại */
  private async sweep() {
    for (const r of this.rows) {
      if (r.status !== 'CHAY' || r.id === this.running?.id || Date.now() - +r.startedAt < DEAD_MS) continue;
      Object.assign(r, await this.prisma.agentRun.update({ where: { id: r.id }, data: { status: 'LOI', error: 'Máy chủ khởi động lại giữa chừng', endedAt: new Date() } }));
    }
  }

  // ---------- Một lượt chạy ----------
  /** Ghi tên vào sổ rồi trả mã ngay, phần còn lại chạy nền */
  private async start(trigger: Trigger, slot?: string): Promise<string> {
    if (this.running) throw new ConflictException('Đang có một lượt chạy, đợi vài giây.');
    const job: Running = (this.running = { id: '', trigger, startedAt: Date.now(), agent: null, done: 0 });
    try {
      const row = await this.prisma.agentRun.create({ data: { trigger, slot, status: 'CHAY', version: VERSION, startedAt: new Date(job.startedAt) } });
      job.id = row.id;
      this.rows.unshift(row);
      this.rows.splice(SHOWN);
      this.work(row, job).catch((e) => this.log.error(e?.message ?? e)).finally(() => { this.running = null; });
      return row.id;
    } catch (e) { this.running = null; throw e; }
  }

  private async work(row: AgentRun, job: Running) {
    const steps: StepRow[] = [], from = job.startedAt;
    const r = await orchestrate(this.agents, Math.floor(from / 1000) - 60, { // lùi một phút để nguồn giá kịp chốt nến
      deadline: from + RUN_MS,
      onStart: (agent) => { job.agent = agent; },
      onStep: async (s, n) => { job.done = n; const x = stepRow(s, n); steps.push(x); await this.safe('Ghi bước chạy', () => this.prisma.agentStep.create({ data: { ...x, runId: row.id } as Prisma.AgentStepUncheckedCreateInput })); },
    }).catch((e): RunResult => ({ ok: false, error: `Bộ điều phối: ${e?.message ?? e}`, analysis: null, research: null, validation: null, report: null, steps: [] }));
    const a = r.analysis, now = new Date();
    Object.assign(row, {
      status: r.ok ? 'XONG' : 'LOI', asOf: a && new Date(a.at * 1000), verdict: r.validation?.verdict ?? null, lean: a?.lean ?? null, level: a?.level ?? null, price: a?.price ?? null, text: a?.text ?? null,
      error: r.error, ms: +now - from, endedAt: now,
    });
    if (r.ok) this.last = { run: row, steps };
    if (r.report) await this.keep(row, r.report, steps);
    this.log.log(`Lượt ${row.trigger}${row.slot ? ` ${row.slot}` : ''}: ${r.ok ? `${row.verdict}, ${row.text}` : `lỗi ${r.error}`}, ${(row.ms! / 1000).toFixed(1)} giây${r.report ? `. Báo cáo do ${r.report.by === 'AI' ? 'AI' : 'code'} viết${r.report.reason ? ` (${r.report.reason})` : ''}` : ''}`);
    const { id, startedAt: _, slot: __, trigger: ___, version: ____, ...body } = row;
    await this.safe('Ghi kết quả lượt chạy', () => this.prisma.agentRun.update({ where: { id }, data: body }));
    if (row.trigger === 'LICH') await this.safe('Dọn nhật ký cũ', () => this.prisma.agentRun.deleteMany({ where: { startedAt: { lt: new Date(Date.now() - FORGET_DAYS * DAY * 1000) } } }));
  }
  /** Báo cáo hiện ngay từ RAM. Ghi database hỏng thì người dùng vẫn đọc được. */
  private async keep(run: AgentRun, report: Report, steps: StepRow[]) {
    const sum = (k: 'calls' | 'tokens') => steps.reduce((a, s) => a + s[k], 0), row: Kept = { id: randomUUID(), createdAt: new Date(), verdict: run.verdict!, calls: sum('calls'), tokens: sum('tokens'), version: PROMPT_VERSION, model: report.model ?? 'code', body: report };
    this.reports.unshift(row);
    this.reports.splice(KEPT);
    await this.safe('Ghi báo cáo', async () => {
      const key = { name: 'bao-cao', version: row.version, model: row.model, hash: PROMPT_HASH }, { at, price, lean, level, title, by } = report, { id, createdAt, verdict, calls, tokens } = row;
      const { id: versionId } = await this.prisma.modelVersion.upsert({ where: { name_version_model_hash: key }, create: key, update: {} });
      await this.prisma.analysisReport.create({ data: { id, createdAt, runId: run.id, versionId, by, asOf: new Date(at * 1000), price, lean, level, text: title, verdict, body: report as unknown as Prisma.InputJsonObject, calls, tokens } });
      this.onReport({ id, createdAt, runId: run.id, by, asOf: new Date(at * 1000), price, lean, level, text: title, verdict, calls, tokens, ret1: null, ret3: null, ret5: null, outcome: null, resolvedAt: null, version: row.version, model: row.model });
    });
  }
  /** Ghi hỏng thì thử lại một lần rồi thôi: kết quả vẫn còn trong RAM, không để nhật ký làm hỏng lượt chạy */
  private async safe(what: string, fn: () => Promise<unknown>) {
    for (let i = 0; ; i++) try { await fn(); return; } catch (e: any) {
      if (i) return void this.log.warn(`${what}: ${e?.message ?? e}`);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  // ---------- Cho giao diện ----------
  private usedToday(now: number) { return this.rows.filter((r) => r.trigger === 'TAY' && r.status !== 'LOI' && vnDay(+r.startedAt / 1000) === vnDay(now)).length; }

  async runNow() {
    await this.restore();
    const now = Date.now() / 1000, rest = restUntil(now);
    if (this.off) throw new ConflictException('Agent đang tắt. Bật lại rồi chạy.');
    if (rest) throw new ConflictException(`Agent nghỉ quanh giờ ra lệnh phiên Mỹ. Chạy lại được từ ${hm(rest)}.`);
    if (this.usedToday(now) >= MANUAL) throw new HttpException(`Hôm nay đã chạy tay đủ ${MANUAL} lượt. Lượt theo lịch vẫn chạy bình thường.`, 429);
    return { id: await this.start('TAY') };
  }

  async setOff(off: boolean) {
    await this.restore();
    const value = off ? '1' : '0';
    await this.prisma.appSetting.upsert({ where: { key: OFF }, create: { key: OFF, value }, update: { value } });
    this.off = off;
    return this.overview();
  }

  async overview() {
    await this.restore();
    const now = Math.floor(Date.now() / 1000), steps = this.last?.steps ?? [];
    return {
      now, off: this.off, running: this.running, next: this.off ? null : nextSlot(now), rest: restUntil(now), manual: { used: this.usedToday(now), limit: MANUAL }, measured: MEASURED,
      ai: { used: this.brain.used(), limit: DAILY_CALLS, closed: this.brain.closed() },
      agents: ORDER.map((id) => { const { name, task, version, limits } = this.agents[id], mine = steps.filter((s) => s.agent === id); return { id, name, task, version, limits: { seconds: limits.timeoutMs / 1000, retries: limits.retries, calls: limits.maxCalls }, last: brief(mine.find((s) => (s.issues as { level: string }[]).some((i) => i.level === 'CHAN')) ?? mine[0]) }; }),
      latest: this.last && { run: this.last.run, analysis: outputOf<Analysis>(steps, 'technical'), validation: outputOf<ValidationOut>(steps, 'validation') },
      runs: this.rows.slice(0, 14),
    };
  }

  /** Mọi thứ trang Hôm nay cần ngoài lệnh phiên Mỹ. Trả lời ngay từ RAM, trừ lịch tin được phép tải lại mỗi nửa giờ. Vĩ mô cũ thì làm mới ở nền cho lần hỏi sau. */
  async today() {
    await this.restore();
    this.warm();
    const now = Math.floor(Date.now() / 1000), macro = this.macro.peek(), [week, incident] = await Promise.all([this.calendar(), this.data.trouble()]);
    return {
      now, off: this.off, running: this.running?.agent ?? null, next: this.off ? null : nextSlot(now), measured: MEASURED,
      doubt: this.doubt(), report: this.reports[0] ?? null, older: this.reports.slice(1, 1 + OLDER).map(({ id, createdAt, body: b }) => ({ id, createdAt, at: b.at, price: b.price, title: b.title, lean: b.lean, level: b.level, by: b.by })),
      events: week && eventRows(week, macro?.surprises ?? [], now),
      status: statusRows({ now, off: this.off, run: this.rows[0], macro, news: this.market.newsStatus(), calls: this.brain.used(), closed: this.brain.closed(), data: this.data.brief(), incident }),
    };
  }
  private warm() {
    if (this.warming) return;
    this.warming = true;
    this.macro.snapshot().catch(() => null).finally(() => { this.warming = false; });
  }
  private async calendar(): Promise<CalEvent[] | null> {
    let timer: NodeJS.Timeout | undefined;
    const got = await Promise.race([this.macro.calendar().catch(() => null), new Promise<null>((r) => { timer = setTimeout(() => r(null), CALENDAR_WAIT); })]).finally(() => clearTimeout(timer));
    return (this.week = got ?? this.week);
  }

  /** Phần phân tích đang có chuyện gì, null nếu bình thường. Hỏng một lần thì còn lần chạy lại, nên phải hỏng hai lần liền mới nói. */
  async trouble(): Promise<string | null> {
    await this.restore();
    const done = this.rows.filter((r) => r.status !== 'CHAY'), [a, b] = done;
    if (this.off || !a) return null;
    if (a.status === 'LOI' && b?.status === 'LOI') return `Các agent hỏng hai lượt liền: ${a.error ? publicError(a.error) : 'không rõ lý do'}.`;
    return a.verdict === 'CHAN' ? 'Lượt phân tích gần nhất bị chặn vì số liệu không khớp nhau, nên không có báo cáo mới.' : null;
  }
  /** Vì sao lúc này AI không viết được báo cáo, null nếu viết được */
  async mute(): Promise<string | null> {
    await this.restore();
    const why = this.brain.closed(), r = this.reports[0], late = r && r.body.by === 'CODE' && Date.now() - +r.createdAt < 26 * 3600_000 && /khoá AI|giới hạn|gọi được AI|quá chậm/.test(r.body.reason ?? '') ? r.body.reason : null;
    return why ?? late;
  }

  /** Một báo cáo cũ */
  async report(id: string): Promise<Kept> {
    await this.restore();
    const near = this.reports.find((r) => r.id === id), row = near ? null : await this.prisma.analysisReport.findUnique({ where: { id }, include: { version: true } });
    if (!near && !row) throw new NotFoundException('Không tìm thấy báo cáo này');
    return near ?? kept(row!);
  }

  async detail(id: string): Promise<Detail> {
    await this.restore();
    if (this.last?.run.id === id) return this.last;
    const found = await this.prisma.agentRun.findUnique({ where: { id }, include: { steps: { orderBy: { n: 'asc' } } } });
    if (!found) throw new NotFoundException('Không tìm thấy lượt chạy này');
    const { steps, ...run } = found;
    return { run, steps };
  }

  /** Tóm tắt cho /api/health, chỉ đọc RAM. Không có gì riêng tư. */
  brief() {
    const r = this.rows[0], p = this.reports[0];
    return { tat: this.off, dangChay: this.running?.agent ?? null, cuoi: r ? { luc: r.startedAt, kieu: r.trigger, trangThai: r.status, ketQua: r.verdict, giay: r.ms == null ? null : Math.round(r.ms / 100) / 10, loi: r.error && publicError(r.error) } : null, baoCao: p ? { luc: p.createdAt, viet: p.body.by, vi: p.body.reason && publicError(p.body.reason), goiAi: p.calls } : null, aiHomNay: this.brain.used() };
  }
}

const kept = (r: AnalysisReport & { version: ModelVersion }): Kept => ({ id: r.id, createdAt: r.createdAt, verdict: r.verdict, calls: r.calls, tokens: r.tokens, version: r.version.version, model: r.version.model, body: r.body as unknown as Report });
const stepRow = (s: StepLog, n: number): StepRow => ({ ...s, n, startedAt: new Date(s.startedAt), input: (s.input ?? undefined) as any, output: (s.output ?? undefined) as any, issues: s.issues });
const brief = (s?: StepRow) => (s ? { status: s.status, ms: s.ms, attempts: s.attempts, startedAt: s.startedAt, issues: s.issues, error: s.error } : null);
const outputOf = <T>(steps: StepRow[], agent: AgentId) => (steps.find((s) => s.agent === agent)?.output ?? null) as T | null;
