'use client';
import { useState } from 'react';
import Page from '@/components/Page';
import StoredImage from '@/components/StoredImage';
import { Blank, Icon, Loaded, Oops, Panel } from '@/components/ui';
import { api } from '@/lib/api';
import { num } from '@/lib/daily';
import { shrinkImage } from '@/lib/image';
import { useAction } from '@/lib/useAction';
import { useLoad } from '@/lib/useLoad';

type Entry = {
  id: string; symbol: string; direction: 'BUY' | 'SELL'; entryPrice: number; exitPrice?: number; lotSize: number; stopLoss?: number; takeProfit?: number;
  result: 'WIN' | 'LOSS' | 'BREAKEVEN' | 'OPEN'; pnl?: number; emotion?: string; mistakes?: string; notes?: string; imageBefore?: string; imageAfter?: string; openedAt: string;
};
type Group = { key: string; trades: number; winRate: number; pnl: number };
type Insights = { enough: boolean; message: string | null; aiSummary: string | null; findings: string[]; stats: { total: number; bySession: Group[]; byDirection: Group[]; byEmotion: Group[]; byWeekday: Group[] } | null };
const RESULT = { WIN: ['Thắng', 'text-emerald-400'], LOSS: ['Thua', 'text-red-400'], BREAKEVEN: ['Hoà', 'text-gray-400'], OPEN: ['Đang mở', 'text-amber-300'] } as const;

