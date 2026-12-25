'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import AppShell from '@/components/AppShell';
import LiveRecord from '@/components/LiveRecord';
import SessionChart from '@/components/SessionChart';
import { api } from '@/lib/api';
import { dayName, DayState, hm, left, num, px, rText, rTone, type Today } from '@/lib/daily';

export default function TodayPage() {
  const [d, setD] = useState<Today | null>(null);
  const [err, setErr] = useState('');
  const [slow, setSlow] = useState(false);
  const [now, setNow] = useState(() => Date.now() / 1000);

  const load = useCallback(async () => {
    try { setD(await api<Today>('/daily')); setErr(''); } catch (e: any) { setErr(e.message || 'Không kết nối được máy chủ'); }
  }, []);
  useEffect(() => {
    load();
    const s = setTimeout(() => setSlow(true), 4000);
    const a = setInterval(() => { if (!document.hidden) load(); }, 20_000);
    const b = setInterval(() => setNow(Date.now() / 1000), 10_000);
    const wake = () => { if (!document.hidden) { setNow(Date.now() / 1000); load(); } };
    document.addEventListener('visibilitychange', wake);
    return () => { clearTimeout(s); clearInterval(a); clearInterval(b); document.removeEventListener('visibilitychange', wake); };
  }, [load]);

  return (
    <AppShell>
      <div className="max-w-xl mx-auto space-y-4">
        {!d && (
          <div className="py-16 text-center text-gray-400" aria-live="polite">
            {err ? <>Chưa tải được: {err}.<br /><button className="btn mt-4" onClick={load}>Tải lại</button></>
              : slow ? 'Máy chủ đang khởi động, có thể mất một phút.' : 'Đang tải...'}
          </div>
        )}
        {d && <Screen d={d} now={now} err={err} onChange={setD} />}
      </div>
    </AppShell>
  );
}

function headline(d: Today, now: number): { title: string; sub: string; tone?: string } {
  const s = d.state, buy = s.side > 0, only = s.side ? `Hôm nay chỉ ${buy ? 'mua' : 'bán'}` : 'Chưa rõ xu hướng';
  switch (s.phase) {
    case 'NGHI': return { title: s.skip === 'Cuối tuần' ? 'Thị trường nghỉ cuối tuần' : `Thị trường nghỉ ${s.skip}`, sub: d.next ? `Phiên tới lúc ${hm(d.next)} ${dayName(d.next).toLowerCase()}, còn ${left(d.next - now)}.` : '' };
    case 'CHO': return { title: only, sub: `Vùng giá đo từ ${hm(s.rangeStart)}, có lệnh lúc ${hm(s.rangeEnd)}. Còn ${left(s.rangeEnd - now)}.` };
    case 'VUNG': return { title: only, sub: `Đang đo vùng giá. Có lệnh lúc ${hm(s.rangeEnd)}, còn ${left(s.rangeEnd - now)}.` };
    case 'CHO_PHA': return { title: `${buy ? 'Mua khi giá vượt' : 'Bán khi giá thủng'} ${px(s.entry!)}`, sub: `Đặt lệnh chờ bây giờ. Giá ${buy ? `thủng ${px(s.lo!)}` : `vượt ${px(s.hi!)}`} trước thì huỷ.` };
    case 'CHAY': {
      const r = d.price != null ? (s.side * (d.price - s.entry!)) / s.risk! : null;
      return { title: r == null ? `Đang ${buy ? 'mua' : 'bán'} từ ${px(s.entry!)}` : `Đang ${buy ? 'mua' : 'bán'}, ${rText(r)}`, sub: `Vào ${px(s.entry!)} lúc ${hm(s.fill!.t)}. Đóng lúc ${hm(s.closeAt)}, còn ${left(s.closeAt - now)}.`, tone: r == null ? '' : rTone(r) };
    }
    case 'XONG': return { title: `${rText(s.r!)} phiên này`, sub: `${buy ? 'Mua' : 'Bán'} ${px(s.entry!)}, đóng ${px(s.exit!.price)}${s.exit!.why === 'SL' ? ' vì chạm cắt lỗ' : ' cuối phiên'}.`, tone: rTone(s.r!) };
    default: return { title: 'Phiên này không vào lệnh', sub: `${s.skip}.` };
  }
}

