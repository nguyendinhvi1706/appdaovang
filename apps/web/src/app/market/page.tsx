'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import AppShell from '@/components/AppShell';
import MarketChart, { INK } from '@/components/MarketChart';
import { Chip, Dot, Failure, Field, Loaded, Meter, Panel, Segmented, Skeleton, Switch, Tone } from '@/components/ui';
import { api } from '@/lib/api';
import { hm, left, num, px } from '@/lib/daily';
import { Chart, dot, fullDate, Incident, prepend, readView, refresh, Row, saveView, Shown, signed, stamp, Status, Tf, TFS, tfName } from '@/lib/market';
import { Load, useLoad } from '@/lib/useLoad';

const PAGE = 500;
const CHIPS: [keyof Shown, string, string][] = [['ema', 'EMA', INK.ema20], ['boll', 'Bollinger', INK.boll], ['rsi', 'RSI', INK.rsi], ['macd', 'MACD', INK.macd], ['atr', 'ATR', INK.atr]];

export default function MarketPage() {
  const [view, setView] = useState<{ tf: Tf; on: Shown } | null>(null);
  useEffect(() => { setView(readView()); }, []);
  const change = (v: { tf: Tf; on: Shown }) => { setView(v); saveView(v); };
  const status = useLoad<Status>('/data/status', 60), open = !!status.data?.open;
  const gold = useLoad<{ price: number | null }>(open ? '/market/gold' : null, 15), spot = gold.data?.price ?? null; // thị trường nghỉ thì thôi hỏi
  return (
    <AppShell>
      <div className="mx-auto max-w-7xl">
        <Head s={status.data} spot={spot} failed={!status.data && !!status.error} />
        <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
          <div className="min-w-0 space-y-4">
            {view && <Board view={view} onChange={change} status={status.data} spot={spot} />}
            <Table />
          </div>
          <div className="min-w-0 space-y-4">
            <DataPanel load={status} />
            <Events load={status} />
          </div>
        </div>
      </div>
    </AppShell>
  );
}

