'use client';
import Page from '@/components/Page';
import { Icon, Loaded, Skeleton } from '@/components/ui';
import { useLoad } from '@/lib/useLoad';

type NewsItem = { title: string; link: string; pubDate: string; description: string; source?: string };
const when = (iso: string) => new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric' });

export default function NewsPage() {
  const load = useLoad<NewsItem[]>('/market/news', 300);
  return (
    <Page title="Tin tức" desc="Tin vàng và forex gộp từ năm nguồn, mới nhất ở trên. Bấm vào để đọc ở trang gốc." wide="hep">
      <section className="card" aria-label="Các tin">
        <Loaded load={load} empty={(x) => !x.length && 'Chưa đọc được tin nào từ các nguồn. App tự thử lại sau 5 phút.'} skeleton={<div className="space-y-6">{[0, 1, 2, 3].map((i) => <div key={i} className="space-y-2"><Skeleton className="h-5 w-4/5" /><Skeleton /><Skeleton className="h-3 w-32" /></div>)}</div>}>
          {(list) => (
            <ul className="-my-1 divide-y divide-border">
              {list.filter((n) => /^https?:/.test(n.link)).map((n) => (
                <li key={n.link}><a href={n.link} target="_blank" rel="noreferrer" className="group block py-4">
                  <span className="font-medium leading-snug text-gray-100 group-hover:text-accent">{n.title}</span>
                  {n.description && <span className="mt-1 block text-sm leading-relaxed text-gray-400 [overflow-wrap:anywhere]">{n.description}</span>}
                  <span className="mt-1.5 flex items-center gap-1.5 text-xs text-gray-500">{n.source ? `${n.source}, ` : ''}{when(n.pubDate)}<Icon name="out" className="h-3.5 w-3.5" /></span>
                </a></li>
              ))}
            </ul>
          )}
        </Loaded>
      </section>
    </Page>
  );
}
