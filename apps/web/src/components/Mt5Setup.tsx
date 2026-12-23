'use client';
import { useState } from 'react';
import { api } from '@/lib/api';

const API_URL = 'https://appdaovang-api-olkp.onrender.com';
const EA_URL = 'https://raw.githubusercontent.com/nguyendinhvi1706/appdaovang/main/marketplace-assets/AppDaoVang_TaiKhoan.mq5';

export function CopyBox({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } catch { /* trình duyệt chặn: người dùng vẫn bôi đen chép được */ }
  }
  return (
    <div className="flex items-stretch gap-2 mt-2">
      <code className="flex-1 min-w-0 break-all select-all bg-surface border border-border rounded-lg px-3 py-2 text-sm">{value}</code>
      <button onClick={copy} className="shrink-0 px-3 rounded-lg border border-border text-sm hover:border-accent">{done ? 'Đã chép' : 'Chép'}</button>
    </div>
  );
}

/** Tạo key và hướng dẫn gắn EA */
export default function Mt5Setup({ hasKey, onKey }: { hasKey: boolean; onKey: () => void }) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function create() {
    if (hasKey && !confirm('Tạo key mới thì key cũ ngừng hoạt động ngay, bạn phải dán lại key mới vào EA. Tiếp tục?')) return;
    setBusy(true);
    setErr('');
    try {
      setKey((await api<{ key: string }>('/mt5-live/key', { method: 'POST' })).key);
      onKey();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ol className="space-y-5 text-sm">
      <Step n={1} title="Tạo key kết nối">
        <p className="text-gray-400">Key chỉ hiện một lần. Ai có key chỉ gửi được số liệu lên app, không điều khiển được MT5.</p>
        {key ? <CopyBox value={key} /> : (
          <button className="btn mt-2" onClick={create} disabled={busy}>{busy ? 'Đang tạo...' : hasKey ? 'Tạo key mới' : 'Tạo key'}</button>
        )}
        {err && <p className="text-red-400 mt-2">{err}</p>}
      </Step>
      <Step n={2} title="Cho phép MT5 gửi số liệu">
        <p className="text-gray-400">Trong MT5: Tools → Options → Expert Advisors, tick “Allow WebRequest for listed URL” rồi thêm:</p>
        <CopyBox value={API_URL} />
      </Step>
      <Step n={3} title="Cài EA AppDaoVang_TaiKhoan">
        <p className="text-gray-400">
          <a href={EA_URL} target="_blank" rel="noreferrer" className="text-accent underline">Tải file EA</a>, chép vào MQL5/Experts, mở bằng MetaEditor và nhấn F7.
        </p>
      </Step>
      <Step n={4} title="Gắn EA và dán key">
        <p className="text-gray-400">Kéo EA vào một biểu đồ trống (không phải biểu đồ đang chạy bot khác), dán key vào ô InpKey. Vài giây sau tài khoản hiện ở đây.</p>
      </Step>
    </ol>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="shrink-0 w-6 h-6 rounded-full bg-accent text-black font-bold text-xs flex items-center justify-center">{n}</span>
      <div className="min-w-0 flex-1"><div className="font-semibold mb-1">{title}</div>{children}</div>
    </li>
  );
}
