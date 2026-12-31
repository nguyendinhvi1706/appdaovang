'use client';
import Link from 'next/link';
import { useState } from 'react';
import AppShell from '@/components/AppShell';
import ChatTab from '@/components/ChatTab';
import { Dot, Loaded, Oops, Segmented, Tone } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/useAction';
import { useLoad } from '@/lib/useLoad';

type Setup = {
  id: string; symbol: string; direction: 'BUY' | 'SELL'; entry: number; sl: number; tp: number; rr: number; reasoning: string; source: string;
  status: 'PENDING' | 'RUNNING' | 'WIN' | 'LOSS' | 'CANCELLED'; createdAt: string;
};
const STATUS: Record<Setup['status'], [string, Tone]> = { PENDING: ['Chờ khớp', 'warn'], RUNNING: ['Đang chạy', 'warn'], WIN: ['Thắng', 'good'], LOSS: ['Thua', 'bad'], CANCELLED: ['Đã huỷ', 'idle'] };
const SOURCE: Record<string, string> = {
  THESIS: 'Theo luận điểm', ASIA: 'Mua giờ châu Á, đóng 14:00', SMC: 'SMC, AI diễn giải', 'SMC-ALGO': 'SMC, lời giải mẫu', SK: 'SK System, AI diễn giải', 'SK-ALGO': 'SK System, lời giải mẫu',
  ICT: 'ICT, AI diễn giải', 'ICT-ALGO': 'ICT, lời giải mẫu', ALGO: 'Thuật toán',
};

