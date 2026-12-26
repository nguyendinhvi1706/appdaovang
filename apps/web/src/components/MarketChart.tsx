'use client';
import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { ColorType, createChart, CrosshairMode, IChartApi, ISeriesApi, LineStyle, SeriesType, UTCTimestamp } from 'lightweight-charts';
import { px } from '@/lib/daily';
import { Chart, dot, IndKey, Shown, signed, stamp, tfName } from '@/lib/market';

/** Màu của từng đường, dùng chung cho biểu đồ, nút bật tắt và dòng chú giải */
export const INK = { ema20: '#d4a017', ema50: '#38bdf8', ema200: '#c084fc', boll: '#8b949e', rsi: '#e6edf3', macd: '#38bdf8', signal: '#fb923c', atr: '#e6edf3', up: '#22c55e', down: '#ef4444' };
type Kind = 'price' | 'rsi' | 'macd' | 'atr';
const HEIGHT: Record<Kind, string> = { price: 'h-[44vh] min-h-[270px] max-h-[470px]', rsi: 'h-[92px]', macd: 'h-[104px]', atr: 'h-[84px]' };
/** Đẩy giờ sang giờ Việt Nam vì thư viện chỉ biết ghi giờ UTC. Nến ngày mang nhãn ngày nên giữ nguyên. */
const shift = (tf: string) => (tf === '1d' ? 0 : 7 * 3600);

/** Giữ các ô biểu đồ chạy cùng nhau. Chỉ ô đang được chạm vào mới dẫn, để chúng không đẩy qua đẩy lại lẫn nhau. */
class Hub {
  lead: Kind = 'price';
  private all = new Map<Kind, { chart: IChartApi; main: ISeriesApi<SeriesType>; value: (t: number) => number | null }>();
  add(k: Kind, x: { chart: IChartApi; main: ISeriesApi<SeriesType>; value: (t: number) => number | null }) {
    const lead = this.all.get('price');
    this.all.set(k, x);
    const r = k !== 'price' ? lead?.chart.timeScale().getVisibleLogicalRange() : null;
    if (r) x.chart.timeScale().setVisibleLogicalRange(r);
    return () => { this.all.delete(k); if (this.lead === k) this.lead = 'price'; };
  }
  range(k: Kind, r: { from: number; to: number } | null) {
    if (k !== this.lead || !r) return;
    for (const [o, x] of this.all) if (o !== k) x.chart.timeScale().setVisibleLogicalRange(r);
  }
  cross(k: Kind, t: number | null) {
    if (k !== this.lead) return;
    for (const [o, x] of this.all) {
      if (o === k) continue;
      const v = t == null ? null : x.value(t);
      if (t == null || v == null) x.chart.clearCrosshairPosition(); else x.chart.setCrosshairPosition(v, t as UTCTimestamp, x.main);
    }
  }
}

type Props = { kind: Kind; hub: Hub; data: Chart; on: Shown; last: boolean; live?: number | null; onHover: (i: number | null) => void; onEdge?: () => void; children: ReactNode };

