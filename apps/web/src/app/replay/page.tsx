'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createChart, ColorType, IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';
import ChartCover from '@/components/ChartCover';
import Page from '@/components/Page';
import { Icon, Segmented } from '@/components/ui';
import { api } from '@/lib/api';

type Candle = { time: number; open: number; high: number; low: number; close: number };
const speeds = [1, 2, 5, 10] as const;

export default function ReplayPage() {
  const chartRef = useRef<IChartApi | null>(null);
  const roRef = useRef<ResizeObserver | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const candlesRef = useRef<Candle[]>([]);
  const posRef = useRef(0);

  const [symbol, setSymbol] = useState('XAUUSD');
  const [interval, setIntervalV] = useState('1h');
  const [total, setTotal] = useState(0);
  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof speeds)[number]>(2);
  const [error, setError] = useState(''), [loading, setLoading] = useState(true), wanted = useRef('');

  const render = useCallback((idx: number) => {
    const series = seriesRef.current;
    if (!series) return;
    try {
      const shown = candlesRef.current.slice(0, idx);
      series.setData(shown.map((c) => ({
        time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close,
      })));
      posRef.current = idx;
      setPos(idx);
    } catch (e: any) {
      console.error('[replay] render:', e);
      setError(`Lỗi vẽ chart: ${e.message}`);
    }
  }, []);

  const stop = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    setPlaying(false);
  }, []);

  const play = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    setPlaying(true);
    timerRef.current = setInterval(() => {
      if (posRef.current >= candlesRef.current.length) { stop(); return; }
      render(posRef.current + 1);
    }, 1000 / speed);
  }, [speed, render, stop]);

  useEffect(() => {
    if (playing) play(); // đổi tốc độ khi đang chạy
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speed]);

  const load = useCallback(async () => {
    const key = `${symbol}|${interval}`;
    if (wanted.current !== key) { wanted.current = key; candlesRef.current = []; setTotal(0); render(0); }
    stop(); setError(''); setLoading(true);
    try {
      const raw = await api<Candle[]>(`/market/candles/${symbol}?interval=${interval}`);
      if (wanted.current !== key) return;
      const data = raw
        .filter((c) => c && c.open != null && c.close != null)
        .sort((a, b) => a.time - b.time)
        .filter((c, i, arr) => i === 0 || c.time !== arr[i - 1].time);
      if (!data.length) throw new Error('không có nến nào cho mã và khung này');
      candlesRef.current = data;
      setTotal(data.length);
      const start = Math.max(30, Math.floor(data.length * 0.2));
      posRef.current = start; // để initChart vẽ đúng vị trí nếu chart chưa sẵn sàng
      render(start);
      chartRef.current?.timeScale().fitContent();
    } catch (err: any) { if (wanted.current === key) setError(err.message); } finally { if (wanted.current === key) setLoading(false); }
  }, [symbol, interval, render, stop]);

  // Callback ref: AppShell render null lúc check đăng nhập nên div chart xuất hiện
  // MUỘN hơn lần mount đầu — phải tạo chart đúng lúc div gắn vào DOM.
  const initChart = useCallback((el: HTMLDivElement | null) => {
    if (!el || chartRef.current) return;
    const chart = createChart(el, {
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#9ca3af' },
      grid: { vertLines: { color: 'rgba(48,54,61,0.5)' }, horzLines: { color: 'rgba(48,54,61,0.5)' } },
      timeScale: { timeVisible: true, borderColor: '#30363d', rightOffset: 12 },
      rightPriceScale: { borderColor: '#30363d' },
    });
    const series = chart.addCandlestickSeries({
      upColor: '#22c55e', downColor: '#ef4444', borderVisible: false,
      wickUpColor: '#22c55e', wickDownColor: '#ef4444',
    });
    chartRef.current = chart;
    seriesRef.current = series;
    const ro = new ResizeObserver(() => chart.applyOptions({ width: el.clientWidth, height: el.clientHeight }));
    ro.observe(el);
    roRef.current = ro;
    // Nếu dữ liệu đã về trước khi chart sẵn sàng thì vẽ luôn
    if (candlesRef.current.length) {
      render(posRef.current || Math.max(30, Math.floor(candlesRef.current.length * 0.2)));
      chart.timeScale().fitContent();
    }
  }, [render]);

  useEffect(() => () => {
    roRef.current?.disconnect();
    chartRef.current?.remove();
    chartRef.current = null;
    seriesRef.current = null;
  }, []);

  useEffect(() => { load(); return stop; }, [load, stop]);

  const last = candlesRef.current[pos - 1];

  return (
    <Page title="Tua lại phiên" desc="Lùi về quá khứ rồi chạy từng nến để luyện đọc giá. Thử đoán hướng trước khi bấm tới."
      side={<><select className="input w-auto" aria-label="Mã" value={symbol} onChange={(e) => setSymbol(e.target.value)}>{['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'BTC-USD'].map((x) => <option key={x}>{x}</option>)}</select>
        <select className="input w-auto" aria-label="Khung giờ" value={interval} onChange={(e) => setIntervalV(e.target.value)}>{['5m', '15m', '30m', '1h', '4h', '1d'].map((x) => <option key={x}>{x}</option>)}</select></>}>
      <div className="card relative overflow-hidden !p-0" style={{ height: 'calc(100dvh - 24rem)', minHeight: 320 }}>
        <div ref={initChart} className="absolute inset-0" />
        <ChartCover error={error} loading={loading} first={!total} onRetry={load} />
      </div>
      <section aria-label="Điều khiển" className="card mt-4">
        <input type="range" aria-label="Vị trí nến" min={1} max={Math.max(1, total)} value={pos} disabled={!total} className="h-8 w-full accent-[#d4a017]" onChange={(e) => { stop(); render(+e.target.value); }} />
        <p className="flex justify-between gap-3 text-sm tabular-nums text-gray-400"><span>{last ? <>{new Date(last.time * 1000).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric', year: 'numeric' })}, giá <b className="text-gray-100">{last.close.toFixed(2)}</b></> : 'Chưa có nến'}</span><span>{pos}/{total}</span></p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button className="btn-line !px-3" aria-label="Lùi một nến" disabled={!total} onClick={() => { stop(); render(Math.max(1, pos - 1)); }}><Icon name="prev" /></button>
          <button className="btn min-w-[7rem]" disabled={!total} onClick={() => (playing ? stop() : play())}><Icon name={playing ? 'pause' : 'play'} className="h-4 w-4" />{playing ? 'Dừng' : 'Chạy'}</button>
          <button className="btn-line !px-3" aria-label="Tới một nến" disabled={!total} onClick={() => { stop(); render(Math.min(total, pos + 1)); }}><Icon name="next" /></button>
          <div className="w-full sm:ml-auto sm:w-56"><Segmented label="Tốc độ" value={String(speed)} options={speeds.map((x) => [String(x), `${x}×`] as const)} onChange={(x) => setSpeed(+x as (typeof speeds)[number])} /></div>
        </div>
      </section>
    </Page>
  );
}
