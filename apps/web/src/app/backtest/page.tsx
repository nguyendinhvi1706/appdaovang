'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createChart, ColorType, IChartApi, UTCTimestamp } from 'lightweight-charts';
import AppShell from '@/components/AppShell';
import { api } from '@/lib/api';
import { num, rText, rTone } from '@/lib/daily';
import { fullDate, tfName } from '@/lib/market';

type Trade = {
  direction: 'BUY' | 'SELL'; entryTime: number; entryPrice: number;
  exitTime: number; exitPrice: number; r: number; cost: number; pnl: number; reason: string;
};
type Stats = {
  totalTrades: number; wins: number; losses: number; winRate: number;
  netProfit: number; finalBalance: number; profitFactor: number | null;
  expectancyR: number; expectancyUsd: number; maxDrawdownPct: number;
  maxLoseStreak: number; avgWinUsd: number; avgLossUsd: number;
  stdDevR: number;
};
type Result = {
  symbol: string;
  config: Partial<typeof defaults>;
  candles: { time: number; open: number; high: number; low: number; close: number }[];
  trades: Trade[];
  equity: { time: number; value: number }[];
  /** stats đã trừ phí, gross là cùng những lệnh đó khi chưa trừ */
  stats: Stats; gross: Stats;
  costs: { spread: number; slip: number };
  periodDays: number; periodFrom: number; periodTo: number; candleCount: number;
  /** Máy chủ bản cũ chưa gửi trường này. trades chỉ gồm những lệnh gần nhất, stats tính trên toàn bộ. */
  source?: 'kho' | 'nguon';
  split: { firstHalf: HalfStat; secondHalf: HalfStat };
};
/** Lượt chạy nằm trên máy chủ. TAI: đang tải nến, CHO: chờ lượt khác, TINH: đang tính */
type Job = { id: string; state: 'TAI' | 'CHO' | 'TINH' | 'XONG' | 'LOI' | 'DUNG'; progress: number; error?: string; result?: Result };

const JOB_KEY = 'backtest:job';
const remember = (id: string | null) => { try { if (id) localStorage.setItem(JOB_KEY, id); else localStorage.removeItem(JOB_KEY); } catch { /* bỏ qua */ } };
const recall = () => { try { return localStorage.getItem(JOB_KEY); } catch { return null; } };

/** Khoảng tin cậy 95% của kỳ vọng R — cho biết kết quả có phân biệt được với "vô dụng" hay không.
 *  Đây là thứ quan trọng hơn winrate: nếu khoảng này còn chứa số 0 thì cỡ mẫu chưa đủ để kết luận,
 *  dù lợi nhuận hiển thị có đẹp đến đâu (vài lệnh may mắn cũng cho profit factor rất cao).
 *  Dùng ĐỘ LỆCH CHUẨN THẬT từ backend — trước đây ước lượng bằng giả định "thắng = 2R" cho ra
 *  khoảng hẹp hơn thực tế, tức lạc quan sai. */
function confidence(n: number, expR: number, sdR: number) {
  if (n < 2 || !sdR) return null;
  const se = sdR / Math.sqrt(n);
  return { lo: expR - 1.96 * se, hi: expR + 1.96 * se, t: expR / se };
}

const defaults = {
  symbol: 'XAUUSD', interval: '1h', strategy: 'ema_cross',
  emaFast: 9, emaSlow: 21, rsiPeriod: 14, rsiLower: 30, rsiUpper: 70,
  atrPeriod: 14, slAtrMult: 1.5, rr: 2, riskPercent: 1, initialBalance: 1000,
  fisherPeriod: 10, fisherThreshold: 1.2,
  grid369Unit: 100, grid369Anchor: 0, maxBars: 20000,
};

