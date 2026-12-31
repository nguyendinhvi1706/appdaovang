import { Injectable, Logger, OnApplicationBootstrap, ServiceUnavailableException } from '@nestjs/common';
import { NewsReader } from './news';
import { computeVolatility } from './volatility';
import { pipSpec } from '../ai/analysis';
import { keyBook, troubleOf } from '../common/key-book';
import { DAY, holiday, isOpen } from '../data/calendar';

const log = new Logger('Nguồn giá');

type CacheEntry = { data: unknown; expires: number };
type Interval = '5m' | '15m' | '30m' | '1h' | '4h' | '1d';
const TD_INTERVAL: Record<Interval, string> = { '5m': '5min', '15m': '15min', '30m': '30min', '1h': '1h', '4h': '4h', '1d': '1day' };
/** Hạn mức mỗi ngày của Twelve Data gói miễn phí, và số nến tối đa mỗi lần gọi */
export const TD_LIMIT = 800;
const TD_PAGE = 5000;

export type Candle = { time: number; open: number; high: number; low: number; close: number };

function aggregate(candles: Candle[], seconds: number): Candle[] {
  const out: Candle[] = [];
  for (const c of candles) {
    const bucket = Math.floor(c.time / seconds) * seconds;
    const last = out[out.length - 1];
    if (last && last.time === bucket) {
      last.high = Math.max(last.high, c.high);
      last.low = Math.min(last.low, c.low);
      last.close = c.close;
    } else {
      out.push({ time: bucket, open: c.open, high: c.high, low: c.low, close: c.close });
    }
  }
  return out;
}


@Injectable()
export class MarketService implements OnApplicationBootstrap {
  private cache = new Map<string, CacheEntry>();

  /** Đang tải dở: hai nơi cùng hỏi một thứ thì chỉ gọi nguồn một lần. Mọi lần gọi ra ngoài phải có hạn giờ, nếu không một lần
   *  treo sẽ giữ chân tất cả những nơi cùng hỏi, kể cả luật phiên Mỹ. */
  private loading = new Map<string, Promise<unknown>>();

