'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Coin } from '@/components/AppShell';
import { api } from '@/lib/api';

export default function RegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<boolean | null>(null);
  useEffect(() => { api<{ open: boolean }>('/auth/open').then((r) => setOpen(r.open)).catch(() => setOpen(true)); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api('/auth/register', { method: 'POST', body: JSON.stringify(form) });
      localStorage.setItem('token', res.accessToken);
      localStorage.setItem('user', JSON.stringify(res.user));
      router.push('/today');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  if (open === false) return (
    <div className="min-h-dvh flex items-center justify-center p-4">
      <div className="card w-full max-w-sm space-y-4">
        <h1 className="text-xl font-bold">Đã khoá đăng ký</h1>
        <p className="text-sm text-gray-400">App này dùng cá nhân, chỉ chủ app đăng nhập được.</p>
        <Link href="/login" className="btn inline-block">Đăng nhập</Link>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh flex items-center justify-center p-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4">
        <div className="flex items-center gap-3"><Coin className="h-10 w-10" /><h1 className="text-xl font-bold tracking-tight">Tạo tài khoản</h1></div>
        <label className="block text-sm text-gray-400">Tên của bạn<input className="input mt-1 text-gray-100" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label className="block text-sm text-gray-400">Email<input className="input mt-1 text-gray-100" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
        <label className="block text-sm text-gray-400">Mật khẩu (tối thiểu 8 ký tự)<input className="input mt-1 text-gray-100" type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={8} maxLength={72} /></label>
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button className="btn w-full" disabled={loading}>{loading ? 'Đang tạo' : 'Đăng ký'}</button>
        <p className="text-sm text-gray-400">
          Đã có tài khoản? <Link href="/login" className="text-accent">Đăng nhập</Link>
        </p>
      </form>
    </div>
  );
}
