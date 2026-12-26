import { ConflictException, HttpException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import type { AgentRun, AgentStep, Prisma } from '@prisma/client';
import { MEASURED } from '../analysis/measured';
import type { Analysis } from '../analysis/types';
import { publicError } from '../common/public-error';
import { DAY } from '../data/calendar';
import { DataService } from '../data/data.service';
import { MacroService } from '../market/macro.service';
import { PrismaService } from '../prisma/prisma.service';
import type { AgentId, StepLog } from './agent';
import { DataAgent } from './data.agent';
import { Agents, orchestrate, ORDER, RunResult } from './orchestrator';
import { attemptOf, currentSlot, nextSlot, restUntil, vnDay } from './schedule';
import { TechnicalAgent } from './technical.agent';
import { ValidationAgent, ValidationOut } from './validation.agent';

const OFF = 'agents:off', VERSION = (process.env.RENDER_GIT_COMMIT ?? 'local').slice(0, 7);
/** Trần thời gian của cả lượt, và số lượt bấm tay mỗi ngày */
const RUN_MS = 5 * 60_000, MANUAL = 3;
/** Lượt ghi "đang chạy" mà lâu hơn chừng này thì máy chủ chạy nó đã tắt ngang */
const DEAD_MS = RUN_MS + 60_000;
const SHOWN = 30, FORGET_DAYS = 180;
const hm = (t: number) => new Date((t + 7 * 3600) * 1000).toISOString().slice(11, 16);

type Trigger = 'LICH' | 'TAY' | 'DAU';
type StepRow = Omit<AgentStep, 'id' | 'runId' | 'startedAt'> & { startedAt: Date };
type Detail = { run: AgentRun; steps: StepRow[] };
type Running = { id: string; trigger: Trigger; startedAt: number; agent: AgentId | null; done: number };

/**
 * Chạy các agent theo lịch hoặc khi có người bấm, và ghi nhật ký. Chỉ đọc giá, vĩ mô và ghi hai bảng của mình.
 * Các lượt gần đây nằm trong RAM, nên mở trang Agent hay hỏi giờ chạy mỗi phút đều không đánh thức database.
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
  readonly agents: Agents;

  constructor(private prisma: PrismaService, private data: DataService, macro: MacroService) {
    this.agents = {
      data: new DataAgent({ closed: (until, n) => data.closed(until, n), cross: () => data.cross(), macro: () => macro.snapshot() }),
      technical: new TechnicalAgent(), validation: new ValidationAgent(),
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
      const [off, rows, last] = await Promise.all([
        this.prisma.appSetting.findMany({ where: { key: { in: [OFF] } } }),
        this.prisma.agentRun.findMany({ orderBy: { startedAt: 'desc' }, take: SHOWN }),
        this.prisma.agentRun.findFirst({ where: { status: 'XONG' }, orderBy: { startedAt: 'desc' }, include: { steps: { orderBy: { n: 'asc' } } } }),
      ]);
      this.off = off[0]?.value === '1';
      this.rows = rows;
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
    else if (!this.rows.length) await this.start('DAU');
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
    }).catch((e): RunResult => ({ ok: false, error: `Bộ điều phối: ${e?.message ?? e}`, analysis: null, validation: null, steps: [] }));
    const a = r.analysis, now = new Date();
    Object.assign(row, {
      status: r.ok ? 'XONG' : 'LOI', asOf: a && new Date(a.at * 1000), verdict: r.validation?.verdict ?? null, lean: a?.lean ?? null, level: a?.level ?? null, price: a?.price ?? null, text: a?.text ?? null,
      error: r.error, ms: +now - from, endedAt: now,
    });
    if (r.ok) this.last = { run: row, steps };
    this.log.log(`Lượt ${row.trigger}${row.slot ? ` ${row.slot}` : ''}: ${r.ok ? `${row.verdict}, ${row.text}` : `lỗi ${r.error}`}, ${(row.ms! / 1000).toFixed(1)} giây`);
    const { id, startedAt: _, slot: __, trigger: ___, version: ____, ...body } = row;
    await this.safe('Ghi kết quả lượt chạy', () => this.prisma.agentRun.update({ where: { id }, data: body }));
    if (row.trigger === 'LICH') await this.safe('Dọn nhật ký cũ', () => this.prisma.agentRun.deleteMany({ where: { startedAt: { lt: new Date(Date.now() - FORGET_DAYS * DAY * 1000) } } }));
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
      agents: ORDER.map((id) => { const { name, task, version, limits } = this.agents[id]; return { id, name, task, version, limits: { seconds: limits.timeoutMs / 1000, retries: limits.retries }, last: brief(steps.find((s) => s.agent === id)) }; }),
      latest: this.last && { run: this.last.run, analysis: outputOf<Analysis>(steps, 'technical'), validation: outputOf<ValidationOut>(steps, 'validation') },
      runs: this.rows.slice(0, 14),
    };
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
    const r = this.rows[0];
    return { tat: this.off, dangChay: this.running?.agent ?? null, cuoi: r ? { luc: r.startedAt, kieu: r.trigger, trangThai: r.status, ketQua: r.verdict, giay: r.ms == null ? null : Math.round(r.ms / 100) / 10, loi: r.error && publicError(r.error) } : null };
  }
}

const stepRow = (s: StepLog, n: number): StepRow => ({ ...s, n, startedAt: new Date(s.startedAt), input: (s.input ?? undefined) as any, output: (s.output ?? undefined) as any, issues: s.issues });
const brief = (s?: StepRow) => (s ? { status: s.status, ms: s.ms, attempts: s.attempts, startedAt: s.startedAt, issues: s.issues, error: s.error } : null);
const outputOf = <T>(steps: StepRow[], agent: AgentId) => (steps.find((s) => s.agent === agent)?.output ?? null) as T | null;
