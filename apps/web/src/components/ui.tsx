'use client';
import { ReactNode, useId } from 'react';
import { hm } from '@/lib/daily';
import type { Load } from '@/lib/useLoad';

/** Bộ khối dùng chung cho các màn hình 2.0. Màn hình mới lấy từ đây, đừng tự vẽ lại thẻ, nút hay trạng thái tải. */

const PATHS = {
  candles: 'M7 3v3m0 9v4M17 5v4m0 6v4M4.5 6h5v9h-5zM14.5 9h5v6h-5z',
  layers: 'M12 3 3 8l9 5 9-5zM3 13l9 5 9-5',
  database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zm0 0v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  alert: 'M12 9v4m0 3.5v.01M10.3 4 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 4a2 2 0 0 0-3.4 0z',
  table: 'M4 5h16v14H4zM4 10h16M4 14.5h16M10 5v14',
  refresh: 'M20 11a8 8 0 0 0-14.3-4L4 9m0-5v5h5M4 13a8 8 0 0 0 14.3 4L20 15m0 5v-5h-5',
  scale: 'M12 4v16M8 20h8M5 7h14M5 7l-2.5 6h5zM19 7l-2.5 6h5zM2.5 13a2.5 2.5 0 0 0 5 0M16.5 13a2.5 2.5 0 0 0 5 0',
  split: 'M4 12h5l7-7m0 0h-4m4 0v4M9 12l7 7m0 0h-4m4 0v-4',
  ladder: 'M5 6h14M5 12h9M5 18h12',
  steps: 'M6 4v16M6 6.5h.01M6 12h.01M6 17.5h.01M10.5 6.5H20M10.5 12H20M10.5 17.5H20',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.5V12l3 2',
  play: 'M8 5.5v13l10.5-6.5z',
  calendar: 'M4.5 6h15v14h-15zM4.5 10.5h15M8.5 3.5V7M15.5 3.5V7',
  pulse: 'M3 12h4l2.5-6.5 4.5 13 2.5-6.5H21',
  out: 'M14 5h5v5M19 5l-8 8M16.5 14v5h-11V8h5',
  save: 'M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19.5h14',
  check: 'M5 12.5 10 17.5 19 7.5',
  cross: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  chevron: 'm9 6 6 6-6 6',
  up: 'M12 19V6M6 11.5 12 5.5l6 6',
  down: 'M12 5v13M6 12.5l6 6 6-6',
  flat: 'M5 12h14',
} as const;
export type IconName = keyof typeof PATHS;
export function Icon({ name, className = 'h-5 w-5' }: { name: IconName; className?: string }) {
  return <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}

export function Panel({ title, icon, side, children, className = '' }: { title: string; icon?: IconName; side?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section className={`card ${className}`} aria-labelledby={id}>
      <div className="mb-3 flex items-center gap-2">
        {icon && <Icon name={icon} className="h-[1.125rem] w-[1.125rem] text-gray-500" />}
        <h2 id={id} className="font-semibold">{title}</h2>
        {side && <div className="ml-auto text-sm text-gray-400">{side}</div>}
      </div>
      {children}
    </section>
  );
}