  private cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && hit.expires > Date.now()) return Promise.resolve(hit.data as T);
    const busy = this.loading.get(key);
    if (busy) return busy as Promise<T>;
    const p = fn().then((data) => {
      if (this.cache.size > 400) for (const [k, v] of this.cache) if (v.expires < Date.now()) this.cache.delete(k);
      this.cache.set(key, { data, expires: Date.now() + ttlMs });
      return data;
    }).finally(() => this.loading.delete(key));
    this.loading.set(key, p);
    return p;
  }

  /** Giá spot realtime từ Swissquote (khớp TradingView) — hỗ trợ XAUUSD, XAGUSD, EURUSD... */
  private async swissquoteSpot(symbol: string) {
    const base = symbol.slice(0, 3), quote = symbol.slice(3);
    const url = `https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${base}/${quote}`;
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8_000) });
    if (!res.ok) throw new Error(`Swissquote ${res.status}`);
    const json: any = await res.json();
    const prices = json?.[0]?.spreadProfilePrices?.[0];
    if (!prices) throw new Error('Swissquote: no data');
    const mid = (prices.bid + prices.ask) / 2;
    return {
      symbol,
      price: +mid.toFixed(symbol.startsWith('XAU') ? 2 : 5),
      bid: prices.bid,
      ask: prices.ask,
      previousClose: null as number | null,
      change: null as number | null,
      currency: quote,
      source: 'swissquote',
      time: json?.[0] ? new Date(json[0].ts ?? Date.now()).toISOString() : null,
    };
  }

  /** Fallback: Yahoo Finance */
  private async yahooQuote(symbol: string) {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1m&range=1d`;
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8_000) });
    if (!res.ok) throw new Error(`Yahoo Finance ${res.status}`);
    const json: any = await res.json();
    const meta = json?.chart?.result?.[0]?.meta;
    return {
      symbol,
      price: meta?.regularMarketPrice ?? null,
      bid: null as number | null,
      ask: null as number | null,
      previousClose: meta?.chartPreviousClose ?? null,
      change: meta?.regularMarketPrice != null && meta?.chartPreviousClose != null
        ? +(meta.regularMarketPrice - meta.chartPreviousClose).toFixed(4)
        : null,
      currency: meta?.currency ?? 'USD',
      source: 'yahoo',
      time: meta?.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : null,
    };
  }

  quote(symbol: string) {
    const clean = symbol.replace('=X', '').toUpperCase();
    return this.cached(`quote:${clean}`, 10_000, async () => {
      // Cặp 6 ký tự (FX/kim loại): ưu tiên Swissquote spot, fallback Yahoo
      if (/^[A-Z]{6}$/.test(clean)) {
        try {
          return await this.swissquoteSpot(clean);
        } catch {
          return this.yahooQuote(`${clean}=X`);
        }
      }
      return this.yahooQuote(symbol);
    });
  }


  /** Twelve Data lấp đầy khoảng thị trường ĐÓNG CỬA (cuối tuần) bằng nến GIẢ: hàng trăm nến liên
   *  tiếp có cùng giá mở cửa tới 5 chữ số thập phân, biên độ chỉ ~0.2$ — không phải giao dịch thật.
   *  Nếu giữ lại: ATR bị kéo xuống rất thấp (SL đặt quá sát, dễ quét), swing/Order Block/FVG nhận
   *  diện nhầm trên nhiễu phẳng, EMA bị bóp méo. Nhận diện bằng "giá mở cửa lặp lại y hệt nhiều
   *  lần" (dữ liệu thật gần như không bao giờ trùng tới 5 số lẻ) rồi loại bỏ.
   *
   *  Đồng thời loại nến "gộp gap" đầu phiên mở cửa lại — biên độ phình gấp hàng chục lần bình
   *  thường vì gộp cả khoảng nhảy giá cuối tuần, không phản ánh biến động thật trong 15 phút đó. */
  private stripSyntheticCandles(candles: Candle[]): Candle[] {
    if (candles.length < 10) return candles;

    // (1) Lọc theo LỊCH PHIÊN — cách xác định nhất: thị trường vàng/forex đóng cửa từ thứ Sáu
    // 21:00 UTC đến Chủ Nhật 22:00 UTC. Mọi nến rơi vào khoảng này đều là nến lấp giả.
    let out = candles.filter((c) => {
      const d = new Date(c.time * 1000);
      const day = d.getUTCDay(); // 0=CN, 5=T6, 6=T7
      const hour = d.getUTCHours();
      if (day === 6) return false;                  // cả thứ Bảy
      if (day === 5 && hour >= 21) return false;    // sau giờ đóng cửa thứ Sáu
      if (day === 0 && hour < 22) return false;     // Chủ Nhật trước giờ mở cửa lại
      return true;
    });

    // (2) Giá mở cửa lặp lại y hệt nhiều lần — bắt các khoảng nguồn treo/nghỉ lễ ngoài cuối tuần
    // (dữ liệu thật gần như không bao giờ trùng tới 5 chữ số thập phân).
    const openCount = new Map<number, number>();
    for (const c of out) openCount.set(c.open, (openCount.get(c.open) ?? 0) + 1);
    out = out.filter((c) => (openCount.get(c.open) ?? 0) < 4);

    // (3) Nến "gộp gap" đầu phiên: biên độ trung vị làm mốc (bền với ngoại lệ hơn trung bình).
    const ranges = out.map((c) => c.high - c.low).sort((a, b) => a - b);
    const median = ranges[Math.floor(ranges.length / 2)];
    if (median > 0) out = out.filter((c) => c.high - c.low <= median * 15);

    return out;
  }

  /** Đếm lượt gọi Twelve Data trong ngày. Hết hạn mức thì tối đó app không ra được lệnh, nên những chỗ không gấp phải biết để nhường. */
  private spent = { day: '', n: 0 };
  tdUsed(): number { return this.spent.day === new Date().toISOString().slice(0, 10) ? this.spent.n : 0; }

  /** Gọi time_series của Twelve Data, trả nến xếp theo giờ tăng dần. Ném lỗi khi nguồn từ chối hoặc không có số liệu. */
  private async timeSeries(clean: string, interval: Interval, size: number, timeoutMs: number, endDate?: string | null): Promise<Candle[]> {
    const params = [
      `symbol=${encodeURIComponent(`${clean.slice(0, 3)}/${clean.slice(3)}`)}`, `interval=${TD_INTERVAL[interval]}`, `outputsize=${size}`, 'timezone=UTC',
      `apikey=${process.env.TWELVEDATA_API_KEY}`, ...(endDate ? [`end_date=${encodeURIComponent(endDate)}`] : []),
    ].join('&');
    this.spent = { day: new Date().toISOString().slice(0, 10), n: this.tdUsed() + 1 };
    let res: Response, json: any;
    try { res = await fetch(`https://api.twelvedata.com/time_series?${params}`, { signal: AbortSignal.timeout(timeoutMs) }); json = await res.json().catch(() => null); }
    catch (e) { keyBook.bad('twelve', 'MANG'); throw e; }
    if (!res.ok || json?.status === 'error') { keyBook.bad('twelve', troubleOf(json?.code ?? res.status, json?.message)); throw new Error(json?.message ?? `HTTP ${res.status}`); }
    keyBook.ok('twelve');
    if (!Array.isArray(json?.values) || !json.values.length) throw new Error('không có dữ liệu');
    return json.values.map((v: any) => ({
      time: Math.floor(new Date(v.datetime.replace(' ', 'T') + 'Z').getTime() / 1000),
      open: +v.open, high: +v.high, low: +v.low, close: +v.close,
    })).reverse(); // nguồn trả mới nhất trước
  }

  /** Nến OHLC giá spot thật từ Twelve Data (time_series) — thay thế Yahoo "XAUUSD=X" đã bị Yahoo gỡ
   *  bỏ (404 vĩnh viễn). Cần biến môi trường TWELVEDATA_API_KEY (đăng ký free tại twelvedata.com,
   *  chỉ cần email). Free tier giới hạn 800 request/ngày — chỉ dùng hàm này cho việc TẠO setup (ít
   *  lần gọi), việc THEO DÕI setup đã tạo dùng giá spot Swissquote (không giới hạn) — xem ai/setup-watch.ts.
   *  Trả null nếu chưa cấu hình hoặc gọi lỗi — nơi gọi sẽ tự rơi về chuỗi fallback Yahoo cũ. */
  private async twelveDataCandles(symbol: string, interval: Interval, raw500 = false): Promise<Candle[] | null> {
    const clean = symbol.replace('=X', '').toUpperCase();
    // Twelve Data ở đây chỉ dùng cho cặp FX/kim loại 6 ký tự
    if (!process.env.TWELVEDATA_API_KEY || !/^[A-Z]{6}$/.test(clean)) return null;
    try {
      const raw = await this.timeSeries(clean, interval, 500, 15_000);
      const out = raw500 ? raw : this.stripSyntheticCandles(raw);
      return out.length ? out : null;
    } catch (e: any) {
      log.warn(`Twelve Data ${clean} ${interval}: ${e.message}`);
      return null;
    }
  }

  /** Nến OHLC — ưu tiên giá spot thật từ Twelve Data, rơi về Yahoo Finance (và futures COMEX) nếu
   *  Twelve Data chưa cấu hình hoặc lỗi. Trả kèm `ticker` thực tế đã dùng để nơi cần độ chính xác
   *  giá (Setup lệnh) tự quyết định có tin dữ liệu hay không — xem candlesWithSource(). */
  private candlesRaw(symbol: string, interval: Interval = '1h'): Promise<{ data: Candle[]; ticker: string | null }> {
    const ranges: Record<string, string> = { '5m': '5d', '15m': '5d', '30m': '1mo', '1h': '1mo', '4h': '3mo', '1d': '6mo' };
    const yInterval = interval === '4h' ? '1h' : interval; // Yahoo không có 4h, gộp từ 1h
    return this.cached(`candles:${symbol}:${interval}`, 60_000, async () => {
      const clean = symbol.replace('=X', '').toUpperCase();

      const twelveData = await this.twelveDataCandles(symbol, interval);
      if (twelveData) return { data: twelveData.slice(-500), ticker: `TWELVEDATA:${clean}` };

      // Chuỗi fallback: vàng/bạc dùng futures COMEX khi =X không có dữ liệu
      const candidates: string[] =
        clean === 'XAUUSD' ? ['XAUUSD=X', 'GC=F']
        : clean === 'XAGUSD' ? ['XAGUSD=X', 'SI=F']
        : /^[A-Z]{6}$/.test(clean) ? [`${clean}=X`]
        : [symbol];

      let best: Candle[] | null = null;
      let bestTicker: string | null = null;
      for (const y of candidates) {
        for (const host of ['query1', 'query2']) {
          try {
            const url = `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(y)}?interval=${yInterval}&range=${ranges[interval]}`;
            const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, signal: AbortSignal.timeout(10_000) });
            if (!res.ok) {
              log.warn(`Yahoo ${y} @${host}: HTTP ${res.status}`);
              continue;
            }
            const json: any = await res.json();
            const r = json?.chart?.result?.[0];
            const q = r?.indicators?.quote?.[0];
            if (!r?.timestamp || !q) {
              log.warn(`Yahoo ${y} @${host}: không có dữ liệu ${JSON.stringify(json?.chart?.error ?? '').slice(0, 150)}`);
              continue;
            }
            let out: Candle[] = r.timestamp
              .map((t: number, i: number) => ({
                time: t, open: q.open[i], high: q.high[i], low: q.low[i], close: q.close[i],
              }))
              .filter((c: Candle) => c.close != null && c.open != null);
            if (interval === '4h') out = aggregate(out, 4 * 3600);
            // Sort + khử timestamp trùng (Yahoo hay trả nến cuối trùng giờ) — chart sẽ từ chối dữ liệu nếu không xử lý
            out.sort((a, b) => a.time - b.time);
            out = out.filter((x, i) => i === 0 || x.time !== out[i - 1].time);
            if (out.length >= 30) {
              // Nến phải TƯƠI — nguồn treo/trễ sẽ làm EMA tính sai xu hướng
              const maxAge: Record<string, number> = { '5m': 3 * 3600, '15m': 3 * 3600, '30m': 6 * 3600, '1h': 12 * 3600, '4h': 24 * 3600, '1d': 4 * 86400 };
              const ageSec = Date.now() / 1000 - out[out.length - 1].time;
              if (ageSec <= (maxAge[interval] ?? 12 * 3600)) return { data: out.slice(-500), ticker: y };
              if (!best || out[out.length - 1].time > best[best.length - 1].time) { best = out; bestTicker = y; }
              log.warn(`Yahoo ${y} @${host}: nến trễ ${(ageSec / 3600).toFixed(1)}h — thử nguồn khác`);
            }
          } catch (e: any) {
            log.warn(`Yahoo ${y} @${host}: ${e.message}`);
          }
        }
      }
      // Không nguồn nào tươi (VD: cuối tuần thị trường đóng cửa) → trả nguồn mới nhất có được
      return best ? { data: best.slice(-500), ticker: bestTicker } : { data: [], ticker: null };
    });
  }

  /** Nến 5 phút giá giao ngay, KHÔNG lọc nến biên độ lớn: giờ mở phiên Mỹ hay có nến tin rất dài, bỏ đi là
   *  sai đỉnh/đáy vùng giá. Không có nguồn giao ngay thì trả null (không rơi về giá hợp đồng tương lai). */
  spotCandles5m(symbol: string): Promise<Candle[] | null> {
    return this.cached(`spot5m:${symbol}`, 40_000, () => this.twelveDataCandles(symbol, '5m', true));
  }

  candles(symbol: string, interval: Interval = '1h'): Promise<Candle[]> {
    return this.candlesRaw(symbol, interval).then((r) => r.data);
  }

  /** Như candles(), nhưng kèm ticker nguồn thực tế — dùng ở nơi cần biết có đang lấy nhầm giá
   *  hợp đồng tương lai (GC=F/SI=F) thay vì giá spot thật (XAUUSD=X) hay không, VD Setup lệnh. */
  candlesWithSource(symbol: string, interval: Interval = '1h'): Promise<{ data: Candle[]; ticker: string | null }> {
    return this.candlesRaw(symbol, interval);
  }

  /**
   * Nến LỊCH SỬ SÂU cho Backtest — lấy nhiều tháng/nhiều năm thay vì 500 nến như candles().
   *
   * Vì sao cần: với 500 nến, khung 15m chỉ được ~5 ngày nên mỗi lần backtest chỉ ra 2-9 lệnh —
   * quá ít để kết luận bất cứ điều gì (khoảng tin cậy rộng hơn cả biên độ kỳ vọng). Muốn biết một
   * chiến lược có lợi thế thật hay không cần cỡ 150-800 lệnh.
   *
   * Cách làm: Twelve Data cho tối đa 5000 nến/lần gọi, nên phân trang lùi dần theo `end_date` cho
   * tới khi đủ `maxBars` hoặc hết dữ liệu. Có nghỉ giữa các lần gọi vì gói free giới hạn 8 lần/phút.
   * Kết quả cache 30 phút (backtest hay chạy lại nhiều lần với cùng bộ dữ liệu).
   */
  deepCandles(symbol: string, interval: Interval = '15m', maxBars = 20000, onPage?: (part: number) => void): Promise<Candle[]> {
    return this.cached(`deep:${symbol}:${interval}:${maxBars}`, 30 * 60_000, async () => {
      const clean = symbol.replace('=X', '').toUpperCase();
      // Không có key hoặc không phải cặp 6 ký tự → giữ nguyên hành vi cũ (500 nến)
      if (!process.env.TWELVEDATA_API_KEY || !/^[A-Z]{6}$/.test(clean)) return this.candles(symbol, interval);
      const all = await this.pages(clean, interval, Math.ceil(maxBars / TD_PAGE) + 2, (c) => { onPage?.(Math.min(1, c.length / maxBars)); return c.length >= maxBars; });
      if (!all.length) return this.candles(symbol, interval);

      // Khử trùng lặp giữa các trang + sắp xếp + lọc nến giả cuối tuần (giống candlesRaw)
      const seen = new Set<number>();
      const merged = all
        .sort((a, b) => a.time - b.time)
        .filter((c) => (seen.has(c.time) ? false : (seen.add(c.time), true)));
      return this.stripSyntheticCandles(merged).slice(-maxBars);
    });
  }

  /**
   * Nến 5 phút thô từ lúc `since` tới bây giờ, để ghi vào kho. Ít nhất một trang, tức khoảng 17 ngày, vì một trang hay vài nến cũng tốn một lượt.
   * null khi không có khoá, nguồn lỗi, hoặc đứt giữa chừng nên chưa lùi được tới `since`.
   */
  async spotSince(symbol: string, since: number): Promise<Candle[] | null> {
    if (!process.env.TWELVEDATA_API_KEY) return null;
    const all = await this.pages(symbol, '5m', 12, (c) => c[0].time <= since);
    return all.length && all[0].time <= since ? all : null;
  }

  /** Tải lùi từng trang nến thô cho tới khi `enough`, hết số trang hoặc hết lịch sử. Lỗi giữa chừng thì trả phần đã có. */
  private async pages(clean: string, interval: Interval, maxPages: number, enough: (all: Candle[]) => boolean): Promise<Candle[]> {
    const all: Candle[] = [];
    for (let page = 0, end: string | null = null; page < maxPages; page++) {
      let rows: Candle[];
      try { rows = await this.timeSeries(clean, interval, TD_PAGE, 20_000, end); }
      catch (e: any) { log.warn(`Twelve Data ${clean} ${interval} trang ${page}: ${e.message}`); break; }
      all.unshift(...rows);
      if (enough(all) || rows.length < TD_PAGE) break;
      // Trang sau lấy khoảng thời gian TRƯỚC nến cũ nhất vừa nhận. Nghỉ 8 giây vì gói miễn phí cho 8 lượt mỗi phút.
      end = new Date((rows[0].time - 1) * 1000).toISOString().slice(0, 19).replace('T', ' ');
      await new Promise((r) => setTimeout(r, 8_000));
    }
    return all;
  }

  /** true nếu ticker là hợp đồng tương lai (basis trôi theo thời gian, không phải giá spot thật) */
  static isFuturesTicker(ticker: string | null): boolean {
    return !!ticker && /=F$/.test(ticker);
  }

  gold() {
    return this.quote('XAUUSD');
  }

  private reader = new NewsReader();

  /** Tin vàng và forex, gộp từ nhiều nguồn RSS (xem news.ts) */
  news() {
    return this.cached('news', 5 * 60_000, () => this.reader.read());
  }

  /** Nguồn tin nào đang đọc được, để kiểm tra từ xa qua /api/health */
  newsStatus() {
    return this.reader.status;
  }

  /** Đọc tin sẵn sau khi khởi động, để lần mở trang đầu không phải chờ */
  onApplicationBootstrap() {
    setTimeout(() => this.news().catch(() => {}), 10_000).unref();
  }

  /** Bảng biến động (xem volatility.ts) — cache 2 phút, dùng chung nến đã cache. */
  async volatility(symbol: string) {
    const sym = symbol.toUpperCase();
    return this.cached(`vol:${sym}`, 120_000, async () => {
      const [h1, d1, q] = await Promise.all([
        this.candles(sym, '1h').catch(() => []),
        this.candles(sym, '1d').catch(() => []),
        this.quote(sym).catch(() => null),
      ]);
      const price = q?.price ?? (h1.length ? h1[h1.length - 1].close : null);
      if (price == null || !h1.length) throw new ServiceUnavailableException(`Chưa lấy được dữ liệu nến của ${sym}.`);
      // Ngày lễ Mỹ giá vàng gần như đứng yên, tính vào thì biên độ trung bình bị kéo xuống. Cuối tuần thì theo giờ là phiên đang chạy nhưng thật ra không có ai mua bán.
      const v = computeVolatility(sym, h1, /^XA/.test(sym) ? d1.filter((c) => !holiday(Math.floor(c.time / DAY))) : d1, price, pipSpec(sym, price).pipSize);
      return isOpen(Math.floor(Date.now() / 1000)) ? v : { ...v, sessions: v.sessions.map((s) => (s.status === 'đang chạy' ? { ...s, status: 'đang nghỉ' as const } : s)) };
    });
  }
}
