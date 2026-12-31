'use client';
import { useState } from 'react';
import { Segmented } from '@/components/ui';
import { api } from '@/lib/api';
import { num, type Today } from '@/lib/daily';

const RISKS = [0.25, 0.5, 1];
/** Ô nhập vốn và mức rủi ro để app tính khối lượng lệnh. Dùng ở trang Hôm nay và trang Cài đặt. */
export default function Capital({ d, onChange }: { d: Today; onChange: (d: Today) => void }) {
  const [cap, setCap] = useState<string | null>(null), [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const save = async (body: object) => {
    try { onChange(await api<Today>('/daily/prefs', { method: 'POST', body: JSON.stringify(body) })); setMsg({ ok: true, t: 'Đã lưu' }); setCap(null); setTimeout(() => setMsg(null), 2000); }
    catch (e: any) { setMsg({ ok: false, t: `Chưa lưu được: ${e.message}` }); }
  };
  const v = cap ?? (d.prefs.capital ? String(d.prefs.capital) : ''), n = Number(v.replace(/[.,\s]/g, ''));
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm text-gray-400">Vốn (USD)
          <input className="input mt-1 tabular-nums text-gray-200" inputMode="numeric" value={v} placeholder={d.size.from === 'mt5' ? `${num(d.size.capital)} từ MT5` : 'Ví dụ 5000'}
            onChange={(e) => setCap(e.target.value)} onBlur={() => { if (cap === null) return; if (Number.isFinite(n)) save({ capital: n }); else setMsg({ ok: false, t: 'Vốn phải là một con số' }); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        </label>
        <div className="text-sm text-gray-400"><p className="mb-1">Rủi ro mỗi lệnh</p>
          <Segmented label="Rủi ro mỗi lệnh" value={String(d.prefs.riskPct)} options={RISKS.map((r) => [String(r), `${String(r).replace('.', ',')}%`] as const)} onChange={(r) => save({ riskPct: +r })} />
        </div>
      </div>
      <p className={`mt-3 text-xs leading-relaxed ${msg ? (msg.ok ? 'text-emerald-300' : 'text-red-400') : 'text-gray-500'}`} aria-live="polite">{msg?.t ?? (d.size.from === 'mt5' ? 'Đang lấy vốn từ tài khoản MT5 đã nối. Nhập số khác nếu muốn.' : 'Để trống thì app lấy vốn từ tài khoản MT5 đã nối.')}</p>
    </>
  );
}
