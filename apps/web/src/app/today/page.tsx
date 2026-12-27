'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import AppShell from '@/components/AppShell';
import { DayEvents, DayStatus } from '@/components/DayBoard';
import { DayReport, OlderReports } from '@/components/DayReport';
import LiveRecord from '@/components/LiveRecord';
import SessionChart from '@/components/SessionChart';
import type { Board } from '@/lib/agents';
import { api } from '@/lib/api';
import { dayName, DayState, headline, hm, left, num, px, rText, rTone, type Today } from '@/lib/daily';
import { useLoad } from '@/lib/useLoad';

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

  // Đang viết báo cáo thì hỏi lại mỗi 5 giây, bình thường mỗi phút
  const [writing, setWriting] = useState(false), board = useLoad<Board>('/agents/today', writing ? 5 : 60);
  if (!!board.data?.running !== writing) setWriting(!!board.data?.running);
  const rest = { ...board, error: '', slow: false }, more = !!board.data || !board.error; // máy chủ chậm hay mất mạng thì chỉ thẻ báo cáo nói, các thẻ kia không nhắc lại
  const s = d?.state, stop = d?.score.stop, order = s?.phase === 'CHO_PHA' || s?.phase === 'CHAY';

  return (
    <AppShell>
      <div className="mx-auto max-w-xl xl:max-w-6xl">
        {d ? <Head d={d} now={now} err={err} /> : (
          <div className="py-12 text-center text-gray-400" aria-live="polite">
            {err ? <>Chưa tải được: {err}.<br /><button className="btn mt-4" onClick={load}>Tải lại</button></>
              : slow ? 'Máy chủ đang khởi động, có thể mất một phút.' : 'Đang tải...'}
          </div>
        )}
        {/* Điện thoại: một cột, thứ tự theo order-*. Máy tính: lệnh phiên Mỹ và lịch tin bên trái, báo cáo bên phải. */}
        <div className="mt-4 flex flex-col gap-4 xl:grid xl:grid-cols-2 xl:items-start">
          <div className="contents xl:block xl:space-y-4">
            {d && s && <>
              <Session d={d} className="order-1" />
              {order && !stop && <Ticket d={d} s={s} />}
            </>}
            {more && <DayEvents load={rest} now={now} className="order-4" />}
            {d && <>
              <Capital d={d} onChange={setD} />
              <div className="order-6"><LiveRecord score={d.score} /></div>
              <Why d={d} />
            </>}
          </div>
          <div className="contents xl:block xl:space-y-4">
            <DayReport load={board} className="order-3" />
            {more && <>
              <OlderReports load={rest} className="order-7" />
              <DayStatus load={rest} className="order-8" />
            </>}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

/** Hôm nay phải làm gì với lệnh phiên Mỹ */
function Head({ d, now, err }: { d: Today; now: number; err: string }) {
  const h = headline(d, now);
  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between gap-3 text-sm text-gray-400">
        <span>{dayName(now)}</span>
        <span className="tabular-nums">{d.price != null ? <>Vàng <b className="text-gray-200">{px(d.price)}</b></> : 'Chưa có giá'}</span>
      </div>
      <header aria-live="polite">
        <h1 className={`text-[1.75rem] leading-[1.15] font-bold tracking-tight tabular-nums ${h.tone ?? ''}`}>{h.title}</h1>
        <p className="mt-2 text-gray-400 leading-relaxed">{h.sub}</p>
      </header>
      {d.bot && <BotLine b={d.bot} />}
      {(err || d.feedError) && <p className="text-sm text-amber-300">{d.feedError ?? 'Mất kết nối máy chủ, số liệu có thể đã cũ'}.</p>}
      {d.trouble && <p className="text-sm text-amber-300">{d.trouble}</p>}
      {d.score.stop && <p className="rounded-xl border border-red-500/50 bg-red-500/10 px-4 py-3 text-sm">Luật này đã bị ngừng: {d.score.why}. Phần dưới chỉ để theo dõi, đừng vào lệnh.</p>}
    </div>
  );
}

function Session({ d, className }: { d: Today; className: string }) {
  const shown = d.bars.length ? { state: d.state, bars: d.bars } : d.prev;
  return shown && (
    <section className={`card !px-3 ${className}`}>
      {!d.bars.length && <h2 className="text-sm text-gray-400 mb-1 px-1">Phiên gần nhất, {dayName(shown.state.rangeStart).toLowerCase()}: {shown.state.phase === 'XONG' ? <b className={rTone(shown.state.r!)}>{rText(shown.state.r!)}</b> : 'không vào lệnh'}</h2>}
      <SessionChart state={shown.state} bars={shown.bars} price={d.bars.length ? d.price : null} />
    </section>
  );
}

/** Bot trong MT5 đang làm gì, để biết có phải tự đặt lệnh không */
function BotLine({ b }: { b: NonNullable<Today['bot']> }) {
  const ok = b.online && b.live.algo;
  return (
    <Link href="/bot#phien-my" className="flex min-h-[2.75rem] items-center gap-2 text-sm hover:text-gray-100">
      <span className={`h-2 w-2 shrink-0 rounded-full ${ok ? 'bg-emerald-400' : 'bg-amber-400'}`} />
      <span className={`min-w-0 flex-1 ${ok ? 'text-gray-300' : 'text-amber-200'}`}>{b.online ? `Bot: ${b.state}.` : `Bot ngoại tuyến ${left(b.ageSec)}, bạn phải tự đặt lệnh.`}</span>
      <span className="shrink-0 text-accent">So lệnh</span>
    </Link>
  );
}

function Ticket({ d, s }: { d: Today; s: DayState }) {
  const buy = s.side > 0, open = s.phase === 'CHAY', z = d.size;
  return (
    <section className="card order-2 !p-0 overflow-hidden">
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
    <section className="card order-5">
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
    <section className="card order-9 text-sm text-gray-300 space-y-3">
      <h2 className="font-semibold text-base text-gray-200">Luật đang dùng</h2>
      <p>{t && t.side ? <>Giá đóng phiên trước {px(t.last)} {t.side > 0 ? 'cao' : 'thấp'} hơn 100 phiên trước ({px(t.ref)}), nên chỉ {t.side > 0 ? 'mua' : 'bán'}. </> : null}App đo mức cao nhất và thấp nhất của giờ đầu phiên Mỹ, rồi chờ giá ra khỏi vùng đó cùng chiều xu hướng. Tối đa một lệnh mỗi ngày.</p>
      <p>Trên 14 năm dữ liệu, luật này lãi trung bình 0,05R mỗi lệnh, tức khoảng 6R mỗi năm, và có lúc sụt 21R. Lợi thế nhỏ như vậy chỉ còn khi spread thấp: từ khoảng 1$ trở lên là hết lãi. Hãy chạy tài khoản demo.</p>
      <Link href="/lab" className="inline-block text-accent underline underline-offset-4">Xem kiểm định 14 năm của mọi phương pháp</Link>
    </section>
  );
}
