'use client';
import { useCallback, useEffect, useState } from 'react';
import AppShell from '@/components/AppShell';
import ThesisCard, { Thesis } from '@/components/ThesisCard';
import VerifyPanel from '@/components/VerifyPanel';
import { api } from '@/lib/api';

type Pt = { date: string; value: number };
type Rate = { id: string; name: string; last: Pt | null; change5dBp: number | null } | null;
type Cal = { title: string; time: string; impact: string; forecast: string; previous: string };
type Macro = {
  time: string; fredConfigured: boolean;
  rates: { y10: Rate; real10: Rate; breakeven10: Rate; y2: Rate };
  dxy: { value: number; change5dPct: number | null; source: string; asOf: string; fallback: boolean } | null;
  surprises: { title: string; time: string; forecast: number; actual: number; unit: string; diff: number; tilt: string }[];
  upcoming: Cal[]; recent: Cal[]; errors: string[];
};

const vnTime = (iso: string) => new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const sign = (x: number) => (x > 0 ? `+${x}` : `${x}`);
const arrow = (x: number | null | undefined, th: number) => (x == null ? '' : x >= th ? '▲' : x <= -th ? '▼' : '▬');
const arrowCls = (x: number | null | undefined, th: number) => (x == null ? 'text-gray-500' : x >= th ? 'text-red-300' : x <= -th ? 'text-green-300' : 'text-gray-400');

function RateTile({ r, label, hint }: { r: Rate; label: string; hint: string }) {
  return (
    <div className="rounded-lg bg-panel border border-border p-2.5">
      <div className="text-[11px] text-gray-500">{label}</div>
      <div className="flex items-baseline gap-1.5 mt-0.5">
        <span className="text-lg font-bold tabular-nums">{r?.last ? `${r.last.value}%` : '—'}</span>
        {r?.change5dBp != null && <span className={`text-xs tabular-nums ${arrowCls(r.change5dBp, 5)}`}>{arrow(r.change5dBp, 5)} {sign(r.change5dBp)} bp</span>}
      </div>
      <div className="text-[10px] text-gray-500">{r?.last ? `5 phiên · ${r.last.date}` : hint}</div>
    </div>
  );
}

