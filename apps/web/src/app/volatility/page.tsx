'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import AppShell from '@/components/AppShell';
import EconomicCalendar from '@/components/EconomicCalendar';
import { api } from '@/lib/api';
import { dayOf, noon, Overview, usd } from '@/lib/models';
import { useLoad } from '@/lib/useLoad';

type Session = { id: string; name: string; hours: string; avgRange: number | null; todayRange: number | null; status: 'chưa mở' | 'đang chạy' | 'đã xong'; pctOfAvg: number | null };
type Vol = {
  symbol: string; time: string; price: number; pipSize: number;
  regime: { label: 'CAO' | 'BÌNH THƯỜNG' | 'THẤP'; ratio: number | null; note: string };
  atrH1: number | null; atrH1Avg: number | null; atrD1: number | null; adr14: number | null;
  today: { high: number | null; low: number | null; range: number | null; pctOfAdr: number | null; projUp: number | null; projDown: number | null };
  sessions: Session[];
  hourly: { vnHour: number; avgRange: number; samples: number }[];
  daily: { date: string; range: number; up: boolean }[];
};

const SYMBOLS = ['XAUUSD', 'XAGUSD', 'EURUSD', 'GBPUSD', 'USDJPY'];
const sessColor: Record<string, string> = { asia: 'bg-sky-500', europe: 'bg-violet-500', us: 'bg-accent' };
const sessOf = (h: number) => (h >= 7 && h < 14 ? 'asia' : h >= 14 && h < 19 ? 'europe' : h >= 19 || h < 4 ? 'us' : 'off');
const fmt = (x: number | null | undefined, d = 2) => (x == null ? '—' : x.toLocaleString('en-US', { maximumFractionDigits: d }));
const pips = (x: number | null, ps: number) => (x == null ? '' : `${Math.round(x / ps)} pips`);

function TodayGauge({ v }: { v: Vol }) {
  const { low, high, projUp, projDown, pctOfAdr } = v.today;
  if (low == null || high == null || projUp == null || projDown == null) return null;
  if ((pctOfAdr ?? 0) >= 100) {
    // Đã chạy hết (hoặc vượt) biên độ ngày trung bình → "vùng kỳ vọng" không còn ý nghĩa
    const pos = (x: number) => `${((x - low) / (high - low || 1)) * 100}%`;
    return (
      <div className="mt-4">
        <div className="relative h-9">
          <div className="absolute inset-x-0 top-2.5 h-4 rounded bg-red-400/60" />
          <div className="absolute top-0 h-9 w-0.5 bg-white" style={{ left: pos(v.price) }} />
        </div>
        <div className="flex justify-between text-[11px] text-gray-400 tabular-nums mt-1">
          <span>Đáy hôm nay<br /><b className="text-gray-200">{fmt(low)}</b></span>
          <span className="text-center">Giá<br /><b className="text-white">{fmt(v.price)}</b></span>
          <span className="text-right">Đỉnh hôm nay<br /><b className="text-gray-200">{fmt(high)}</b></span>
        </div>
        <p className="text-xs text-red-300 mt-2">
          Hôm nay giá đã chạy {pctOfAdr}% biên độ ngày trung bình (ADR {fmt(v.adr14)}$). Ngày chạy vượt ADR thường là ngày có tin hoặc phá vỡ mạnh — giá dễ giật hai đầu, nên giảm khối lượng và nới SL.
        </p>
      </div>
    );
  }
  const min = Math.min(projDown, low), max = Math.max(projUp, high);
  const pos = (x: number) => `${((x - min) / (max - min || 1)) * 100}%`;
  return (
    <div className="mt-4">
      <div className="relative h-9">
        <div className="absolute inset-x-0 top-3.5 h-2 rounded-full bg-border/60" />
        <div className="absolute top-3.5 h-2 rounded-full bg-accent/25" style={{ left: pos(projDown), right: `calc(100% - ${pos(projUp)})` }} />
        <div className="absolute top-2.5 h-4 rounded bg-accent/70" style={{ left: pos(low), right: `calc(100% - ${pos(high)})` }} />
        <div className="absolute top-0 h-9 w-0.5 bg-white" style={{ left: pos(v.price) }} />
      </div>
      <div className="flex justify-between text-[11px] text-gray-400 tabular-nums mt-1">
        <span>Đáy kỳ vọng<br /><b className="text-gray-200">{fmt(projDown)}</b></span>
        <span className="text-center">Hôm nay {fmt(low)} – {fmt(high)}<br /><b className="text-white">Giá {fmt(v.price)}</b></span>
        <span className="text-right">Đỉnh kỳ vọng<br /><b className="text-gray-200">{fmt(projUp)}</b></span>
      </div>
      <p className="text-[11px] text-gray-500 mt-2">
        Vùng kỳ vọng = đáy hôm nay + ADR và đỉnh hôm nay − ADR. Giá đã đi hết vùng này thì khả năng chạy tiếp trong ngày thấp hơn.
      </p>
    </div>
  );
}

