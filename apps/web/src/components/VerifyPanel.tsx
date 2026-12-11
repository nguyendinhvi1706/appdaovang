'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';

type Agg = { n: number; hit1: number | null; hit3: number | null; hit5: number | null; avg1: number | null; avg3: number | null; avg5: number | null; target: number; invalid: number; open: number; winRate: number | null };
type Variant = { id: string; name: string; byGrade: Record<string, Agg>; traded: Agg; forcedOut: Agg; scoreCorr5: number | null; days: number };
type SV = { id: string; name: string; created: number; filled: number; wins: number; losses: number; cancelled: number; open: number; winRate: number | null; avgRR: number | null; avgWinR?: number | null; avgR: number | null; totalR: number; netR: number; medianRiskUsd?: number | null;
  perMonth: { month: string; created: number; filled: number; wins: number; losses: number; r: number }[]; monthsNoFill: number; monthsTotal: number; maxGapDays: number | null; avgFilledPerMonth: number; blocked: Record<string, number> };
type SetupBt = { from: string; to: string; spreadUsd: number; variants: SV[]; notes: string[] };
type DS = { n: number; winRate: number | null; avgR: number | null; totalR: number; tStat: number | null; maxDD: number; posMonths: string };
type DR = { id: string; name: string; desc: string; gridSize: number; chosen: string; inSample: DS; outSample: DS; gridProfitableIS: number; gridProfitableOOS: number; verdict: string };
type FR = { id: string; name: string; source: string; desc: string; all: DS; y2025: DS; y2026: DS; verdict: string };
type Daily = { fixed?: FR[]; from: string; to: string; split: string; spreadUsd: number; random: { avgR: number; totalROOS: number; note: string }; rules: DR[]; notes: string[] };
type Bt = { daily?: Daily; from: string; to: string; days: number; ranAt: string; baselineLong: { hit5: number | null; avg5: number | null }; variants: Variant[]; notes: string[]; setups?: SetupBt };
const rS = (x: number | null | undefined) => (x == null ? '—' : `${x > 0 ? '+' : ''}${x.toFixed(1)}R`);
const rCls = (x: number | null | undefined) => (x == null ? 'text-gray-500' : x > 0 ? 'text-green-400' : x < 0 ? 'text-red-400' : 'text-gray-200');

function DailyBlock({ d }: { d: Daily }) {
  const cell = (x: DS) => (
    <span className="tabular-nums whitespace-nowrap">{x.n} lệnh · <span className={rCls(x.avgR)}>{x.avgR == null ? '—' : `${x.avgR > 0 ? '+' : ''}${x.avgR}R/lệnh`}</span> · tổng <span className={rCls(x.totalR)}>{rS(x.totalR)}</span> · t {x.tStat ?? '—'}</span>
  );
  return (
    <div className="space-y-2 pt-2 border-t border-border/60">
      {d.fixed && (<>
        <div className="text-xs font-semibold text-gray-300">Giả thuyết từ nghiên cứu đã công bố — luật cố định, không dò tham số</div>
        {d.fixed.map((r) => (
          <div key={r.id} className="rounded-lg border border-border/70 p-2 space-y-1">
            <div className="flex items-center gap-2"><span className="text-sm font-semibold">{r.name}</span>
              <span className={`text-[11px] px-1.5 py-0.5 rounded ${r.verdict === 'ĐẠT' ? 'bg-green-500/15 text-green-400' : 'bg-red-500/10 text-red-400'}`}>{r.verdict}</span></div>
            <p className="text-[11px] text-gray-500">{r.desc}</p>
            <p className="text-[11px] text-gray-500 italic">Nguồn: {r.source}</p>
            <p className="text-[12px]"><b>Cả giai đoạn:</b> {cell(r.all)} · sụt tối đa {r.all.maxDD}R · tháng lãi {r.all.posMonths}</p>
            <p className="text-[12px] text-gray-400">2025: {cell(r.y2025)} · 2026: {cell(r.y2026)}</p>
          </div>))}
        <p className="text-[11px] text-gray-500">"ĐẠT" = ≥ 60 lệnh, lãi TB &gt; 0 sau spread, t ≥ 2 trên cả giai đoạn VÀ có lãi ở cả 2025 lẫn 2026.</p>
      </>)}
      <div className="text-xs font-semibold text-gray-300 pt-2">4 luật "1 lệnh / 1 ngày" — chọn tham số trên 2025, kiểm tra trên 2026</div>
      {d.rules.map((r) => (
        <div key={r.id} className="rounded-lg border border-border/70 p-2 space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold">{r.name}</span>
            <span className={`text-[11px] px-1.5 py-0.5 rounded ${r.verdict === 'ĐẠT' ? 'bg-green-500/15 text-green-400' : 'bg-red-500/10 text-red-400'}`}>{r.verdict}</span>
          </div>
          <p className="text-[11px] text-gray-500">{r.desc}</p>
          <p className="text-[12px] text-gray-300">Tham số chọn: {r.chosen}</p>
          <p className="text-[12px] text-gray-400">2025 (đã chọn): {cell(r.inSample)}</p>
          <p className="text-[12px]"><b>2026 (kiểm tra):</b> {cell(r.outSample)} · sụt tối đa {r.outSample.maxDD}R · tháng lãi {r.outSample.posMonths}</p>
          {r.id !== 'hour' && <p className="text-[11px] text-gray-500">Số bộ tham số có lãi: 2025 {r.gridProfitableIS}/{r.gridSize}, 2026 {r.gridProfitableOOS}/{r.gridSize}</p>}
        </div>
      ))}
      <p className="text-[11px] text-gray-400">Mốc so sánh — {d.random.note}: {d.random.avgR}R/lệnh.</p>
      <ul className="text-[11px] text-gray-500 list-disc pl-4 space-y-0.5">{d.notes.map((n) => <li key={n}>{n}</li>)}</ul>
    </div>
  );
}