function Pane({ kind, hub, data, on, last, live, onHover, onEdge, children }: Props) {
  const box = useRef<HTMLDivElement>(null), api = useRef<{ chart: IChartApi; s: Record<string, ISeriesApi<SeriesType>> } | null>(null);
  // Biểu đồ chỉ tạo một lần, nên các hàm bên trong phải đọc giá trị mới nhất qua ref
  const cur = useRef({ data, onHover, onEdge, at: new Map<number, number>() });
  const at = useMemo(() => new Map(data.bars.map((b, i) => [b[0] + shift(data.tf), i])), [data]);
  cur.current = { data, onHover, onEdge, at };

  useEffect(() => {
    const el = box.current!;
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#8b949e', fontSize: 11, attributionLogo: kind === 'price' },
      grid: { vertLines: { color: 'rgba(48,54,61,.45)' }, horzLines: { color: 'rgba(48,54,61,.45)' } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { labelBackgroundColor: '#30363d' }, horzLine: { labelBackgroundColor: '#30363d', labelVisible: kind !== 'rsi' } },
      rightPriceScale: { borderColor: '#30363d', minimumWidth: 70, scaleMargins: kind === 'price' ? { top: 0.2, bottom: 0.06 } : { top: 0.24, bottom: 0.08 } },
      timeScale: { borderColor: '#30363d', timeVisible: true, secondsVisible: false, rightOffset: 3, barSpacing: el.clientWidth < 500 ? 4.6 : 6.5, minBarSpacing: 0.6 },
      handleScroll: { vertTouchDrag: false }, // vuốt dọc trên biểu đồ vẫn cuộn được trang
      // Thang RSI chỉ cần hai mốc 70 và 30, bỏ các mốc khác cho đỡ rối
      localization: { locale: 'vi-VN', priceFormatter: (v: number) => (kind === 'price' ? px(v) : kind !== 'rsi' ? dot(v, 1) : v === 70 || v === 30 ? String(v) : '') },
    });
    const s: Record<string, ISeriesApi<SeriesType>> = {}, quiet = { lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false } as const;
    const line = (key: string, color: string, more = {}) => { s[key] = chart.addLineSeries({ color, lineWidth: 1, ...quiet, ...more }); };
    if (kind === 'price') {
      line('bbUp', INK.boll); line('bbLow', INK.boll); line('bbMid', INK.boll, { lineStyle: LineStyle.Dotted });
      line('ema200', INK.ema200); line('ema50', INK.ema50); line('ema20', INK.ema20);
      s.main = chart.addCandlestickSeries({ upColor: INK.up, downColor: INK.down, borderVisible: false, wickUpColor: INK.up, wickDownColor: INK.down });
    } else if (kind === 'rsi') {
      line('main', INK.rsi, { autoscaleInfoProvider: () => ({ priceRange: { minValue: 12, maxValue: 88 } }) });
      for (const price of [70, 30]) s.main.createPriceLine({ price, color: '#57606a', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, axisLabelColor: '#21262d', axisLabelTextColor: '#8b949e', title: '' });
    } else if (kind === 'macd') {
      s.hist = chart.addHistogramSeries({ ...quiet, base: 0 }); line('main', INK.macd); line('signal', INK.signal);
    } else line('main', INK.atr);
    api.current = { chart, s };

    const value = (t: number) => {
      const { data: d, at: m } = cur.current, i = m.get(t);
      return i == null ? null : kind === 'price' ? d.bars[i][4] : d.ind[kind][i];
    };
    const leave = hub.add(kind, { chart, main: s.main, value });
    chart.timeScale().subscribeVisibleLogicalRangeChange((r) => { hub.range(kind, r); if (r && r.from < 40) cur.current.onEdge?.(); });
    chart.subscribeCrosshairMove((p) => {
      if (kind !== hub.lead) return;
      const t = p.point && p.time != null ? (p.time as number) : null;
      hub.cross(kind, t);
      cur.current.onHover(t == null ? null : cur.current.at.get(t) ?? null);
    });
    return () => { leave(); chart.remove(); api.current = null; };
  }, [kind, hub]);

  useEffect(() => {
    const a = api.current;
    if (!a) return;
    const add = shift(data.tf), time = data.bars.map((b) => (b[0] + add) as UTCTimestamp);
    const pts = (k: IndKey) => data.ind[k].map((value, i) => (value == null ? { time: time[i] } : { time: time[i], value }));
    a.chart.applyOptions({ timeScale: { timeVisible: data.tf !== '1d' } });
    if (kind === 'price') {
      a.s.main.setData(data.bars.map((b, i) => ({ time: time[i], open: b[1], high: b[2], low: b[3], close: b[4] })));
      for (const k of ['ema20', 'ema50', 'ema200', 'bbUp', 'bbMid', 'bbLow'] as const) a.s[k].setData(pts(k));
    } else {
      a.s.main.setData(pts(kind));
      if (kind === 'macd') {
        a.s.signal.setData(pts('signal'));
        // Cột đậm là lực đang tăng, cột nhạt là đang yếu đi
        a.s.hist.setData(data.ind.hist.map((v, i, h) => (v == null ? { time: time[i] } : { time: time[i], value: v, color: `${v >= 0 ? INK.up : INK.down}${Math.abs(v) >= Math.abs(h[i - 1] ?? 0) ? 'cc' : '55'}` })));
      }
    }
  }, [data, kind]);

  // Đổi khung giờ thì về lại nến mới nhất
  useEffect(() => { if (kind === 'price') { hub.lead = 'price'; api.current?.chart.timeScale().resetTimeScale(); } }, [data.tf, kind, hub]);
  useEffect(() => { if (kind === 'price') for (const [k, v] of [['ema20', on.ema], ['ema50', on.ema], ['ema200', on.ema], ['bbUp', on.boll], ['bbMid', on.boll], ['bbLow', on.boll]] as const) api.current?.s[k].applyOptions({ visible: v }); }, [kind, on.ema, on.boll]);
  useEffect(() => { api.current?.chart.applyOptions({ timeScale: { visible: last } }); }, [last]);
  // Giá tức thời đẩy nến cuối chạy giữa hai lần tải nến
  useEffect(() => {
    const b = data.bars[data.bars.length - 1];
    if (kind === 'price' && live && b) api.current?.s.main.update({ time: (b[0] + shift(data.tf)) as UTCTimestamp, open: b[1], high: Math.max(b[2], live), low: Math.min(b[3], live), close: live });
  }, [kind, live, data]);

  const take = () => { hub.lead = kind; };
  return (
    <div className="relative border-t border-border first:border-t-0" onPointerEnter={take} onPointerDown={take} onTouchStart={take} onWheel={take}>
      <div ref={box} className={HEIGHT[kind]} />
      <div className="pointer-events-none absolute left-2 right-[4.25rem] top-1.5 z-10 text-[11px] leading-[1.35] tabular-nums">{children}</div>
    </div>
  );
}

