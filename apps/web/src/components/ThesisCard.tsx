'use client';

export type Factor = { key: string; name: string; state: string; score: number; detail: string };
export type Thesis = {
  symbol: string; time: string; price: number;
  dir: 'BULL' | 'BEAR' | null; dirLabel: string;
  score: number; grade: 'MẠNH' | 'TRUNG BÌNH' | 'KHÔNG CÓ LUẬN ĐIỂM';
  factors: Factor[]; altScore: number;
  standAside: { rule: string; active: boolean; detail: string }[]; mustStandAside: boolean;
  structure: { h4: string; d1: string };
  liquidity: { bsl: number[]; ssl: number[] };
  sweep: { side: 'SSL' | 'BSL'; level: number; extreme: number; closeBack: boolean; confirm: { type: string; tf: string; price: number } | null } | null;
  correlations: { realYield: number | null; dxy: number | null; note: string };
  plan: { watchZone: string; invalidation: number | null; invalidationText: string; macroInvalidation: string; slUsd: number | null; riskPct: number; lot: number | null; lossUsd: number | null; lossPct: number | null; overRisk: boolean; target: number | null } | null;
  dataGaps: string[];
};

const fmt = (x: number | null | undefined) => (x == null ? '—' : x.toLocaleString('en-US', { maximumFractionDigits: 2 }));

export function gradeStyle(t: Thesis) {
  if (t.mustStandAside || t.grade === 'KHÔNG CÓ LUẬN ĐIỂM') return 'border-gray-500/50 text-gray-200 bg-gray-500/10';
  if (t.dir === 'BULL') return 'border-green-500/50 text-green-400 bg-green-500/10';
  return 'border-red-500/50 text-red-400 bg-red-500/10';
}

/** Thanh điểm −6…+6 */
function ScoreBar({ score }: { score: number }) {
  const pct = ((Math.max(-6, Math.min(6, score)) + 6) / 12) * 100;
  return (
    <div className="relative h-2 rounded-full bg-gradient-to-r from-gray-600 via-gray-500 to-accent/80 mt-2">
      <div className="absolute top-0 bottom-0 border-l border-dashed border-white/40" style={{ left: `${(6 / 12) * 100}%` }} />
      <div className="absolute top-0 bottom-0 border-l border-dashed border-white/40" style={{ left: `${(10 / 12) * 100}%` }} />
      <div className="absolute -top-1 w-4 h-4 rounded-full bg-white border-2 border-panel shadow" style={{ left: `calc(${pct}% - 8px)` }} />
    </div>
  );
}