function SetupBlock({ sb }: { sb: SetupBt }) {
  const live = sb.variants[0];
  return (
    <div className="space-y-2 pt-2 border-t border-border/60">
      <div className="text-xs font-semibold text-gray-300">Mô phỏng setup "Theo luận điểm" ({sb.from} → {sb.to})</div>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead><tr className="text-[11px] text-gray-500 border-b border-border">
            <th className="text-left font-normal py-1">Cách lọc</th><th className="text-right font-normal px-1">Khớp/tháng</th><th className="text-right font-normal px-1">Tháng trống</th>
            <th className="text-right font-normal px-1">Thắng/Thua</th><th className="text-right font-normal px-1">Thắng TB</th><th className="text-right font-normal pl-1">Tổng (ròng)</th></tr></thead>
          <tbody>{sb.variants.map((v, i) => (
            <tr key={v.id} className="border-b border-border/50">
              <td className={`py-1.5 pr-2 ${i === 0 ? 'font-semibold' : 'text-gray-300'}`}>{v.name}</td>
              <td className="text-right px-1 tabular-nums">{v.avgFilledPerMonth}</td>
              <td className="text-right px-1 tabular-nums text-gray-400">{v.monthsNoFill}/{v.monthsTotal}</td>
              <td className="text-right px-1 tabular-nums whitespace-nowrap">{v.wins}/{v.losses} <span className="text-gray-500">({pct(v.winRate)})</span></td>
              <td className="text-right px-1 tabular-nums">{v.avgWinR != null ? `+${v.avgWinR}R` : '—'}</td>
              <td className={`text-right pl-1 tabular-nums ${rCls(v.netR)}`}>{rS(v.netR)}</td>
            </tr>))}</tbody>
        </table>
      </div>
      <p className="text-[11px] text-gray-400">Đúng luật app: tạo {live.created} setup, khớp {live.filled}, huỷ vì 24h không khớp {live.cancelled}. Khoảng trống dài nhất không có lệnh khớp: {live.maxGapDays} ngày.</p>
      <div className="flex flex-wrap gap-1">{live.perMonth.map((m) => (
        <span key={m.month} title={`${m.created} setup, khớp ${m.filled}, ${m.wins}W/${m.losses}L`} className={`text-[10px] px-1.5 py-0.5 rounded border border-border ${m.filled === 0 ? 'text-gray-500' : rCls(m.r)}`}>{m.month.slice(2)}: {m.filled} · {m.filled ? rS(m.r) : '—'}</span>))}</div>
      <ul className="text-[11px] text-gray-500 list-disc pl-4 space-y-0.5">{sb.notes.map((n) => <li key={n}>{n}</li>)}</ul>
    </div>
  );
}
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
            {bt!.daily && <DailyBlock d={bt!.daily} />}
            {bt!.setups ? <SetupBlock sb={bt!.setups} /> : <p className="text-[11px] text-gray-400">Bấm "Chạy lại" để có thêm phần mô phỏng setup theo luận điểm.</p>}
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
