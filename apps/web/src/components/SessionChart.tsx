'use client';
import { Bar, DayState, hm, px } from '@/lib/daily';
import { spread, useWidth } from '@/lib/useWidth';

const H = 236, TOP = 14, BOTTOM = 26, RIGHT = 62;

/** Một phiên giao dịch: hộp giá của giờ đầu, mức vào lệnh, cắt lỗ và đường đi của giá */
export default function SessionChart({ state: s, bars, price }: { state: DayState; bars: Bar[]; price?: number | null }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  if (!bars.length) return <div ref={ref} />;
  const live = price != null && (s.phase === 'VUNG' || s.phase === 'CHO_PHA' || s.phase === 'CHAY') ? price : null;
  const t0 = s.rangeStart - 1800, t1 = s.closeAt, plot = w - RIGHT;
  const vals = [...bars.flatMap((b) => [b[2], b[3]]), ...(s.sl != null ? [s.sl, s.entry!] : []), ...(live != null ? [live] : [])];
  const mn = Math.min(...vals), mx = Math.max(...vals), pad = (mx - mn) * 0.06 || 1;
  const x = (t: number) => ((t - t0) / (t1 - t0)) * plot;
  const y = (v: number) => TOP + ((mx + pad - v) / (mx - mn + pad * 2)) * (H - TOP - BOTTOM);
  const bw = Math.max(1.4, (plot / ((t1 - t0) / 300)) * 0.62);
  const boxEnd = Math.min(s.rangeEnd, bars[bars.length - 1][0] + 300);
  const last = live ?? bars[bars.length - 1][4];
  const lastX = s.exit ? x(s.exit.t) : x(Math.min(bars[bars.length - 1][0] + 300, t1));

  const marks = [
    ...(s.entry != null ? [{ v: s.entry, name: s.side > 0 ? 'Mua' : 'Bán', c: '#d4a017' }] : []),
    ...(s.sl != null ? [{ v: s.sl, name: 'Cắt lỗ', c: '#f87171' }] : []),
    ...(live != null ? [{ v: live, name: 'Giá', c: '#e6edf3' }] : s.exit ? [{ v: s.exit.price, name: 'Đóng', c: '#e6edf3' }] : []),
  ];
  const ly = spread(marks.map((m) => y(m.v)), 27, TOP + 6, H - BOTTOM - 14);
  const hours: number[] = [];
  for (let t = Math.ceil(t0 / 3600) * 3600; t <= t1; t += 3600) if ((new Date(t * 1000).getUTCHours() + 7) % 2 === 0) hours.push(t);
  const label = `Phiên ${s.date}. ${s.hi != null ? `Vùng giá ${px(s.lo!)} đến ${px(s.hi)}.` : ''} ${marks.map((m) => `${m.name} ${px(m.v)}`).join(', ')}.`;

  return (
    <div ref={ref} className="w-full">
      <svg width={w} height={H} role="img" aria-label={label} className="block">
        {hours.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={TOP} y2={H - BOTTOM} stroke="#21262d" />
            <text x={x(t)} y={H - 8} textAnchor="middle" fontSize="11" fill="#8b949e" className="tabular-nums">{hm(t)}</text>
          </g>
        ))}
        {s.hi != null && s.lo != null && (
          <rect x={x(s.rangeStart)} y={y(s.hi)} width={Math.max(2, x(boxEnd) - x(s.rangeStart))} height={Math.max(1, y(s.lo) - y(s.hi))} fill="#d4a017" fillOpacity=".13" stroke="#d4a017" strokeOpacity=".55" rx="2" />
        )}
        {s.entry != null && <line x1={x(s.rangeEnd)} x2={plot} y1={y(s.entry)} y2={y(s.entry)} stroke="#d4a017" strokeWidth="1.5" />}
        {s.sl != null && <line x1={x(s.rangeEnd)} x2={plot} y1={y(s.sl)} y2={y(s.sl)} stroke="#f87171" strokeWidth="1.25" strokeDasharray="4 4" />}
        {bars.map((b) => {
          const up = b[4] >= b[1], c = up ? '#7d8590' : '#57606a', cx = x(b[0] + 150);
          return (
            <g key={b[0]}>
              <line x1={cx} x2={cx} y1={y(b[2])} y2={y(b[3])} stroke={c} />
              <rect x={cx - bw / 2} width={bw} y={y(Math.max(b[1], b[4]))} height={Math.max(1, Math.abs(y(b[1]) - y(b[4])))} fill={c} />
            </g>
          );
        })}
        {s.fill && <circle cx={x(s.fill.t + 150)} cy={y(s.fill.price)} r="4.5" fill="#d4a017" stroke="#161b22" strokeWidth="2" />}
        {(live != null || s.exit) && <circle cx={lastX} cy={y(s.exit?.price ?? last)} r="4.5" fill="#e6edf3" stroke="#161b22" strokeWidth="2" />}
        {marks.map((m, i) => (
          <g key={m.name}>
            <path d={`M${plot} ${y(m.v)} L${plot + 6} ${ly[i]}`} stroke={m.c} strokeOpacity=".6" fill="none" />
            <text x={plot + 9} y={ly[i] - 2} fontSize="10.5" fill={m.c}>{m.name}</text>
            <text x={plot + 9} y={ly[i] + 10} fontSize="11.5" fontWeight="600" fill="#e6edf3" className="tabular-nums">{px(m.v)}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}