export type Tone = 'good' | 'warn' | 'bad' | 'idle';
const DOT: Record<Tone, string> = { good: 'bg-emerald-400', warn: 'bg-amber-400', bad: 'bg-red-400', idle: 'bg-gray-500' };
const TEXT: Record<Tone, string> = { good: 'text-emerald-400', warn: 'text-amber-300', bad: 'text-red-400', idle: 'text-gray-400' };
export const Dot = ({ tone }: { tone: Tone }) => <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${DOT[tone]}`} aria-hidden="true" />;

/** Một dòng tên và giá trị, dùng trong thẻ <dl> */
export function Field({ label, hint, tone, children }: { label: string; hint?: ReactNode; tone?: Tone; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-sm text-gray-400">{label}</dt>
      <dd className="min-w-0 text-right text-sm tabular-nums">
        <span className={`font-medium ${tone ? TEXT[tone] : 'text-gray-200'}`}>{children}</span>
        {hint && <span className="block text-xs text-gray-500">{hint}</span>}
      </dd>
    </div>
  );
}

/** Chọn một trong vài mục */
export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-0.5 rounded-lg border border-border bg-surface p-0.5">
      {options.map(([v, text]) => (
        <button key={v} role="radio" aria-checked={v === value} onClick={() => onChange(v)}
          className={`min-h-[2.5rem] rounded-md px-1 text-sm tabular-nums transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${v === value ? 'bg-panel font-semibold text-accent' : 'text-gray-400 hover:text-gray-100'}`}>{text}</button>
      ))}
    </div>
  );
}

/** Nút bật tắt nhỏ, vạch màu bên dưới trùng với đường trên biểu đồ */
export function Chip({ on, color, onClick, children }: { on: boolean; color: string; onClick: () => void; children: ReactNode }) {
  return (
    <button aria-pressed={on} onClick={onClick}
      className={`relative min-h-[2.5rem] rounded-lg border px-1 pb-0.5 text-[13px] transition-colors sm:text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${on ? 'border-gray-500 text-gray-100' : 'border-border text-gray-500 hover:text-gray-300'}`}>
      {children}
      <span className="absolute bottom-1.5 left-1/2 h-0.5 w-4 -translate-x-1/2 rounded" style={{ background: on ? color : 'transparent' }} aria-hidden="true" />
    </button>
  );
}

export function Switch({ on, label, hint, busy, onChange }: { on: boolean; label: string; hint?: string; busy?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button role="switch" aria-checked={on} disabled={busy} onClick={() => onChange(!on)} className="flex min-h-[2.75rem] w-full items-center gap-4 text-left disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
      <span className="min-w-0 flex-1 text-sm">{label}{hint && <span className="mt-0.5 block text-xs leading-relaxed text-gray-500">{hint}</span>}</span>
      <span className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${on ? 'bg-accent' : 'bg-gray-600'}`} aria-hidden="true">
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-[left] ${on ? 'left-[1.125rem]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}

export function Meter({ part, label }: { part: number; label: string }) {
  const p = Math.round(Math.min(1, Math.max(0, part)) * 100);
  return (
    <div className="h-2 overflow-hidden rounded-full bg-surface" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p}>
      <div className="h-full rounded-full bg-accent transition-[width] duration-700" style={{ width: `${Math.max(3, p)}%` }} />
    </div>
  );
}

export const Skeleton = ({ className = 'h-4 w-full' }: { className?: string }) => <div className={`animate-pulse rounded bg-border/60 motion-reduce:animate-none ${className}`} />;
const Lines = () => <div className="space-y-3"><Skeleton className="h-4 w-3/4" /><Skeleton /><Skeleton className="h-4 w-5/6" /></div>;

/** Lỗi khi chưa có gì để hiện: nói rõ chuyện gì và cho bấm thử lại */
export function Failure({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div role="alert" className="text-sm">
      <p className="text-red-300">Chưa tải được: {text}</p>
      <button onClick={onRetry} className="mt-3 flex min-h-[2.75rem] items-center gap-2 rounded-lg border border-border px-4 hover:border-accent"><Icon name="refresh" className="h-4 w-4" />Tải lại</button>
    </div>
  );
}

/** Mọi khối số liệu đều đi qua đây để luôn đủ bốn trạng thái: đang tải, lỗi, trống, và số liệu cũ khi lần làm mới gần nhất bị lỗi */
export function Loaded<T>({ load, empty, skeleton, children }: { load: Load<T>; empty?: (d: T) => string | false; skeleton?: ReactNode; children: (d: T) => ReactNode }) {
  const { data, error, at, slow, reload } = load;
  if (data == null) {
    if (error) return <Failure text={error} onRetry={reload} />;
    return <div aria-busy="true"><span className="sr-only">Đang tải</span>{skeleton ?? <Lines />}{slow && <p className="mt-3 text-sm text-gray-400">Máy chủ đang khởi động, có thể mất một phút.</p>}</div>;
  }
  const none = empty?.(data);
  return (
    <>
      {error && at && <p role="status" className="mb-3 text-sm text-amber-300">Mất kết nối máy chủ, đang hiện số liệu lúc {hm(at / 1000)}.</p>}
      {none ? <p className="py-2 text-sm text-gray-500">{none}</p> : children(data)}
    </>
  );
}
