'use client';
import { useRouter } from 'next/navigation';
import { useDeferredValue, useState } from 'react';
import Page from '@/components/Page';
import { Blank, Filter, Icon, Loaded, Oops } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/useAction';
import { useLoad } from '@/lib/useLoad';

type Item = { id: string; type: string; title: string; description?: string; content: string; downloads: number; createdAt: string; author: string; isMine: boolean; likeCount: number; likedByMe: boolean };
const TYPES = [['', 'Tất cả'], ['STRATEGY', 'Chiến lược'], ['TEMPLATE', 'Mẫu'], ['INDICATOR', 'Chỉ báo'], ['JOURNAL', 'Nhật ký'], ['BACKTEST', 'Backtest']] as const;
const NAME: Record<string, string> = Object.fromEntries(TYPES);

/** Bài Backtest hay Chiến lược có kèm cấu hình thì chạy lại được ngay ở trang Backtest */
function configOf(it: Item): Record<string, unknown> | null {
  if (it.type !== 'BACKTEST' && it.type !== 'STRATEGY') return null;
  try { const json = JSON.parse(it.content), cfg = json.config ?? json; return cfg && typeof cfg === 'object' && cfg.strategy ? cfg : null; } catch { return null; }
}

export default function CommunityPage() {
  const router = useRouter(), [type, setType] = useState<string>(''), [q, setQ] = useState(''), find = useDeferredValue(q), [open, setOpen] = useState<string | null>(null), [form, setForm] = useState(false);
  const load = useLoad<Item[]>(`/shared?${new URLSearchParams({ ...(type && { type }), ...(find && { q: find }) })}`), { busy, error, run } = useAction();
  const apply = (it: Item) => run('chay', async () => { await api(`/shared/${it.id}/use`, { method: 'POST' }).catch(() => {}); localStorage.setItem('backtest-import', JSON.stringify(configOf(it))); router.push('/backtest'); });
  return (
    <Page title="Cộng đồng" desc="Bài mọi người trong app chia sẻ với nhau. App không kiểm chứng các bài này." wide="vua" side={<button className="btn" aria-expanded={form} onClick={() => setForm(!form)}>{form ? 'Đóng' : <><Icon name="share" className="h-4 w-4" />Chia sẻ</>}</button>}>
      {form && <Form onDone={() => { setForm(false); load.reload(); }} />}
      <div className="mb-4 flex flex-wrap items-center gap-3"><Filter label="Loại bài" value={type} options={TYPES} onChange={setType} /><input className="input sm:max-w-56" type="search" aria-label="Tìm bài" placeholder="Tìm bài" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <Oops text={error} className="mb-3" />
      <section className="card" aria-label="Các bài">
        <Loaded load={load}>
          {(items) => !items.length ? <Blank>{type || find ? 'Không có bài nào khớp.' : 'Chưa có bài chia sẻ nào. Bài đầu tiên có thể là một cấu hình backtest bạn thấy đáng xem.'}</Blank> : (
            <ul className="-my-4 divide-y divide-border">
              {items.map((it) => (
                <li key={it.id} className="py-4 text-sm">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1"><h2 className="text-base font-semibold text-gray-100 [overflow-wrap:anywhere]">{it.title}</h2><p className="mt-0.5 text-xs text-gray-500">{NAME[it.type] ?? it.type}, {it.isMine ? 'bạn' : it.author} đăng {new Date(it.createdAt).toLocaleDateString('vi-VN')}, {it.downloads} lượt dùng</p></div>
                    <button disabled={!!busy} aria-pressed={it.likedByMe} aria-label={`Thích, ${it.likeCount} lượt`} onClick={() => run('thich', () => api(`/shared/${it.id}/like`, { method: 'POST' }).then(load.reload))} className={`flex min-h-[2.75rem] shrink-0 items-center gap-1.5 px-1 tabular-nums ${it.likedByMe ? 'text-red-400' : 'text-gray-400 hover:text-gray-100'}`}><Icon name="heart" solid={it.likedByMe} className="h-[1.125rem] w-[1.125rem]" />{it.likeCount}</button>
                    {it.isMine && <button disabled={!!busy} aria-label="Xoá bài" onClick={() => { if (confirm('Xoá bài chia sẻ này?')) run('xoa', () => api(`/shared/${it.id}`, { method: 'DELETE' }).then(load.reload)); }} className="-mr-2 grid h-11 w-9 shrink-0 place-items-center text-gray-500 hover:text-red-400"><Icon name="trash" className="h-[1.125rem] w-[1.125rem]" /></button>}
                  </div>
                  {it.description && <p className="mt-1 leading-relaxed text-gray-300 [overflow-wrap:anywhere]">{it.description}</p>}
                  <div className="mt-1 flex flex-wrap gap-x-5"><button aria-expanded={open === it.id} className="min-h-[2.75rem] text-accent" onClick={() => setOpen(open === it.id ? null : it.id)}>{open === it.id ? 'Thu gọn' : 'Xem nội dung'}</button>{configOf(it) && <button className="min-h-[2.75rem] text-accent" disabled={!!busy} onClick={() => apply(it)}>Chạy backtest này</button>}</div>
                  {open === it.id && <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg border border-border bg-surface p-3 text-xs leading-relaxed [overflow-wrap:anywhere]">{it.content}</pre>}
                </li>
              ))}
            </ul>
          )}
        </Loaded>
      </section>
    </Page>
  );
}

function Form({ onDone }: { onDone: () => void }) {
  const { busy, error, run } = useAction(), [f, setF] = useState({ type: 'STRATEGY', title: '', description: '', content: '' }), set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form onSubmit={(e) => { e.preventDefault(); run('dang', () => api('/shared', { method: 'POST', body: JSON.stringify(f) }).then(onDone)); }} className="card mb-4 grid gap-3 sm:grid-cols-3">
      <label className="block text-sm text-gray-400">Loại<select className="input mt-1" value={f.type} onChange={set('type')}>{TYPES.slice(1).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label className="block text-sm text-gray-400 sm:col-span-2">Tiêu đề<input className="input mt-1" value={f.title} onChange={set('title')} required maxLength={150} /></label>
      <label className="block text-sm text-gray-400 sm:col-span-3">Mô tả ngắn<input className="input mt-1" value={f.description} onChange={set('description')} maxLength={1000} /></label>
      <label className="block text-sm text-gray-400 sm:col-span-3">Nội dung<textarea className="input mt-1 font-mono" rows={8} required maxLength={50000} placeholder="Quy tắc vào và thoát lệnh, công thức chỉ báo, hoặc cấu hình backtest" value={f.content} onChange={set('content')} /></label>
      <div className="sm:col-span-3"><Oops text={error} className="mb-3" /><button className="btn" disabled={!!busy}>{busy ? 'Đang đăng' : 'Đăng bài'}</button></div>
    </form>
  );
}
