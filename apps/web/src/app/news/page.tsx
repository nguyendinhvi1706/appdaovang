'use client';
import { useCallback, useEffect, useState } from 'react';
import AppShell from '@/components/AppShell';
import { api } from '@/lib/api';

type NewsItem = { title: string; link: string; pubDate: string; description: string; source?: string };
const when = (iso: string) => new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric' });

export default function NewsPage() {
  const [news, setNews] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setLoading(true); setError('');
    api<NewsItem[]>('/market/news')
      .then((x) => setNews(x.filter((n) => /^https?:/.test(n.link))))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  return (
    <AppShell>
      <h1 className="mb-4 text-2xl font-bold">Tin vàng và forex</h1>
      {loading && <p className="text-gray-400">Đang tải...</p>}
      {error && (
        <div role="alert">
          <p className="text-sm text-red-400">Chưa tải được tin: {error}</p>
          <button onClick={load} className="btn mt-3 min-h-[2.75rem]">Tải lại</button>
        </div>
      )}
      <div className="space-y-3">
        {news.map((n) => (
          <a key={n.link} href={n.link} target="_blank" rel="noreferrer" className="card block transition hover:border-accent">
            <div className="font-semibold">{n.title}</div>
            {n.description && <div className="mt-1 text-sm text-gray-400">{n.description}</div>}
            <div className="mt-2 text-xs text-gray-500">{n.source ? `${n.source}, ` : ''}{when(n.pubDate)}</div>
          </a>
        ))}
      </div>
    </AppShell>
  );
}
