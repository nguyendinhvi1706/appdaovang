'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Coin } from '@/components/AppShell';
import { api } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [canRegister, setCanRegister] = useState(false);
  useEffect(() => { api<{ open: boolean }>('/auth/open').then((r) => setCanRegister(r.open)).catch(() => {}); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      localStorage.setItem('token', res.accessToken);
      localStorage.setItem('user', JSON.stringify(res.user));
      router.push('/today');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-dvh flex items-center justify-center p-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4">
        <div className="flex items-center gap-3"><Coin className="h-10 w-10" /><div><h1 className="text-xl font-bold tracking-tight">AppDaoVang</h1><p className="text-sm text-gray-400">Nghiên cứu và mô phỏng giao dịch vàng</p></div></div>
        <label className="block text-sm text-gray-400">Email<input className="input mt-1 text-gray-100" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label className="block text-sm text-gray-400">Mật khẩu<input className="input mt-1 text-gray-100" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button className="btn w-full" disabled={loading}>{loading ? 'Đang đăng nhập' : 'Đăng nhập'}</button>
        {!canRegister && <details className="text-sm text-gray-400"><summary className="cursor-pointer">Quên mật khẩu?</summary><p className="mt-2">Vào Render, mục Environment của máy chủ, thêm biến <b>RESET_PASSWORD</b> với giá trị <b>email:mật khẩu mới</b>. Chờ máy chủ khởi động lại, đăng nhập xong thì xoá biến đó.</p></details>}
        {canRegister && <p className="text-sm text-gray-400">
          Chưa có tài khoản? <Link href="/register" className="text-accent">Đăng ký</Link>
        </p>}
      </form>
    </div>
  );
}
