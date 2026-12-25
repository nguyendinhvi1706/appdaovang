'use client';
import { useState } from 'react';

/** Kiểu dữ liệu khớp với Facts của backend (apps/api/src/ai/analysis.ts) */
export type Level = { price: number; kind: 'support' | 'resistance'; source: string; distUsd: number; distPips: number };
export type Scenario = {
  side: 'BUY' | 'SELL'; withTrend: boolean; entry: number; sl: number; tp1: number; tp2: number;
  riskUsd: number; riskPips: number; rr1: number; rr2: number; blocker: Level | null;
  lot: number | null; lossAtSlUsd: number | null; lossPct: number | null; overRisk: boolean;
};
export type TfFacts = { tf: 'H1' | 'D1'; close: number; ema20: number | null; ema50: number | null; ema200: number | null; rsi14: number | null; rsiLabel: string; trend: string };
export type Facts = {
  symbol: string; time: string; price: number; bid: number | null; ask: number | null; spreadPips: number | null;
  pipSize: number; h1: TfFacts | null; d1: TfFacts | null; atrH1: number | null; atrD1: number | null;
  adr14: number | null; todayHigh: number | null; todayLow: number | null; todayRangePctOfAdr: number | null;
  pdh: number | null; pdl: number | null;
  supports: Level[]; resistances: Level[]; bias: 'BUY' | 'SELL' | 'ĐỨNG NGOÀI'; biasReason: string;
  scenarios: Scenario[]; account: { balance: number | null; currency: string | null; riskPct: number };
  candlesStale: boolean;
};

const trendCls = (t: string) => (t === 'TĂNG' ? 'text-green-400' : t === 'GIẢM' ? 'text-red-400' : 'text-gray-300');
const fmt = (x: number | null | undefined) => (x == null ? '—' : x.toLocaleString('en-US', { maximumFractionDigits: 2 }));

