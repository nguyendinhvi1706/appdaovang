'use client';
import { useEffect, useState } from 'react';
import Page from '@/components/Page';
import { Blank, Icon, Loaded, Oops } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/useAction';
import { useLoad } from '@/lib/useLoad';

type Item = { id: string; symbol: string; note?: string };
type Quote = { price: number | null; change: number | null };

export default function WatchlistPage() {
  const load = useLoad<Item[]>('/watchlist', 60), { busy, error, run } = useAction(), [symbol, setSymbol] = useState('');
  const [quotes, setQuotes] = useState<Record<string, Quote | 'loi'>>({});
  useEffect(() => {
    let off = false;
    load.data?.forEach((it) => {
      api<Quote>(`/market/quote/${encodeURIComponent(it.symbol.length === 6 ? `${it.symbol}=X` : it.symbol)}`)
        .then((q) => q, () => 'loi' as const).then((q) => { if (!off) setQuotes((old) => ({ ...old, [it.symbol]: q === 'loi' && old[it.symbol] ? old[it.symbol] : q })); });
    });
    return () => { off = true; };
  }, [load.data]);
  const add = (e: React.FormEvent) => { e.preventDefault(); if (symbol.trim()) run('them', () => api('/watchlist', { method: 'POST', body: JSON.stringify({ symbol: symbol.trim() }) }).then(() => { setSymbol(''); load.reload(); })); };
  return (
    <Page title="Theo dõi" desc="Giá của những mã bạn quan tâm, làm mới mỗi phút." wide="hep">
      <form onSubmit={add} className="flex gap-2">
        <input className="input" aria-label="Mã cần thêm" placeholder="Mã, ví dụ XAUUSD" value={symbol} onChange={(e) => setSymbol(e.target.value)} />
        <button className="btn shrink-0" disabled={!!busy || !symbol.trim()}><Icon name="plus" className="h-4 w-4" />Thêm</button>
      </form>
      <Oops text={error} />
      <section className="card mt-4" aria-label="Các mã">
        <Loaded load={load}>
          {(items) => !items.length ? <Blank action={<button className="btn-line" disabled={!!busy} onClick={() => run('them', () => api('/watchlist', { method: 'POST', body: JSON.stringify({ symbol: 'XAUUSD' }) }).then(load.reload))}>Thêm XAUUSD</button>}>Chưa có mã nào. Thêm vàng để bắt đầu.</Blank> : (
            <ul className="-my-2 divide-y divide-border">
              {items.map((it) => {
                const q = quotes[it.symbol], ok = q && q !== 'loi' ? q : null, up = (ok?.change ?? 0) >= 0, d = (ok?.price ?? 0) > 100 ? 2 : 4;
                return (
                  <li key={it.id} className="flex min-h-[3.5rem] items-center gap-3">
                    <span className="min-w-0 flex-1 truncate font-semibold">{it.symbol}</span>
                    <span className="text-right text-sm tabular-nums">
                      {ok?.price != null ? <><span className="block font-medium text-gray-100">{ok.price.toFixed(d)}</span>{ok.change != null && <span className={up ? 'text-emerald-400' : 'text-red-400'}>{up ? '+' : ''}{ok.change.toFixed(d)}</span>}</> : <span className="text-gray-500">{q ? 'Không có giá' : 'Đang lấy giá'}</span>}
                    </span>
                    <button disabled={!!busy} onClick={() => run('xoa', () => api(`/watchlist/${it.id}`, { method: 'DELETE' }).then(load.reload))} aria-label={`Bỏ ${it.symbol}`} className="-mr-2 grid h-11 w-11 place-items-center text-gray-500 hover:text-red-400"><Icon name="cross" className="h-4 w-4" /></button>
                  </li>
                );
              })}
            </ul>
          )}
        </Loaded>
      </section>
    </Page>
  );
}