function Screen({ d, now, err, onChange }: { d: Today; now: number; err: string; onChange: (d: Today) => void }) {
  const s = d.state, h = headline(d, now), stop = d.score.stop;
  const order = s.phase === 'CHO_PHA' || s.phase === 'CHAY';
  const shown = d.bars.length ? { state: s, bars: d.bars } : d.prev;
  return (
    <>
      <div className="flex items-baseline justify-between gap-3 text-sm text-gray-400">
        <span>{dayName(now)}</span>
        <span className="tabular-nums">{d.price != null ? <>Vàng <b className="text-gray-200">{px(d.price)}</b></> : 'Chưa có giá'}</span>
      </div>
      <header aria-live="polite">
        <h1 className={`text-[1.75rem] leading-[1.15] font-bold tracking-tight tabular-nums ${h.tone ?? ''}`}>{h.title}</h1>
        <p className="mt-2 text-gray-400 leading-relaxed">{h.sub}</p>
      </header>
      {(err || d.feedError) && <p className="text-sm text-amber-300">{d.feedError ?? 'Mất kết nối máy chủ, số liệu có thể đã cũ'}.</p>}
      {stop && <p className="rounded-xl border border-red-500/50 bg-red-500/10 px-4 py-3 text-sm">Luật này đã bị ngừng: {d.score.why}. Phần dưới chỉ để theo dõi, đừng vào lệnh.</p>}

      {shown && (
        <section className="card !px-3">
          {!d.bars.length && <h2 className="text-sm text-gray-400 mb-1 px-1">Phiên gần nhất, {dayName(shown.state.rangeStart).toLowerCase()}: {shown.state.phase === 'XONG' ? <b className={rTone(shown.state.r!)}>{rText(shown.state.r!)}</b> : 'không vào lệnh'}</h2>}
          <SessionChart state={shown.state} bars={shown.bars} price={d.bars.length ? d.price : null} />
        </section>
      )}

      {order && !stop && <Ticket d={d} s={s} />}
      <Capital d={d} onChange={onChange} />
      <LiveRecord score={d.score} />
      <Why d={d} />
    </>
  );
}

function Ticket({ d, s }: { d: Today; s: DayState }) {
  const buy = s.side > 0, open = s.phase === 'CHAY', z = d.size;
  return (
    <section className="card !p-0 overflow-hidden">
      <h2 className="font-semibold px-4 pt-4">{open ? 'Lệnh đang chạy' : `Đặt ${buy ? 'Buy Stop' : 'Sell Stop'} trong MT5`}</h2>
      <dl className="mt-2 divide-y divide-border">
        <Row k={open ? 'Giá vào' : 'Giá đặt'} v={px(s.entry!)} copy />
        <Row k="Cắt lỗ (SL)" v={px(s.sl!)} copy hint={`cách ${px(s.risk!)}$`} />
        {z.lot >= 0.01
          ? <Row k="Khối lượng" v={z.lot.toFixed(2)} copy hint={`mất ${num(z.loss)}$ nếu chạm cắt lỗ`} />
          : <Row k="Khối lượng" v={z.capital ? 'Bỏ qua' : 'Nhập vốn'} hint={z.capital ? `0,01 lot đã rủi ro ${num(z.minPct, 1)}% vốn` : 'ở ô bên dưới'} />}
        <Row k="Chốt lời (TP)" v="Để trống" />
        <Row k="Đóng lệnh" v={hm(s.closeAt)} hint="hoặc khi ngủ dậy" />
      </dl>
      {!open && (
        <details className="border-t border-border px-4 py-3 text-sm">
          <summary className="cursor-pointer text-accent">Cách đặt trên MT5 điện thoại</summary>
          <ol className="list-decimal pl-5 mt-3 space-y-2 text-gray-300">
            <li>Mở XAUUSD, chọn Giao dịch, đổi “Khớp lệnh thị trường” thành {buy ? 'Buy Stop' : 'Sell Stop'}.</li>
            <li>Nhập khối lượng, giá đặt và cắt lỗ ở trên. Chạm vào từng số để chép.</li>
            <li>Bấm Đặt lệnh. Có tin báo huỷ thì xoá lệnh chờ này.</li>
            <li>Sáng dậy thấy lệnh còn mở thì đóng lại.</li>
          </ol>
        </details>
      )}
    </section>
  );
}

