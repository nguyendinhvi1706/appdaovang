'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';

type Agg = { n: number; hit1: number | null; hit3: number | null; hit5: number | null; avg1: number | null; avg3: number | null; avg5: number | null; target: number; invalid: number; open: number; winRate: number | null };
type Variant = { id: string; name: string; byGrade: Record<string, Agg>; traded: Agg; forcedOut: Agg; scoreCorr5: number | null; days: number };
type Bt = { from: string; to: string; days: number; ranAt: string; baselineLong: { hit5: number | null; avg5: number | null }; variants: Variant[]; notes: string[] };
type Job = { status: 'idle' | 'running' | 'done' | 'error'; step: string; progress: number; error?: string };
type Log = { id: string; tradeDate: string; price: number; dir: string | null; score: number; grade: string; standAside: boolean; ret1: number | null; ret3: number | null; ret5: number | null; outcome: string | null };
type LogRes = { logs: Log[]; total: number; resolved: number; byGrade: Record<string, Agg>; traded: Agg };

const pct = (x: number | null | undefined) => (x == null ? '—' : `${Math.round(x * 100)}%`);
const sgn = (x: number | null | undefined, d = 2) => (x == null ? '—' : `${x > 0 ? '+' : ''}${x.toFixed(d)}%`);
const hitCls = (x: number | null | undefined) => (x == null ? 'text-gray-500' : x >= 0.55 ? 'text-green-400' : x <= 0.45 ? 'text-red-400' : 'text-gray-200');

function AggRow({ label, a, strong }: { label: string; a: Agg; strong?: boolean }) {
  return (
    <tr className="border-b border-border/50">
      <td className={`py-1.5 pr-2 ${strong ? 'font-semibold' : 'text-gray-300'}`}>{label}</td>
      <td className="py-1.5 px-1 text-right tabular-nums text-gray-400">{a.n}</td>
      <td className={`py-1.5 px-1 text-right tabular-nums ${hitCls(a.hit5)}`}>{pct(a.hit5)}</td>
      <td className="py-1.5 px-1 text-right tabular-nums">{sgn(a.avg5)}</td>
      <td className="py-1.5 pl-1 text-right tabular-nums text-gray-400 whitespace-nowrap">{a.target}/{a.invalid}</td>
    </tr>
  );
}

function AggHead() {
  return (
    <thead>
      <tr className="text-[11px] text-gray-500 border-b border-border">
        <th className="text-left font-normal py-1">Nhóm</th>
        <th className="text-right font-normal px-1">Số ngày</th>
        <th className="text-right font-normal px-1">Đúng sau 5 ngày</th>
        <th className="text-right font-normal px-1">TB 5 ngày</th>
        <th className="text-right font-normal pl-1">Mục tiêu/Vô hiệu</th>
      </tr>
    </thead>
  );
}

