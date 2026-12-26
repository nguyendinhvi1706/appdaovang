'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

type Sec = { users: number; registerOpen: boolean; weakSecret: boolean; cronOpen: boolean; resetLeft: boolean };

/** Tình trạng bảo mật của app và đổi mật khẩu */
export default function SecurityCard() {
  const [s, setS] = useState<Sec | null>(null);
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<Sec>('/auth/security').then(setS).catch(() => {}); }, []);

  const todo = s ? [
    s.users > 1 && `Có ${s.users} tài khoản trong app. Nếu bạn chỉ tạo một, những tài khoản còn lại là của người khác.`,
    s.registerOpen && 'Đăng ký đang mở, người lạ có thể tạo tài khoản. Xoá biến ALLOW_REGISTER trên Render để khoá lại.',
    s.weakSecret && 'JWT_SECRET trên Render quá yếu. Đổi thành một chuỗi ngẫu nhiên dài từ 32 ký tự, rồi đăng nhập lại.',
    s.cronOpen && 'Chưa đặt CRON_SECRET trên Render, ai cũng gọi được lệnh quét nền.',
    s.resetLeft && 'Biến RESET_PASSWORD vẫn còn trên Render và đang chứa mật khẩu của bạn. Xoá biến này đi.',
  ].filter((x): x is string => !!x) : [];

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
    <section className="card">
      <h2 className="text-lg font-semibold">Bảo mật</h2>
      {s && (todo.length
        ? <ul className="mt-2 list-disc space-y-2 pl-5 text-sm text-amber-200">{todo.map((t) => <li key={t}>{t}</li>)}</ul>
        : <p className="mt-1 text-sm text-gray-400">Chỉ có tài khoản của bạn, đăng ký đã khoá.</p>)}
      {open ? (
        <form onSubmit={submit} className="mt-4 space-y-3">
          <label className="block text-sm text-gray-400">Mật khẩu hiện tại
            <input className="input mt-1" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} required /></label>
          <label className="block text-sm text-gray-400">Mật khẩu mới, ít nhất 8 ký tự
            <input className="input mt-1" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={next} onChange={(e) => setNext(e.target.value)} required /></label>
          <div className="flex gap-3">
            <button className="btn min-h-[2.75rem]" disabled={busy}>{busy ? 'Đang đổi…' : 'Đổi mật khẩu'}</button>
            <button type="button" className="min-h-[2.75rem] px-3 text-sm text-gray-400 hover:text-gray-100" onClick={() => { setOpen(false); setMsg(null); }}>Huỷ</button>
          </div>
        </form>
      ) : <button className="mt-3 min-h-[2.75rem] rounded-lg border border-border px-4 text-sm hover:border-accent" onClick={() => { setOpen(true); setMsg(null); }}>Đổi mật khẩu</button>}
      {msg && <p role="status" className={`mt-3 text-sm ${msg.ok ? 'text-emerald-300' : 'text-red-400'}`}>{msg.t}</p>}
    </section>
  );
}