export default function JournalPage() {
  const load = useLoad<Entry[]>('/journal'), { busy, error, run } = useAction(), [open, setOpen] = useState(false), [found, setFound] = useState<Insights | null>(null);
  const analyze = () => run('ai', async () => setFound(await api<Insights>('/ai/journal-insights')));
  return (
    <Page title="Nhật ký" desc="Sổ ghi lệnh của riêng bạn: vì sao vào, cảm thấy thế nào, sai ở đâu." wide="vua"
      side={<><button className="btn-line" onClick={analyze} disabled={!!busy}><Icon name="spark" className="h-4 w-4" />{busy === 'ai' ? 'Đang phân tích' : 'AI phân tích'}</button><button className="btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Đóng' : <><Icon name="plus" className="h-4 w-4" />Ghi lệnh</>}</button></>}>
      <div className="space-y-4">
        <Oops text={error} className="" />
        {found && <Findings x={found} />}
        {open && <Form onSaved={() => { setOpen(false); load.reload(); }} />}
        <section className="card" aria-label="Các lệnh đã ghi">
          <Loaded load={load}>
            {(list) => !list.length ? <Blank>Chưa ghi lệnh nào. Ghi đều từ lệnh đầu tiên thì về sau AI mới có đủ dữ liệu để chỉ ra thói quen xấu.</Blank> : (
              <ul className="-my-4 divide-y divide-border">{list.map((e) => <Row key={e.id} e={e} busy={!!busy} onDelete={() => { if (confirm('Xoá lệnh này khỏi nhật ký?')) run('xoa', () => api(`/journal/${e.id}`, { method: 'DELETE' }).then(load.reload)); }} />)}</ul>
            )}
          </Loaded>
        </section>
      </div>
    </Page>
  );
}

function Row({ e, busy, onDelete }: { e: Entry; busy: boolean; onDelete: () => void }) {
  const [name, tone] = RESULT[e.result], notes = [['Cảm xúc', e.emotion], ['Lỗi', e.mistakes], ['Ghi chú', e.notes]].filter(([, v]) => v);
  return (
    <li className="py-4 text-sm">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-2"><span className="text-base font-semibold text-gray-100">{e.symbol}</span><span className={e.direction === 'BUY' ? 'text-emerald-400' : 'text-red-400'}>{e.direction === 'BUY' ? 'Mua' : 'Bán'}</span><span className="tabular-nums text-gray-400">{e.lotSize} lot ở {e.entryPrice}</span></p>
          <p className="mt-0.5 text-xs tabular-nums text-gray-500">{[new Date(e.openedAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric', year: 'numeric' }), e.stopLoss && `cắt lỗ ${e.stopLoss}`, e.takeProfit && `chốt lời ${e.takeProfit}`, e.exitPrice && `thoát ${e.exitPrice}`].filter(Boolean).join(', ')}</p>
        </div>
        <span className={`shrink-0 pt-0.5 text-right font-semibold tabular-nums ${tone}`}>{name}{e.pnl != null && <span className="block text-xs font-normal">{e.pnl > 0 ? '+' : ''}{e.pnl}$</span>}</span>
        <button disabled={busy} onClick={onDelete} aria-label={`Xoá lệnh ${e.symbol}`} className="-mr-2 -mt-2 grid h-11 w-11 shrink-0 place-items-center text-gray-500 hover:text-red-400"><Icon name="trash" className="h-[1.125rem] w-[1.125rem]" /></button>
      </div>
      {notes.length > 0 && <dl className="mt-2 space-y-1">{notes.map(([k, v]) => <div key={k} className="flex gap-2 leading-relaxed"><dt className="shrink-0 text-gray-500">{k}</dt><dd className="min-w-0 text-gray-300 [overflow-wrap:anywhere]">{v}</dd></div>)}</dl>}
      {(e.imageBefore || e.imageAfter) && <div className="mt-3 flex flex-wrap gap-3">{e.imageBefore && <StoredImage src={e.imageBefore} alt="Trước khi vào lệnh" />}{e.imageAfter && <StoredImage src={e.imageAfter} alt="Sau khi đóng lệnh" />}</div>}
    </li>
  );
}

function Form({ onSaved }: { onSaved: () => void }) {
  const { busy, error, run } = useAction();
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    run('luu', async () => {
      Array.from(fd.entries()).forEach(([k, v]) => { if (v === '' || (v instanceof File && v.size === 0)) fd.delete(k); }); // ô để trống thì không gửi
      for (const k of ['imageBefore', 'imageAfter']) { const f = fd.get(k); if (f instanceof File) fd.set(k, await shrinkImage(f)); }
      await api('/journal', { method: 'POST', body: fd });
      onSaved();
    });
  };
  const text = (name: string, label: string, o: React.InputHTMLAttributes<HTMLInputElement> = {}) => <label className="block text-sm text-gray-400">{label}<input className="input mt-1" name={name} {...o} /></label>;
  const price = (name: string, label: string, required = false) => text(name, label, { type: 'number', step: 'any', inputMode: 'decimal', required });
  return (
    <form onSubmit={submit} className="card grid grid-cols-2 gap-3 md:grid-cols-4">
      {text('symbol', 'Mã', { defaultValue: 'XAUUSD', required: true })}
      <label className="block text-sm text-gray-400">Chiều<select className="input mt-1" name="direction" required><option value="BUY">Mua</option><option value="SELL">Bán</option></select></label>
      {price('entryPrice', 'Giá vào', true)}{price('lotSize', 'Khối lượng (lot)', true)}{price('stopLoss', 'Cắt lỗ')}{price('takeProfit', 'Chốt lời')}{price('exitPrice', 'Giá thoát')}
      <label className="block text-sm text-gray-400">Kết quả<select className="input mt-1" name="result"><option value="OPEN">Đang mở</option><option value="WIN">Thắng</option><option value="LOSS">Thua</option><option value="BREAKEVEN">Hoà</option></select></label>
      {price('pnl', 'Lãi lỗ ($)')}{text('emotion', 'Cảm xúc', { placeholder: 'sợ lỡ, tự tin…' })}
      <div className="col-span-2">{text('mistakes', 'Lỗi mắc phải')}</div>
      <label className="col-span-full block text-sm text-gray-400">Lý do vào lệnh, ghi chú<textarea className="input mt-1" name="notes" rows={2} /></label>
      <label className="col-span-2 block text-sm text-gray-400">Ảnh trước khi vào<input className="input mt-1" name="imageBefore" type="file" accept="image/*" /></label>
      <label className="col-span-2 block text-sm text-gray-400">Ảnh sau khi đóng<input className="input mt-1" name="imageAfter" type="file" accept="image/*" /></label>
      <div className="col-span-full"><Oops text={error} className="mb-3" /><button className="btn w-full md:w-auto" disabled={!!busy}>{busy ? 'Đang lưu' : 'Lưu lệnh'}</button></div>
    </form>
  );
}

function Findings({ x }: { x: Insights }) {
  const { busy, error, run } = useAction(), [shared, setShared] = useState(false), s = x.stats;
  const share = () => run('chia', () => api('/shared', { method: 'POST', body: JSON.stringify({ type: 'JOURNAL', title: `Thống kê ${s!.total} lệnh của tôi`, description: x.findings[0] ?? '', content: JSON.stringify({ stats: s, findings: x.findings }, null, 2) }) }).then(() => setShared(true)));
  if (!x.enough || !s) return <section className="card text-sm leading-relaxed text-gray-300" role="status">{x.message ?? 'Chưa đủ lệnh để phân tích.'}</section>;
  return (
    <Panel title="AI phân tích nhật ký" icon="spark" side={<button className="min-h-[2.5rem] text-gray-300 hover:text-accent disabled:text-gray-500" disabled={!!busy || shared} onClick={share}>{shared ? 'Đã chia sẻ' : 'Chia sẻ thống kê'}</button>}>
      <Oops text={error} className="mb-2" />
      {x.aiSummary && <p className="whitespace-pre-wrap text-sm leading-relaxed text-gray-200">{x.aiSummary}</p>}
      <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-gray-300 marker:text-gray-500">{x.findings.map((f, i) => <li key={i}>{f}</li>)}</ul>
      <div className="mt-4 grid gap-6 border-t border-border pt-4 text-sm md:grid-cols-2">
        {([['Theo phiên', s.bySession], ['Theo thứ', s.byWeekday]] as const).map(([title, rows]) => (
          <div key={title}><h3 className="mb-2 text-gray-400">{title}</h3>
            {rows.map((r) => <div key={r.key} className="flex items-center gap-3 py-1"><span className="w-24 shrink-0">{r.key}</span><span className="h-2 flex-1 overflow-hidden rounded-full bg-surface"><span className="block h-full rounded-full bg-accent" style={{ width: `${r.winRate}%` }} /></span><span className="w-28 text-right tabular-nums text-gray-400">{num(r.winRate)}% của {r.trades}</span></div>)}</div>
        ))}
      </div>
    </Panel>
  );
}
