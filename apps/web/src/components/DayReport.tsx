'use client';
import Link from 'next/link';
import { useState } from 'react';
import { LeanIcon, NotSignal, Sure } from '@/components/Reading';
import { Icon, Loaded, Panel, Skeleton } from '@/components/ui';
import { Board, leanTone, leanWord, Measured, Report, SavedReport, Source } from '@/lib/agents';
import { dayName, hm, px } from '@/lib/daily';
import { stamp } from '@/lib/market';
import { Load, useLoad } from '@/lib/useLoad';

/** Báo cáo mới nhất của các agent */
export function DayReport({ load, className = '' }: { load: Load<Board>; className?: string }) {
  return (
    <section className={`card ${className}`} aria-label="Báo cáo">
      {!load.data && load.error && <h2 className="mb-2 text-lg font-semibold">Báo cáo</h2>}
      <Loaded load={load} skeleton={<Blank />}>
        {(b) => (
          <>
            {b.doubt && <p role="status" className="mb-3 text-sm leading-relaxed text-amber-300">{b.doubt}</p>}
            {b.report ? <Body r={b.report.body} measured={b.measured} main />
              : <><h2 className="text-lg font-semibold">Báo cáo</h2><p className="mt-1 text-sm leading-relaxed text-gray-400">{b.running ? 'Bản đầu tiên đang được viết.' : b.off ? 'Agent đang tắt nên chưa có báo cáo nào.' : 'Chưa có báo cáo nào. Bản đầu tiên tự viết sau khi máy chủ khởi động khoảng một phút rưỡi.'}</p></>}
            <p className="mt-3 flex flex-wrap items-center justify-between gap-x-4 border-t border-border pt-2 text-sm text-gray-400">
              <span>{b.running ? b.report && 'Đang viết bản mới' : b.off ? 'Agent đang tắt' : b.next ? `Bản kế tiếp ${hm(b.next)} ${dayName(b.next).toLowerCase()}` : ''}</span>
              <Link href="/agents" className="flex min-h-[2.5rem] items-center text-accent hover:underline underline-offset-4">Xem agent</Link>
            </p>
          </>
        )}
      </Loaded>
    </section>
  );
}
const Blank = () => <div className="space-y-4"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-8 w-3/5" /><Skeleton className="h-14" /><Skeleton /><Skeleton /><Skeleton className="h-4 w-4/5" /></div>;

/** Nội dung một báo cáo, dùng cho cả bản mới nhất lẫn bản cũ mở ra xem lại */
export function Body({ r, measured, main }: { r: Report; measured?: Measured; main?: boolean }) {
  const [lead, ...rest] = r.parts;
  return (
    <div className="space-y-4">
      {main && (
        <header>
          <p className="text-sm tabular-nums text-gray-400">Báo cáo lúc {stamp(r.at)}, giá {px(r.price)}</p>
          <h2 className={`mt-1 text-[1.625rem] font-bold leading-tight tracking-tight ${leanTone(r.level === 'THAP' ? 0 : r.lean)}`}>{r.title}</h2>
          <p className="mt-1.5 flex items-center gap-2.5 text-sm text-gray-400">Mức chắc chắn<span className="text-gray-200"><Sure level={r.level} /></span></p>
        </header>
      )}
      {r.clash && <p className="text-sm leading-relaxed text-amber-300">{r.clash}</p>}
      <ul className="grid grid-cols-4 divide-x divide-border rounded-lg border border-border bg-surface/60 py-2.5" aria-label="Bốn nhận định">
        {r.findings.filter((f) => f.id !== 'volatility').map((f) => <li key={f.id} className="flex flex-col items-center gap-1 px-1 text-center"><LeanIcon lean={f.lean} className="h-5 w-5" /><span className="text-xs text-gray-400">{f.name}</span></li>)}
      </ul>
      <div className="space-y-3 break-words leading-relaxed">
        <p className="text-[1.0625rem] text-gray-100">{lead.text}</p>
        {rest.map((p) => <p key={p.id} className="text-[0.9375rem] text-gray-300"><b className="font-semibold text-gray-100">{p.name}.</b> {p.text}</p>)}
      </div>
      {r.points.length > 0 && (
        <Block title="Tin và số liệu, kèm nguồn">
          <ul className="divide-y divide-border/70">
            {r.points.map((p, i) => <li key={i} className="py-2.5 first:pt-0 last:pb-0"><p className="text-gray-300">{p.text}</p><p className="mt-1 flex flex-wrap gap-x-4">{p.sources.map((s) => <SourceLink key={s.url + s.title} s={s} news={p.kind === 'TIN'} />)}</p></li>)}
          </ul>
        </Block>
      )}
      {r.watch.length > 0 && <Block title="Cần để ý"><List items={r.watch} /></Block>}
      <Block title="Nhận định sai khi"><List items={r.wrong} /></Block>
      <footer className="border-t border-border pt-3 text-sm leading-relaxed text-gray-400">
        {r.missing.length > 0 && <p className="mb-1 text-amber-300">Bản này thiếu phần {r.missing.join(' và ')}.</p>}
        <p>{r.by === 'AI' ? 'AI viết lời, app đã soát từng con số và từng nguồn trước khi cho hiện.' : `Code viết thay AI${r.reason ? `, vì ${r.reason}` : ''}.`}</p>
        {main && measured && <NotSignal measured={measured} />}
      </footer>
    </div>
  );
}
const Block = ({ title, children }: { title: string; children: React.ReactNode }) => <div className="text-sm leading-relaxed"><h3 className="mb-2 font-semibold text-gray-100">{title}</h3>{children}</div>;
const List = ({ items }: { items: string[] }) => <ul className="space-y-1.5 text-gray-300">{items.map((x) => <li key={x} className="flex gap-2.5"><span className="mt-[0.6em] h-1 w-1 shrink-0 rounded-full bg-gray-500" aria-hidden="true" /><span className="min-w-0 break-words">{x}</span></li>)}</ul>;