export default function ThesisPage() {
  const [t, setT] = useState<Thesis | null>(null);
  const [m, setM] = useState<Macro | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setErr('');
    const [a, b] = await Promise.allSettled([api<Thesis>('/ai/thesis/XAUUSD'), api<Macro>('/market/macro')]);
    if (a.status === 'fulfilled') setT(a.value); else setErr(a.reason?.message ?? 'Lỗi tải luận điểm');
    if (b.status === 'fulfilled') setM(b.value);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 120_000);
    return () => clearInterval(id);
  }, [load]);

  const s0 = m?.surprises[0];
  const y10 = m?.rates.y10?.change5dBp, ry = m?.rates.real10?.change5dBp, dd = m?.dxy?.change5dPct;
  const checklist: [string, string][] = t && m ? [
    ['Actual so với Forecast — chênh bao nhiêu?', s0 ? `${s0.title}: ${s0.actual}${s0.unit} vs ${s0.forecast}${s0.unit} (${sign(s0.diff)})` : 'Tuần này chưa có tin lớn đối chiếu được.'],
    ['Dữ liệu nghiêng hawkish hay dovish?', m.surprises.length ? m.surprises.slice(0, 3).map((s) => `${s.title}: ${s.tilt === 'ĐÚNG DỰ BÁO' ? 'đúng dự báo' : s.tilt}`).join(' · ') : '—'],
    ['Kỳ vọng Fed thay đổi thế nào? (2Y)', m.rates.y2?.change5dBp != null ? `${sign(m.rates.y2.change5dBp)} bp / 5 phiên` : '—'],
    ['Lợi suất danh nghĩa 10Y tăng hay giảm?', y10 != null ? `${sign(y10)} bp` : '—'],
    ['Lợi suất thực tăng hay giảm — breakeven?', ry != null ? `Thực ${sign(ry)} bp · breakeven ${m.rates.breakeven10?.change5dBp != null ? sign(m.rates.breakeven10.change5dBp) + ' bp' : '—'}` : '—'],
    ['DXY có xác nhận lợi suất không?', dd != null && y10 != null ? (Math.abs(dd) < 0.3 || Math.abs(y10) < 5 ? `DXY ${sign(dd)}% — chưa đủ mạnh để kết luận` : Math.sign(dd) === Math.sign(y10) ? `Có — DXY ${sign(dd)}% cùng chiều lợi suất` : `KHÔNG — DXY ${sign(dd)}% ngược chiều lợi suất`) : '—'],
    ['Cấu trúc khung lớn XAUUSD?', `H4 ${t.structure.h4} · D1 ${t.structure.d1}`],
    ['Giá đang ở đâu so với BSL / SSL?', `BSL ${t.liquidity.bsl[0] ?? '—'} · giá ${t.price} · SSL ${t.liquidity.ssl[0] ?? '—'}`],
    ['Có sweep đủ 3 điều kiện?', t.sweep ? `Quét ${t.sweep.side} ${t.sweep.level} · đóng cửa quay lại: ${t.sweep.closeBack ? 'có' : 'chưa'} · xác nhận: ${t.sweep.confirm ? 'có' : 'chưa'}` : 'Chưa có cú quét nào trong 48 nến H1'],
    ['Có CHoCH / BOS xác nhận?', t.sweep?.confirm ? `${t.sweep.confirm.type} ${t.sweep.confirm.tf} tại ${t.sweep.confirm.price}` : 'Chưa'],
  ] : [];

  return (
    <AppShell>
      <div className="flex items-center gap-3 flex-wrap mb-1">
        <h1 className="text-2xl font-bold">Luận điểm XAUUSD</h1>
        {t && <span className="text-xs text-gray-500 ml-auto">Giá {t.price} · cập nhật {new Date(t.time).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} · tự làm mới 2 phút</span>}
      </div>
      <p className="text-sm text-gray-400 mb-4">Theo giáo trình Macro → Forex / XAUUSD: Bối cảnh → Thiên hướng → Xác nhận. Mọi điểm số do hệ thống tính từ dữ liệu thật.</p>

      {loading && <div className="card text-gray-400">Đang chấm điểm luận điểm…</div>}
      {err && <div className="card text-red-400 text-sm">❌ {err}</div>}

      {t && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          <div className="lg:col-span-3 space-y-4">
            <ThesisCard t={t} onChanged={load} />
            <div className="card">
              <h2 className="font-semibold mb-2">Checklist (Bài 15) — hệ thống tự trả lời</h2>
              <ol className="space-y-2">
                {checklist.map(([q, a], i) => (
                  <li key={q} className="flex gap-2 text-sm">
                    <span className="w-5 shrink-0 text-gray-500 tabular-nums">{i + 1}.</span>
                    <div className="min-w-0"><div className="text-gray-400 text-xs">{q}</div><div className="text-gray-100 break-words">{a}</div></div>
                  </li>
                ))}
              </ol>
            </div>
          </div>

          <div className="lg:col-span-2 space-y-4">
            {m && (
              <div className="card space-y-3">
                <h2 className="font-semibold">Bối cảnh vĩ mô</h2>
                <div className="grid grid-cols-2 gap-2">
                  <RateTile r={m.rates.y2} label="Lợi suất 2Y (kỳ vọng Fed)" hint="cần FRED_API_KEY" />
                  <RateTile r={m.rates.y10} label="Lợi suất 10Y" hint="cần FRED_API_KEY" />
                  <RateTile r={m.rates.real10} label="Lợi suất thực 10Y (TIPS)" hint="cần FRED_API_KEY" />
                  <RateTile r={m.rates.breakeven10} label="Breakeven 10Y" hint="cần FRED_API_KEY" />
                  <div className="rounded-lg bg-panel border border-border p-2.5 col-span-2">
                    <div className="text-[11px] text-gray-500">DXY {m.dxy ? `(${m.dxy.source} · ${m.dxy.asOf})` : ''}</div>
                    {m.dxy?.fallback && <div className="text-[10px] text-yellow-400">Đang dùng nguồn dự phòng (có độ trễ) — DXY thật sẽ có sau 1–2 phút khi server vừa khởi động.</div>}
                    <div className="flex items-baseline gap-1.5 mt-0.5">
                      <span className="text-lg font-bold tabular-nums">{m.dxy?.value ?? '—'}</span>
                      {m.dxy?.change5dPct != null && <span className={`text-xs tabular-nums ${arrowCls(m.dxy.change5dPct, 0.3)}`}>{arrow(m.dxy.change5dPct, 0.3)} {sign(m.dxy.change5dPct)}% / 5 phiên</span>}
                    </div>
                  </div>
                </div>
                <p className="text-[11px] text-gray-500">▲ đỏ = bất lợi cho vàng (lợi suất/USD tăng) · ▼ xanh = có lợi cho vàng.</p>

                {m.surprises.length > 0 && (
                  <div>
                    <div className="text-xs font-semibold text-gray-300 mb-1">Số liệu vừa ra so với dự báo</div>
                    {m.surprises.slice(0, 5).map((s) => (
                      <div key={s.title + s.time} className="flex items-center gap-2 text-xs py-1 border-b border-border/50 last:border-0">
                        <span className="min-w-0 truncate">{s.title}</span>
                        <span className="ml-auto tabular-nums whitespace-nowrap">{s.actual}{s.unit} <span className="text-gray-500">/ {s.forecast}{s.unit}</span></span>
                        <span className={`w-16 text-right font-semibold ${s.tilt === 'HAWKISH' ? 'text-red-300' : s.tilt === 'DOVISH' ? 'text-green-300' : 'text-gray-400'}`}>{s.tilt === 'ĐÚNG DỰ BÁO' ? 'đúng DB' : s.tilt.toLowerCase()}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div>
                  <div className="text-xs font-semibold text-gray-300 mb-1">Tin USD quan trọng sắp tới (giờ VN)</div>
                  {m.upcoming.length ? m.upcoming.map((e) => (
                    <div key={e.title + e.time} className="flex items-center gap-2 text-xs py-1 border-b border-border/50 last:border-0">
                      <span className="w-24 shrink-0 text-gray-400 tabular-nums">{vnTime(e.time)}</span>
                      <span className="min-w-0 truncate">{e.title}</span>
                      <span className="ml-auto text-gray-500 whitespace-nowrap tabular-nums">DB {e.forecast || '—'} · trước {e.previous || '—'}</span>
                    </div>
                  )) : <p className="text-xs text-gray-500">Không còn tin USD mức cao nào trong tuần này.</p>}
                </div>
                {m.errors.map((e) => <p key={e} className="text-[11px] text-yellow-400">⚠ {e}</p>)}
              </div>
            )}

            <div className="card">
              <h2 className="font-semibold mb-2">3 tình huống bắt buộc đứng ngoài</h2>
              {t.standAside.map((s) => (
                <div key={s.rule} className="flex gap-2 text-sm py-1.5 border-b border-border/50 last:border-0">
                  <span>{s.active ? '⛔' : '✅'}</span>
                  <div className="min-w-0"><div className={s.active ? 'text-red-300 font-semibold' : 'text-gray-200'}>{s.rule}</div><div className="text-xs text-gray-500">{s.detail}</div></div>
                </div>
              ))}
            </div>
            <VerifyPanel />
            <p className="text-[11px] text-gray-500 px-1">Điểm số không phải công thức khoa học — giá trị của nó là buộc bạn viết ra các yếu tố mâu thuẫn. Tài liệu học tập, không phải khuyến nghị đầu tư.</p>
          </div>
        </div>
      )}
    </AppShell>
  );
}
