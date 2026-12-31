'use client';
import { useDeferredValue, useState } from 'react';
import Page from '@/components/Page';
import { Blank, Filter, Icon, Loaded, Oops } from '@/components/ui';
import { api, fetchFile, isStored } from '@/lib/api';
import { num } from '@/lib/daily';
import { useAction } from '@/lib/useAction';
import { useLoad } from '@/lib/useLoad';

type Item = {
  id: string; category: string; title: string; description?: string; content: string; fileUrl?: string; fileName?: string; version: string; downloads: number;
  createdAt: string; author: string; isMine: boolean; ratingCount: number; avgRating: number | null; myRating: number | null;
};
const CATS = [['', 'Tất cả'], ['INDICATOR', 'Chỉ báo'], ['EA', 'Bot (EA)'], ['TEMPLATE', 'Mẫu'], ['SCRIPT', 'Script'], ['AI_PROMPT', 'Câu lệnh AI'], ['JOURNAL', 'Mẫu nhật ký']] as const;
const NAME: Record<string, string> = Object.fromEntries(CATS);

export default function MarketplacePage() {
  const [cat, setCat] = useState<string>(''), [q, setQ] = useState(''), find = useDeferredValue(q), [form, setForm] = useState(false), [open, setOpen] = useState<string | null>(null), [note, setNote] = useState('');
  const load = useLoad<Item[]>(`/marketplace?${new URLSearchParams({ ...(cat && { category: cat }), ...(find && { q: find }) })}`), { busy, error, run } = useAction();
  const act = (id: string, fn: () => Promise<unknown>) => { setNote(''); return run(id, () => fn().then(load.reload)); };
  /** File trỏ thẳng vào GitHub nên không mất khi máy chủ cập nhật */
  const seed = () => act('mau', async () => { const r = await api<{ created: number }>('/marketplace/seed', { method: 'POST' }); setNote(r.created ? `Đã nạp ${r.created} EA mẫu.` : 'Các EA mẫu đã có sẵn rồi.'); });
  const get = (it: Item) => act(`tai:${it.id}`, async () => {
    const r = await api<{ fileUrl?: string; content: string }>(`/marketplace/${it.id}/download`, { method: 'POST' });
    if (isStored(r.fileUrl)) {
      const url = URL.createObjectURL(await fetchFile(r.fileUrl)), a = document.createElement('a');
      a.href = url; a.download = it.fileName ?? 'file'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } else if (r.fileUrl && /^https:\/\//.test(r.fileUrl)) window.open(r.fileUrl, '_blank', 'noopener');
    else if (r.fileUrl) throw new Error('File cũ đã mất khi app cập nhật. Người đăng cần đăng lại file này.');
    else if (it.category === 'AI_PROMPT') { await navigator.clipboard.writeText(r.content); setNote(`Đã chép “${it.title}”.`); }
    else setOpen(it.id);
  });
  return (
    <Page title="Chợ công cụ" desc="Chỉ báo, bot và mẫu mọi người chia sẻ miễn phí. Đọc kỹ rồi chạy thử trên tài khoản demo trước, app không kiểm tra các file này."
      side={<><button className="btn-line" onClick={seed} disabled={!!busy}>{busy === 'mau' ? 'Đang nạp' : 'Nạp EA mẫu'}</button><button className="btn" aria-expanded={form} onClick={() => setForm(!form)}>{form ? 'Đóng' : <><Icon name="plus" className="h-4 w-4" />Đăng</>}</button></>}>
      {form && <Form onDone={() => { setForm(false); load.reload(); }} />}
      <div className="mb-4 flex flex-wrap items-center gap-3"><Filter label="Loại công cụ" value={cat} options={CATS} onChange={setCat} /><input className="input sm:max-w-56" type="search" aria-label="Tìm công cụ" placeholder="Tìm công cụ" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <Oops text={error} className="mb-3" />
      {note && !error && <p role="status" className="mb-3 text-sm text-emerald-300">{note}</p>}
      {!load.data?.length ? <section className="card"><Loaded load={load}>{() => <Blank>{cat || find ? 'Không có công cụ nào khớp.' : 'Chưa có công cụ nào. Bấm Nạp EA mẫu để có sẵn vài con bot chạy thử.'}</Blank>}</Loaded></section> : (
        <Loaded load={load}>
          {(items) => (
            <ul className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
              {items.map((it) => (
                <li key={it.id} className="card text-sm">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1"><h2 className="text-base font-semibold text-gray-100 [overflow-wrap:anywhere]">{it.title}</h2><p className="mt-0.5 text-xs text-gray-500">{NAME[it.category] ?? it.category}, bản {it.version}, {it.isMine ? 'bạn đăng' : it.author}, {num(it.downloads)} lượt tải</p></div>
                    {it.isMine && <button disabled={!!busy} aria-label={`Xoá ${it.title}`} onClick={() => { if (confirm('Xoá công cụ này?')) act('xoa', () => api(`/marketplace/${it.id}`, { method: 'DELETE' })); }} className="-mr-2 -mt-2 grid h-11 w-11 shrink-0 place-items-center text-gray-500 hover:text-red-400"><Icon name="trash" className="h-[1.125rem] w-[1.125rem]" /></button>}
                  </div>
                  {it.description && <p className="mt-2 leading-relaxed text-gray-300 [overflow-wrap:anywhere]">{it.description}</p>}
                  <div className="mt-1 flex items-center gap-2"><Stars value={it.myRating} busy={!!busy} onRate={(stars) => act('sao', () => api(`/marketplace/${it.id}/rate`, { method: 'POST', body: JSON.stringify({ stars }) }))} /><span className="text-xs text-gray-500">{it.avgRating != null ? `${it.avgRating} trên 5, ${it.ratingCount} người chấm` : 'Chưa ai chấm'}</span></div>
                  <div className="mt-2 flex gap-2">
                    <button className="btn flex-1" disabled={!!busy} onClick={() => get(it)}>{busy === `tai:${it.id}` ? 'Đang tải' : it.fileUrl ? 'Tải file' : it.category === 'AI_PROMPT' ? 'Chép câu lệnh' : 'Mở'}</button>
                    <button className="btn-line" aria-expanded={open === it.id} onClick={() => setOpen(open === it.id ? null : it.id)}>{open === it.id ? 'Thu gọn' : 'Chi tiết'}</button>
                  </div>
                  {open === it.id && <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-surface p-3 text-xs leading-relaxed [overflow-wrap:anywhere]">{it.content}</pre>}
                </li>
              ))}
            </ul>
          )}
        </Loaded>
      )}
    </Page>
  );
}

function Stars({ value, busy, onRate }: { value: number | null; busy: boolean; onRate: (s: number) => void }) {
  return <span className="-ml-1 inline-flex">{[1, 2, 3, 4, 5].map((s) => { const on = value != null && s <= value; return <button key={s} disabled={busy} onClick={() => onRate(s)} aria-label={`Chấm ${s} sao`} className={`grid h-10 w-7 place-items-center hover:text-accent ${on ? 'text-accent' : 'text-gray-600'}`}><Icon name="star" solid={on} className="h-[1.125rem] w-[1.125rem]" /></button>; })}</span>;
}

function Form({ onDone }: { onDone: () => void }) {
  const { busy, error, run } = useAction();
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget), file = fd.get('file');
    if (file instanceof File && file.size === 0) fd.delete('file');
    if (!fd.get('version')) fd.delete('version');
    run('dang', () => api('/marketplace', { method: 'POST', body: fd }).then(onDone));
  };
  return (
    <form onSubmit={submit} className="card mb-4 grid gap-3 sm:grid-cols-4">
      <label className="block text-sm text-gray-400">Loại<select className="input mt-1" name="category" required>{CATS.slice(1).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label className="block text-sm text-gray-400 sm:col-span-2">Tên<input className="input mt-1" name="title" required maxLength={150} /></label>
      <label className="block text-sm text-gray-400">Phiên bản<input className="input mt-1" name="version" placeholder="1.0" maxLength={20} /></label>
      <label className="block text-sm text-gray-400 sm:col-span-4">Mô tả ngắn<input className="input mt-1" name="description" maxLength={1000} /></label>
      <label className="block text-sm text-gray-400 sm:col-span-4">Cách cài và cách dùng, hoặc nội dung câu lệnh AI<textarea className="input mt-1 font-mono" name="content" rows={6} required maxLength={50000} /></label>
      <label className="block text-sm text-gray-400 sm:col-span-4">File đính kèm, tối đa 3 MB<input className="input mt-1" type="file" name="file" accept=".mq4,.mq5,.ex4,.ex5,.zip,.txt,.json,.pine,.py,.csv,.set,.tpl" /></label>
      <div className="sm:col-span-4"><Oops text={error} className="mb-3" /><button className="btn" disabled={!!busy}>{busy ? 'Đang đăng' : 'Đăng công cụ'}</button></div>
    </form>
  );
}