const strategyLabels: Record<string, string> = {
  ema_cross: 'EMA Cross', rsi_reversion: 'RSI đảo chiều', smc_bos: 'SMC BOS',
  cyclical_extreme: 'Cyclical Extreme (Fisher)', grid_369: 'Lưới 369 (kiểm chứng)',
  live_smc: '⭐ Setup lệnh thật — SMC', live_sk: '⭐ Setup lệnh thật — SK System',
  live_ict: '⭐ ICT (quét thanh khoản + Killzone)',
};

/** Ba cách tạo setup đang có trong app: thuật toán tự chọn điểm vào, cắt lỗ và chốt lời */
const ABOUT: Record<string, string> = {
  live_smc: 'Đúng thuật toán của mục Setup lệnh: giá quét thanh khoản rồi phá cấu trúc cùng chiều H4, sau đó đặt lệnh chờ ở rìa Order Block sát FVG. Cắt lỗ ngoài điểm quét, ít nhất 1,5 lần ATR. Chốt lời ở vùng thanh khoản đối diện, từ 1,5R đến 8R. Quá 96 nến chưa khớp thì huỷ.',
  live_sk: 'Đúng thuật toán của mục Setup lệnh: H4 và H1 cùng chiều, giá hồi về vùng Fibonacci 0,705 đến 0,786 rồi có nến xác nhận mới vào. Cắt lỗ ngoài điểm bắt đầu sóng, chốt lời từ 2R đến 8R.',
  live_ict: 'Như Setup SMC, thêm bốn bộ lọc: chỉ vào giờ London (07 đến 10h) và New York (12 đến 15h) theo giờ UTC, chỉ mua ở nửa dưới và bán ở nửa trên của vùng giá, nến ngày phải cùng chiều, cú đẩy sau khi quét phải đủ mạnh. Lọc chặt nên rất ít lệnh, cần nhiều nến.',
};

type HalfStat = { trades: number; winRate: number; expectancyR: number; profitFactor: number | null };

/** Toàn bộ nến trong kho. Lớn hơn mức này vẫn chỉ có chừng ấy nến. */
const ALL = 500000;

