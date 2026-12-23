'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Bot } from '@/lib/mt5bot';
import { fmt } from '@/lib/mt5live';

const R = 66; // R: chỗ cho nhãn giá bên phải

/** Đường giá Bid thật do MT5 gửi lên. Tam giác là lúc vào lệnh, chấm tròn là lúc đóng. */
export default function BotChart({ bot }: { bot: Bot }) {
  // Vẽ đúng theo số pixel thật để chữ không bị thu nhỏ trên điện thoại
  const box = useRef<HTMLElement>(null);
  const [W, setW] = useState(340);
  const H = W < 480 ? 180 : 240;
  const ready = bot.points.length >= 2;
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [ready]);

  const v = useMemo(() => {
    const pts = bot.points;
    if (pts.length < 2) return null;
    const t0 = pts[0][0], t1 = pts[pts.length - 1][0];
    const ev = bot.events.filter((e) => e.kind !== 'INFO' && e.t >= t0 && e.price > 0);
    const all = [...pts.map((p) => p[1]), ...ev.map((e) => e.price)];
    const mid = (Math.min(...all) + Math.max(...all)) / 2;
    const half = Math.max((Math.max(...all) - Math.min(...all)) / 2, 0.25) * 1.15;
    const x = (t: number) => ((Math.min(t, t1) - t0) / (t1 - t0 || 1)) * (W - R - 8) + 4;
    const y = (p: number) => H / 2 - ((p - mid) / half) * (H / 2 - 12);
    return { line: pts.map((p) => `${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(' '), ev, x, y, last: pts[pts.length - 1], grid: [mid + half * 0.7, mid, mid - half * 0.7], sec: Math.round((t1 - t0) / 1000) };
  }, [bot.points, bot.events, W, H]);

  if (!v) return <div className="h-40 flex items-center justify-center text-sm text-gray-500">Đang chờ giá từ MT5</div>;
  const lastY = v.y(v.last[1]);
  return (
    <figure ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block" role="img" aria-label={`Giá ${bot.symbol} hiện ${fmt(v.last[1], bot.digits)}`}>
        {v.grid.map((g) => (
          <g key={g}>
            <line x1="0" x2={W - R} y1={v.y(g)} y2={v.y(g)} stroke="#30363d" strokeWidth="1" />
            {Math.abs(v.y(g) - lastY) > 16 && <text x={W - R + 8} y={v.y(g) + 4} fontSize="12" fill="#8b949e">{fmt(g, 2)}</text>}
          </g>
        ))}
        <polyline points={v.line} fill="none" stroke="#d4a017" strokeWidth="2" strokeLinejoin="round" />
        {v.ev.map((e) => {
          const x = v.x(e.t), y = v.y(e.price);
          if (e.kind === 'OPEN') {
            const d = e.side === 'BUY' ? `M${x - 6},${y + 14} L${x + 6},${y + 14} L${x},${y + 4} Z` : `M${x - 6},${y - 14} L${x + 6},${y - 14} L${x},${y - 4} Z`;
            return <path key={e.id} d={d} fill={e.side === 'BUY' ? '#7dd3fc' : '#fdba74'} />;
          }
          return <circle key={e.id} cx={x} cy={y} r="4" fill={e.profit > 0 ? '#34d399' : '#f87171'} stroke="#161b22" strokeWidth="1.5" />;
        })}
        <rect x={W - R + 2} y={lastY - 11} width={R - 2} height="22" rx="5" fill="#d4a017" />
        <text x={W - R / 2 + 1} y={lastY + 4} fontSize="12" fontWeight="700" textAnchor="middle" fill="#0d1117">{fmt(v.last[1], 2)}</text>
      </svg>
      <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-400 mt-2">
        <span>{v.sec >= 90 ? `${Math.round(v.sec / 60)} phút` : `${v.sec} giây`} gần nhất</span>
        <span><span className="text-sky-300">▲</span> Mua</span><span><span className="text-orange-300">▼</span> Bán</span>
        <span><span className="text-emerald-400">●</span> Đóng lãi</span><span><span className="text-red-400">●</span> Đóng lỗ</span>
      </figcaption>
    </figure>
  );
}
