'use client';
import { useState } from 'react';
import { Dot } from '@/components/ui';
import { api } from '@/lib/api';
import { Sec, todos } from '@/lib/settings';

/** Những việc bảo mật nên làm, và đổi mật khẩu */
export default function SecurityCard({ s }: { s: Sec }) {
  const [open, setOpen] = useState(false), [cur, setCur] = useState(''), [next, setNext] = useState(''), [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null), todo = todos(s);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      const r = await api<{ accessToken: string }>('/auth/password', { method: 'POST', body: JSON.stringify({ current: cur, next }) });
      localStorage.setItem('token', r.accessToken);
      setCur(''); setNext(''); setOpen(false);
      setMsg({ ok: true, t: 'Đã đổi mật khẩu. Các máy khác sẽ phải đăng nhập lại.' });
    } catch (err: any) { setMsg({ ok: false, t: err.message }); } finally { setBusy(false); }
  }
  return (
    <>
      {todo.length ? (
        <ul className="-my-1 divide-y divide-border">{todo.map((t) => <li key={t} className="flex gap-3 py-3 text-sm leading-relaxed text-gray-200"><span className="flex h-[1.4rem] items-center"><Dot tone="warn" /></span>{t}</li>)}</ul>
      ) : <p className="text-sm leading-relaxed text-gray-400">Chỉ có tài khoản của bạn, đăng ký đã khoá, các mã bí mật trên Render đều ổn.</p>}
      {open ? (
        <form onSubmit={submit} className="mt-4 max-w-md space-y-3">
          <label className="block text-sm text-gray-400">Mật khẩu hiện tại
            <input className="input mt-1" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} required /></label>
          <label className="block text-sm text-gray-400">Mật khẩu mới, ít nhất 8 ký tự
            <input className="input mt-1" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={next} onChange={(e) => setNext(e.target.value)} required /></label>
          <div className="flex gap-2">
            <button className="btn" disabled={busy}>{busy ? 'Đang đổi' : 'Đổi mật khẩu'}</button>
            <button type="button" className="min-h-[2.75rem] px-3 text-sm text-gray-400 hover:text-gray-100" onClick={() => { setOpen(false); setMsg(null); }}>Huỷ</button>
          </div>
        </form>
      ) : <button className="btn-line mt-4" onClick={() => { setOpen(true); setMsg(null); }}>Đổi mật khẩu</button>}
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`mt-3 text-sm ${msg.ok ? 'text-emerald-300' : 'text-red-400'}`}>{msg.t}</p>}
    </>
  );
}
