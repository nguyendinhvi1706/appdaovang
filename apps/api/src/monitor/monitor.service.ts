import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { AgentsService } from '../agents/agents.service';
import { HistoryService } from '../agents/history.service';
import { parseJson } from '../common/keep';
import { DailyService } from '../daily/daily.service';
import { PrefsService } from '../daily/prefs.service';
import { DataService } from '../data/data.service';
import { IncidentLog, Logged, PRIVATE } from '../data/incidents';
import { EvaluationService } from '../evaluation/evaluation.service';
import { MacroService } from '../market/macro.service';
import { MarketService } from '../market/market.service';
import { Mt5LiveService } from '../mt5-live/mt5-live.service';
import { PrismaService } from '../prisma/prisma.service';
import { TelegramService } from '../telegram/telegram.service';
import { accountKey, areaOf, AREAS, due, ModelState, Now, ownerOf, problems, Sent, SLUMP, told } from './checks';

const SENT = 'monitor:sent', isSent = (x: any): x is Sent => Array.isArray(x?.ids) && !!x.keys && typeof x.keys === 'object';
const FIRST = 4 * 60_000, MODELS_EVERY = 30 * 60_000, KEEP_TRYING = 40 * 60_000, SHOWN = 30;
const num = (v: number, d = 1) => v.toFixed(d).replace('.', ',');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Canh sáu chuyện của app, ghi vào sổ sự cố và nhắn Telegram mỗi sự cố đúng một lần. Mỗi phút xem một lượt, chỉ đọc RAM.
 * Phần này chỉ đứng nhìn: phanh của mô hình và của luật nằm trong chính chúng, ở đây có hỏng thì chúng vẫn tự ngừng.
 */