function Progress({ job, gold, note, onStop }: { job: Job | null; gold: boolean; note: string; onStop: () => void }) {
  const box = useRef<HTMLDivElement>(null), p = job?.progress ?? 0;
  // Trên điện thoại khung này nằm dưới mép màn hình, đưa nó lên để thấy app đang chạy
  useEffect(() => { box.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, []);
  const text = job?.state === 'CHO' ? 'Đang chờ một lượt tính khác xong.'
    : job?.state === 'TINH' ? `Đang tính${note}. Rời trang hay khoá máy thì máy chủ vẫn tính tiếp.`
    : gold ? 'Đang đọc nến.' : 'Đang tải nến. Lần đầu mất khoảng 8 giây cho mỗi 5.000 nến.';
  return (
    <div ref={box} className="card mb-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm" role="status">{text}</p>
        <button onClick={onStop} disabled={!job} className="min-h-[2.75rem] shrink-0 rounded-lg border border-border px-4 text-sm hover:border-accent disabled:opacity-50">Dừng</button>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface" role="progressbar" aria-label="Tiến độ" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p}>
        <div className="h-full rounded-full bg-accent transition-[width] duration-700" style={{ width: `${Math.max(3, p)}%` }} />
      </div>
    </div>
  );
}

/** Phí quy về đơn vị quen thuộc của từng mã */
const feeText = (symbol: string, v: number) => /JPY/.test(symbol) ? `${num(v * 100, 1)} pip` : /^(XA[UG]|BTC)/.test(symbol) ? `${num(v, 2)}$` : `${num(v * 1e4, 1)} pip`;
const usd = (v: number) => `${v < 0 ? '−' : '+'}${num(Math.abs(v))}$`;

function Fees({ r }: { r: Result }) {
  const { gross: g, stats: s } = r, gold = r.symbol.startsWith('XAU');
  const rows: [string, string, string, number, number][] = [
    ['Kỳ vọng mỗi lệnh', rText(g.expectancyR, 3), rText(s.expectancyR, 3), g.expectancyR, s.expectancyR],
    ['Lãi lỗ', usd(g.netProfit), usd(s.netProfit), g.netProfit, s.netProfit],
    ['Profit Factor', g.profitFactor == null ? '∞' : num(g.profitFactor, 2), s.profitFactor == null ? '∞' : num(s.profitFactor, 2), (g.profitFactor ?? 9) - 1, (s.profitFactor ?? 9) - 1],
  ];
  return (
    <div className="card mb-4 text-sm">
      <table className="w-full tabular-nums">
        <thead className="text-xs text-gray-400"><tr><th className="pb-1 text-left font-normal">Phí ăn mất bao nhiêu</th><th className="pb-1 text-right font-normal">Trước phí</th><th className="pb-1 text-right font-normal">Sau phí</th></tr></thead>
        <tbody>
          {rows.map(([label, a, b, x, y]) => (
            <tr key={label} className="border-t border-border">
              <td className="py-1.5">{label}</td>
              <td className={`py-1.5 text-right ${rTone(x)}`}>{a}</td>
              <td className={`py-1.5 text-right font-semibold ${rTone(y)}`}>{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs leading-relaxed text-gray-400">
        Spread {feeText(r.symbol, r.costs.spread)} mỗi lệnh, trượt giá {feeText(r.symbol, r.costs.slip)} mỗi lần khớp theo giá thị trường hoặc chạm cắt lỗ.{' '}
        {gold ? 'Cùng mức phí với trang Kiểm định.' : 'Đây là mức ước tính cho tài khoản thường.'} Mọi số khác trên trang này đều đã trừ phí.
        {g.expectancyR > 0 && s.expectancyR <= 0 && <b className="text-amber-300"> Phí đã ăn hết phần lãi.</b>}
      </p>
    </div>
  );
}

export default function BacktestPage() {
  const [form, setForm] = useState({ ...defaults });
  const [shared, setShared] = useState(false);

  // Nhận config từ trang Cộng đồng
  useEffect(() => {
    const raw = localStorage.getItem('backtest-import');
    if (!raw) return;
    localStorage.removeItem('backtest-import');
    try {
      const cfg = JSON.parse(raw);
      setForm((f) => ({ ...f, ...Object.fromEntries(Object.entries(cfg).filter(([k]) => k in defaults)) }));
    } catch {}
  }, []);

  async function share() {
    if (!result) return;
    const cfg = { ...form, ...result.config };
    const title = `${strategyLabels[cfg.strategy] ?? cfg.strategy} ${cfg.symbol} ${cfg.interval}`;
    await api('/shared', {
      method: 'POST',
      body: JSON.stringify({
        type: 'BACKTEST',
        title,
        description: `Đã trừ phí · Win rate ${result.stats.winRate}% · PF ${result.stats.profitFactor ?? '∞'} · ${result.stats.totalTrades} lệnh · Max DD ${result.stats.maxDrawdownPct}%`,
        content: JSON.stringify({ config: cfg, stats: result.stats }, null, 2),
      }),
    });
    setShared(true);
    setTimeout(() => setShared(false), 3000);
  }
  const [result, setResult] = useState<Result | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const priceRef = useRef<HTMLDivElement>(null);
  const equityRef = useRef<HTMLDivElement>(null);
  const chartsRef = useRef<IChartApi[]>([]);
  const resumed = useRef(false);
  const loading = sending || (!!job && ['TAI', 'CHO', 'TINH'].includes(job.state));

  const set = (k: string, v: string | number) => setForm((f) => ({ ...f, [k]: v }));

  /** Nhận trạng thái mới từ máy chủ. old: lượt chạy của lần mở trang trước, cần điền lại cấu hình của nó. */
  const take = useCallback((j: Job, old: boolean) => {
    if (j.state === 'XONG') {
      setJob(null); setResult(j.result!);
      if (old) setForm((f) => ({ ...f, ...j.result!.config }));
    } else if (j.state === 'LOI' || j.state === 'DUNG') {
      remember(null); setJob(null);
      if (j.state === 'LOI') setError(j.error ?? 'Có lỗi khi tính. Thử chạy lại.');
    } else setJob(j);
  }, []);

  // Mở lại trang thì xem tiếp lượt đang chạy, hoặc kết quả gần nhất nếu máy chủ còn giữ
  useEffect(() => {
    const id = recall();
    if (!id) return;
    api<Job>(`/backtest/jobs/${id}`).then((j) => { if (recall() === id) { resumed.current = true; take(j, true); } })
      .catch((e) => { if (e.status === 404 && recall() === id) remember(null); });
  }, [take]);

  async function run() {
    setSending(true); setError(''); setResult(null); setJob(null);
    resumed.current = false;
    try {
      const j = await api<Job>('/backtest/jobs', { method: 'POST', body: JSON.stringify(form) });
      remember(j.id); take(j, false);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }
  function stop() {
    if (job) api(`/backtest/jobs/${job.id}`, { method: 'DELETE' }).catch(() => {});
    remember(null); setJob(null);
  }

  // Hỏi tiến độ
  const jobId = job?.id;
  useEffect(() => {
    if (!jobId) return;
    let off = false, timer: ReturnType<typeof setTimeout> | undefined, misses = 0;
    const again = () => { timer = setTimeout(ask, 1500); };
    const ask = () => api<Job>(`/backtest/jobs/${jobId}`).then((j) => {
      if (off) return;
      misses = 0;
      take(j, resumed.current);
      again(); // xong rồi thì jobId đổi và lượt hẹn này bị huỷ
    }, (e) => {
      if (off) return;
      if (e.status === 404) { remember(null); setJob(null); setError(e.message); return; }
      if (++misses > 8) { setJob(null); setError('Mất kết nối máy chủ. Có mạng lại thì tải lại trang để xem tiếp.'); return; }
      again();
    });
    again();
    return () => { off = true; clearTimeout(timer); };
  }, [jobId, take]);

  // Vẽ chart khi có kết quả
  useEffect(() => {
    chartsRef.current.forEach((c) => c.remove());
    chartsRef.current = [];
    if (!result || !priceRef.current || !equityRef.current) return;

    const opts = {
      layout: { background: { type: ColorType.Solid, color: 'transparent' as const }, textColor: '#9ca3af' },
      grid: { vertLines: { color: 'rgba(48,54,61,0.5)' }, horzLines: { color: 'rgba(48,54,61,0.5)' } },
      timeScale: { timeVisible: true, borderColor: '#30363d' },
      rightPriceScale: { borderColor: '#30363d' },
    };

    const priceChart = createChart(priceRef.current, { ...opts, height: 380 });
    const candleSeries = priceChart.addCandlestickSeries({
      upColor: '#22c55e', downColor: '#ef4444', borderVisible: false,
      wickUpColor: '#22c55e', wickDownColor: '#ef4444',
    });
    candleSeries.setData(result.candles.map((c) => ({
      time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close,
    })));
    // Biểu đồ chỉ có đoạn cuối của dữ liệu, lệnh cũ hơn thì không có chỗ để vẽ
    const first = result.candles[0]?.time ?? 0;
    const markers = result.trades.filter((t) => t.entryTime >= first).flatMap((t) => ([
      {
        time: t.entryTime as UTCTimestamp,
        position: t.direction === 'BUY' ? 'belowBar' as const : 'aboveBar' as const,
        color: t.direction === 'BUY' ? '#22c55e' : '#ef4444',
        shape: t.direction === 'BUY' ? 'arrowUp' as const : 'arrowDown' as const,
        text: t.direction,
      },
      {
        time: t.exitTime as UTCTimestamp,
        position: 'inBar' as const,
        color: t.r > 0 ? '#22c55e' : '#ef4444',
        shape: 'circle' as const,
        text: rText(t.r, 1),
      },
    ])).sort((a, b) => (a.time as number) - (b.time as number));
    candleSeries.setMarkers(markers);
    priceChart.timeScale().fitContent();

    // Đường vốn có thể tới 1.500 điểm, phải cho phép bóp rất hẹp thì điện thoại mới thấy đủ từ đầu tới cuối
    const eqChart = createChart(equityRef.current, { ...opts, timeScale: { ...opts.timeScale, minBarSpacing: 0.05 }, height: 200 });
    const eqSeries = eqChart.addAreaSeries({
      lineColor: '#d4a017', topColor: 'rgba(212,160,23,0.3)', bottomColor: 'rgba(212,160,23,0.02)',
    });
    eqSeries.setData(result.equity.map((e) => ({ time: e.time as UTCTimestamp, value: e.value })));
    eqChart.timeScale().fitContent();

    chartsRef.current = [priceChart, eqChart];
    return () => { chartsRef.current.forEach((c) => c.remove()); chartsRef.current = []; };
  }, [result]);

  const s = result?.stats, about = ABOUT[form.strategy], hidden = s ? s.totalTrades - result!.trades.length : 0;
  const statCards = s ? [
    ['Lợi nhuận ròng', `${s.netProfit >= 0 ? '+' : ''}${s.netProfit}$`, s.netProfit >= 0],
    ['Win Rate', `${s.winRate}% (${s.wins}W/${s.losses}L)`, s.winRate >= 50],
    ['Profit Factor', s.profitFactor ?? '∞', (s.profitFactor ?? 99) >= 1],
    ['Expectancy', `${s.expectancyR}R (${s.expectancyUsd}$/lệnh)`, s.expectancyR >= 0],
    ['Max Drawdown', `${s.maxDrawdownPct}%`, s.maxDrawdownPct < 20],
    ['Chuỗi thua dài nhất', s.maxLoseStreak, s.maxLoseStreak <= 5],
  ] as const : [];

  return (
    <AppShell>
      <h1 className="text-2xl font-bold mb-4">Backtest</h1>

      <div className="card grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3 mb-4 text-sm">
        <label>Symbol
          <select className="input mt-1" value={form.symbol} onChange={(e) => setForm((f) => ({ ...f, symbol: e.target.value, maxBars: e.target.value === 'XAUUSD' ? f.maxBars : Math.min(f.maxBars, 50000) }))}>
            {['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'BTC-USD'].map((x) => <option key={x}>{x}</option>)}
          </select>
        </label>
        <label>Khung
          <select className="input mt-1" value={form.interval} onChange={(e) => set('interval', e.target.value)}>
            {['5m', '15m', '30m', '1h', '4h', '1d'].map((x) => <option key={x}>{x}</option>)}
          </select>
        </label>
        <label className="col-span-2 md:col-span-1">Chiến lược
          <select className="input mt-1" value={form.strategy} onChange={(e) => set('strategy', e.target.value)}>
            <option value="ema_cross">EMA Cross</option>
            <option value="rsi_reversion">RSI đảo chiều</option>
            <option value="smc_bos">SMC BOS</option>
            <option value="cyclical_extreme">Cyclical Extreme (Fisher)</option>
            <option value="grid_369">Lưới 369 (kiểm chứng)</option>
            <option value="live_smc">⭐ Setup lệnh thật — SMC</option>
            <option value="live_sk">⭐ Setup lệnh thật — SK System</option>
            <option value="live_ict">⭐ ICT (quét thanh khoản + Killzone)</option>
          </select>
        </label>
        {about && (
          <p className="col-span-full text-xs leading-relaxed text-gray-400 lg:col-span-3">
            {about} Các ô SL và RR không áp dụng, chỉ <b>Risk %</b> và <b>Vốn ban đầu</b> có tác dụng. Nên chạy khung <b>15m</b> cho khớp với bản chạy thật.
          </p>
        )}
        {form.strategy === 'ema_cross' && (<>
          <label>EMA nhanh<input className="input mt-1" type="number" value={form.emaFast} onChange={(e) => set('emaFast', +e.target.value)} /></label>
          <label>EMA chậm<input className="input mt-1" type="number" value={form.emaSlow} onChange={(e) => set('emaSlow', +e.target.value)} /></label>
        </>)}
        {form.strategy === 'rsi_reversion' && (<>
          <label>RSI kỳ<input className="input mt-1" type="number" value={form.rsiPeriod} onChange={(e) => set('rsiPeriod', +e.target.value)} /></label>
          <label>Quá bán<input className="input mt-1" type="number" value={form.rsiLower} onChange={(e) => set('rsiLower', +e.target.value)} /></label>
          <label>Quá mua<input className="input mt-1" type="number" value={form.rsiUpper} onChange={(e) => set('rsiUpper', +e.target.value)} /></label>
        </>)}
        {form.strategy === 'cyclical_extreme' && (<>
          <label>Fisher kỳ<input className="input mt-1" type="number" value={form.fisherPeriod} onChange={(e) => set('fisherPeriod', +e.target.value)} /></label>
          <label>Ngưỡng cực trị<input className="input mt-1" type="number" step="0.1" value={form.fisherThreshold} onChange={(e) => set('fisherThreshold', +e.target.value)} /></label>
        </>)}
        {form.strategy === 'grid_369' && (<>
          <label title="Chu kỳ lặp lưới, theo đúng tài liệu gốc là 100 cho XAUUSD. Với cặp giá trị nhỏ (VD EURUSD ~1.05) cần đổi đơn vị phù hợp, VD 1.">
            Chu kỳ lưới<input className="input mt-1" type="number" step="1" value={form.grid369Unit} onChange={(e) => set('grid369Unit', +e.target.value)} />
          </label>
          <label title="Pha dịch lưới (mặc định 0 để khách quan, không chọn theo hindsight)">
            Pha lưới (anchor)<input className="input mt-1" type="number" step="1" value={form.grid369Anchor} onChange={(e) => set('grid369Anchor', +e.target.value)} />
          </label>
        </>)}
        <label>SL (×ATR)<input className="input mt-1" type="number" step="0.5" value={form.slAtrMult} onChange={(e) => set('slAtrMult', +e.target.value)} /></label>
        <label>RR (TP)<input className="input mt-1" type="number" step="0.5" value={form.rr} onChange={(e) => set('rr', +e.target.value)} /></label>
        <label>Risk %<input className="input mt-1" type="number" step="0.5" value={form.riskPercent} onChange={(e) => set('riskPercent', +e.target.value)} /></label>
        <label>Vốn ban đầu<input className="input mt-1" type="number" value={form.initialBalance} onChange={(e) => set('initialBalance', +e.target.value)} /></label>
        <label className="col-span-2 md:col-span-1" title="Càng nhiều nến thì càng nhiều lệnh, kết luận càng đáng tin.">
          Độ sâu dữ liệu
          <select className="input mt-1" value={form.maxBars} onChange={(e) => set('maxBars', +e.target.value)}>
            <option value={500}>500 nến (nhanh, KHÔNG đủ kết luận)</option>
            <option value={5000}>5.000 nến</option>
            <option value={20000}>20.000 nến (khuyên dùng)</option>
            <option value={50000}>50.000 nến</option>
            {form.symbol === 'XAUUSD' && <option value={ALL}>{form.interval === '5m' ? 'Toàn bộ kho, từ 10/2020' : 'Toàn bộ kho, từ 05/2012'}</option>}
          </select>
        </label>
        <div className="col-span-full flex flex-wrap gap-2">
          <button className="btn min-w-[11rem] flex-1 sm:flex-none" onClick={run} disabled={loading}>{loading ? 'Đang chạy...' : '▶ Chạy backtest'}</button>
          {result && (
            <button className="min-h-[2.75rem] rounded-lg border border-border px-4 hover:border-accent" onClick={share}>
              {shared ? '✅ Đã chia sẻ' : '📤 Chia sẻ'}
            </button>
          )}
        </div>
      </div>

      {error && <p role="alert" className="text-red-400 mb-4">{error}</p>}
      {loading && <Progress job={job} gold={form.symbol === 'XAUUSD'} onStop={stop}
        note={form.maxBars < ALL ? '' : form.strategy === 'live_smc' ? ' trên toàn bộ kho nến, mất khoảng 10 phút' : ' trên toàn bộ kho nến'} />}

      {s && (
        <>
          {result.candleCount > 0 && <p className="mb-3 text-sm text-gray-400">{num(result.candleCount)} nến {tfName(result.config.interval ?? form.interval)}, từ {fullDate(result.periodFrom)} đến {fullDate(result.periodTo)}{result.source === 'kho' ? ', đọc từ kho' : ''}.</p>}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
            {statCards.map(([label, value, good]) => (
              <div key={label as string} className="card">
                <div className="text-xs text-gray-400">{label}</div>
                <div className={`text-lg font-bold mt-1 ${good ? 'text-green-400' : 'text-red-400'}`}>{value}</div>
              </div>
            ))}
          </div>
          <Fees r={result} />
          {(() => {
            const ci = confidence(s!.totalTrades, s!.expectancyR, s!.stdDevR);
            if (!ci) return null;
            const inconclusive = ci.lo < 0 && ci.hi > 0;
            const tone = inconclusive ? ['border-amber-500/40', 'text-amber-400'] : ci.lo > 0 ? ['border-green-500/40', 'text-green-400'] : ['border-red-500/40', 'text-red-400'];
            return (
              <div className={`card mb-4 border ${tone[0]}`}>
                <div className="text-xs text-gray-400">Độ tin cậy thống kê — {s!.totalTrades} lệnh
                  {result.periodDays ? ` trên ${result.periodDays} ngày dữ liệu` : ''}</div>
                <div className="text-sm mt-1">
                  Khoảng tin cậy 95% của kỳ vọng:{' '}
                  <b className={`whitespace-nowrap ${tone[1]}`}>{rText(ci.lo)} đến {rText(ci.hi)}</b>
                </div>
                <div className="text-xs text-gray-400 mt-1 leading-relaxed">
                  {inconclusive
                    ? '⚠️ Khoảng này CHỨA số 0 — cỡ mẫu chưa đủ để phân biệt chiến lược này với một chiến lược vô dụng. Lợi nhuận hiển thị (dù dương hay âm) có thể hoàn toàn do may rủi. Hãy tăng độ sâu dữ liệu để có nhiều lệnh hơn trước khi kết luận.'
                    : ci.lo > 0
                      ? '✅ Khoảng này nằm hoàn toàn trên 0 — kỳ vọng dương khó giải thích bằng may rủi. Vẫn cần kiểm chứng ngoài mẫu trước khi tin dùng thật.'
                      : '❌ Khoảng này nằm hoàn toàn dưới 0 — chiến lược lỗ một cách có hệ thống, không phải xui.'}
                </div>
              </div>
            );
          })()}
          {(result.split.firstHalf.trades > 1 || result.split.secondHalf.trades > 1) && (() => {
            const a = result.split.firstHalf, b = result.split.secondHalf;
            const bothPositive = a.expectancyR > 0 && b.expectancyR > 0;
            const flipped = a.expectancyR > 0 && b.expectancyR <= 0;
            return (
              <div className={`card mb-4 border ${bothPositive ? 'border-green-500/40' : flipped ? 'border-red-500/40' : 'border-slate-600'}`}>
                <div className="text-xs text-gray-400 mb-2">
                  Kiểm chứng ngoài mẫu — chia đôi dữ liệu theo thời gian
                </div>
                <table className="w-full text-sm">
                  <thead className="text-xs text-gray-400">
                    <tr><th className="text-left font-normal">Giai đoạn</th><th>Lệnh</th><th>Win</th><th>PF</th><th>Kỳ vọng</th></tr>
                  </thead>
                  <tbody>
                    {([['Nửa đầu (dùng để tìm/chỉnh)', a], ['Nửa sau (kiểm chứng thật)', b]] as const).map(([label, h]) => (
                      <tr key={label} className="border-t border-slate-700/60">
                        <td className="py-1">{label}</td>
                        <td className="text-center">{h.trades}</td>
                        <td className="text-center">{h.winRate}%</td>
                        <td className="text-center">{h.profitFactor ?? '∞'}</td>
                        <td className={`text-center font-bold ${h.expectancyR > 0 ? 'text-green-400' : 'text-red-400'}`}>
                          {h.expectancyR > 0 ? '+' : ''}{h.expectancyR}R
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="text-xs text-gray-400 mt-2 leading-relaxed">
                  {flipped
                    ? '❌ Nửa đầu lãi nhưng nửa sau lỗ — dấu hiệu điển hình của việc khớp nhiễu quá khứ (overfitting). Đừng tin kết quả tổng.'
                    : bothPositive
                      ? '✅ Dương ở CẢ HAI nửa — đây là điều kiện tối thiểu để một lợi thế đáng được xem xét (chưa phải bằng chứng đủ).'
                      : 'Kết quả trái chiều hoặc âm — chưa có dấu hiệu của lợi thế bền vững.'}
                </div>
              </div>
            );
          })()}
          <div className="card p-0 overflow-hidden mb-4"><div ref={priceRef} /></div>
          <div className="text-sm text-gray-400 mb-1">Đường vốn (Equity)</div>
          <div className="card p-0 overflow-hidden mb-4"><div ref={equityRef} /></div>

          {hidden > 0 && <p className="mb-2 text-sm text-gray-400">{num(result!.trades.length)} lệnh gần nhất trong {num(s.totalTrades)} lệnh.</p>}
          <div className="card p-0 overflow-x-auto">
            <table className="w-full whitespace-nowrap text-sm">
              <thead>
                <tr className="border-b border-border text-gray-400 text-left">
                  <th className="p-2">#</th><th className="p-2">Chiều</th><th className="p-2">Vào</th>
                  <th className="p-2">Giá vào</th><th className="p-2">Giá thoát</th>
                  <th className="p-2">R</th><th className="p-2">PnL</th><th className="p-2">Lý do</th>
                </tr>
              </thead>
              <tbody>
                {result!.trades.map((t, i) => (
                  <tr key={i} className="border-b border-border last:border-0">
                    <td className="p-2 text-gray-500">{hidden + i + 1}</td>
                    <td className={`p-2 font-semibold ${t.direction === 'BUY' ? 'text-green-400' : 'text-red-400'}`}>{t.direction}</td>
                    <td className="p-2 text-gray-400">{new Date(t.entryTime * 1000).toLocaleString('vi-VN')}</td>
                    <td className="p-2">{t.entryPrice}</td>
                    <td className="p-2">{t.exitPrice}</td>
                    <td className={`p-2 ${t.r >= 0 ? 'text-green-400' : 'text-red-400'}`}>{t.r >= 0 ? '+' : ''}{t.r.toFixed(2)}</td>
                    <td className={`p-2 ${t.r >= 0 ? 'text-green-400' : 'text-red-400'}`}>{t.r >= 0 ? '+' : '-'}{Math.abs(t.pnl)}$</td>
                    <td className="p-2 text-gray-400">{t.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {!s && !loading && !error && (
        <div className="card text-center text-gray-500 py-10">Cấu hình chiến lược rồi bấm "Chạy backtest".</div>
      )}
    </AppShell>
  );
}
