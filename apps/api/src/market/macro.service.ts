import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { keyBook, troubleOf } from '../common/key-book';
import { MarketService } from './market.service';

/**
 * Dữ liệu vĩ mô cho Tầng 1–2 của giáo trình "Macro → Forex / XAUUSD":
 *  - FRED (Fed St. Louis, cần FRED_API_KEY miễn phí): lợi suất 10Y danh nghĩa (DGS10), 10Y thực / TIPS
 *    (DFII10), breakeven 10Y (T10YIE), 2Y (DGS2 — đại diện kỳ vọng lãi suất ngắn hạn), và số liệu
 *    thực tế CPI / PCE / NFP / thất nghiệp / GDP để tính surprise.
 *  - Forex Factory (lịch tuần này, công khai): giờ ra tin, mức độ, dự báo, kỳ trước.
 *  - DXY: tự tính theo công thức ICE từ 6 cặp tiền (Twelve Data D1 + giá spot Swissquote).
 * Mọi phép tính đều do code làm; AI chỉ được diễn giải kết quả.
 */

export type SeriesPoint = { date: string; value: number };
export type RateSeries = { id: string; name: string; last: SeriesPoint | null; change5dBp: number | null; history: SeriesPoint[] };
export type CalEvent = { title: string; country: string; time: string; impact: string; forecast: string; previous: string };
export type Surprise = {
  title: string; time: string; forecast: number; actual: number; unit: '%' | 'K';
  diff: number; tilt: 'HAWKISH' | 'DOVISH' | 'ĐÚNG DỰ BÁO'; fredSeries: string;
};
export type Dxy = { value: number; change5dPct: number | null; history: SeriesPoint[]; source: 'ICE-6 cặp' | 'FRED broad USD'; asOf: string; fallback: boolean } | null;

export type MacroSnapshot = {
  time: string;
  fredConfigured: boolean;
  rates: { y10: RateSeries | null; real10: RateSeries | null; breakeven10: RateSeries | null; y2: RateSeries | null };
  dxy: Dxy;
  surprises: Surprise[];
  upcoming: CalEvent[]; // tin USD quan trọng sắp tới (7 ngày)
  recent: CalEvent[]; // tin USD quan trọng đã ra trong tuần
  errors: string[];
};

const FRED = 'https://api.stlouisfed.org/fred';

/** Ánh xạ tiêu đề Forex Factory → chuỗi FRED + cách tính "actual" */
const SURPRISE_MAP: { re: RegExp; series: string; calc: 'mom' | 'yoy' | 'level' | 'diffK'; hawkishIfHigher: boolean }[] = [
  { re: /^Core CPI m\/m/i, series: 'CPILFESL', calc: 'mom', hawkishIfHigher: true },
  { re: /^CPI m\/m/i, series: 'CPIAUCSL', calc: 'mom', hawkishIfHigher: true },
  { re: /^Core CPI y\/y/i, series: 'CPILFESL', calc: 'yoy', hawkishIfHigher: true },
  { re: /^CPI y\/y/i, series: 'CPIAUCSL', calc: 'yoy', hawkishIfHigher: true },
  { re: /^Core PCE Price Index m\/m/i, series: 'PCEPILFE', calc: 'mom', hawkishIfHigher: true },
  { re: /^PCE Price Index m\/m/i, series: 'PCEPI', calc: 'mom', hawkishIfHigher: true },
  { re: /^Non-Farm Employment Change/i, series: 'PAYEMS', calc: 'diffK', hawkishIfHigher: true },
  { re: /^Unemployment Rate/i, series: 'UNRATE', calc: 'level', hawkishIfHigher: false },
  { re: /GDP q\/q/i, series: 'A191RL1Q225SBEA', calc: 'level', hawkishIfHigher: true },
];
/** Ngưỡng coi là "lệch dự báo" — dưới ngưỡng thì xem như đúng dự báo (số FF làm tròn 0.1) */
const SURPRISE_MIN: Record<string, number> = { mom: 0.1, yoy: 0.1, level: 0.1, diffK: 25 };

function parseFF(v: string): number | null {
  const m = String(v ?? '').replace(/,/g, '').match(/-?\d+(\.\d+)?/);
  if (!m) return null;
  let x = parseFloat(m[0]);
  if (/M$/i.test(v.trim())) x *= 1000; // "1.2M" → 1200K
  return x;
}