@Injectable()
export class MonitorService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(MonitorService.name);
  private timers: NodeJS.Timeout[] = [];
  private busy = false;
  private sent: Sent | null = null;
  private models: { at: number; list: ModelState[] } = { at: 0, list: [] };
  private outbox: { user: string; text: string; until: number }[] = [];
  /** Lần cuối xem xong một lượt, và đang mở mấy sự cố */
  private last = { at: 0, open: 0 };

  constructor(
    private prisma: PrismaService, private incidents: IncidentLog, private data: DataService, private market: MarketService, private macro: MacroService,
    private agents: AgentsService, private history: HistoryService, private evaluation: EvaluationService, private daily: DailyService,
    private mt5: Mt5LiveService, private telegram: TelegramService, private prefs: PrefsService,
  ) {}

  onApplicationBootstrap() {
    const run = () => this.tick().catch((e) => this.log.warn(e?.message ?? e));
    // Lúc cập nhật app, máy chủ cũ còn chạy thêm một lát. Đợi nó tắt hẳn để hai bên không cùng nhắn một chuyện.
    this.timers = [setTimeout(() => { run(); this.timers.push(setInterval(run, 60_000)); }, FIRST)];
  }
  onModuleDestroy() { this.timers.forEach((t) => clearInterval(t)); }

  // ---------- Xem tình hình ----------
  private async states(): Promise<ModelState[]> {
    const [range, rule, report] = await Promise.all([this.evaluation.watch(), this.daily.brake(), this.history.brake()]), n = range.live?.n ?? 0;
    const why = { LECH: `Mô hình biên độ đoán lệch hơn hẳn ADR 14 sau ${n} phiên chạy thật. App đã ngừng hiện dự báo.`, KEM: 'Mô hình biên độ không còn hơn cách đoán đơn giản khi chấm lại. App đã ngừng hiện dự báo.', BI_CHAN: 'Mô hình biên độ có dấu hiệu nhìn trước tương lai. App đã ngừng hiện dự báo.' };
    return [
      { id: 'phien-my', name: 'Luật phiên Mỹ', brake: { n: rule.n, min: rule.min, stop: rule.stop }, why: rule.stop ? `App ngừng gửi lệnh phiên Mỹ: ${rule.why!.replace(/^./, (c) => c.toLowerCase())}.` : null },
      { id: 'bien-do', name: 'Mô hình biên độ', brake: { ...(range.live?.brake ?? { n: 0, min: 20 }), stop: !!range.held }, why: range.held && why[range.held] },
      { id: 'nhan-dinh', name: 'Nhận định trong báo cáo', brake: report, why: report.stop ? `Nhận định tăng giảm trong báo cáo đoán sai nhiều hơn hẳn đoán đúng sau ${report.n} phiên. Báo cáo sẽ kèm lời nhắc đừng dựa vào nó.` : null },
    ];
  }
  /** Hỏng phần nào thì bỏ qua riêng phần đó, các chuyện khác vẫn phải được canh */
  private async part<T>(what: string, fn: () => Promise<T> | T, spare: T): Promise<T> { try { return await fn(); } catch (e: any) { this.log.warn(`${what}: ${e?.message ?? e}`); return spare; } }
  private async look(): Promise<Now> {
    if (Date.now() - this.models.at >= MODELS_EVERY) { const list = await this.part('Xem mô hình', () => this.states(), null as ModelState[] | null); if (list) this.models = { at: Date.now(), list }; }
    const m = this.macro.peek(), kho = this.data.brief().kho;
    return {
      store: /^LOI/.test(kho) ? kho : null, news: this.market.newsStatus(), macro: m && { rates: !!(m.rates.real10?.last || m.rates.y2?.last), dxy: !!m.dxy },
      ai: await this.part('Xem AI', () => this.agents.mute(), null), agent: await this.part('Xem agent', () => this.agents.trouble(), null),
      models: this.models.list, accounts: await this.part('Xem tài khoản', () => this.mt5.slumps(), []),
    };
  }

  private async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.flush();
      const { seen, found } = problems(await this.look()), before = await this.incidents.open();
      for (const e of found) await this.incidents.report(e, true);
      for (const key of seen) if (!found.some((e) => e.key === key) && before.some((e) => e.key === key)) await this.incidents.clear(key);
      const open = await this.incidents.open();
      this.last = { at: Date.now(), open: open.filter((e) => e.level !== 'INFO' && !e.key.startsWith('ngay:')).length };
      await this.tell(open);
    } finally { this.busy = false; }
  }

  // ---------- Nhắn Telegram ----------
  private async book(): Promise<Sent> {
    return (this.sent ??= parseJson<Sent>((await this.prisma.appSetting.findUnique({ where: { key: SENT } }))?.value, isSent) ?? { ids: [], keys: {} });
  }
  /** Ghi sổ trước rồi mới gửi: thà lỡ một tin lúc máy chủ tắt ngang còn hơn nhắn đi nhắn lại. Gửi không được thì thử lại trong 40 phút. */
  private async tell(open: Logged[]) {
    const book = await this.book(), now = Date.now(), { tell, hush } = due(open, book, now);
    if (!tell.length && !hush.length) return;
    const next: Sent = { ids: [...book.ids, ...[...tell, ...hush].map((e) => e.id)].slice(-200), keys: { ...Object.fromEntries(Object.entries(book.keys).filter(([, t]) => now - t < 86400_000)), ...Object.fromEntries(tell.map((e) => [e.key, now])) } };
    const value = JSON.stringify(next);
    await this.prisma.appSetting.upsert({ where: { key: SENT }, create: { key: SENT, value }, update: { value } });
    this.sent = next;
    if (!tell.length) return;
    const linked = (await this.prisma.user.findMany({ where: { telegramChatId: { not: null } }, select: { id: true } })).map((u) => u.id);
    for (const e of tell) {
      const own = ownerOf(e.key), text = `${e.level === 'NANG' ? '🔴' : '🟠'} <b>${esc(AREAS.find((a) => a.id === areaOf(e.key))!.name)}</b>\n${esc((e as Logged).text)}\nXem ở trang Giám sát. Mỗi sự cố app chỉ nhắn một lần.`;
      for (const id of linked) if ((!own || own === id) && (await this.prefs.get(id).catch(() => null))?.alerts !== false) await this.send(id, text, now + KEEP_TRYING);
    }
  }
  private async send(user: string, text: string, until: number) { if (!(await this.telegram.sendToUser(user, text).catch(() => false))) this.outbox.push({ user, text, until }); }
  private async flush() {
    const todo = this.outbox;
    this.outbox = [];
    for (const m of todo) if (Date.now() < m.until) await this.send(m.user, m.text, m.until); else this.log.error('Bỏ một tin sự cố vì thử 40 phút không gửi được');
  }

  // ---------- Cho giao diện ----------
  async overview(userId: string) {
    const mine = (key: string) => !key.startsWith(PRIVATE) || ownerOf(key) === userId;
    const [rows, all, now, accounts, me, prefs, book] = await Promise.all([
      this.incidents.recent(SHOWN, mine), this.incidents.open(), this.look(), this.mt5.slumps(userId), this.prisma.user.findUnique({ where: { id: userId }, select: { telegramChatId: true } }), this.prefs.get(userId), this.book(),
    ]);
    const open = all.filter((e) => mine(e.key) && !e.key.startsWith('ngay:')), fine = await this.fine(now, accounts.length);
    return {
      now: Math.floor(Date.now() / 1000), at: this.last.at ? Math.floor(this.last.at / 1000) : null, telegram: { linked: !!me?.telegramChatId, on: prefs.alerts },
      areas: AREAS.map((a) => { const bad = open.filter((e) => areaOf(e.key) === a.id).sort((x, y) => (y.level === 'NANG' ? 1 : 0) - (x.level === 'NANG' ? 1 : 0))[0]; return { ...a, tone: bad ? (bad.level === 'NANG' ? 'bad' : bad.level === 'INFO' ? 'good' : 'warn') : !fine[a.id] || /^(Chưa nối|Đang tắt)/.test(fine[a.id]!) ? 'idle' : 'good', text: bad?.text ?? fine[a.id] ?? 'Chưa có số liệu' }; }),
      models: now.models.map(({ id, name, brake, why }) => ({ id, name, ...brake, why })),
      accounts: accounts.map((a) => ({ login: a.login, demo: a.demo, pct: Math.round(a.pct * 10) / 10, limit: SLUMP, at: a.at, open: open.some((e) => e.key === accountKey(a)) })),
      events: rows.map(({ key, ...e }) => ({ ...e, area: areaOf(key), sent: book.ids.includes(e.id), silent: !told({ key }) })),
    };
  }
  /** Câu nói lúc bình thường. null: chưa có gì để nói. */
  private async fine(x: Now, accounts: number): Promise<Record<string, string | null>> {
    const d = this.data.brief(), news = Object.values(x.news), ok = news.filter((v) => typeof v === 'number').length, runs = this.agents.brief(), n = x.models.length;
    return {
      'du-lieu': d.ghiToi ? `Kho nến ghi tới ${+d.ghiToi.slice(8)}/${+d.ghiToi.slice(5, 7)}${d.chatLuong != null ? `, sạch ${num(d.chatLuong, d.chatLuong % 1 ? 1 : 0)}%` : ''}.` : d.kho === 'XONG' ? 'Kho nến đã nạp đủ.' : null,
      nguon: news.length ? `Giá bình thường. ${ok} trên ${news.length} nguồn tin đọc được.` : 'Giá bình thường.',
      ai: `Hôm nay đã gọi ${runs.aiHomNay} lần, vẫn còn lượt.`, agent: runs.tat ? 'Đang tắt theo công tắc ở trang Agent.' : runs.cuoi ? 'Lượt gần nhất chạy xong.' : null,
      'mo-hinh': n ? `${n} thứ đang chạy thật, chưa cái nào bị phanh.` : null, 'tai-khoan': accounts ? `Chưa tài khoản nào sụt quá ${SLUMP}%.` : 'Chưa nối tài khoản MT5 nào.',
    };
  }

  /** Tóm tắt cho /api/health, chỉ đọc RAM */
  brief() { return { xemLuc: this.last.at ? new Date(this.last.at).toISOString() : null, dangMo: this.last.open, phanh: this.models.list.filter((m) => m.brake.stop).map((m) => m.id) }; }
}
