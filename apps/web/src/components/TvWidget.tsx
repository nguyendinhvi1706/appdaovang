'use client';
import { useEffect, useRef, useState } from 'react';
import { Failure, Skeleton } from '@/components/ui';

/** Khung nhúng của TradingView. Trang của họ không tải được thì nói rõ và cho thử lại, không để một khung trống. */
export default function TvWidget({ script, config, height }: { script: 'advanced-chart' | 'events'; config: Record<string, unknown>; height: number | string }) {
  const ref = useRef<HTMLDivElement>(null), key = JSON.stringify(config), [state, setState] = useState<'tai' | 'xong' | 'loi'>('tai'), [turn, setTurn] = useState(0);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    let gone = false;
    const set = (s: 'xong' | 'loi') => { if (!gone) { clearTimeout(late); setState(s); } }, late = setTimeout(() => set('loi'), 20_000);
    setState('tai'); box.innerHTML = '';
    // Script của họ thay chính nó bằng một iframe
    const see = new MutationObserver(() => { const f = box.querySelector('iframe'); if (f) { see.disconnect(); f.addEventListener('load', () => set('xong')); } });
    see.observe(box, { childList: true, subtree: true });
    const el = document.createElement('script');
    el.src = `https://s3.tradingview.com/external-embedding/embed-widget-${script}.js`;
    el.async = true; el.innerHTML = key; el.onerror = () => set('loi');
    box.appendChild(el);
    return () => { gone = true; clearTimeout(late); see.disconnect(); };
  }, [script, key, turn]);
  return (
    <div className="relative" style={{ height }}>
      <div ref={ref} className={`tradingview-widget-container h-full w-full ${state === 'loi' ? 'hidden' : ''}`} />
      {state === 'tai' && <div className="absolute inset-0 bg-panel p-4" aria-busy="true"><span className="sr-only">Đang tải</span><Skeleton className="h-full w-full" /></div>}
      {state === 'loi' && <div className="grid h-full place-items-center p-6"><Failure text="phần này lấy thẳng từ TradingView, mạng của bạn hoặc trình chặn quảng cáo có thể đang chặn trang đó" onRetry={() => setTurn((n) => n + 1)} /></div>}
    </div>
  );
}
