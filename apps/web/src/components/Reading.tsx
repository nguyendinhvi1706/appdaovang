'use client';
import { ReactNode, useState } from 'react';
import { Icon, Panel } from '@/components/ui';
import { Analysis, Finding, Lean, leanTone, leanWord, Level, LEVEL, Measured, Overview, Reason } from '@/lib/agents';
import { num, px } from '@/lib/daily';
import { signed, stamp } from '@/lib/market';

export const LeanIcon = ({ lean, className = 'h-4 w-4' }: { lean: Lean | null; className?: string }) => (
  <span className={`shrink-0 ${leanTone(lean)}`}><Icon name={lean === 1 ? 'up' : lean === -1 ? 'down' : 'flat'} className={className} /><span className="sr-only">{leanWord(lean)}</span></span>
);

/** Ba vạch cho ba mức chắc chắn. tight: màn hình hẹp thì chỉ còn ba vạch. */
export function Sure({ level, tight }: { level: Level; tight?: boolean }) {
  const n = level === 'CAO' ? 3 : level === 'VUA' ? 2 : 1;
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-sm">
      <span className="flex gap-0.5" aria-hidden="true">{[1, 2, 3].map((i) => <span key={i} className={`h-2.5 w-1.5 rounded-[1px] ${i <= n ? 'bg-accent' : 'bg-border'}`} />)}</span><span className={tight ? 'sr-only sm:not-sr-only' : ''}>{LEVEL[level]}</span>
    </span>
  );
}

/**
 * Cán cân số đo: mỗi vạch là một số đo, mọc lên nếu nghiêng tăng, đâm xuống nếu nghiêng giảm, nằm ngang nếu không nghiêng.
 * Nhìn một cái là biết các số đo đồng thuận hay cãi nhau, và cãi nhau ở đâu. Bấm vào một nhóm thì mở phần giải thích của nhóm đó.
 */
export function Scale({ findings, onPick }: { findings: Finding[]; onPick: (id: Finding['id']) => void }) {
  const groups = findings.filter((f) => f.id !== 'volatility');
  return (
    <div className="flex gap-3 sm:gap-5">
      {groups.map((f) => {
        const n = (l: Lean) => f.reasons.filter((r) => r.lean === l).length;
        return (
          <button key={f.id} onClick={() => onPick(f.id)} style={{ flexGrow: Math.max(2, f.reasons.length) }} aria-label={`${f.name}: ${n(1)} số đo nghiêng tăng, ${n(-1)} nghiêng giảm, ${n(0)} không nghiêng. Xem lý do.`}
            className="group min-w-0 basis-0 rounded-md pb-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent">
            <span className="relative flex h-16 items-center justify-center gap-1 border-border before:absolute before:inset-x-0 before:top-1/2 before:h-px before:bg-border" aria-hidden="true">
              {f.reasons.map((r, i) => <Bar key={i} lean={r.lean} />)}
            </span>
            <span className="mt-1 block truncate text-center text-xs text-gray-400 group-hover:text-gray-100">{f.name}</span>
          </button>
        );
      })}
    </div>
  );
}
const Bar = ({ lean }: { lean: Lean }) => (
  <span className="relative z-10 flex h-full max-w-[1.375rem] flex-1 flex-col">
    <span className={`flex-1 rounded-t-[3px] ${lean === 1 ? 'bg-emerald-400' : ''}`} />
    <span className={`h-[3px] ${lean ? '' : 'rounded bg-gray-500'}`} />
    <span className={`flex-1 rounded-b-[3px] ${lean === -1 ? 'bg-red-400' : ''}`} />
  </span>
);

const Why = ({ r }: { r: Reason }) => <li className="flex gap-2.5"><LeanIcon lean={r.lean} className="mt-0.5 h-4 w-4" /><span className="min-w-0 break-words">{r.text}</span></li>;

