'use client';
import Link from 'next/link';
import { Fragment } from 'react';
import { Dot, Loaded, Panel } from '@/components/ui';
import type { Board, EventRow } from '@/lib/agents';
import { dayName, hm } from '@/lib/daily';
import type { Load } from '@/lib/useLoad';

const link = 'text-accent hover:underline underline-offset-4';
const dayKey = (t: number) => new Date((t + 7 * 3600) * 1000).toISOString().slice(0, 10);
/** Hôm nay, ngày mai, còn lại thì gọi tên thứ */
const dayLabel = (t: number, now: number) => (dayKey(t) === dayKey(now) ? 'Hôm nay' : dayKey(t) === dayKey(now + 86400) ? 'Ngày mai' : dayKey(t) === dayKey(now - 86400) ? 'Hôm qua' : dayName(t));

/** Tin kinh tế Mỹ vừa ra và sắp ra. Vạch "Bây giờ" ngăn hai bên. */
export function DayEvents({ load, now, className = '' }: { load: Load<Board>; now: number; className?: string }) {
  return (
    <Panel title="Lịch tin Mỹ" icon="calendar" side={<Link href="/calendar" className={link}>Cả tuần</Link>} className={className}>
      <Loaded load={load}>
        {({ events: e }) => {
          if (!e) return <p className="text-sm text-gray-400">Chưa tải được lịch tin. App sẽ tự thử lại.</p>;
          const gone = e.rows.filter((r) => r.t < now).length;
          return (
            <>
              {e.rows.length > 0 && (
                <ol className="-mt-1 text-sm">
                  {e.rows.map((r, i) => (
                    <Fragment key={`${r.t}${r.title}`}>
                      {gone > 0 && i === gone && <Now now={now} />}
                      {(i === 0 || dayKey(r.t) !== dayKey(e.rows[i - 1].t)) && <li className={`pb-1 text-gray-400 ${i ? 'pt-3' : ''}`}>{dayLabel(r.t, now)}</li>}
                      <Event r={r} past={r.t < now} />
                    </Fragment>
                  ))}
                  {gone > 0 && gone === e.rows.length && <Now now={now} />}
                </ol>
              )}
              {e.rows.some((r) => r.high) && <p className="mt-2 text-xs text-gray-500"><Big />Tin lớn, giá thường chạy mạnh quanh giờ ra tin.</p>}
              {e.stale ? <p className={`text-sm leading-relaxed text-gray-400 ${e.rows.length ? 'mt-3' : ''}`}>Lịch đang có là của tuần đã qua. Lịch tuần mới sẽ hiện khi nguồn đăng.</p>
                : !e.rows.length && <p className="text-sm text-gray-400">Không còn tin lớn nào trong lịch tuần này.</p>}
            </>
          );
        }}
      </Loaded>
    </Panel>
  );
}
function Event({ r, past }: { r: EventRow; past: boolean }) {
  const told = [r.actual && `Ra ${r.actual}`, r.forecast && `dự báo ${r.forecast}`, r.previous && `kỳ trước ${r.previous}`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase());
  return (
    <li className={`grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-2 py-1.5 ${past ? 'text-gray-400' : 'text-gray-200'}`}>
      <span className="tabular-nums">{hm(r.t)}</span>
      <span className="min-w-0">
        <span className={r.high ? 'font-medium' : ''}>{r.high && <><Big /><span className="sr-only">Tin lớn: </span></>}{r.name}</span>
        {told && <span className="block tabular-nums text-gray-400">{told}</span>}
      </span>
    </li>
  );
}
const Big = () => <span className="mr-2 inline-block h-1.5 w-1.5 -translate-y-0.5 rounded-full bg-amber-400" aria-hidden="true" />;
const Now = ({ now }: { now: number }) => <li className="my-1.5 flex items-center gap-2 text-xs tabular-nums text-accent"><span>Bây giờ {hm(now)}</span><span className="h-px flex-1 bg-accent/50" aria-hidden="true" /></li>;

/** Từng phần của app đang chạy tốt hay có gì cần xem */
export function DayStatus({ load, className = '' }: { load: Load<Board>; className?: string }) {
  return (
    <Panel title="Tình trạng app" icon="pulse" side={<Link href="/monitor" className={link}>Giám sát</Link>} className={className}>
      <Loaded load={load}>
        {({ status }) => (
          <dl className="space-y-2.5 text-sm">
            {status.map((s) => (
              <div key={s.id} className="grid grid-cols-[0.5rem_4.5rem_minmax(0,1fr)] gap-x-2.5 leading-relaxed">
                <span className="flex h-[1.4em] items-center"><Dot tone={s.tone} /></span><dt className="text-gray-400">{s.name}</dt>
                <dd className={`break-words ${s.tone === 'bad' ? 'text-red-300' : s.tone === 'warn' ? 'text-amber-300' : 'text-gray-200'}`}>{s.text}</dd>
              </div>
            ))}
          </dl>
        )}
      </Loaded>
    </Panel>
  );
}
