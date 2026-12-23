'use client';
import { useMemo, useState } from 'react';
import { fmt, short, signed, tone, type Day } from '@/lib/mt5live';

const pad = (n: number) => String(n).padStart(2, '0');

/** Lịch lãi/lỗ đã chốt theo ngày (giờ server sàn) */
export default function PnlCalendar({ daily, today }: { daily: Day[]; today: string }) {
  const [shift, setShift] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const map = useMemo(() => new Map(daily.map((d) => [d[0], d])), [daily]);

  const base = today || new Date().toISOString().slice(0, 10);
  const first = new Date(Date.UTC(+base.slice(0, 4), +base.slice(5, 7) - 1 + shift, 1));
  const y = first.getUTCFullYear(), m = first.getUTCMonth();
  const prefix = `${y}-${pad(m + 1)}`;
  const lead = (first.getUTCDay() + 6) % 7; // tuần bắt đầu thứ Hai
  const count = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const month = daily.filter((d) => d[0].startsWith(prefix));
  const sum = month.reduce((s, d) => s + d[1], 0);
  const win = month.filter((d) => d[1] > 0).length;
  const traded = month.filter((d) => d[2] > 0).length;
  const sel = picked ? map.get(picked) : undefined;

  return (
    <div className="card">
      <div className="flex items-center justify-between mb-3">
        <button onClick={() => { setShift(shift - 1); setPicked(null); }} disabled={shift <= -2} aria-label="Tháng trước" className="w-10 h-10 rounded-lg border border-border disabled:opacity-30">‹</button>
        <div className="text-center">
          <div className="font-semibold">Tháng {m + 1}/{y}</div>
          <div className={`text-sm tabular-nums ${tone(sum)}`}>{signed(sum)}<span className="text-gray-400"> · {win}/{traded} ngày lãi</span></div>
        </div>
        <button onClick={() => { setShift(shift + 1); setPicked(null); }} disabled={shift >= 0} aria-label="Tháng sau" className="w-10 h-10 rounded-lg border border-border disabled:opacity-30">›</button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-gray-500 mb-1">
        {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((d) => <div key={d}>{d}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: lead }, (_, i) => <div key={`x${i}`} />)}
        {Array.from({ length: count }, (_, i) => {
          const id = `${prefix}-${pad(i + 1)}`;
          const d = map.get(id);
          const has = !!d && d[2] > 0;
          const bg = !has ? 'bg-surface' : d![1] > 0 ? 'bg-emerald-500/15' : d![1] < 0 ? 'bg-red-500/15' : 'bg-surface';
          const ring = picked === id ? 'ring-1 ring-accent' : id === today ? 'ring-1 ring-gray-500' : '';
          return (
            <button key={id} onClick={() => setPicked(picked === id ? null : id)} disabled={!d}
              className={`h-12 rounded-md flex flex-col items-center justify-center min-w-0 ${bg} ${ring}`}>
              <span className="text-[11px] text-gray-400 leading-none">{i + 1}</span>
              <span className={`text-[11px] leading-none mt-1.5 tabular-nums font-medium ${has ? tone(d![1]) : 'text-transparent'}`}>{has ? short(d![1]) : '0'}</span>
            </button>
          );
        })}
      </div>
      <div className="mt-3 pt-3 border-t border-border text-sm text-gray-400 min-h-[44px]">
        {sel ? (
          <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
            <span className="text-gray-200">{sel[0].slice(8)}/{sel[0].slice(5, 7)}</span>
            <span className={tone(sel[1])}>{signed(sel[1])}</span>
            <span>{sel[2]} lệnh</span>
            <span>Số dư {fmt(sel[4])}</span>
            {sel[5] > 0 && <span>Sụt giảm lớn nhất {sel[5].toFixed(1)}%</span>}
            {sel[3] !== 0 && <span>{sel[3] > 0 ? 'Nạp' : 'Rút'} {fmt(Math.abs(sel[3]))}</span>}
          </div>
        ) : 'Chạm một ngày để xem chi tiết.'}
      </div>
    </div>
  );
}