function Head({ s, spot, failed }: { s: Status | null; spot: number | null; failed: boolean }) {
  const price = spot ?? s?.spot.price ?? null, d = s?.prev && price ? price - s.prev : null;
  return (
    <header>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Thị trường</h1>
        {s && <span className="flex items-center gap-2 text-sm text-gray-400"><Dot tone={s.open ? 'good' : 'idle'} />{s.open ? `Đang mở, nghỉ lúc ${hm(s.next)}` : `Nghỉ ${s.why}`}</span>}
      </div>
      <div className="mt-1 flex min-h-[2.5rem] flex-wrap items-baseline gap-x-3">
        {price == null ? (s || failed ? <span className="text-gray-400">Chưa có giá</span> : <Skeleton className="h-8 w-40" />) : <>
          <span className="text-3xl font-bold tabular-nums tracking-tight">{px(price)}</span>
          {d != null && <span className={`text-sm font-medium tabular-nums ${d >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{signed(d)} ({signed((d / s!.prev!) * 100)}%)</span>}
          <span className="text-sm text-gray-500">{s && !s.open ? `mở lại sau ${left(s.next - s.now)}` : 'so với phiên trước'}</span>
        </>}
      </div>
    </header>
  );
}

/** Biểu đồ: nến và chỉ báo của khung đang chọn, tự nối thêm nến mới và nến cũ */
function Board({ view, onChange, status, spot }: { view: { tf: Tf; on: Shown }; onChange: (v: { tf: Tf; on: Shown }) => void; status: Status | null; spot: number | null }) {
  const { tf, on } = view;
  const [chart, setChart] = useState<Chart | null>(null), [error, setError] = useState(''), [older, setOlder] = useState(false);
  const now = useRef(tf), busy = useRef(false);
  now.current = tf;

  const load = useCallback(() => {
    setError('');
    api<Chart>(`/data/bars?tf=${tf}&limit=${PAGE}`).then((c) => { if (now.current === c.tf) setChart(c); }, (e) => { if (now.current === tf) setError(e.message); });
  }, [tf]);
  useEffect(() => { load(); }, [load]);

  // Nến mới: mỗi phút lấy vài nến cuối. Quay lại trang sau khi rời đi lâu thì tải lại cả đoạn.
  useEffect(() => {
    let seen = Date.now();
    const next = () => {
      if (document.hidden) return;
      const away = Date.now() - seen > 5 * 60_000;
      seen = Date.now();
      if (away) return load();
      api<Chart>(`/data/bars?tf=${tf}&limit=4`).then((f) => setChart((c) => (c && c.tf === f.tf ? refresh(c, f) : c)), () => {});
    };
    const timer = setInterval(next, 60_000);
    document.addEventListener('visibilitychange', next);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', next); };
  }, [tf, load]);

  const shown = chart?.tf === tf ? chart : null, first = shown?.bars[0]?.[0], more = !!shown?.more;
  const goBack = useCallback(() => {
    if (!first || !more || busy.current) return;
    busy.current = true; setOlder(true);
    api<Chart>(`/data/bars?tf=${tf}&limit=${PAGE}&before=${first}`)
      .then((o) => setChart((c) => (c && c.tf === o.tf ? prepend(c, o) : c)), () => {})
      .finally(() => { busy.current = false; setOlder(false); });
  }, [tf, first, more]);

  const kept = status?.frames.find((f) => f.tf === (tf === '30m' ? '15m' : tf));
  return (
    <section aria-label="Biểu đồ" className="space-y-3">
      <Segmented label="Khung giờ" value={tf} options={TFS} onChange={(v) => onChange({ tf: v, on })} />
      <div className="grid max-w-xl grid-cols-5 gap-1.5" role="group" aria-label="Chỉ báo">
        {CHIPS.map(([k, text, color]) => <Chip key={k} on={on[k]} color={color} onClick={() => onChange({ tf, on: { ...on, [k]: !on[k] } })}>{text}</Chip>)}
      </div>
      <div className="card relative overflow-hidden !p-0">
        {shown ? <MarketChart data={shown} on={on} live={spot} onOlder={goBack} />
          : error ? <div className="grid min-h-[270px] place-items-center p-6"><Failure text={error} onRetry={load} /></div>
          : <div className="h-[44vh] max-h-[470px] min-h-[270px] p-4" aria-busy="true"><span className="sr-only">Đang tải biểu đồ</span><Skeleton className="h-full w-full" /></div>}
        {older && <span className="absolute bottom-9 left-2 rounded bg-surface/90 px-2 py-1 text-xs text-gray-400" role="status">Đang tải nến cũ hơn</span>}
      </div>
      {shown && <p className="text-xs leading-relaxed text-gray-500">
        {kept ? `Kéo biểu đồ sang phải để xem nến cũ hơn. Kho có nến ${tfName(tf)} từ ${fullDate(kept.from)}.` : 'Đang hiện 500 nến lấy thẳng từ nguồn giá.'} Giờ Việt Nam. Nến H4 và D1 cắt theo 17:00 New York như MT5.
      </p>}
    </section>
  );
}

/** Chỉ báo của bốn khung đặt cạnh nhau */
function Table() {
  const t = useLoad<Row[]>('/data/table', 60);
  const cell = 'py-2 text-right tabular-nums', tone = (v: number) => (v >= 0 ? 'text-emerald-400' : 'text-red-400');
  return (
    <Panel title="Chỉ báo theo khung giờ" icon="table">
      <Loaded load={t} empty={(r) => !r.length && 'Chưa đủ nến để tính.'}>
        {(rows) => (
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-gray-500"><th className="pb-1 text-left font-normal">Khung</th>{rows.map((r) => <th key={r.tf} className="pb-1 text-right font-normal">{tfName(r.tf)}</th>)}</tr></thead>
            <tbody className="divide-y divide-border">
              <tr><th className="py-2 text-left font-normal text-gray-400">RSI 14</th>{rows.map((r) => <td key={r.tf} className={`${cell} ${r.rsi >= 70 || r.rsi <= 30 ? 'text-amber-300' : ''}`}>{dot(r.rsi, 1)}</td>)}</tr>
              <tr><th className="py-2 text-left font-normal text-gray-400">MACD<span className="hidden sm:inline">, cột</span></th>{rows.map((r) => <td key={r.tf} className={`${cell} ${r.hist == null ? '' : tone(r.hist)}`}>{r.hist == null ? '' : signed(r.hist, 1)}</td>)}</tr>
              <tr><th className="py-2 text-left font-normal text-gray-400">So EMA 50</th>{rows.map((r) => <td key={r.tf} className={`${cell} ${r.ema50 == null ? '' : tone(r.close - r.ema50)}`}>{r.ema50 == null ? '' : signed(r.close - r.ema50, 1)}</td>)}</tr>
              <tr><th className="py-2 text-left font-normal text-gray-400">Bollinger</th>{rows.map((r) => <td key={r.tf} className={`${cell} ${r.boll > 100 || r.boll < 0 ? 'text-amber-300' : ''}`}>{r.boll}%</td>)}</tr>
              <tr><th className="py-2 text-left font-normal text-gray-400">ATR 14</th>{rows.map((r) => <td key={r.tf} className={cell}>{r.atr == null ? '' : dot(r.atr, 1)}</td>)}</tr>
            </tbody>
          </table>
        )}
      </Loaded>
      <p className="mt-3 text-xs leading-relaxed text-gray-500">
        Đơn vị USD. Bollinger 0% là giá ở dải dưới, 100% là dải trên. Các số này tả giá đã đi, không báo trước giá sắp đi: trên dữ liệu 2012 đến 2026, 11 chỉ báo gộp lại đoán ngày mai không hơn cách đoán “mai như hôm nay”.
      </p>
    </Panel>
  );
}

function DataPanel({ load }: { load: Load<Status> }) {
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const toggle = async (on: boolean) => {
    setBusy(true); setMsg('');
    try { await api('/data/switch', { method: 'POST', body: JSON.stringify({ on }) }); load.reload(); } catch (e: any) { setMsg(`Chưa đổi được: ${e.message}`); } finally { setBusy(false); }
  };
  return (
    <Panel title="Dữ liệu" icon="database">
      <Loaded load={load}>
        {(s) => {
          const { feed: f, spot, quality: q, loading: l, frames } = s, m15 = frames.find((x) => x.tf === '15m'), total = frames.reduce((a, x) => a + x.n, 0);
          const late = (f.late ?? 0) > 900, feedTone: Tone = f.error ? 'bad' : late ? 'warn' : 'good';
          return (
            <>
              {l.state === 'NAP' && <div className="mb-3 rounded-lg border border-border bg-surface p-3" role="status">
                <p className="mb-2 text-sm">Đang nạp 14 năm nến, phần {l.step}/{l.total}</p><Meter part={(l.step - 1 + l.part) / l.total} label="Tiến độ nạp nến" />
                <p className="mt-2 text-xs text-gray-500">{l.label}. Làm một lần, khoảng vài phút. Rời trang vẫn chạy tiếp.</p></div>}
              {l.state === 'LOI' && !s.off && <p className="mb-3 text-sm text-amber-300" role="status">Nạp lịch sử bị lỗi: {l.error}. App tự thử lại sau 30 phút.</p>}
              <dl className="-my-1 divide-y divide-border">
                {q?.score != null && <Field label="Chất lượng 5 phiên" tone={q.score >= 99 ? 'good' : q.score >= 95 ? 'warn' : 'bad'} hint={q.missing || q.odd ? [`${num(q.expected)} nến`, q.missing && `thiếu ${num(q.missing)}`, q.odd && `nghi sai ${num(q.odd)}`].filter(Boolean).join(', ') : `đủ ${num(q.expected)} nến 5 phút`}>{num(q.score, q.score % 1 ? 1 : 0)}%</Field>}
                <Field label="Nến mới nhất" tone={feedTone} hint={f.error ? `${f.source} đang lỗi` : `${f.source}${late ? `, trễ ${left(f.late!)}` : s.open ? ', đúng giờ' : ''}`}>{f.last ? stamp(f.last) : 'Chưa có'}</Field>
                <Field label="Giá tức thời" tone={!spot.source || spot.gap?.far ? 'warn' : undefined} hint={spot.gap ? `${spot.gap.far ? 'lệch bất thường' : 'khớp với nến'}, ${num(spot.gap.pct, 2)}%` : spot.time ? `lúc ${stamp(spot.time)}` : undefined}>{spot.source ?? 'Không có nguồn'}</Field>
                <Field label="Lượt gọi hôm nay" tone={f.saving ? 'warn' : undefined} hint={f.saving ? 'đang gọi thưa lại, chừa cho phiên Mỹ' : undefined}>{num(f.used)}/{num(f.limit)}</Field>
                {m15 && <Field label="Kho lịch sử" hint={`từ ${fullDate(m15.from).slice(3)}${s.night ? `, ghi lúc ${stamp(s.night.at)}` : ''}`}>{num(total)} nến</Field>}
              </dl>
              <div className="mt-2 border-t border-border pt-2">
                <Switch on={!s.off} busy={busy} onChange={toggle} label="Dùng kho nến" hint={s.off ? 'Đang tắt. App lấy 500 nến thẳng từ nguồn như trước, nến trong kho vẫn còn nguyên.' : 'Tắt đi thì app lấy nến thẳng từ nguồn như trước khi có kho.'} />
                {msg && <p role="alert" className="mt-2 text-sm text-red-400">{msg}</p>}
              </div>
            </>
          );
        }}
      </Loaded>
    </Panel>
  );
}

const day = (iso: string) => stamp(Date.parse(iso) / 1000);
function state(e: Incident) {
  if (e.code === 'NEN_NGAY') return e.resolvedAt ? 'Đã lấp đủ' : 'Chưa lấp được';
  return e.resolvedAt ? `Đã hết lúc ${day(e.resolvedAt)}` : `Đang xảy ra, từ ${day(e.firstAt)}`;
}
function Events({ load }: { load: Load<Status> }) {
  return (
    <Panel title="Sự cố dữ liệu" icon="alert">
      <Loaded load={load} empty={(s) => !s.events.length && 'Chưa ghi nhận sự cố nào.'}>
        {(s) => (
          <ul className="-my-1 divide-y divide-border">
            {s.events.slice(0, 6).map((e) => (
              <li key={e.id} className="flex gap-3 py-2.5">
                <span className="flex h-5 items-center"><Dot tone={e.resolvedAt ? 'idle' : e.level === 'NANG' ? 'bad' : e.level === 'CANH_BAO' ? 'warn' : 'idle'} /></span>
                <div className="min-w-0 text-sm"><p className="break-words text-gray-200">{e.text}</p><p className="mt-0.5 text-xs text-gray-500">{state(e)}</p></div>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Panel>
  );
}