@Injectable()
export class MacroService implements OnModuleInit {
  private readonly logger = new Logger(MacroService.name);
  private cache = new Map<string, { data: unknown; expires: number }>();
  private dxyHist: SeriesPoint[] = []; // lịch sử DXY D1 tự tính (làm mới mỗi 12h, chạy nền)
  private dxyAt = 0;

  constructor(private market: MarketService) {}

  onModuleInit() {
    // Tính lịch sử DXY nền, giãn cách để không vượt 8 request/phút của Twelve Data free
    setTimeout(() => this.refreshDxyHistory().catch(() => {}), 5_000);
    setInterval(() => this.refreshDxyHistory().catch(() => {}), 12 * 3600_000);
  }

  private async cached<T>(key: string, ttl: number, fn: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && hit.expires > Date.now()) return hit.data as T;
    const data = await fn();
    this.cache.set(key, { data, expires: Date.now() + ttl });
    return data;
  }

  get fredConfigured() {
    return !!process.env.FRED_API_KEY;
  }

  // ---------------- FRED ----------------
  private async fredObs(id: string, limit = 400): Promise<SeriesPoint[]> {
    const key = process.env.FRED_API_KEY;
    if (!key) return [];
    return this.cached(`fred:${id}:${limit}`, 3 * 3600_000, async () => {
      const url = `${FRED}/series/observations?series_id=${id}&api_key=${key}&file_type=json&sort_order=desc&limit=${limit}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch((e) => { keyBook.bad('fred', 'MANG'); throw e; });
      if (!res.ok) { keyBook.bad('fred', troubleOf(res.status, await res.text().catch(() => ''))); throw new Error(`FRED ${id}: HTTP ${res.status}`); }
      keyBook.ok('fred');
      const json: any = await res.json();
      return (json.observations ?? [])
        .filter((o: any) => o.value !== '.' && o.value != null)
        .map((o: any) => ({ date: o.date, value: parseFloat(o.value) }))
        .reverse(); // cũ → mới
    });
  }

  private async fredUpdated(id: string): Promise<number | null> {
    const key = process.env.FRED_API_KEY;
    if (!key) return null;
    return this.cached(`fredmeta:${id}`, 30 * 60_000, async () => {
      const res = await fetch(`${FRED}/series?series_id=${id}&api_key=${key}&file_type=json`, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) return null;
      const j: any = await res.json();
      const s: string | undefined = j?.seriess?.[0]?.last_updated; // "2026-11-25 07:36:02-06"
      if (!s) return null;
      const t = Date.parse(s.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
      return isNaN(t) ? null : t;
    });
  }

  private async rate(id: string, name: string): Promise<RateSeries | null> {
    const h = await this.fredObs(id, 300);
    if (!h.length) return null;
    const last = h[h.length - 1];
    const prev = h[h.length - 6]; // 5 phiên trước
    return {
      id, name, last,
      change5dBp: prev ? Math.round((last.value - prev.value) * 100) : null,
      history: h.slice(-120),
    };
  }

  // ---------------- Lịch Forex Factory ----------------
  private calGood: { at: number; data: CalEvent[] } | null = null; // bản tốt gần nhất
  private calBackoffUntil = 0;
  /** Lịch tin đang dùng được không, cho trang Cài đặt. null: chưa gọi lần nào từ lúc khởi động. */
  calendarState(): { ok: boolean; at: number | null } | null { return this.calGood || this.calBackoffUntil ? { ok: !!this.calGood && Date.now() >= this.calBackoffUntil, at: this.calGood?.at ?? null } : null; }

  /** Lịch tuần này: gọi thẳng Forex Factory → lỗi (hay gặp 429 do IP Render dùng chung) thì qua
   *  proxy trên Vercel (/api/ff-calendar, cache 30 phút) → vẫn lỗi thì dùng bản tốt gần nhất (≤ 12h). */
  async calendar(): Promise<CalEvent[]> {
    if (this.calGood && Date.now() - this.calGood.at < 30 * 60_000) return this.calGood.data;
    if (Date.now() < this.calBackoffUntil && this.calGood) return this.calGood.data;
    const web = (process.env.CORS_ORIGIN ?? '').split(',')[0].trim().replace(/\/$/, '');
    const sources = [
      'https://nfs.faireconomy.media/ff_calendar_thisweek.json',
      ...(web.startsWith('https://') ? [`${web}/api/ff-calendar`] : []),
    ];
    const errs: string[] = [];
    for (const url of sources) {
      try {
        const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 AppDaoVang' }, signal: AbortSignal.timeout(15_000) });
        if (!res.ok) { errs.push(`${new URL(url).host}: HTTP ${res.status}`); continue; }
        const arr: any[] = await res.json();
        if (!Array.isArray(arr)) { errs.push(`${new URL(url).host}: dữ liệu không hợp lệ`); continue; }
        const data = arr.map((e) => ({
          title: String(e.title ?? ''), country: String(e.country ?? ''),
          time: new Date(e.date).toISOString(), impact: String(e.impact ?? ''),
          forecast: String(e.forecast ?? ''), previous: String(e.previous ?? ''),
        }));
        this.calGood = { at: Date.now(), data };
        return data;
      } catch (e) {
        errs.push(`${new URL(url).host}: ${(e as Error).message}`);
      }
    }
    this.calBackoffUntil = Date.now() + 20 * 60_000;
    if (this.calGood && Date.now() - this.calGood.at < 12 * 3600_000) return this.calGood.data;
    throw new Error(errs.join(' · '));
  }

  // ---------------- Surprise: actual (FRED) vs forecast (FF) ----------------
  private async surprises(events: CalEvent[]): Promise<Surprise[]> {
    if (!this.fredConfigured) return [];
    const now = Date.now();
    const out: Surprise[] = [];
    for (const e of events) {
      if (e.country !== 'USD' || Date.parse(e.time) > now) continue;
      const map = SURPRISE_MAP.find((m) => m.re.test(e.title));
      const forecast = parseFF(e.forecast);
      if (!map || forecast == null) continue;
      try {
        // Chỉ tính khi FRED đã cập nhật SAU giờ ra tin (tránh so dự báo mới với số liệu kỳ cũ)
        const upd = await this.fredUpdated(map.series);
        if (upd == null || upd < Date.parse(e.time) - 3600_000) continue;
        const h = await this.fredObs(map.series, 30);
        if (h.length < 13) continue;
        const L = h[h.length - 1].value, P = h[h.length - 2].value;
        let actual: number;
        if (map.calc === 'mom') actual = +(((L / P) - 1) * 100).toFixed(1);
        else if (map.calc === 'yoy') actual = +(((L / h[h.length - 13].value) - 1) * 100).toFixed(1);
        else if (map.calc === 'diffK') actual = Math.round(L - P);
        else actual = +L.toFixed(1);
        const diff = +(actual - forecast).toFixed(map.calc === 'diffK' ? 0 : 1);
        const big = Math.abs(diff) >= SURPRISE_MIN[map.calc] - 1e-9;
        const higher = diff > 0;
        const tilt: Surprise['tilt'] = !big ? 'ĐÚNG DỰ BÁO' : higher === map.hawkishIfHigher ? 'HAWKISH' : 'DOVISH';
        out.push({ title: e.title, time: e.time, forecast, actual, unit: map.calc === 'diffK' ? 'K' : '%', diff, tilt, fredSeries: map.series });
      } catch (err) {
        this.logger.warn(`surprise ${e.title}: ${(err as Error).message}`);
      }
    }
    return out.sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  }

  // ---------------- DXY ----------------
  static readonly DXY_W: [string, number][] = [
    ['EURUSD', -0.576], ['USDJPY', 0.136], ['GBPUSD', -0.119], ['USDCAD', 0.091], ['USDSEK', 0.042], ['USDCHF', 0.036],
  ];
  static dxyFrom(px: Record<string, number>): number | null {
    let v = 50.14348112;
    for (const [s, w] of MacroService.DXY_W) {
      if (!px[s]) return null;
      v *= Math.pow(px[s], w);
    }
    return +v.toFixed(3);
  }

  private async refreshDxyHistory() {
    if (Date.now() - this.dxyAt < 6 * 3600_000 && this.dxyHist.length) return;
    const closes: Record<string, Map<string, number>> = {};
    for (const [s] of MacroService.DXY_W) {
      const cs = await this.market.candles(s, '1d').catch(() => []);
      closes[s] = new Map<string, number>(cs.map((c): [string, number] => [new Date(c.time * 1000).toISOString().slice(0, 10), c.close]));
      await new Promise((r) => setTimeout(r, 9_000)); // ≤ 7 request/phút
    }
    const dates = [...closes.EURUSD.keys()].filter((d) => MacroService.DXY_W.every(([s]) => closes[s].has(d))).sort();
    const hist: SeriesPoint[] = [];
    for (const d of dates) {
      const v = MacroService.dxyFrom(Object.fromEntries(MacroService.DXY_W.map(([s]) => [s, closes[s].get(d)!])));
      if (v) hist.push({ date: d, value: v });
    }
    if (hist.length > 20) {
      this.dxyHist = hist.slice(-260);
      this.dxyAt = Date.now();
      this.logger.log(`DXY: đã tính ${hist.length} phiên từ 6 cặp tiền`);
    }
  }

  private async dxy(): Promise<Dxy> {
    if (this.dxyHist.length > 20) {
      // giá hiện tại từ spot Swissquote (không giới hạn request)
      const spot: Record<string, number> = {};
      for (const [s] of MacroService.DXY_W) {
        const q = await this.market.quote(s).catch(() => null);
        if (q?.price) spot[s] = q.price;
      }
      const now = MacroService.dxyFrom(spot);
      const hist = [...this.dxyHist];
      const today = new Date().toISOString().slice(0, 10);
      if (now) {
        if (hist[hist.length - 1].date === today) hist[hist.length - 1] = { date: today, value: now };
        else hist.push({ date: today, value: now });
      }
      const last = hist[hist.length - 1], prev = hist[hist.length - 6];
      return { value: last.value, change5dPct: prev ? +(((last.value / prev.value) - 1) * 100).toFixed(2) : null, history: hist.slice(-120), source: 'ICE-6 cặp', asOf: last.date, fallback: false };
    }
    // Dự phòng khi chưa tính xong: chỉ số USD rộng của Fed (công bố chậm vài ngày)
    const h = await this.fredObs('DTWEXBGS', 200).catch(() => []);
    if (!h.length) return null;
    const last = h[h.length - 1], prev = h[h.length - 6];
    return { value: last.value, change5dPct: prev ? +(((last.value / prev.value) - 1) * 100).toFixed(2) : null, history: h.slice(-120), source: 'FRED broad USD', asOf: last.date, fallback: true };
  }

  /** Lịch sử dài cho backtest (mặc định ~3 năm quan sát) */
  fredHistory(id: string, limit = 800): Promise<SeriesPoint[]> {
    return this.fredObs(id, limit);
  }

  // ---------------- tổng hợp ----------------
  private snap: { at: number; ttl: number; data: MacroSnapshot } | null = null;

  /** Bản gần nhất đang có trong RAM, không gọi đi đâu. null nếu chưa ai hỏi từ lúc khởi động. */
  peek(): MacroSnapshot | null { return this.snap?.data ?? null; }

  async snapshot(): Promise<MacroSnapshot> {
    if (this.snap && Date.now() - this.snap.at < this.snap.ttl) return this.snap.data;
    const data = await this.buildSnapshot();
    // DXY dự phòng (chưa tính xong DXY thật sau khi server khởi động) → chỉ giữ 1 phút
    this.snap = { at: Date.now(), ttl: data.dxy?.fallback ? 60_000 : 5 * 60_000, data };
    return data;
  }

  private async buildSnapshot(): Promise<MacroSnapshot> {
    {
      const errors: string[] = [];
      const safe = <T>(p: Promise<T>, label: string): Promise<T | null> =>
        p.catch((e) => { errors.push(`${label}: ${(e as Error).message}`); return null; });

      const [y10, real10, be10, y2, dxy, cal] = await Promise.all([
        safe(this.rate('DGS10', 'Lợi suất 10Y'), 'DGS10'),
        safe(this.rate('DFII10', 'Lợi suất thực 10Y (TIPS)'), 'DFII10'),
        safe(this.rate('T10YIE', 'Breakeven 10Y'), 'T10YIE'),
        safe(this.rate('DGS2', 'Lợi suất 2Y'), 'DGS2'),
        safe(this.dxy(), 'DXY'),
        safe(this.calendar(), 'Lịch kinh tế'),
      ]);
      const events = cal ?? [];
      const now = Date.now();
      const usdHigh = events.filter((e) => e.country === 'USD' && e.impact === 'High');
      const surprises = await safe(this.surprises(events.filter((e) => e.impact === 'High' || e.impact === 'Medium')), 'Surprise');
      if (!this.fredConfigured) errors.push('Chưa có FRED_API_KEY trên Render — thiếu lợi suất và số liệu thực tế.');
      return {
        time: new Date().toISOString(),
        fredConfigured: this.fredConfigured,
        rates: { y10, real10, breakeven10: be10, y2 },
        dxy,
        surprises: surprises ?? [],
        upcoming: usdHigh.filter((e) => Date.parse(e.time) > now).slice(0, 8),
        recent: usdHigh.filter((e) => Date.parse(e.time) <= now).slice(-8).reverse(),
        errors,
      };
    }
  }
}
