import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { publicError } from '../common/public-error';
import { ComputeService, Stopped } from '../compute/compute.service';
import { ny, RANGE_END, RANGE_START } from '../daily/us-open';
import { Candle, MarketService, TD_LIMIT } from '../market/market.service';
import { PrismaService } from '../prisma/prisma.service';
import { Block, STORED, Stored } from './block';
import { currentOrNext, DAY, dayOf, dayStart, dayText, holiday, isOpen, lastClosed, session } from './calendar';
import { closedBy, Frames, group, READ, STEP, Tf } from './frames';
import type { Packs, PartReport } from './history';
import { IncidentLog, isData } from './incidents';
import { compare, inspect, Inspection, lateBy } from './quality';
import { download, PARTS } from './sources';
import { CandleStore, SYMBOL } from './store';
import { chartOf, dayProblem, Row, rowOf, WARM } from './view';

const LOAD = 'data:load', NIGHT = 'data:night', OFF = 'data:off', VERSION = 1;
/** Dưới mức này thì số liệu của năm phiên gần nhất bị coi là kém */
export const POOR = 95;
const RETRY = 30 * 60, CHECK_EVERY = 30 * 60, LATE = 15 * 60;
/** Dùng quá mức này thì trang Thị trường lấy giá thưa lại, chừa lượt gọi cho luật phiên Mỹ */
const TD_SAVE = 550;
/** Đọc dư vài nến, để bỏ nến chưa đóng rồi vẫn còn đủ số cần. Có đủ thì chạy lúc đó hay chạy lại về sau mới ra cùng một dãy nến. */
const SPARE = 12;

type Loading = { state: 'CHO' | 'NAP' | 'XONG' | 'LOI'; step: number; total: number; label: string; part: number; error?: string };
/** seam: Twelve Data khớp với nến lịch sử tới đâu ở đoạn hai bên cùng có */
type Night = { day: number; at: number; added: number; changed: number; score: number | null; seam?: { n: number; median: number; far: number } };
/** raw: đúng những gì nguồn gửi. bars: đã bỏ nến lấp giờ nghỉ và nến hỏng. */
type Feed = { raw: Candle[]; bars: Candle[]; at: number; tried: number; error: string | null };

/**
 * Kho dữ liệu giá vàng: nạp lịch sử một lần, mỗi đêm ghi thêm ngày vừa đóng, và trả số liệu cho trang Thị trường.
 * Chỉ đọc giá và ghi hai bảng của riêng mình, không có đường nào tới lệnh hay bot. Tắt công tắc thì app chạy như trước khi có kho.
 */