export default function ThesisCard({ t, compact = false }: { t: Thesis; compact?: boolean }) {
  const active = t.standAside.filter((s) => s.active);
  return (
    <div className="rounded-xl border border-border bg-surface/60 p-3 text-sm space-y-3">
      {active.length > 0 && (
        <div className="rounded-lg border border-red-500/50 bg-red-500/10 p-2.5">
          <div className="font-bold text-red-400">⛔ Bắt buộc đứng ngoài</div>
          {active.map((s) => <p key={s.rule} className="text-xs text-red-200 mt-1"><b>{s.rule}:</b> {s.detail}</p>)}
        </div>
      )}

      <div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-gray-500">Luận điểm (Bài 15)</span>
          <span className={`ml-auto text-xs font-bold px-2 py-0.5 rounded-full border ${gradeStyle(t)}`}>{t.grade}</span>
        </div>
        <div className="flex items-baseline gap-2 mt-1">
          <span className="text-lg font-bold">{t.dirLabel}</span>
          <span className="text-2xl font-bold tabular-nums ml-auto">{t.score > 0 ? '+' : ''}{t.score}</span>
        </div>
        <ScoreBar score={t.score} />
        <div className="flex justify-between text-[10px] text-gray-500 mt-1"><span>≤ 0 đứng ngoài</span><span>+1…+3 giảm khối lượng</span><span>≥ +4 mạnh</span></div>
        {t.dir && <p className="text-[11px] text-gray-500 mt-1">Luận điểm ngược lại được {t.altScore > 0 ? '+' : ''}{t.altScore} điểm.</p>}
      </div>

      <div className="rounded-lg border border-border overflow-hidden">
        {t.factors.map((f) => (
          <div key={f.key} className="flex gap-2 px-2.5 py-2 border-b border-border/60 last:border-0">
            <span className={`w-7 shrink-0 text-center font-bold tabular-nums ${f.score > 0 ? 'text-green-400' : f.score < 0 ? 'text-red-400' : 'text-gray-500'}`}>{f.score > 0 ? '+1' : f.score < 0 ? '−1' : '0'}</span>
            <div className="min-w-0">
              <div className="text-[13px]"><span className="text-gray-400">{f.name}:</span> <b className="text-gray-100">{f.state}</b></div>
              {!compact && <div className="text-[11px] text-gray-500 break-words">{f.detail}</div>}
            </div>
          </div>
        ))}
      </div>

      {t.plan && !t.mustStandAside && t.grade !== 'KHÔNG CÓ LUẬN ĐIỂM' && (
        <div className="rounded-lg border border-accent/40 bg-accent/5 p-2.5 space-y-1.5">
          <div className="text-xs font-semibold text-accent">Kế hoạch (Phụ lục 4 — Phần C)</div>
          <p className="text-xs text-gray-300">👀 {t.plan.watchZone}</p>
          <p className="text-xs text-gray-200"><b className="text-red-300">✖ Luận điểm SAI khi:</b> {t.plan.invalidationText.replace(/^Luận điểm "[^"]+" SAI nếu /, '')} {t.plan.invalidation != null && <>Mức vô hiệu <b className="tabular-nums">{fmt(t.plan.invalidation)}</b> (cách giá {fmt(t.plan.slUsd)}$).</>}</p>
          {t.plan.macroInvalidation && <p className="text-[11px] text-gray-400">{t.plan.macroInvalidation}</p>}
          <p className="text-xs text-gray-300 tabular-nums">
            Rủi ro {t.plan.riskPct}%{t.grade === 'TRUNG BÌNH' && ' (đã giảm vì luận điểm trung bình)'}
            {t.plan.lot != null ? <> → <b className={t.plan.overRisk ? 'text-red-400' : ''}>{t.plan.lot} lot</b>, mất {fmt(t.plan.lossUsd)}$ ({t.plan.lossPct}%) nếu sai</> : ' — khai báo số dư MT5 để app tính lot'}
            {t.plan.target != null && <> · mục tiêu thanh khoản {fmt(t.plan.target)}</>}
          </p>
          {t.plan.overRisk && <p className="text-xs text-red-400">⚠ Lot nhỏ nhất (0.01) vẫn vượt mức rủi ro {t.plan.riskPct}% — bỏ qua lệnh này, hoặc chờ điểm vào gần mức vô hiệu hơn để SL ngắn lại.</p>}
        </div>
      )}

      {!compact && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg bg-panel border border-border p-2">
            <div className="text-gray-500">BSL (trên giá)</div>
            <div className="tabular-nums text-red-300">{t.liquidity.bsl.map(fmt).join(' · ') || '—'}</div>
          </div>
          <div className="rounded-lg bg-panel border border-border p-2">
            <div className="text-gray-500">SSL (dưới giá)</div>
            <div className="tabular-nums text-green-300">{t.liquidity.ssl.map(fmt).join(' · ') || '—'}</div>
          </div>
        </div>
      )}

      <p className="text-[11px] text-gray-500">📉 {t.correlations.note}{t.correlations.realYield != null && ` (r lợi suất thực = ${t.correlations.realYield}, r DXY = ${t.correlations.dxy ?? '—'})`}</p>
      {t.dataGaps.map((g) => <p key={g} className="text-[11px] text-yellow-400">⚠ {g}</p>)}
    </div>
  );
}