function Row({ k, v, hint, copy }: { k: string; v: string; hint?: string; copy?: boolean }) {
  const [ok, setOk] = useState(false);
  const chep = async () => {
    try { await navigator.clipboard.writeText(v); setOk(true); setTimeout(() => setOk(false), 1500); } catch { /* trình duyệt chặn: người dùng tự nhập */ }
  };
  return (
    <div className="min-h-[56px] pl-4 pr-2 flex items-center justify-between gap-3">
      <dt className="text-gray-400 text-sm">{k}{hint && <span className="block text-xs text-gray-500">{hint}</span>}</dt>
      <dd className="flex items-center text-lg font-semibold tabular-nums">
        {copy ? (
          <button onClick={chep} aria-label={`Chép ${k} ${v}`} className="min-h-[48px] pl-3 rounded-lg flex items-center active:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
            {v}<span className={`text-xs font-normal w-16 text-center ${ok ? 'text-emerald-400' : 'text-accent'}`}>{ok ? 'Đã chép' : 'Chép'}</span>
          </button>
        ) : <span className="pr-16">{v}</span>}
      </dd>
    </div>
  );
}

const RISKS = [0.25, 0.5, 1];
function Capital({ d, onChange }: { d: Today; onChange: (d: Today) => void }) {
  const [cap, setCap] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const save = async (body: object) => {
    try { onChange(await api<Today>('/daily/prefs', { method: 'POST', body: JSON.stringify(body) })); setMsg('Đã lưu'); setCap(null); setTimeout(() => setMsg(''), 2000); }
    catch (e: any) { setMsg(`Chưa lưu được: ${e.message}`); }
  };
  const v = cap ?? (d.prefs.capital ? String(d.prefs.capital) : '');
  const n = Number(v.replace(/[.,\s]/g, ''));
  return (
    <section className="card">
      <h2 className="font-semibold">Vốn và rủi ro</h2>
      <div className="grid grid-cols-2 gap-3 mt-3">
        <label className="block text-sm text-gray-400">Vốn (USD)
          <input className="input mt-1 tabular-nums text-gray-200" inputMode="numeric" value={v} placeholder={d.size.from === 'mt5' ? `${num(d.size.capital)} từ MT5` : 'Ví dụ 5000'}
            onChange={(e) => setCap(e.target.value)} onBlur={() => { if (cap !== null && Number.isFinite(n)) save({ capital: n }); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        </label>
        <div className="text-sm text-gray-400">Rủi ro mỗi lệnh
          <div className="grid grid-cols-3 gap-1 bg-surface border border-border rounded-lg p-1 mt-1" role="radiogroup" aria-label="Rủi ro mỗi lệnh">
            {RISKS.map((r) => <button key={r} role="radio" aria-checked={d.prefs.riskPct === r} onClick={() => save({ riskPct: r })} className={`min-h-[34px] rounded-md tabular-nums ${d.prefs.riskPct === r ? 'bg-panel text-accent font-semibold' : ''}`}>{String(r).replace('.', ',')}%</button>)}
          </div>
        </div>
      </div>
      <p className="text-xs text-gray-500 mt-3" aria-live="polite">{msg || (d.size.from === 'mt5' ? 'Đang lấy vốn từ tài khoản MT5 đã nối. Nhập số khác nếu muốn.' : 'Để trống thì app lấy vốn từ tài khoản MT5 đã nối.')}</p>
    </section>
  );
}

function Why({ d }: { d: Today }) {
  const t = d.trend;
  return (
    <section className="card text-sm text-gray-300 space-y-3">
      <h2 className="font-semibold text-base text-gray-200">Luật đang dùng</h2>
      <p>{t && t.side ? <>Giá đóng phiên trước {px(t.last)} {t.side > 0 ? 'cao' : 'thấp'} hơn 100 phiên trước ({px(t.ref)}), nên chỉ {t.side > 0 ? 'mua' : 'bán'}. </> : null}App đo mức cao nhất và thấp nhất của giờ đầu phiên Mỹ, rồi chờ giá ra khỏi vùng đó cùng chiều xu hướng. Tối đa một lệnh mỗi ngày.</p>
      <p>Trên 14 năm dữ liệu, luật này lãi trung bình 0,05R mỗi lệnh, tức khoảng 6R mỗi năm, và có lúc sụt 21R. Lợi thế nhỏ như vậy chỉ còn khi spread thấp: từ khoảng 1$ trở lên là hết lãi. Hãy chạy tài khoản demo.</p>
      <Link href="/lab" className="inline-block text-accent underline underline-offset-4">Xem kiểm định 14 năm của mọi phương pháp</Link>
    </section>
  );
}