/** Năm nhận định, mở từng cái để xem lý do */
export function Findings({ findings, open, onToggle }: { findings: Finding[]; open: Finding['id'] | null; onToggle: (id: Finding['id'] | null) => void }) {
  return (
    <Panel title="Từng nhận định và lý do" icon="layers">
      <ul className="-my-1 divide-y divide-border">
        {findings.map((f) => {
          const on = open === f.id;
          return (
            <li key={f.id} id={`y-${f.id}`} className="scroll-mt-20">
              <button aria-expanded={on} onClick={() => onToggle(on ? null : f.id)} className="flex min-h-[3.5rem] w-full items-center gap-3 py-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                <LeanIcon lean={f.lean} className="h-5 w-5" />
                <span className="min-w-0 flex-1"><span className="block text-sm text-gray-400">{f.name}</span><span className="block text-gray-100">{f.text}</span></span>
                <Icon name="chevron" className={`h-4 w-4 shrink-0 text-gray-500 transition-transform ${on ? 'rotate-90' : ''}`} />
              </button>
              {on && (
                <div className="space-y-3 pb-4 pl-8 text-sm leading-relaxed text-gray-300">
                  <ul className="space-y-2">{f.reasons.map((r, i) => <Why key={i} r={r} />)}</ul>
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-gray-400"><Sure level={f.level} /><span>{f.why}.</span></p>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

export function Conflicts({ a }: { a: Analysis }) {
  return (
    <Panel title="Chỗ các nhận định ngược nhau" icon="split">
      {a.conflicts.length ? (
        <ul className="-my-1 divide-y divide-border">
          {a.conflicts.map((c) => (
            <li key={c.code} className="py-3 text-sm leading-relaxed">
              <p className="text-gray-100">{c.text}{c.heavy && <span className="ml-2 whitespace-nowrap rounded border border-amber-300/50 px-1.5 py-0.5 text-xs text-amber-300">Mâu thuẫn lớn</span>}</p>
              {c.past && <p className="mt-1 text-gray-400">{c.past}</p>}
            </li>
          ))}
        </ul>
      ) : <p className="py-1 text-sm text-gray-400">Lượt này không có nhận định nào ngược nhau.</p>}
    </Panel>
  );
}

/** Các mức giá đáng chú ý xếp từ cao xuống thấp, so với giá lúc phân tích */
export function Ladder({ a }: { a: Analysis }) {
  const rows = [...a.levels.up.map((p) => ({ p, k: 'Đỉnh 4 giờ chưa bị phá' })), ...a.levels.down.map((p) => ({ p, k: 'Đáy 4 giờ chưa bị phá' })), { p: a.price, k: '' }];
  if (a.flip) { const same = rows.find((r) => Math.abs(r.p - a.flip!.price) < 0.006); if (same) same.k = 'Mức làm cấu trúc đổi chiều'; else rows.push({ p: a.flip.price, k: 'Mức làm cấu trúc đổi chiều' }); }
  return (
    <Panel title="Mức giá đáng chú ý" icon="ladder">
      <ul className="-my-1 text-sm">
        {rows.sort((x, y) => y.p - x.p).map((r) => (r.k ? (
          <li key={r.p} className="flex items-baseline gap-3 py-1.5"><span className="w-[4.5rem] shrink-0 font-medium tabular-nums text-gray-100">{px(r.p)}</span><span className="min-w-0 flex-1 text-gray-400">{r.k}</span><span className="shrink-0 tabular-nums text-gray-500">{signed(r.p - a.price, 1)}$</span></li>
        ) : <li key="gia" className="my-1 flex items-baseline gap-3 rounded-md bg-surface px-2 py-1.5 -mx-2"><span className="w-[4.5rem] shrink-0 font-bold tabular-nums text-accent">{px(r.p)}</span><span className="text-gray-300">Giá lúc phân tích</span></li>))}
      </ul>
      {a.flip && <p className="mt-3 text-sm leading-relaxed text-gray-400">{a.flip.text}</p>}
    </Panel>
  );
}

/** Nhắc rằng phần đọc thị trường không phải lệnh, mở ra thì thấy nó đã đúng được bao nhiêu */
export function NotSignal({ measured }: { measured: Measured }) {
  const [more, setMore] = useState(false);
  return (
    <div className="text-sm">
      <button aria-expanded={more} onClick={() => setMore(!more)} className="flex min-h-[2.5rem] items-center gap-2 text-left text-gray-300 hover:text-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"><Icon name="chevron" className={`h-4 w-4 shrink-0 transition-transform ${more ? 'rotate-90' : ''}`} />Đây không phải tín hiệu vào lệnh</button>
      {more && <p className="pb-1 pl-6 leading-relaxed text-gray-400">Cách đọc này đã được chấm ở {num(measured.moments)} thời điểm từ {measured.from} đến {measured.to}, chỉ dùng giá, chưa tính vĩ mô và tin tức. Năm phiên sau, giá đi đúng phía app đã nói ở {measured.right}% số lần, còn lúc nào cũng đoán tăng thì đúng {measured.always}%. Nó cho biết thị trường đang thế nào, không cho biết giá sắp đi đâu. Lệnh trong ngày vẫn theo luật phiên Mỹ.</p>}
    </div>
  );
}

/** Kết luận của lượt gần nhất */
export function Verdict({ d, measured, onPick, action }: { d: NonNullable<Overview['latest']>; measured: Overview['measured']; onPick: (id: Finding['id']) => void; action?: ReactNode }) {
  const { analysis: a, validation: v } = d, held = v.held, bad = v.checks.filter((c) => c.result === 'CHAN');
  if (v.verdict === 'CHAN') return (
    <section className="card" aria-label="Kết luận">
      <div className="flex items-start justify-between gap-3"><h2 className="text-xl font-bold tracking-tight">Kết quả lượt này bị chặn</h2>{action}</div>
      <p className="mt-1 text-sm text-gray-400">Agent Kiểm tra thấy số liệu hoặc lời văn không khớp, nên app không hiện nhận định.</p>
      <ul className="mt-3 space-y-1.5 text-sm text-red-300">{bad.map((c) => <li key={c.id}>{c.text}</li>)}</ul>
    </section>
  );
  return (
    <section className="card" aria-label="Kết luận">
      <div className="flex items-center justify-between gap-3"><p className="text-sm text-gray-400">Số liệu tới {stamp(a.at)}<span className="hidden sm:inline">, giá </span><span className="block sm:inline"><span className="sm:hidden">Giá </span>{px(a.price)}</span></p>{action}</div>
      {/* Chưa chắc thì để chữ trung tính, kẻo màu nói mạnh hơn số liệu */}
      <h2 className={`mt-1 text-[1.625rem] font-bold leading-tight tracking-tight ${leanTone(a.level === 'THAP' ? 0 : a.lean)}`}>{a.text}</h2>
      <div className="mt-5"><Scale findings={a.findings} onPick={onPick} /></div>
      <dl className="mt-5 grid gap-x-8 gap-y-3 border-t border-border pt-4 text-sm sm:grid-cols-2">
        <div><dt className="mb-1 text-gray-400">Mức chắc chắn</dt><dd className="leading-relaxed text-gray-300"><span className="font-semibold text-gray-100"><Sure level={a.level} /></span><span className="mt-1 block">{a.why}.</span></dd></div>
        <div><dt className="mb-1 text-gray-400">Giữ được bao lâu</dt><dd className="leading-relaxed text-gray-300">
          {a.lean ? <>{held ? held.sessions ? `Phần giá đã nghiêng như vậy ${held.more ? 'ít nhất ' : ''}${held.sessions} phiên. ` : 'Phần giá vừa chuyển sang như vậy trong phiên gần nhất. ' : ''}Từ {measured.from}, nhận định ở mức này còn nguyên sau một phiên ở {measured.hold[a.level]}% số lần.</> : 'Khi nào một bên hơn hẳn thì app mới nói là nghiêng.'}
        </dd></div>
      </dl>
      {a.notes.map((n) => <p key={n} className="mt-3 text-sm leading-relaxed text-amber-300">{n}</p>)}
      <div className="mt-4 border-t border-border pt-3"><NotSignal measured={measured} /></div>
    </section>
  );
}