@Injectable()
export class DataService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(DataService.name);
  private timers: NodeJS.Timeout[] = [];
  private busy = false;
  private ready: Promise<void> | null = null;
  private off = false;
  private done: Record<string, PartReport | true> = {};
  private loading: Loading = { state: 'CHO', step: 0, total: PARTS.length, label: '', part: 0 };
  private night: Night | null = null;
  /** Chưa tới các mốc này (giây) thì chưa thử lại */
  private wait = { load: 0, night: 0, check: 0 };
  private tries = 0;
  private feed: Feed = { raw: [], bars: [], at: 0, tried: 0, error: null };
  private pulling: Promise<Feed> | null = null;
  private memo = new Map<string, { until: number; data: Promise<unknown> }>();

  constructor(
    private prisma: PrismaService, private market: MarketService, private compute: ComputeService,
    private store: CandleStore, private incidents: IncidentLog,
  ) {}

  onApplicationBootstrap() {
    const run = () => this.tick().catch((e) => this.log.warn(e?.message ?? e));
    this.timers = [setTimeout(run, 45_000), setInterval(run, 60_000)];
  }
  onModuleDestroy() { this.timers.forEach((t) => clearInterval(t)); }

  // ---------- Trạng thái ----------
  private restore(): Promise<void> {
    return (this.ready ??= (async () => {
      const rows = new Map((await this.prisma.appSetting.findMany({ where: { key: { in: [LOAD, NIGHT, OFF] } } })).map((r) => [r.key, r.value]));
      const read = (k: string) => { try { return JSON.parse(rows.get(k) ?? 'null'); } catch { return null; } };
      this.off = rows.get(OFF) === '1';
      const l = read(LOAD);
      this.done = l?.v === VERSION && l.done ? l.done : {};
      this.night = read(NIGHT);
      if (this.lacking().length === 0) this.loading = { ...this.loading, state: 'XONG', step: this.loading.total, part: 1 };
      await this.store.extent('5m'); // để trang kiểm tra sức khoẻ có số liệu mà không phải đụng tới database
    })().catch((e) => { this.ready = null; throw e; }));
  }
  private lacking() { return [...PARTS.map((p) => p.id), 'noi'].filter((id) => !this.done[id]); }
  private save(key: string, value: string) { return this.prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } }); }

  async setOff(off: boolean) {
    await this.restore();
    await this.save(OFF, off ? '1' : '0');
    this.off = off;
    this.memo.clear();
    return this.status();
  }

  // ---------- Việc nền ----------
  /** Mỗi phút xem có việc gì đến hạn. Những lần không có việc thì chỉ đọc RAM, để database được ngủ. */
  private async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.restore();
      if (this.off) return;
      const now = Date.now() / 1000;
      if (this.loading.state !== 'XONG') { if (now >= this.wait.load) await this.loadHistory(); return; }
      if (now >= this.wait.night) await this.append(now);
      if (isOpen(now) && now >= this.wait.check) { this.wait.check = now + CHECK_EVERY; await this.check(now); }
      await this.incidents.clear('kho:loi');
    } catch (e: any) {
      this.wait.night = Date.now() / 1000 + RETRY;
      this.log.error(e?.message ?? e);
      await this.incidents.report({ key: 'kho:loi', level: 'NANG', source: 'Kho nến', code: 'KHO_LOI', text: `Không đọc hoặc ghi được kho nến: ${String(e?.message ?? e).slice(0, 160)}` });
    } finally { this.busy = false; }
  }

  /** Quanh giờ có lệnh phiên Mỹ thì không làm việc nặng, vì cả máy chủ chỉ có một phần mười CPU */
  private rush(now = Date.now() / 1000) { const m = ny(now).min; return isOpen(now) && m >= RANGE_START - 15 && m < RANGE_END + 20; }

  private async loadHistory() {
    const total = PARTS.length, show = (step: number, label: string, part: number) => { this.loading = { state: 'NAP', step, total, label, part }; };
    const put = async (packs: Packs, onPart: (x: number) => void) => {
      const all = packs.flatMap((p) => p.blocks.map((b) => [p.tf, b] as [Stored, Block]));
      for (const [i, [tf, b]] of all.entries()) { await this.store.put(tf, [b]); onPart((i + 1) / all.length); }
    };
    const finish = async (id: string, r: PartReport | true) => { this.done[id] = r; await this.save(LOAD, JSON.stringify({ v: VERSION, done: this.done })); };
    try {
      for (const [i, p] of PARTS.entries()) {
        if (this.done[p.id]) continue;
        if (this.off || this.rush()) return;
        const label = `Nến ${p.label}`;
        show(i + 1, label, 0);
        const file = await download(p, (x) => show(i + 1, label, x * 0.2));
        const r = await this.compute.run('history', { file, kind: p.kind, from: p.from, to: p.to, sparse: p.sparse }, { onProgress: (x) => show(i + 1, label, 0.2 + x * 0.5) });
        await put(r.packs, (x) => show(i + 1, label, 0.7 + x * 0.3));
        await finish(p.id, r.report);
        this.log.log(`Đã nạp ${label}: ${r.report.candles} nến, thiếu ${r.report.missing}/${r.report.expected}`);
      }
      if (!this.done.noi) {
        // Ngày nằm vắt qua hai phần thì mỗi phần chỉ gộp được nửa ngày: gộp lại từ nến 15 phút
        for (const day of new Set(PARTS.map((p) => dayOf(p.from)))) {
          const m15 = await this.store.range('15m', dayStart(day), dayStart(day + 1));
          for (const tf of ['1h', '4h', '1d'] as const) await this.store.merge(tf, group(m15, tf));
        }
        await finish('noi', true);
      }
      this.loading = { state: 'XONG', step: total, total, label: '', part: 1 };
      this.memo.clear();
      this.log.log('Kho nến đã đủ lịch sử');
    } catch (e: any) {
      if (e instanceof Stopped) return;
      this.wait.load = Date.now() / 1000 + RETRY;
      this.loading = { ...this.loading, state: 'LOI', error: String(e?.message ?? e).slice(0, 200) };
      this.log.error(`Nạp lịch sử lỗi, thử lại sau 30 phút: ${e?.message ?? e}`);
    }
  }

  /**
   * Ghi thêm những ngày giao dịch đã đóng hẳn mà kho chưa có. Lần nào cũng đọc lại khoảng 17 ngày gần nhất, nên chỗ thiếu hôm trước
   * tự được lấp và số nguồn sửa lại cũng được cập nhật. Phần nến lịch sử thì không bao giờ bị sửa.
   */
  private async append(now: number) {
    const last = lastClosed(now - 10 * 60); // chờ 10 phút cho nguồn chốt xong nến cuối ngày
    if (this.night && this.night.day >= last.day) return;
    const have = await this.store.extent('5m'), history = PARTS[PARTS.length - 1].to;
    const again = (sec: number) => { this.wait.night = now + sec; };
    if (!have) return again(RETRY);
    const rows = await this.market.spotSince(SYMBOL, have.to);
    if (!rows) {
      again(Math.min(3600, 600 * 2 ** this.tries++));
      if (this.tries >= 3) await this.incidents.report({ key: 'nguon:twelvedata', level: 'CANH_BAO', source: 'Twelve Data', code: 'NGUON_LOI', text: `Chưa ghi được nến ngày ${dayText(last.day)} vì Twelve Data không trả số liệu. App tự thử lại.` });
      return;
    }
    // Ngày đầu trong gói tải về có thể bị cụt nên bỏ
    const from = Math.max(history, dayStart(dayOf(rows[0].time) + 1)), r = inspect(rows, '5m', from, last.close);
    const seam = compare(rows.filter((c) => c.time < from), await this.store.range('5m', rows[0].time, from));
    const m5 = await this.store.merge('5m', r.clean);
    for (const tf of STORED) if (tf !== '5m') await this.store.merge(tf, group(r.clean, tf));

    for (let d = dayOf(from); d <= last.day; d++) {
      const p = dayProblem(d, r.flaws), key = `ngay:${dayText(d)}`;
      if (p) await this.incidents.report({ key, ...p, source: 'Twelve Data', code: 'NEN_NGAY' }, true); else await this.incidents.clear(key);
    }
    this.memo.clear();
    const got = r.clean.length ? dayOf(r.clean[r.clean.length - 1].time) : 0;
    // Nguồn chưa có gì cho ngày vừa đóng: mỗi giờ hỏi lại, sau 6 lần thì thôi, đêm sau vẫn đọc lại ngày này
    if (got < last.day && this.tries++ < 6) return again(3600);
    this.tries = 0;
    await this.incidents.clear('nguon:twelvedata');
    this.night = { day: last.day, at: Math.floor(now), ...m5, score: r.score, seam: from === history && seam.n ? seam : this.night?.seam };
    await this.save(NIGHT, JSON.stringify(this.night));
    await this.incidents.prune();
    this.log.log(`Ghi thêm tới ngày ${dayText(last.day)}: ${m5.added} nến mới, sửa ${m5.changed}, chất lượng ${r.score}%`);
  }

  // ---------- Giá đang chạy ----------
  /** Nến 5 phút mới nhất, dùng chung bộ nhớ đệm với luật phiên Mỹ nên không tốn thêm lượt khi phiên đang chạy. since: cần bản lấy từ lúc này trở đi. */
  private live(now: number, since = 0): Promise<Feed> {
    if (this.pulling) return this.pulling; // đang hỏi dở thì chờ chung câu trả lời, đừng dùng bản cũ
    const max = !isOpen(now) ? 3600 : this.market.tdUsed() > TD_SAVE ? 900 : 120;
    if ((now - this.feed.at < max && this.feed.at >= since) || now - this.feed.tried < 60) return Promise.resolve(this.feed);
    this.feed.tried = now;
    this.pulling = this.market.spotCandles5m(SYMBOL).catch(() => null).then((raw) => (this.feed = raw?.length
      ? { raw, bars: inspect(raw, '5m', raw[0].time, now + 300).clean, at: now, tried: now, error: null } : { ...this.feed, error: 'Twelve Data không trả nến' }));
    return this.pulling.finally(() => { this.pulling = null; });
  }

  /** Soát nguồn giá lúc thị trường mở: còn sống không, có trễ không, có khớp nguồn thứ hai không */
  private async check(now: number) {
    const f = await this.live(now), last = f.bars[f.bars.length - 1], q: any = await this.market.quote(SYMBOL).catch(() => null);
    const late = last ? lateBy(last.time, STEP['5m'], now) : Infinity, tell = (code: string, level: 'INFO' | 'CANH_BAO', source: string, text: string) => this.incidents.report({ key: code, code, level, source, text });
    const good = f.error ? null : await this.quality(now).catch(() => null);
    if (good?.score != null) {
      if (good.score < POOR) await tell('chat-luong', 'CANH_BAO', 'Kho nến', `Năm phiên gần nhất chỉ đủ và sạch dưới ${POOR}%, các phép tính có thể sai.`); else await this.incidents.clear('chat-luong');
    }
    if (f.error) await tell('nguon:loi', 'CANH_BAO', 'Twelve Data', 'Không lấy được nến từ Twelve Data.');
    else {
      await this.incidents.clear('nguon:loi');
      if (late > LATE) await tell('nguon:tre', 'CANH_BAO', 'Twelve Data', 'Nến từ Twelve Data tới trễ hơn 15 phút.'); else await this.incidents.clear('nguon:tre');
    }
    if (q?.source !== 'swissquote') await tell('nguon:spot', 'INFO', 'Swissquote', 'Không lấy được giá tức thời từ Swissquote, đang dùng nguồn dự phòng.');
    else {
      await this.incidents.clear('nguon:spot');
      const gap = this.gap(f, q.price, late);
      if (gap == null) return;
      if (gap.far) await tell('nguon:lech', 'CANH_BAO', 'Twelve Data và Swissquote', 'Hai nguồn giá lệch nhau bất thường.'); else await this.incidents.clear('nguon:lech');
    }
  }
  /** Hai nguồn giá đang lệch nhau bao nhiêu phần trăm. far: vượt cả 0,2% lẫn 3 lần biên độ nến 5 phút, tức không thể do giá chạy nhanh. */
  private gap(f: Feed, spot: number | null, late: number) {
    const last = f.bars[f.bars.length - 1];
    if (!last || !spot || late > 300) return null;
    const pct = Math.abs(last.close / spot - 1) * 100, usual = f.bars.slice(-24).reduce((s, c) => s + c.high - c.low, 0) / 24 / spot * 100;
    return { pct: Math.round(pct * 1000) / 1000, far: pct > Math.max(0.2, usual * 3) };
  }

  // ---------- Cho các agent ----------
  /** Kho đã nạp xong, đang tắt hoặc bị lỗi, tức là không còn gì để chờ */
  get settled() { return this.off || this.loading.state === 'XONG' || this.loading.state === 'LOI'; }

  /**
   * Nến của bốn khung, chỉ gồm nến đã đóng hẳn trước hoặc đúng lúc `until`. Chạy lúc này hay chạy lại một ngày cũ đều đi cùng đường này,
   * nên kiểm thử được là không có nến tương lai lọt vào.
   * at: lúc mà số liệu có đủ, làm tròn xuống 15 phút. Nguồn giá tới trễ thì at lùi lại, late là số giây bị trễ.
   */
  async closed(until: number, n: number): Promise<{ at: number; late: number; stored: boolean; frames: Frames }> {
    const M5 = STEP['5m'], M15 = STEP['15m'], edge = Math.floor(until / M15) * M15;
    const each = async (get: (tf: keyof Frames) => Candle[] | Promise<Candle[]>) => Object.fromEntries(await Promise.all(READ.map(async (tf) => [tf, await get(tf)]))) as Frames;
    let raw: Frames | null = null, end = 0;
    if (await this.usable()) try {
      const from = dayStart(dayOf((await this.store.extent('5m'))!.to) + 1); // kho luôn dừng ở cuối một ngày giao dịch, phần sau đó lấy từ nguồn giá
      const f = edge > from ? await this.live(Date.now() / 1000, edge) : null, fresh = f ? f.bars.filter((c) => c.time >= from && c.time + M5 <= Math.min(edge, f.at)) : [];
      raw = await each(async (tf) => (await this.store.tail(tf, n + SPARE, edge)).concat(group(fresh, tf)));
      const [prev, last] = [null, null, ...(await this.store.tail('5m', 2, edge)), ...fresh].slice(-2); // chạy lại quá khứ cũng xét hai nến 5 phút cuối, y như lúc đó đã xét
      // Nguồn đang trễ thì nến cuối nó gửi có thể còn chạy dở, mà nhìn vào không biết được, nên bỏ
      if (last) end = (prev && lateBy(last.time, M5, edge) ? prev : last).time + M5;
    } catch (e: any) { this.log.warn(`Không đọc được kho cho agent, lấy thẳng từ nguồn: ${e?.message ?? e}`); }
    const stored = !!raw, all = raw ?? (await each((tf) => this.market.candles(SYMBOL, tf))), m15 = closedBy(all['15m'], '15m', edge);
    end ||= m15.length ? m15[m15.length - 1].time + M15 : 0;
    const late = lateBy(end - M5, M5, edge), at = late ? Math.floor(end / M15) * M15 : edge;
    return { at, late, stored, frames: await each((tf) => closedBy(all[tf], tf, at).slice(-n)) };
  }
  // ---------- Cho phần chấm mô hình ----------
  hasHistory() { return this.usable(); }
  /** Toàn bộ kho để nguyên dạng nén, tính tới lúc `to`. null khi kho chưa sẵn sàng. */
  async history(to: number): Promise<{ d1: Block[]; m15: Block[]; m5: Block[] } | null> {
    if (!(await this.usable())) return null;
    return { d1: await this.store.raw('1d', 0, to), m15: await this.store.raw('15m', 0, to), m5: await this.store.raw('5m', 0, to) };
  }
  /**
   * Nến ngày và nến 15 phút của các phiên đã đóng, từ ngày giao dịch `from`. Phiên vừa đóng mà nguồn giá chưa gửi đủ nến thì chưa tính,
   * vì nến ngày bị cụt sẽ làm mọi phép đo sau đó sai theo.
   */
  async sessions(from: number): Promise<{ d1: Candle[]; m15: Candle[] } | null> {
    if (!(await this.usable())) return null;
    const now = Date.now() / 1000, M5 = STEP['5m'], last = lastClosed(now), edge = dayStart(dayOf((await this.store.extent('5m'))!.to) + 1);
    const [d1, m15] = await Promise.all([this.store.range('1d', from * DAY, last.day * DAY + 1), this.store.range('15m', dayStart(from), last.close)]);
    if (last.close <= edge) return { d1, m15 };
    const fresh = (await this.live(now, last.close)).bars.filter((c) => c.time >= edge && c.time < last.close), tail = fresh[fresh.length - 1];
    const whole = tail && !lateBy(tail.time, M5, last.close) ? fresh : fresh.filter((c) => c.time < dayStart(last.day));
    return { d1: d1.concat(group(whole, '1d')), m15: m15.concat(group(whole, '15m')) };
  }
  /** Phiên đang chạy đã đi tới đâu. null khi thị trường nghỉ hoặc chưa có nến nào. */
  async running(): Promise<{ day: number; high: number; low: number; last: number; at: number } | null> {
    const now = Date.now() / 1000, day = dayOf(now), bars = isOpen(now) ? (await this.live(now)).bars.filter((c) => dayOf(c.time) === day) : [];
    return bars.length ? { day, high: Math.max(...bars.map((c) => c.high)), low: Math.min(...bars.map((c) => c.low)), last: bars[bars.length - 1].close, at: bars[bars.length - 1].time } : null;
  }
  /** Giá nến đang lệch nguồn thứ hai bao nhiêu phần trăm. null khi thị trường nghỉ hoặc thiếu một bên. */
  async cross() {
    const now = Date.now() / 1000, f = await this.live(now), last = f.bars[f.bars.length - 1], q: any = last && isOpen(now) ? await this.market.quote(SYMBOL).catch(() => null) : null;
    return q?.source === 'swissquote' ? this.gap(f, q.price, lateBy(last.time, STEP['5m'], now)) : null;
  }

  // ---------- Cho giao diện ----------
  private cached<T>(key: string, sec: number, make: () => Promise<T>): Promise<T> {
    const hit = this.memo.get(key), now = Date.now();
    if (hit && hit.until > now) return hit.data as Promise<T>;
    const data = make();
    this.memo.set(key, { until: now + sec * 1000, data });
    data.catch(() => this.memo.delete(key));
    return data;
  }
  /** Kho đang bật và đã nạp đủ. Database lỗi thì coi như chưa có kho, app vẫn chạy bằng giá lấy thẳng từ nguồn. */
  private async usable() {
    await this.restore().catch(() => {});
    return !this.off && this.loading.state === 'XONG' && !!(await this.store.extent('5m').catch(() => null));
  }

  /** n nến cuối của một khung, tính cả nến đang chạy. Kho trống hoặc đang tắt thì lấy thẳng từ nguồn như các trang khác. */
  private async recent(tf: Tf, n: number): Promise<{ bars: Candle[]; stored: boolean }> {
    const now = Date.now() / 1000;
    if (await this.usable()) try {
      const [old, f] = await Promise.all([this.store.tail(tf, n), this.live(now)]), edge = dayStart(dayOf((await this.store.extent('5m'))!.to) + 1);
      return { bars: old.concat(group(f.bars.filter((c) => c.time >= edge), tf)).slice(-n), stored: true };
    } catch (e: any) { this.log.warn(`Không đọc được kho, lấy thẳng từ nguồn: ${e?.message ?? e}`); }
    return { bars: await this.market.candles(SYMBOL, tf), stored: false };
  }

  async bars(tf: Tf, limit: number, before?: number) {
    if (before) {
      const c = (await this.usable()) ? await this.store.tail(tf, limit + WARM, before) : [];
      return { tf, ...chartOf(c, limit), more: c.length > limit };
    }
    const { bars, stored } = await this.recent(tf, limit + WARM);
    if (!bars.length) throw new ServiceUnavailableException('Chưa lấy được giá vàng từ nguồn nào. Thử lại sau ít phút.');
    return { tf, ...chartOf(bars, limit), more: stored && bars.length > limit };
  }

  /** Bảng chỉ báo theo khung giờ */
  table(): Promise<Row[]> {
    return this.cached('table', 60, async () => {
      const rows: Row[] = [];
      for (const tf of ['15m', '1h', '4h', '1d'] as const) { const r = rowOf(tf, (await this.recent(tf, 400)).bars); if (r) rows.push(r); }
      return rows;
    });
  }

  /** Đủ và sạch được bao nhiêu phần trăm trong 5 phiên gần nhất và phiên đang chạy */
  private quality(now: number): Promise<{ score: number | null; missing: number; expected: number; odd: number } | null> {
    return this.cached('quality', 120, async () => {
      if (!(await this.usable())) return null;
      const s = isOpen(now) ? session(dayOf(now))! : lastClosed(now);
      let from = s.open;
      for (let d = s.day - 1, n = 0; n < 5; d--) { const x = session(d); if (x) { from = x.open; n++; } }
      const old = await this.store.range('5m', from, Infinity), f = await this.live(now), edge = old.length ? dayStart(dayOf(old[old.length - 1].time) + 1) : from;
      const r: Inspection = inspect(old.concat(f.raw.filter((c) => c.time >= edge)), '5m', from, isOpen(now) ? Math.min(f.at, now) - 120 : s.close);
      return { score: r.score, missing: r.missing, expected: r.expected, odd: r.flaws.filter((x) => x.code !== 'THIEU').reduce((a, x) => a + x.n, 0) };
    });
  }

  async status() {
    const now = Math.floor(Date.now() / 1000), stored = await this.usable();
    const [f, q, quality, events, d1, frames] = await Promise.all([
      this.live(now), this.market.quote(SYMBOL).catch(() => null) as Promise<any>, this.quality(now).catch(() => null), this.incidents.recent(12, isData), this.recent('1d', 3).then((r) => r.bars, () => [] as Candle[]),
      stored ? Promise.all(STORED.map(async (tf) => ({ tf, ...(await this.store.extent(tf))! }))) : [],
    ]);
    const last = f.bars[f.bars.length - 1]?.time ?? frames[0]?.to ?? null, late = last ? lateBy(last, STEP['5m'], now) : null;
    // Ngày lễ Mỹ đóng cửa sớm, mỗi lễ một giờ: qua giờ chắc chắn còn mở mà nửa tiếng không có nến mới thì coi như đã nghỉ
    const s = currentOrNext(now), day = dayOf(now), off = holiday(day), early = now >= s.must && s.must < s.close && !!last && now - last > 1800, open = isOpen(now) && !early, shown = isOpen(now) ? s : lastClosed(now);
    return {
      /** prev: giá đóng của phiên liền trước phiên đang hiện, để tính thay đổi trong ngày */
      now, open, next: open ? s.close : early ? currentOrNext(s.close).open : s.open, prev: d1.filter((c) => c.time < shown.day * DAY).pop()?.close ?? null,
      why: open ? null : early ? `sớm ${off!.name}` : session(day) ? 'giữa hai phiên' : off?.closed ? off.name : 'cuối tuần',
      feed: { source: 'Twelve Data', at: f.at || null, last, late, error: f.error, used: this.market.tdUsed(), limit: TD_LIMIT, saving: open && this.market.tdUsed() > TD_SAVE },
      spot: { source: q?.source === 'swissquote' ? 'Swissquote' : q ? 'Yahoo Finance' : null, price: q?.price ?? null, time: q?.time ? Math.floor(Date.parse(q.time) / 1000) : null, gap: open && q?.source === 'swissquote' && late != null ? this.gap(f, q.price, late) : null },
      quality, off: this.off, loading: this.loading, night: this.night, frames, events,
    };
  }

  /** Sự cố giá còn đang mở trong một ngày qua, null nếu không có. Sổ sự cố nằm trong RAM nên hỏi thường xuyên cũng không đánh thức database. */
  async trouble(): Promise<string | null> {
    const open = (await this.incidents.recent(12, isData)).find((e) => !e.resolvedAt && e.level !== 'INFO' && Date.now() - +e.lastAt < DAY * 1000);
    return open?.text ?? null;
  }

  /** Tóm tắt cho /api/health, chỉ đọc RAM. Không có gì riêng tư. */
  brief() {
    const l = this.loading;
    return {
      kho: this.off ? 'TAT' : l.state === 'NAP' ? `NAP ${l.step}/${l.total} ${Math.round(l.part * 100)}%` : l.state === 'LOI' ? `LOI ${publicError(l.error ?? '')}` : l.state,
      ghiToi: this.night ? dayText(this.night.day) : null, chatLuong: this.night?.score ?? null, noi: this.night?.seam ?? null, luotGia: this.market.tdUsed(),
    };
  }

  /** Nến lịch sử cho Backtest, để nguyên dạng nén. null khi kho chưa đủ hoặc đang lỗi, lúc đó Backtest tải từ nguồn như cũ. */
  async forBacktest(symbol: string, tf: Tf, n: number): Promise<{ tf: Stored; blocks: Block[] } | null> {
    if (symbol.replace('=X', '').toUpperCase() !== SYMBOL || !(await this.usable())) return null;
    const base = tf === '30m' ? '15m' : tf;
    try { return { tf: base, blocks: await this.store.rawTail(base, tf === '30m' ? n * 2 + 2 : n) }; }
    catch (e: any) { this.log.warn(`Không đọc được kho cho Backtest: ${e?.message ?? e}`); return null; }
  }
}
