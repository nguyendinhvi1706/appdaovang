import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import type { AnalysisReport } from '@prisma/client';
import { csv } from '../common/csv';
import { dayOf, dayText, lastClosed } from '../data/calendar';
import { DataService } from '../data/data.service';
import { PrismaService } from '../prisma/prisma.service';
import { AgentsService } from './agents.service';
import { AFTER, firstOfEach, homeOf, markOf, movesOf, outcomeOf, Outcome, reportBrake, tally, Tally } from './score';

/** Một báo cáo trong sổ lịch sử, chưa kèm nội dung */
export type Line = Pick<AnalysisReport, 'id' | 'runId' | 'createdAt' | 'price' | 'lean' | 'level' | 'text' | 'by' | 'verdict' | 'calls' | 'tokens' | 'ret1' | 'ret3' | 'ret5' | 'outcome' | 'resolvedAt'> & { asOf: Date; version: string; model: string };
type Group = Tally & { key: string };

const PAGE = 40, EVERY = 10 * 60_000, FIRST = 3 * 60_000;
const COLUMNS = { id: true, runId: true, createdAt: true, asOf: true, price: true, lean: true, level: true, text: true, by: true, verdict: true, calls: true, tokens: true, ret1: true, ret3: true, ret5: true, outcome: true, resolvedAt: true, version: { select: { version: true, model: true } } } as const;
const sec = (d: Date) => +d / 1000, vnMonth = (d: Date) => new Date(+d + 7 * 3600_000).toISOString().slice(0, 7);
const asked = (l: Line) => ({ ...l, asOf: sec(l.asOf) });
const WORD: Record<Outcome, string> = { DUNG: 'dung huong', SAI: 'sai huong', KHONG_NGHIENG: 'khong nghieng', THIEU_NEN: 'thieu nen' };

/**
 * Sổ lịch sử báo cáo: giữ dòng tóm tắt của mọi báo cáo trong RAM, và khi một phiên đóng xong thì tự chấm những báo cáo tới hạn.
 * Mỗi phiên chỉ đụng tới database một lần để ghi điểm, còn mở trang thì chỉ đọc RAM.
 */
@Injectable()
export class HistoryService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(HistoryService.name);
  private timers: NodeJS.Timeout[] = [];
  private lines: Promise<Line[]> | null = null; // mới nhất trước
  private seen = 0; // phiên cuối đã chấm xong mọi báo cáo tới hạn
  private busy = false;
  /** Lời cảnh báo gắn vào báo cáo khi phần nhận định đang bị phanh */
  private warning: string | null = null;

  constructor(private prisma: PrismaService, private data: DataService, agents: AgentsService) {
    agents.onReport = (l) => { this.lines?.then((all) => { if (!all.some((x) => x.id === l.id)) all.unshift(l); }, () => {}); };
    agents.doubt = () => this.warning;
  }
  onApplicationBootstrap() {
    const run = () => this.tick().catch((e) => this.log.warn(e?.message ?? e));
    this.timers = [setTimeout(() => { run(); this.timers.push(setInterval(run, EVERY)); }, FIRST)];
  }
  onModuleDestroy() { this.timers.forEach((t) => clearInterval(t)); }

  private load(): Promise<Line[]> {
    return (this.lines ??= this.prisma.analysisReport.findMany({ orderBy: { createdAt: 'desc' }, select: COLUMNS })
      .then((rows) => { const out = rows.map(({ version: v, ...r }) => ({ ...r, version: v.version, model: v.model })); this.judge(out); return out; }).catch((e) => { this.lines = null; throw e; }));
  }
  private judge(lines: Line[]) {
    const b = reportBrake(lines.map(asked));
    this.warning = b.stop ? `Từ khi chạy thật, nhận định của app đoán sai hướng nhiều hơn hẳn đoán đúng (${b.n} phiên). Đừng dựa vào phần nghiêng tăng hay giảm.` : null;
    return b;
  }

  /** Xem có báo cáo nào tới hạn chấm không. Chưa có phiên nào mới đóng thì không làm gì. */
  private async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      const now = Date.now() / 1000, last = lastClosed(now).day;
      if (last === this.seen) return;
      const lines = await this.load(), due = lines.filter((l) => !l.resolvedAt && markOf(sec(l.asOf), 1).day <= last);
      if (due.length) {
        const got = await this.data.sessions(Math.min(...due.map((l) => homeOf(sec(l.asOf)).day)));
        if (!got) return; // kho đang tắt hoặc chưa nạp xong
        const ready = got.m15.length ? dayOf(got.m15[got.m15.length - 1].time) : 0;
        for (const l of due) await this.mark(l, movesOf(sec(l.asOf), l.price, got.m15), now);
        this.judge(lines);
        if (ready < last) return; // phiên vừa đóng chưa đủ nến, lát nữa xem lại
      }
      this.seen = last;
    } finally { this.busy = false; }
  }
  private async mark(l: Line, m: ReturnType<typeof movesOf>, now: number) {
    const outcome = outcomeOf(l.lean, m, sec(l.asOf), now), body = { ret1: m[1], ret3: m[3], ret5: m[5], outcome, resolvedAt: outcome ? new Date(now * 1000) : null };
    if (AFTER.every((n) => l[`ret${n}`] === m[n]) && l.outcome === outcome) return;
    await this.prisma.analysisReport.update({ where: { id: l.id }, data: body });
    Object.assign(l, body);
  }

  // ---------- Cho giao diện ----------
  async brake() { return this.judge(await this.load()); }

  async overview(before?: string) {
    const lines = await this.load(), at = before ? lines.findIndex((l) => l.id === before) + 1 : 0, page = lines.slice(at, at + PAGE);
    const counted = new Set(firstOfEach(lines.map((l) => ({ ...asked(l) }))).map((l) => l.id));
    const rows = page.map((l) => ({ ...l, asOf: sec(l.asOf), counted: counted.has(l.id), due: AFTER.map((n) => { const m = markOf(sec(l.asOf), n); return { n, at: m.at, close: m.close }; }) }));
    if (before) return { rows, more: at + PAGE < lines.length };
    const by = (key: (l: Line) => string): Group[] => [...new Set(lines.map(key))].map((k) => ({ key: k, ...tally(lines.filter((l) => key(l) === k).map(asked)) }));
    return {
      now: Math.floor(Date.now() / 1000), rows, more: PAGE < lines.length, total: lines.length, all: tally(lines.map(asked)), brake: this.judge(lines),
      months: by((l) => vnMonth(l.createdAt)), versions: by((l) => `${l.version}|${l.model}`),
    };
  }

  async csv(): Promise<string> {
    const lines = await this.load(), counted = new Set(firstOfEach(lines.map(asked)).map((l) => l.id)), way = (l: number) => (l > 0 ? 'tang' : l < 0 ? 'giam' : 'khong');
    return csv(['luc_utc', 'phien', 'gia', 'nghieng', 'chac_chan', 'nguoi_viet', 'loi_dan', 'model', 'sau_1_phien_pct', 'sau_3_phien_pct', 'sau_5_phien_pct', 'ket_qua', 'duoc_tinh'],
      lines.map((l) => [l.asOf.toISOString().slice(0, 16).replace('T', ' '), dayText(homeOf(sec(l.asOf)).day), l.price.toFixed(2), way(l.lean), l.level, l.by, l.version, l.model, l.ret1, l.ret3, l.ret5, l.outcome ? WORD[l.outcome as Outcome] : 'chua toi han', counted.has(l.id) ? 'co' : 'khong']));
  }
}