export default function VerifyPanel() {
  const [bt, setBt] = useState<Bt | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [log, setLog] = useState<LogRes | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    try {
      const [b, l] = await Promise.all([api<{ job: Job; result: Bt | null }>('/ai/thesis-backtest'), api<LogRes>('/ai/thesis-log')]);
      setJob(b.job); setBt(b.result); setLog(l);
    } catch (e: any) { setErr(e.message); }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (job?.status !== 'running') return;
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [job?.status, load]);

  const run = async () => {
    setErr('');
    try { const r = await api<{ job: Job }>('/ai/thesis-backtest/run', { method: 'POST' }); setJob(r.job); } catch (e: any) { setErr(e.message); }
  };

  const cur = bt?.variants[0];
  return (
    <div className="card space-y-4">
      <div>
        <h2 className="font-semibold">Kiểm chứng bảng điểm</h2>
        <p className="text-xs text-gray-500">"Đúng" = giá đi theo chiều luận điểm sau 5 ngày giao dịch. Ngẫu nhiên ≈ 50%.</p>
      </div>
      {err && <p className="text-xs text-red-400">❌ {err}</p>}

      {/* ---- Backtest ---- */}
      <section className="space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="text-sm font-semibold text-accent">Backtest quá khứ</h3>
          {bt && <span className="text-[11px] text-gray-500">{bt.from} → {bt.to} · {bt.days} ngày · chạy lúc {new Date(bt.ranAt).toLocaleString('vi-VN')}</span>}
          <button onClick={run} disabled={job?.status === 'running'} className="btn py-1.5 text-xs ml-auto">{job?.status === 'running' ? 'Đang chạy…' : bt ? 'Chạy lại' : 'Chạy backtest'}</button>
        </div>
        {job?.status === 'running' && (
          <div>
            <div className="h-2 rounded-full bg-border/60 overflow-hidden"><div className="h-full bg-accent transition-all" style={{ width: `${Math.max(3, job.progress)}%` }} /></div>
            <p className="text-[11px] text-gray-400 mt-1">{job.step} — tải dữ liệu mất khoảng 2 phút vì gói Twelve Data miễn phí giới hạn 8 lần gọi/phút.</p>
          </div>
        )}
        {job?.status === 'error' && <p className="text-xs text-red-400">Backtest lỗi: {job.error}</p>}
        {cur && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <AggHead />
                <tbody>
                  <AggRow label="Có luận điểm (vào lệnh)" a={cur.traded} strong />
                  <AggRow label="· Mạnh (≥ +4)" a={cur.byGrade['MẠNH']} />
                  <AggRow label="· Trung bình" a={cur.byGrade['TRUNG BÌNH']} />
                  <AggRow label="Bị buộc đứng ngoài (mâu thuẫn)" a={cur.forcedOut} />
                  <tr><td className="py-1.5 text-gray-400">Luôn mua vàng (so sánh)</td><td /><td className={`text-right px-1 tabular-nums ${hitCls(bt!.baselineLong.hit5)}`}>{pct(bt!.baselineLong.hit5)}</td><td className="text-right px-1 tabular-nums">{sgn(bt!.baselineLong.avg5)}</td><td /></tr>
                </tbody>
              </table>
            </div>
            <div className="text-xs font-semibold text-gray-300 pt-1">So các biến thể (nhóm "có luận điểm")</div>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <AggHead />
                <tbody>{bt!.variants.map((v, i) => <AggRow key={v.id} label={v.name} a={v.traded} strong={i === 0} />)}</tbody>
              </table>
            </div>
            <ul className="text-[11px] text-gray-500 list-disc pl-4 space-y-0.5">{bt!.notes.map((n) => <li key={n}>{n}</li>)}</ul>
          </>
        )}
        {!bt && job?.status !== 'running' && <p className="text-xs text-gray-400">Chưa chạy lần nào. Bấm "Chạy backtest" — kết quả được lưu lại để xem sau.</p>}
      </section>

      {/* ---- Forward test ---- */}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-accent">Nhật ký từ nay về sau (forward test)</h3>
        <p className="text-[11px] text-gray-500">Mỗi ngày giao dịch, sau 13:30 giờ VN, app lưu bảng điểm lúc đó (đủ 6 yếu tố, kể cả đánh giá của bạn) rồi tự chấm sau 1/3/5 ngày. Cần 3–6 tháng mới đủ mẫu.</p>
        {log && (
          <>
            <p className="text-xs text-gray-300">{log.total} bản chụp · {log.resolved} đã chấm đủ 5 ngày</p>
            {log.resolved > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <AggHead />
                  <tbody>
                    <AggRow label="Có luận điểm" a={log.traded} strong />
                    <AggRow label="· Mạnh" a={log.byGrade['MẠNH']} />
                    <AggRow label="· Trung bình" a={log.byGrade['TRUNG BÌNH']} />
                  </tbody>
                </table>
              </div>
            )}
            {log.logs.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-[12px]">
                  <thead><tr className="text-[11px] text-gray-500 border-b border-border"><th className="text-left font-normal py-1">Ngày</th><th className="text-left font-normal">Luận điểm</th><th className="text-right font-normal">Điểm</th><th className="text-right font-normal">1 ngày</th><th className="text-right font-normal">5 ngày</th><th className="text-right font-normal">Kết quả</th></tr></thead>
                  <tbody>
                    {log.logs.slice(0, 15).map((l) => (
                      <tr key={l.id} className="border-b border-border/40">
                        <td className="py-1 tabular-nums text-gray-400">{l.tradeDate.slice(5)}</td>
                        <td>{l.standAside ? '⛔ ' : ''}{l.dir === 'BULL' ? 'Tăng' : l.dir === 'BEAR' ? 'Giảm' : '—'} <span className="text-gray-500">· {l.grade === 'KHÔNG CÓ LUẬN ĐIỂM' ? 'không' : l.grade.toLowerCase()}</span></td>
                        <td className="text-right tabular-nums">{l.score > 0 ? '+' : ''}{l.score}</td>
                        <td className="text-right tabular-nums">{sgn(l.ret1)}</td>
                        <td className="text-right tabular-nums">{sgn(l.ret5)}</td>
                        <td className="text-right text-gray-400">{l.outcome ?? '…'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {log.total === 0 && <p className="text-xs text-gray-400">Chưa có bản chụp nào — bản đầu tiên sẽ được ghi sau 13:30 ngày giao dịch tới (thứ Hai).</p>}
          </>
        )}
      </section>
    </div>
  );
}
