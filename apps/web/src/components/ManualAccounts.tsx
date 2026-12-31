'use client';
import { useState } from 'react';
import { Icon, Loaded, Oops } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/useAction';
import { useLoad } from '@/lib/useLoad';

type Account = { id: string; label: string; login: string; server: string; broker?: string; currency: string; balance: number; isDefault: boolean };
const EMPTY = { label: '', login: '', server: '', broker: '', currency: 'USD', balance: 0 };

/** Danh sách tài khoản tự ghi chú bằng tay (không nối với MT5) */
export default function ManualAccounts() {
  const load = useLoad<Account[]>('/mt5-accounts'), { busy, error, run } = useAction(), [form, setForm] = useState(EMPTY), [open, setOpen] = useState(false);
  const send = (id: string, path: string, method: string, body?: object) => run(id, () => api(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) }).then(load.reload));
  const submit = async (e: React.FormEvent) => { e.preventDefault(); if (await send('luu', '/mt5-accounts', 'POST', { ...form, balance: Number(form.balance) })) { setForm(EMPTY); setOpen(false); } };
  const input = (k: 'label' | 'login' | 'server' | 'broker', label: string, required = true) => <label className="block text-sm text-gray-400">{label}<input className="input mt-1" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} required={required} /></label>;
  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm text-gray-400">Tự nhập để ghi nhớ, không cập nhật theo MT5.</p>
        <button className="btn-line shrink-0" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Đóng' : 'Thêm'}</button>
      </div>
      {open && (
        <form onSubmit={submit} className="mb-4 grid gap-3 border-y border-border py-4 sm:grid-cols-2">
          {input('label', 'Tên gợi nhớ')}{input('login', 'Số tài khoản MT5')}{input('server', 'Server')}{input('broker', 'Sàn', false)}
          <label className="block text-sm text-gray-400">Số dư<input className="input mt-1" type="number" step="0.01" value={form.balance} onChange={(e) => setForm({ ...form, balance: +e.target.value })} /></label>
          <button className="btn self-end" disabled={!!busy}>{busy === 'luu' ? 'Đang lưu' : 'Lưu'}</button>
        </form>
      )}
      <Oops text={error} className="mb-3" />
      <Loaded load={load} empty={(l) => !l.length && 'Chưa ghi tài khoản nào.'}>
        {(list) => (
          <ul className="divide-y divide-border">
            {list.map((a) => (
              <li key={a.id} className="flex items-center gap-3 py-2.5 text-sm">
                <div className="min-w-0 flex-1"><p className="font-medium text-gray-100">{a.label}{a.isDefault && <span className="ml-2 text-xs font-normal text-accent">Mặc định</span>}</p><p className="break-words text-gray-400">{[a.login, a.server, a.broker].filter(Boolean).join(', ')}</p>
                  {!a.isDefault && <button disabled={!!busy} onClick={() => send('chon', `/mt5-accounts/${a.id}`, 'PATCH', { isDefault: true })} className="min-h-[2.25rem] text-accent">Đặt mặc định</button>}</div>
                <span className="shrink-0 font-semibold tabular-nums">{a.balance.toLocaleString('vi-VN')} {a.currency}</span>
                <button disabled={!!busy} onClick={() => { if (confirm(`Xoá ghi chú tài khoản ${a.label}?`)) send('xoa', `/mt5-accounts/${a.id}`, 'DELETE'); }} aria-label={`Xoá ${a.label}`} className="-mr-2 grid h-11 w-11 shrink-0 place-items-center text-gray-500 hover:text-red-400"><Icon name="trash" className="h-[1.125rem] w-[1.125rem]" /></button>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </div>
  );
}
