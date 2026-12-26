'use client';
import { useState } from 'react';
import { px, rText, rTone } from '@/lib/daily';

type Side = { side: 1 | -1; en: number; ex: number; r: number };
export type BotRow = { d: string; verdict: 'KHOP' | 'LECH' | 'BOT_BO' | 'APP_BO' | 'BOT_TAT'; note: string; app: Side | null; bot: (Side & { lot: number; money: number }) | null; slip: number | null };
export type BotView = { connected: false } | {
  connected: true; online: boolean; ageSec: number; state: string;
  live: { v: string; symbol: string; demo: boolean; algo: boolean; clock: string; spread: number; risk: number; balance: number; currency: string };
  rows: BotRow[]; sum: { days: number; same: number; both: number; slip: number; appR: number; botR: number; missed: number; missedR: number; off: number; money: number };
};
const usd = (v: number) => `${Math.abs(v).toFixed(2).replace('.', ',')}$`;
const day = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;
const FIRST = 8;

/** Bảng đặt lệnh bot khớp thật cạnh lệnh app tính, từng ngày */
export default function BotCompare({ v }: { v: Extract<BotView, { connected: true }> }) {
  const [all, setAll] = useState(false);
  const s = v.sum, diff = s.botR - s.appR;
  if (!v.rows.length) return <p className="text-sm text-gray-400">Chưa có ngày nào để so. Bảng so sẽ hiện sau phiên giao dịch đầu tiên bot có bật.</p>;
  const bad = s.days - s.same;
  return (
    <div>
      <h3 className="font-semibold">So với lệnh app tính</h3>
      <p className="mt-2 text-2xl font-bold tabular-nums">Khớp {s.same}/{s.days} ngày</p>
      <p className="mt-1 text-sm leading-relaxed text-gray-400">
        {s.both > 0 && <>Cùng vào {s.both} lệnh: app <b className={rTone(s.appR)}>{rText(s.appR)}</b>, bot <b className={rTone(s.botR)}>{rText(s.botR)}</b>{Math.abs(diff) >= 0.05 ? `, bot ${diff > 0 ? 'hơn' : 'kém'} ${rText(Math.abs(diff)).slice(1)}` : ''}. Bot vào {s.slip >= 0 ? 'xấu' : 'tốt'} hơn trung bình {usd(s.slip)} mỗi lệnh. </>}
        {s.missed > 0 && <>Bot lỡ {s.missed} lệnh{s.off === s.missed ? ' vì không bật' : s.off ? ` (${s.off} lần vì không bật)` : ''}, kết quả của app ở các lệnh đó là <b className={rTone(s.missedR)}>{rText(s.missedR)}</b>.</>}
        {s.missed === 0 && bad === 0 && 'Bot chưa lỡ lệnh nào.'}
      </p>
      <table className="mt-4 w-full text-sm tabular-nums">
        <thead className="text-left text-xs text-gray-500">
          <tr><th className="pb-2 font-normal">Ngày</th><th className="pb-2 text-right font-normal">App</th><th className="pb-2 text-right font-normal">Bot</th><th className="pb-2 text-right font-normal">Lệch giá vào</th></tr>
        </thead>
        {(all ? v.rows : v.rows.slice(0, FIRST)).map((r) => (
          <tbody key={r.d} className="border-t border-border">
            <tr>
              <td className="py-2.5">{day(r.d)}{(r.app ?? r.bot) && <span className="text-gray-400"> {(r.app ?? r.bot)!.side > 0 ? 'mua' : 'bán'}</span>}</td>
              <Cell x={r.app} none="Bỏ" />
              <Cell x={r.bot} none={r.verdict === 'BOT_TAT' ? 'Tắt' : 'Bỏ'} />
              <td className="py-2.5 text-right text-gray-400">{r.slip == null ? '' : Math.abs(r.slip) < 0.005 ? '0$' : `${r.slip > 0 ? '−' : '+'}${usd(r.slip)}`}</td>
            </tr>
            {r.verdict !== 'KHOP' && r.note && <tr><td colSpan={4} className="pb-2.5 text-amber-200">{r.note}</td></tr>}
          </tbody>
        ))}
      </table>
      {v.rows.length > FIRST && <button onClick={() => setAll(!all)} className="mt-2 min-h-[2.75rem] text-sm text-accent">{all ? 'Thu gọn' : `Xem đủ ${v.rows.length} ngày`}</button>}
      <p className="mt-2 text-xs leading-relaxed text-gray-500">Số ngày chỉ tính những ngày bot có bật. Cột cuối: dấu − là bot vào giá xấu hơn app. Kết quả bot đã gồm spread, hoa hồng và phí qua đêm thật trên sàn. Kết quả app dùng mức phí ước tính.</p>
    </div>
  );
}

function Cell({ x, none }: { x: Side | null; none: string }) {
  if (!x) return <td className="py-2.5 text-right text-gray-500">{none}</td>;
  return <td className="py-2.5 text-right"><b className={rTone(x.r)}>{rText(x.r)}</b><span className="block text-xs text-gray-500">{px(x.en)}</span></td>;
}