export default function FactsCard({ f, verified, issues, model }: { f: Facts; verified?: boolean; issues?: string[]; model?: string }) {
  const [open, setOpen] = useState(false);
  const biasCls = f.bias === 'BUY' ? 'bg-green-500/15 text-green-400 border-green-500/40' : f.bias === 'SELL' ? 'bg-red-500/15 text-red-400 border-red-500/40' : 'bg-gray-500/10 text-gray-300 border-border';

  return (
    <div className="rounded-xl border border-border bg-surface/60 p-3 text-sm">
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="font-bold">{f.symbol}</span>
        <span className="text-xl font-bold tabular-nums text-white">{fmt(f.price)}</span>
        {f.spreadPips != null && <span className="text-xs text-gray-500">spread {f.spreadPips} pips</span>}
        <span className={`ml-auto text-xs font-semibold px-2 py-0.5 rounded-full border ${biasCls}`}>{f.bias === 'BUY' ? 'EMA đang tăng' : f.bias === 'SELL' ? 'EMA đang giảm' : 'EMA chưa rõ'}</span>
      </div>
      <p className="text-xs text-gray-400 mt-1">{f.biasReason}</p>

      <div className="grid grid-cols-2 gap-2 mt-3">
        {[f.h1, f.d1].map((t) => t && (
          <div key={t.tf} className="rounded-lg bg-panel border border-border p-2">
            <div className="text-xs text-gray-500">Khung {t.tf}</div>
            <div className={`font-semibold ${trendCls(t.trend)}`}>{t.trend}</div>
            <div className="text-xs text-gray-400 tabular-nums">RSI {t.rsi14 ?? '—'} · {t.rsiLabel}</div>
          </div>
        ))}
        <div className="rounded-lg bg-panel border border-border p-2">
          <div className="text-xs text-gray-500">ATR H1</div>
          <div className="font-semibold tabular-nums">{fmt(f.atrH1)}$ <span className="text-xs text-gray-500">({f.atrH1 ? Math.round(f.atrH1 / f.pipSize) : '—'} pips)</span></div>
        </div>
        <div className="rounded-lg bg-panel border border-border p-2">
          <div className="text-xs text-gray-500">Biên độ hôm nay</div>
          <div className="font-semibold tabular-nums">{f.todayRangePctOfAdr ?? '—'}% <span className="text-xs text-gray-500">ADR {fmt(f.adr14)}$</span></div>
        </div>
      </div>

      <div className="mt-3 rounded-lg border border-border overflow-hidden text-xs tabular-nums">
        {[...f.resistances].reverse().map((l) => (
          <div key={'r' + l.price} className="flex items-center gap-2 px-2 py-1.5 border-b border-border/60">
            <span className="w-1.5 h-1.5 rounded-full bg-red-400 shrink-0" />
            <span className="font-semibold text-gray-100 w-[4.6rem] shrink-0">{fmt(l.price)}</span>
            <span className="text-red-300/90 whitespace-nowrap">+{fmt(l.distUsd)}$ · {l.distPips}p</span>
            <span className="ml-auto text-gray-500 truncate text-[11px]">{l.source}</span>
          </div>
        ))}
        <div className="flex items-center gap-2 px-2 py-1.5 bg-accent/10 border-b border-border/60">
          <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
          <span className="font-bold text-accent w-[4.6rem] shrink-0">{fmt(f.price)}</span>
          <span className="text-accent/80">giá hiện tại</span>
        </div>
        {f.supports.map((l) => (
          <div key={'s' + l.price} className="flex items-center gap-2 px-2 py-1.5 border-b border-border/60 last:border-0">
            <span className="w-1.5 h-1.5 rounded-full bg-green-400 shrink-0" />
            <span className="font-semibold text-gray-100 w-[4.6rem] shrink-0">{fmt(l.price)}</span>
            <span className="text-green-300/90 whitespace-nowrap">−{fmt(l.distUsd)}$ · {l.distPips}p</span>
            <span className="ml-auto text-gray-500 truncate text-[11px]">{l.source}</span>
          </div>
        ))}
      </div>
      <div className="flex gap-3 text-[10px] text-gray-500 mt-1">
        <span><i className="inline-block w-1.5 h-1.5 rounded-full bg-red-400 mr-1" />kháng cự</span>
        <span><i className="inline-block w-1.5 h-1.5 rounded-full bg-green-400 mr-1" />hỗ trợ</span>
        <span>p = pips</span>
      </div>

      <button onClick={() => setOpen(!open)} className="text-xs text-accent mt-3">{open ? 'Ẩn kịch bản ▲' : 'Xem kịch bản lệnh ▼'}</button>
      {open && (
        <div className="mt-2 space-y-2">
          <p className="text-xs text-amber-300">Tính từ biên độ giá để tham khảo. Chưa có bằng chứng vào theo các mức này thì có lãi.</p>
          {f.scenarios.map((s) => (
            <div key={s.side} className={`rounded-lg border p-2 ${s.side === 'BUY' ? 'border-green-500/30' : 'border-red-500/30'}`}>
              <div className="flex items-center gap-2 text-xs">
                <span className={`font-bold ${s.side === 'BUY' ? 'text-green-400' : 'text-red-400'}`}>{s.side === 'BUY' ? '▲ BUY' : '▼ SELL'}</span>
                <span className="text-gray-500">{s.withTrend ? 'thuận xu hướng' : 'ngược / chưa rõ xu hướng'}</span>
              </div>
              <div className="grid grid-cols-4 gap-1 mt-1 text-xs tabular-nums">
                <div><div className="text-gray-500">Entry</div>{fmt(s.entry)}</div>
                <div><div className="text-gray-500">SL</div><span className="text-red-400">{fmt(s.sl)}</span></div>
                <div><div className="text-gray-500">TP1 · 1:{s.rr1}</div><span className="text-green-400">{fmt(s.tp1)}</span></div>
                <div><div className="text-gray-500">TP2 · 1:{s.rr2}</div><span className="text-green-400">{fmt(s.tp2)}</span></div>
              </div>
              <div className="text-xs text-gray-400 mt-1">
                Rủi ro {fmt(s.riskUsd)}$ = {s.riskPips} pips
                {s.lot != null && <> · <b className={s.overRisk ? 'text-red-400' : 'text-gray-200'}>{s.lot} lot</b> → mất {fmt(s.lossAtSlUsd)}$ ({s.lossPct}%) nếu chạm SL</>}
                {s.overRisk && <span className="text-red-400"> — vượt mức risk {f.account.riskPct}%</span>}
              </div>
              {s.blocker && <div className="text-xs text-yellow-400 mt-0.5">⚠ {s.blocker.source} {fmt(s.blocker.price)} nằm chắn trước TP1</div>}
            </div>
          ))}
          {f.account.balance == null && <p className="text-xs text-gray-500">Khai báo số dư ở mục "Tài khoản MT5" để app tính lot theo rủi ro {f.account.riskPct}%.</p>}
        </div>
      )}

      <div className="flex items-center gap-2 mt-3 text-[11px] text-gray-500 flex-wrap">
        {verified === true && <span className="text-green-400">✓ Số liệu trong câu trả lời đã được đối chiếu</span>}
        {verified === false && <span className="text-yellow-400">⚠ {issues?.length} chỗ AI viết lệch dữ liệu — tin bảng này hơn</span>}
        {f.candlesStale && <span className="text-red-400">Nến lệch giá spot &gt;1%</span>}
        <span className="ml-auto">{new Date(f.time).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}{model ? ` · ${model}` : ''}</span>
      </div>
      {verified === false && issues && issues.length > 0 && (
        <ul className="mt-1 text-[11px] text-yellow-400/80 list-disc pl-4">{issues.slice(0, 4).map((x) => <li key={x}>{x}</li>)}</ul>
      )}
    </div>
  );
}