/** Mở trang gốc ở thẻ mới. Tin thì ghi giờ đăng, số liệu thì ghi tên số liệu. */
function SourceLink({ s, news }: { s: Source; news: boolean }) {
  const t = news && s.at ? Date.parse(s.at) / 1000 : NaN;
  return (
    <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" title={s.title} aria-label={`Mở trang gốc ${s.name}: ${s.title}`} className="inline-flex min-h-[1.75rem] items-center gap-1 text-[0.8125rem] text-gray-400 underline decoration-border underline-offset-4 hover:text-accent hover:decoration-accent">
      {s.name}{news ? Number.isFinite(t) && `, ${stamp(t)}` : `, ${s.title}`}<Icon name="out" className="h-3.5 w-3.5" />
    </a>
  );
}

/** Năm báo cáo trước, mở ngay tại chỗ */
export function OlderReports({ load, className = '' }: { load: Load<Board>; className?: string }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Panel title="Báo cáo trước" icon="clock" className={className}>
      <Loaded load={load} empty={(b) => !b.older.length && 'Các báo cáo trước sẽ nằm ở đây.'}>
        {(b) => (
          <ul className="-my-1 divide-y divide-border">
            {b.older.map((r) => {
              const on = open === r.id;
              return (
                <li key={r.id}>
                  <button aria-expanded={on} onClick={() => setOpen(on ? null : r.id)} className="flex min-h-[3.25rem] w-full items-center gap-3 py-2 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                    <LeanIcon lean={r.lean} />
                    <span className="min-w-0 flex-1 tabular-nums"><span className="block text-gray-100">{stamp(r.at)}</span><span className="block text-gray-400">{leanWord(r.lean).replace(/^./, (c) => c.toUpperCase())}, giá {px(r.price)}</span></span>
                    <span className="text-gray-300"><span className="sr-only">Mức chắc chắn </span><Sure level={r.level} tight /></span>
                    <Icon name="chevron" className={`h-4 w-4 shrink-0 text-gray-500 transition-transform ${on ? 'rotate-90' : ''}`} />
                  </button>
                  {on && <Old id={r.id} measured={b.measured} />}
                </li>
              );
            })}
          </ul>
        )}
      </Loaded>
      <Link href="/history" className="-mb-2 mt-1 flex min-h-[2.75rem] items-center border-t border-border text-sm text-accent underline-offset-4 hover:underline">Xem mọi báo cáo và tỷ lệ đúng</Link>
    </Panel>
  );
}
function Old({ id, measured }: { id: string; measured: Measured }) {
  const load = useLoad<SavedReport>(`/agents/reports/${id}`);
  return <div className="pb-4 pt-1"><Loaded load={load} skeleton={<Blank />}>{(r) => <Body r={r.body} measured={measured} />}</Loaded></div>;
}