/** Con số của mô hình biên độ, chỉ có với vàng. Chưa tải được thì thôi, phần còn lại của trang không phụ thuộc vào nó. */
function Guess() {
  const f = useLoad<Overview>('/models').data?.next;
  if (!f) return null;
  return (
    <p className="mt-4 border-t border-border pt-3 text-sm leading-relaxed text-gray-300">
      Mô hình đoán phiên {dayOf(noon(f.date))} đi khoảng <b className="text-gray-50">{usd(f.usd)} USD</b>, cứ mười phiên thì tám phiên trong khoảng {usd(f.low)} đến {usd(f.high)}. <Link href="/models" className="text-accent underline underline-offset-4">Xem điểm của mô hình</Link>
    </p>
  );
}

export default function VolatilityPage() {
  const [symbol, setSymbol] = useState('XAUUSD');
  const [v, setV] = useState<Vol | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setErr('');
      setV(await api<Vol>(`/market/volatility/${symbol}`));
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }, [symbol]);

  useEffect(() => {
    setLoading(true);
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  const nowVnH = (new Date().getUTCHours() + 7) % 24;
  const maxH = v ? Math.max(...v.hourly.map((h) => h.avgRange), 0.0001) : 1;
  const maxD = v ? Math.max(...v.daily.map((d) => d.range), 0.0001) : 1;
  const regimeCls = v?.regime.label === 'CAO' ? 'text-red-400 border-red-400/50 bg-red-400/10' : v?.regime.label === 'THẤP' ? 'text-sky-300 border-sky-400/50 bg-sky-400/10' : 'text-green-400 border-green-400/50 bg-green-400/10';

  return (
    <AppShell>
      <div className="flex items-center gap-3 flex-wrap mb-4">
        <h1 className="text-2xl font-bold">Biến động</h1>
        <select className="input w-auto py-1.5" value={symbol} onChange={(e) => setSymbol(e.target.value)}>
          {SYMBOLS.map((s) => <option key={s}>{s}</option>)}
        </select>
        {v && <span className="text-xs text-gray-500 ml-auto">Cập nhật {new Date(v.time).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} · tự làm mới mỗi phút</span>}
      </div>

      {loading && !v && <div className="card text-gray-400">Đang tính biến động…</div>}
      {err && <div className="card text-red-400 text-sm">❌ {err}</div>}

      {v && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="card lg:col-span-2">
              <div className="flex items-start gap-3 flex-wrap">
                <div>
                  <div className="text-sm text-gray-400">Mức biến động hiện tại</div>
                  <div className={`inline-block mt-1 text-2xl font-bold px-3 py-1 rounded-lg border ${regimeCls}`}>{v.regime.label}</div>
                </div>
                <div className="ml-auto text-right">
                  <div className="text-sm text-gray-400">Biên độ hôm nay</div>
                  <div className="text-3xl font-bold tabular-nums">{v.today.pctOfAdr ?? '—'}<span className="text-lg text-gray-400">% ADR</span></div>
                  <div className="text-xs text-gray-500 tabular-nums">{fmt(v.today.range)}$ / ADR {fmt(v.adr14)}$</div>
                </div>
              </div>
              <p className="text-sm text-gray-300 mt-3">{v.regime.note}</p>
              {(v.today.pctOfAdr ?? 0) >= 100 && v.regime.label !== 'CAO' && (
                <p className="text-sm text-red-300 mt-1">Riêng hôm nay biên độ đã vượt mức trung bình ngày ({v.today.pctOfAdr}% ADR).</p>
              )}
              <TodayGauge v={v} />
              {symbol === 'XAUUSD' && <Guess />}
            </div>

            <div className="card grid grid-cols-2 gap-3 content-start text-sm">
              <div><div className="text-gray-500 text-xs">ATR H1 hiện tại</div><div className="font-bold tabular-nums">{fmt(v.atrH1)}$</div><div className="text-xs text-gray-500">{pips(v.atrH1, v.pipSize)}</div></div>
              <div><div className="text-gray-500 text-xs">Biên độ giờ TB 15 ngày</div><div className="font-bold tabular-nums">{fmt(v.atrH1Avg)}$</div><div className="text-xs text-gray-500">{pips(v.atrH1Avg, v.pipSize)}</div></div>
              <div><div className="text-gray-500 text-xs">Tỉ lệ hiện tại / TB</div><div className="font-bold tabular-nums">{v.regime.ratio != null ? `×${v.regime.ratio}` : '—'}</div></div>
              <div><div className="text-gray-500 text-xs">ATR D1</div><div className="font-bold tabular-nums">{fmt(v.atrD1)}$</div><div className="text-xs text-gray-500">{pips(v.atrD1, v.pipSize)}</div></div>
              <p className="col-span-2 text-[11px] text-gray-500">Gợi ý SL tối thiểu ≈ 1.5 × ATR H1 = <b className="text-gray-300">{fmt(v.atrH1 ? v.atrH1 * 1.5 : null)}$</b> để không bị nhiễu quét.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {v.sessions.map((s) => (
              <div key={s.id} className="card">
                <div className="flex items-center gap-2">
                  <span className={`w-2.5 h-2.5 rounded-full ${sessColor[s.id]}`} />
                  <span className="font-semibold">{s.name}</span>
                  <span className="text-xs text-gray-500">{s.hours}</span>
                  <span className={`ml-auto text-xs px-2 py-0.5 rounded-full border ${s.status === 'đang chạy' ? 'border-accent text-accent' : 'border-border text-gray-500'}`}>{s.status}</span>
                </div>
                <div className="flex items-baseline gap-2 mt-2 tabular-nums">
                  <span className="text-2xl font-bold">{s.todayRange != null ? `${fmt(s.todayRange)}$` : '—'}</span>
                  <span className="text-xs text-gray-500">TB {fmt(s.avgRange)}$ · {pips(s.avgRange, v.pipSize)}</span>
                </div>
                <div className="h-2 rounded-full bg-border/60 mt-2 overflow-hidden">
                  <div className={`h-full ${(s.pctOfAvg ?? 0) > 130 ? 'bg-red-400' : sessColor[s.id]}`} style={{ width: `${Math.min(100, s.pctOfAvg ?? 0)}%` }} />
                </div>
                <div className="text-xs text-gray-500 mt-1">{s.pctOfAvg != null ? `${s.pctOfAvg}% so với biên độ trung bình phiên` : 'Phiên chưa mở hôm nay'}</div>
              </div>
            ))}
          </div>

          <div className="card">
            <div className="flex items-center gap-3 flex-wrap mb-3">
              <h2 className="font-semibold">Biên độ trung bình theo giờ (giờ VN)</h2>
              <div className="flex gap-3 text-xs text-gray-400 ml-auto">
                <span><i className="inline-block w-2 h-2 rounded-full bg-sky-500 mr-1" />Á</span>
                <span><i className="inline-block w-2 h-2 rounded-full bg-violet-500 mr-1" />Âu</span>
                <span><i className="inline-block w-2 h-2 rounded-full bg-accent mr-1" />Mỹ</span>
              </div>
            </div>
            <div className="flex items-end gap-[3px] h-40">
              {v.hourly.map((h) => {
                const sess = sessOf(h.vnHour);
                return (
                  <div key={h.vnHour} className="flex-1 h-full flex flex-col justify-end items-center min-w-0" title={`${h.vnHour}:00 — TB ${h.avgRange}$`}>
                    <div className={`w-full rounded-t ${sess === 'off' ? 'bg-gray-600' : sessColor[sess]} ${h.vnHour === nowVnH ? 'ring-2 ring-white' : 'opacity-80'}`}
                      style={{ height: `${(h.avgRange / maxH) * 100}%` }} />
                  </div>
                );
              })}
            </div>
            <div className="flex gap-[3px] mt-1 text-[10px] text-gray-500 tabular-nums">
              {v.hourly.map((h) => <div key={h.vnHour} className="flex-1 text-center min-w-0">{h.vnHour % 3 === 1 ? h.vnHour : ''}</div>)}
            </div>
            <p className="text-xs text-gray-500 mt-2">
              Giờ mạnh nhất: <b className="text-gray-300">{[...v.hourly].sort((a, b) => b.avgRange - a.avgRange).slice(0, 3).map((h) => `${h.vnHour}h (${h.avgRange}$)`).join(', ')}</b>. Ô viền trắng là giờ hiện tại.
            </p>
          </div>

          <div className="card">
            <h2 className="font-semibold mb-3">Biên độ 20 ngày gần nhất</h2>
            <div className="flex items-end gap-1 h-28">
              {v.daily.map((d) => (
                <div key={d.date} className="flex-1 h-full flex flex-col justify-end min-w-0" title={`${d.date}: ${d.range}$`}>
                  <div className={`w-full rounded-t ${d.up ? 'bg-green-500/70' : 'bg-red-500/70'}`} style={{ height: `${(d.range / maxD) * 100}%` }} />
                </div>
              ))}
            </div>
            <div className="flex justify-between text-[10px] text-gray-500 mt-1">
              <span>{v.daily[0]?.date.slice(5)}</span>
              {v.adr14 != null && <span>ADR 14 ngày: <b className="text-gray-300">{fmt(v.adr14)}$</b> ({pips(v.adr14, v.pipSize)})</span>}
              <span>{v.daily[v.daily.length - 1]?.date.slice(5)}</span>
            </div>
          </div>

          <div className="card">
            <h2 className="font-semibold mb-1">Tin quan trọng sắp tới</h2>
            <p className="text-xs text-gray-500 mb-2">Tin mạnh (CPI, NFP, FOMC…) thường làm biên độ giờ ra tin lớn hơn hẳn bình thường. Tránh vào lệnh sát giờ tin.</p>
            <EconomicCalendar height={420} />
          </div>
        </div>
      )}
    </AppShell>
  );
}
