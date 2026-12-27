'use client';
import { KeyboardEvent, PointerEvent, useState } from 'react';
import { useWidth } from '@/lib/useWidth';

export type Column = { label: string; v: number; mark?: number };
/** key: ô màu đứng cạnh chữ, để dòng đọc số cũng là chú thích của biểu đồ */
export type Reading = { title: string; rows: { label: string; value: string; key?: 'bar' | 'mark' }[] };
const FILL = {
  real: (_: number, on: boolean) => (on ? '#e6edf3' : '#6e7681'),
  model: (_: number, on: boolean) => (on ? '#d4a017' : '#8a6d1f'),
  gain: (v: number, on: boolean) => (v < 0 ? (on ? '#f87171' : '#9b4a4f') : on ? '#34d399' : '#2b8265'),
};
const GUTTER = 38, TOP = 8, BOTTOM = 20;

/** Bước chia tròn trịa, nhiều nhất ba vạch kẻ */
function gridOf(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 3, k = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((x) => x * k).find((x) => x >= raw)!, out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.abs(v) < 1e-9 ? 0 : v);
  return out;
}
/** Cột tròn góc ở đầu có số liệu, vuông ở chân */
function bar(x: number, w: number, y0: number, y1: number) {
  const r = Math.min(3, w / 2, Math.abs(y1 - y0)), s = y1 < y0 ? 1 : -1;
  return `M${x} ${y0}V${y1 + s * r}Q${x} ${y1} ${x + r} ${y1}H${x + w - r}Q${x + w} ${y1} ${x + w} ${y1 + s * r}V${y0}Z`;
}

/** Hàng cột theo thời gian. Chạm, kéo ngang hoặc bấm phím mũi tên để đọc từng cột. mark: vạch vàng ngang cột, là con số mô hình đoán trước. */
export default function Columns({ name, items, read, tone, axis, height = 140 }: { name: string; items: Column[]; read: (i: number) => Reading; tone: keyof typeof FILL; axis: (v: number) => string; height?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>(), [picked, setPicked] = useState<number | null>(null), n = items.length, i = Math.min(picked ?? n - 1, n - 1);
  if (!n) return null;
  const lo = Math.min(0, ...items.map((c) => c.v)), hi = Math.max(1e-9, ...items.map((c) => Math.max(c.v, c.mark ?? 0))), slot = (w - GUTTER) / n, thick = Math.max(3, Math.min(22, slot - 3));
  const y = (v: number) => TOP + ((hi - v) / (hi - lo)) * (height - TOP - BOTTOM), at = (e: PointerEvent<SVGSVGElement>) => setPicked(Math.max(0, Math.min(n - 1, Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / slot))));
  const key = (e: KeyboardEvent) => { const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: n - 1 }[e.key]; if (to == null) return; e.preventDefault(); setPicked(Math.max(0, Math.min(n - 1, to))); };
  const r = read(i), every = Math.ceil(n / 4), shown = items.flatMap((_, k) => ((n - 1 - k) % every === 0 ? [k] : []));
  return (
    <div>
      <p className="text-sm text-gray-300">{r.title}</p>
      <dl className="mt-1.5 grid grid-cols-3 gap-3 text-sm">
        {r.rows.map((x) => (
          <div key={x.label} className="min-w-0">
            <dt className="flex items-center gap-1.5 text-xs text-gray-500">{x.key && <span className={x.key === 'mark' ? 'h-0.5 w-3 shrink-0 bg-accent' : 'h-2.5 w-2 shrink-0 rounded-sm'} style={x.key === 'bar' ? { background: FILL[tone](items[i].v, true) } : undefined} aria-hidden="true" />}{x.label}</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-gray-100">{x.value}</dd>
          </div>
        ))}
      </dl>
      <div ref={ref} className="mt-3">
        <svg width={w} height={height} tabIndex={0} role="slider" aria-label={name} aria-valuemin={1} aria-valuemax={n} aria-valuenow={i + 1} aria-valuetext={`${r.title}: ${r.rows.map((x) => `${x.label} ${x.value}`).join(', ')}`}
          onPointerDown={at} onPointerMove={at} onKeyDown={key} className="block cursor-pointer touch-pan-y select-none rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          {gridOf(lo, hi).map((v) => (
            <g key={v}>
              <line x1="0" x2={w - GUTTER} y1={y(v)} y2={y(v)} stroke={v ? '#21262d' : '#484f58'} />
              <text x={w - GUTTER + 6} y={y(v) + 4} fontSize="11" fill="#8b949e" className="tabular-nums">{axis(v)}</text>
            </g>
          ))}
          {items.map((c, k) => {
            const x = k * slot + (slot - thick) / 2;
            return (
              <g key={c.label + k}>
                <path d={bar(x, thick, y(0), y(c.v))} fill={FILL[tone](c.v, k === i)} />
                {c.mark != null && <rect x={x - 1.5} width={thick + 3} y={y(c.mark) - 1.25} height="2.5" fill="#d4a017" stroke="#161b22" strokeWidth="1" paintOrder="stroke" />}
              </g>
            );
          })}
          {shown.map((k) => <text key={k} x={k * slot + slot / 2} y={height - 5} fontSize="11" fill="#8b949e" textAnchor={k === 0 ? 'start' : 'middle'}>{items[k].label}</text>)}
        </svg>
      </div>
    </div>
  );
}