const TITLE = { rsi: 'RSI 14', macd: 'MACD 12 26 9', atr: 'ATR 14' };
const Num = ({ name, v, color, d = 2 }: { name: string; v: number | null | undefined; color: string; d?: number }) => (v == null ? null : <span className="whitespace-nowrap" style={{ color }}>{name} {dot(v, d)}</span>);

/** Biểu đồ nến cùng các ô chỉ báo bên dưới. onOlder: người dùng kéo sắp tới nến cũ nhất đang có. */
export default function MarketChart({ data, on, live, onOlder }: { data: Chart; on: Shown; live: number | null; onOlder: () => void }) {
  const [hub] = useState(() => new Hub()), [hover, setHover] = useState<number | null>(null);
  const n = data.bars.length - 1, i = hover != null && hover <= n ? hover : n, b = data.bars[i], v = (k: IndKey) => data.ind[k][i];
  const under = (['rsi', 'macd', 'atr'] as const).filter((k) => on[k]);
  if (!b) return null;
  const close = i === n && live ? live : b[4], common = { hub, data, on, onHover: setHover };
  return (
    <div role="group" aria-label={`Biểu đồ vàng khung ${tfName(data.tf)}, giá đóng gần nhất ${px(data.bars[n][4])}`}>
      <Pane {...common} kind="price" last={!under.length} live={live} onEdge={onOlder}>
        <div className="flex flex-wrap gap-x-2 text-gray-400"><span className="whitespace-nowrap text-gray-300">{data.tf === '1d' ? new Date(b[0] * 1000).toLocaleDateString('vi-VN', { timeZone: 'UTC' }) : stamp(b[0])}</span>
          {([['Mở', b[1]], ['Cao', Math.max(b[2], close)], ['Thấp', Math.min(b[3], close)]] as const).map(([k, x]) => <span key={k} className="whitespace-nowrap">{k} {px(x)}</span>)}
          <span className="whitespace-nowrap" style={{ color: close >= b[1] ? INK.up : INK.down }}>Đóng {px(close)}</span></div>
        {on.ema && <div className="flex flex-wrap gap-x-2"><Num name="EMA 20" v={v('ema20')} color={INK.ema20} /><Num name="50" v={v('ema50')} color={INK.ema50} /><Num name="200" v={v('ema200')} color={INK.ema200} /></div>}
        {on.boll && <div className="flex flex-wrap gap-x-2"><Num name="Bollinger" v={v('bbUp')} color={INK.boll} /><Num name="và" v={v('bbLow')} color={INK.boll} /></div>}
      </Pane>
      {under.map((k, at) => (
        <Pane key={k} {...common} kind={k} last={at === under.length - 1}>
          <div className="flex flex-wrap gap-x-2">
            <span className="text-gray-500">{TITLE[k]}</span>
            {k !== 'macd' ? <Num name="" v={v(k)} color={INK[k]} d={k === 'rsi' ? 1 : 2} /> : <>
              <Num name="" v={v('macd')} color={INK.macd} /><Num name="tín hiệu" v={v('signal')} color={INK.signal} />
              {v('hist') != null && <span style={{ color: v('hist')! >= 0 ? INK.up : INK.down }}>cột {signed(v('hist')!)}</span>}</>}
          </div>
        </Pane>
      ))}
    </div>
  );
}