function SetupsTab() {
  const load = useLoad<Setup[]>('/ai/setups', 60), { busy, error, run } = useAction(), [open, setOpen] = useState<string | null>(null), [note, setNote] = useState('');
  const [symbol, setSymbol] = useState('XAUUSD'), [direction, setDirection] = useState<'AUTO' | 'BUY' | 'SELL'>('AUTO'), [method, setMethod] = useState<'SMC' | 'SK' | 'ICT' | 'THESIS'>('SMC');
  const create = () => { setNote(''); run('tao', async () => { const r = await api<any>('/ai/setup', { method: 'POST', body: JSON.stringify({ symbol, direction, method }) }); if (r?.noTrade) setNote(`Đứng ngoài: ${r.reason}`); load.reload(); }); };
  /** Xoá để tính lại thống kê từ đầu. Không hoàn tác được nên phải hỏi. */
  const clear = () => { if (confirm('Xoá các lệnh đã đóng và tính lại thống kê từ đầu? Lệnh đang chờ và đang chạy được giữ lại.')) { setNote(''); run('xoa', async () => { const r = await api<{ deleted: number }>('/ai/setups?keepOpen=1', { method: 'DELETE' }); setNote(`Đã xoá ${r.deleted} lệnh đã đóng.`); load.reload(); }); } };
  const closed = (load.data ?? []).filter((s) => s.status === 'WIN' || s.status === 'LOSS'), wins = closed.filter((s) => s.status === 'WIN').length;
  return (
    <div className="space-y-4">
      <section className="card" aria-label="Tạo setup">
        <p className="text-sm leading-relaxed text-gray-300">Các tín hiệu ở đây để học và thử nghiệm. Chấm trên 14 năm, SMC mất 74R, SK mất 172R, ICT mất 11R. <Link href="/lab" className="link">Xem kiểm định</Link></p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <label className="block text-sm text-gray-400">Mã<select className="input mt-1" value={symbol} onChange={(e) => setSymbol(e.target.value)}>{['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'BTC-USD'].map((s) => <option key={s}>{s}</option>)}</select></label>
          <label className="block text-sm text-gray-400">Phương pháp<select className="input mt-1" value={method} onChange={(e) => setMethod(e.target.value as any)}>
            <option value="SMC">SMC, setup A+</option><option value="SK">SK System, Golden Pocket</option><option value="ICT">ICT, quét thanh khoản</option><option value="THESIS">Quét và CHoCH theo luận điểm</option></select></label>
          <label className="block text-sm text-gray-400">Chiều lệnh<select className="input mt-1 disabled:opacity-50" disabled={method === 'THESIS'} value={direction} onChange={(e) => setDirection(e.target.value as any)}>
            <option value="AUTO">Theo xu hướng H1</option><option value="BUY">Chỉ mua</option><option value="SELL">Chỉ bán</option></select></label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button className="btn" onClick={create} disabled={!!busy}>{busy === 'tao' ? 'Đang phân tích' : 'Tạo setup'}</button>
          {closed.length > 0 && <button className="btn-line" onClick={clear} disabled={!!busy}>{busy === 'xoa' ? 'Đang xoá' : 'Xoá lệnh đã đóng'}</button>}
          {closed.length > 0 && <span className="ml-auto text-sm tabular-nums text-gray-400">Thắng {wins} trên {closed.length} lệnh đã đóng</span>}
        </div>
        <Oops text={error} className="mt-3" />
        {note && !error && <p role="status" className="mt-3 text-sm leading-relaxed text-amber-300">{note}</p>}
        <p className="mt-3 text-xs leading-relaxed text-gray-500">Code chốt giá vào, cắt lỗ, chốt lời theo luật cố định, AI chỉ viết lại lý do. App theo dõi giá để chấm thắng thua, không đặt lệnh thật.</p>
      </section>
      <section className="card" aria-label="Các setup">
        <Loaded load={load} empty={(l) => !l.length && 'Chưa có setup nào. Bấm Tạo setup để app tìm một lệnh theo phương pháp đang chọn.'}>
          {(list) => (
            <ul className="-my-4 divide-y divide-border">
              {list.map((s) => {
                const [label, tone] = STATUS[s.status], buy = s.direction === 'BUY', live = s.status === 'PENDING' || s.status === 'RUNNING';
                return (
                  <li key={s.id} className="py-4 text-sm">
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1"><p className="flex flex-wrap items-baseline gap-x-2"><span className="text-base font-semibold text-gray-100">{s.symbol}</span><span className={`font-medium ${buy ? 'text-emerald-400' : 'text-red-400'}`}>{buy ? 'Mua' : 'Bán'}</span><span className="text-gray-400">{SOURCE[s.source] ?? s.source}</span></p>
                        <p className="mt-0.5 text-xs text-gray-500">{new Date(s.createdAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric' })}</p></div>
                      <span className="flex shrink-0 items-center gap-2 text-gray-300"><Dot tone={tone} />{label}</span>
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 tabular-nums sm:grid-cols-4">
                      <div><dt className="text-xs text-gray-500">Giá vào</dt><dd className="font-semibold">{s.entry}</dd></div>
                      <div><dt className="text-xs text-gray-500">Cắt lỗ</dt><dd className="font-semibold text-red-400">{s.sl} <span className="text-xs font-normal">cách {Math.abs(s.entry - s.sl).toFixed(2)}</span></dd></div>
                      <div><dt className="text-xs text-gray-500">Chốt lời</dt><dd className="font-semibold text-emerald-400">{s.tp} <span className="text-xs font-normal">cách {Math.abs(s.tp - s.entry).toFixed(2)}</span></dd></div>
                      <div><dt className="text-xs text-gray-500">Lời trên lỗ</dt><dd className="font-semibold">{s.rr} : 1</dd></div>
                    </dl>
                    <div className="mt-1 flex gap-5"><button aria-expanded={open === s.id} className="min-h-[2.75rem] text-accent" onClick={() => setOpen(open === s.id ? null : s.id)}>{open === s.id ? 'Ẩn lý do' : 'Xem lý do'}</button>
                      {live && <button disabled={!!busy} className="min-h-[2.75rem] text-gray-400 hover:text-red-400" onClick={() => run('huy', () => api(`/ai/setups/${s.id}/cancel`, { method: 'PATCH' }).then(load.reload))}>Huỷ theo dõi</button>}</div>
                    {open === s.id && <p className="whitespace-pre-wrap leading-relaxed text-gray-300 [overflow-wrap:anywhere]">{s.reasoning}</p>}
                  </li>
                );
              })}
            </ul>
          )}
        </Loaded>
      </section>
    </div>
  );
}

export default function AiPage() {
  const [tab, setTab] = useState<'chat' | 'setups'>('chat'), chat = tab === 'chat';
  return (
    <AppShell>
      {/* Phần hỏi đáp chiếm đúng một màn hình để ô nhập luôn nằm ngay dưới. Phần setup thì cuộn như trang thường. */}
      <div className={`mx-auto flex max-w-5xl flex-col ${chat ? 'h-[calc(100dvh-10.5rem-env(safe-area-inset-bottom)-env(safe-area-inset-top))] md:h-[calc(100dvh-6.5rem)]' : ''}`}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight">AI Trader</h1>
          <div className="w-52"><Segmented label="Phần" value={tab} options={[['chat', 'Hỏi đáp'], ['setups', 'Setup lệnh']]} onChange={setTab} /></div>
        </div>
        {chat ? <ChatTab /> : <SetupsTab />}
      </div>
    </AppShell>
  );
}
