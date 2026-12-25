'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import AppShell from '@/components/AppShell';
import BotChart from '@/components/BotChart';
import InstallGuide from '@/components/InstallGuide';
import SessionBotCard from '@/components/SessionBotCard';
import { CopyBox } from '@/components/Mt5Setup';
import { api } from '@/lib/api';
import { breakEven, KIND, sampleBot, type Bot, type BotConfig, type BotEvent } from '@/lib/mt5bot';
import { ago, fmt, signed, tone } from '@/lib/mt5live';

const EA_URL = 'https://raw.githubusercontent.com/nguyendinhvi1706/appdaovang/main/marketplace-assets/';
const STATE = {
  RUN: { t: 'Đang chạy', c: 'bg-emerald-400' }, PAUSE: { t: 'Tạm dừng', c: 'bg-amber-400' }, STOP: { t: 'Đã dừng', c: 'bg-gray-500' },
} as const;

export default function BotPage() {
  const [bots, setBots] = useState<Bot[] | null>(null);
  const [id, setId] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [demo, setDemo] = useState(false);

  const load = useCallback(async () => {
    try { setBots(await api<Bot[]>('/mt5-bot')); setErr(''); } catch (e: any) { setErr(e.message || 'Không tải được số liệu'); }
  }, []);
  useEffect(() => {
    if (demo) return;
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 2000);
    const wake = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', wake);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', wake); };
  }, [load, demo]);

  const mock = useMemo(() => (demo ? sampleBot() : null), [demo]);
  const bot = mock ?? bots?.find((b) => b.id === id) ?? bots?.[0];

  const send = useCallback(async (action: string, config?: BotConfig) => {
    if (!bot || demo) { setMsg('Đây là số liệu mẫu nên nút không gửi lệnh.'); return false; }
    try {
      await api(`/mt5-bot/${encodeURIComponent(bot.id)}/command`, { method: 'POST', body: JSON.stringify({ action, config }) });
      setMsg('');
      load();
      return true;
    } catch (e: any) { setMsg(e.message); return false; }
  }, [bot, demo, load]);

  return (
    <AppShell>
      <div className="max-w-6xl mx-auto space-y-4">
        <h1 className="text-2xl font-bold">Bot{bot ? ` ${KIND[bot.kind].name}` : ''}</h1>
        {demo && (
          <div className="rounded-xl border border-accent/60 bg-accent/10 px-4 py-3 text-sm flex items-center justify-between gap-3">
            <span><b>Số liệu mẫu</b>, không phải kết quả của bot.</span>
            <button className="text-accent font-semibold shrink-0" onClick={() => { setDemo(false); setMsg(''); }}>Thoát</button>
          </div>
        )}
        {err && !demo && <div className="card text-sm text-red-400">Chưa tải được số liệu mới: {err}. App sẽ tự thử lại.</div>}
        {!bots && !err && !demo && <div className="card text-gray-400">Đang tải...</div>}
        {bots && !bot && <><SessionBotCard /><Setup onSample={() => setDemo(true)} /></>}

        {!demo && bots && bots.length > 1 && (
          <div className="flex gap-2 overflow-x-auto">
            {bots.map((b) => (
              <button key={b.id} onClick={() => setId(b.id)} className={`shrink-0 px-3 py-2 rounded-lg border text-sm ${b.id === bot?.id ? 'border-accent text-accent' : 'border-border text-gray-400'}`}>{KIND[b.kind].name} · {b.symbol}{b.online ? '' : ' · ngoại tuyến'}</button>
            ))}
          </div>
        )}

        {bot && (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)] items-start">
            <div className="space-y-4 min-w-0">
              <Session bot={bot} />
              {bot.kind === 'DCA' && <BasketCard bot={bot} />}
              <div className="lg:hidden"><Controls bot={bot} send={send} msg={msg} /></div>
              <Stats bot={bot} />
              <Positions bot={bot} />
              <Journal events={bot.events} digits={bot.digits} />
            </div>
            <div className="space-y-4 min-w-0">
              <div className="hidden lg:block"><Controls bot={bot} send={send} msg={msg} /></div>
              <Config key={bot.id} bot={bot} send={send} />
              <details className="card"><summary className="cursor-pointer text-sm text-gray-400">Cài app lên điện thoại, máy tính</summary><div className="mt-4"><InstallGuide /></div></details>
            </div>
          </div>
        )}
        {bot && !demo && <SessionBotCard />}
      </div>
    </AppShell>
  );
}

function Elapsed({ start, running }: { start: number; running: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  if (!start || !running) return null;
  const s = Math.max(0, Math.floor(now / 1000 - start));
  const p = (n: number) => String(n).padStart(2, '0');
  return <span className="tabular-nums">{p(Math.floor(s / 3600))}:{p(Math.floor(s / 60) % 60)}:{p(s % 60)}</span>;
}

function Session({ bot }: { bot: Bot }) {
  const net = bot.closed + bot.floating;
  const pct = bot.startEquity > 0 ? (net / bot.startEquity) * 100 : 0;
  const s = STATE[bot.state];
  return (
    <section className="card">
      <div className="flex items-center justify-between gap-3 text-sm text-gray-400">
        <span className="flex items-center gap-2 min-w-0">
          <span className={`w-2 h-2 rounded-full shrink-0 ${bot.online ? s.c : 'bg-gray-500'}`} />
          <span className="truncate">{bot.online ? s.t : `Ngoại tuyến · số liệu ${ago(bot.ageSec)}`}</span>
        </span>
        <Elapsed start={bot.start} running={bot.online && bot.state !== 'STOP'} />
      </div>
      <div className="mt-4 text-sm text-gray-400">Lãi/lỗ phiên, đã trừ mọi phí</div>
      <div className="flex items-baseline gap-3 flex-wrap">
        <span className={`text-4xl font-bold tabular-nums tracking-tight ${tone(net)}`}>{signed(net)}</span>
        <span className="text-gray-400 tabular-nums">{bot.currency} · {pct > 0 ? '+' : ''}{pct.toFixed(2)}%</span>
      </div>
      <div className="mt-4"><BotChart bot={bot} /></div>
    </section>
  );
}

function Stats({ bot }: { bot: Bot }) {
  const n = bot.wins + bot.losses;
  return (
    <section className="card">
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3 text-sm">
        <Stat k={bot.kind === 'DCA' ? 'Rổ thắng / thua' : 'Thắng / thua'} v={`${bot.wins} / ${bot.losses}`} />
        <Stat k="Tỷ lệ thắng" v={n ? `${((bot.wins / n) * 100).toFixed(1)}%` : 'Chưa có'} />
        <Stat k={`Lãi/lỗ mỗi ${KIND[bot.kind].unit}`} v={n ? signed(bot.closed / n) : 'Chưa có'} c={n ? tone(bot.closed / n) : ''} />
        <Stat k="Phí đã trả (ước tính)" v={fmt(bot.spreadCost + bot.commission)} />
        <Stat k="Đang thả nổi" v={signed(bot.floating)} c={tone(bot.floating)} />
        <Stat k="Spread hiện tại" v={fmt(Math.max(0, bot.ask - bot.bid))} />
        <Stat k="Số dư" v={fmt(bot.balance)} />
        <Stat k="Vốn (Equity)" v={fmt(bot.equity)} />
      </dl>
      <div className="mt-4 text-xs text-gray-500 break-words">{[bot.symbol, bot.login, bot.server, 'Tài khoản demo'].filter(Boolean).join(' · ')}</div>
    </section>
  );
}
const Stat = ({ k, v, c = '' }: { k: string; v: string; c?: string }) => (
  <div className="min-w-0"><dt className="text-gray-400 text-xs">{k}</dt><dd className={`tabular-nums font-semibold mt-0.5 ${c}`}>{v}</dd></div>
);

function Controls({ bot, send, msg }: { bot: Bot; send: (a: string) => Promise<boolean>; msg: string }) {
  const wait = !!bot.pending && bot.pending !== 'CONFIG';
  const off = !bot.online || wait;
  const running = bot.state === 'RUN';
  return (
    <section className="card">
      <div className="grid grid-cols-2 gap-3">
        {running ? (
          <button onClick={() => send('PAUSE')} disabled={off} className="h-14 rounded-xl border border-border bg-surface font-semibold disabled:opacity-40 hover:border-accent">Tạm dừng</button>
        ) : (
          <button onClick={() => send('RUN')} disabled={off} className="h-14 rounded-xl bg-emerald-500 text-black font-bold disabled:opacity-40 hover:bg-emerald-400">{bot.state === 'PAUSE' ? 'Chạy tiếp' : 'Chạy'}</button>
        )}
        {/* Dừng luôn bấm được khi bot còn kết nối, kể cả lúc lệnh khác đang chờ */}
        <button onClick={() => send('STOP')} disabled={!bot.online || (bot.state === 'STOP' && !wait) || bot.pending === 'STOP'}
          className="h-14 px-2 leading-tight rounded-xl bg-red-600 text-white font-bold disabled:opacity-40 hover:bg-red-500">Dừng, đóng hết</button>
      </div>
      <p className="text-sm text-gray-400 mt-3 min-h-[20px]" aria-live="polite">
        {msg ? <span className="text-amber-300">{msg}</span>
          : !bot.online ? 'Mở MT5 trên máy tính hoặc VPS để điều khiển bot.'
          : wait ? 'Đã gửi lệnh, đang chờ MT5 nhận...'
          : bot.note}
      </p>
    </section>
  );
}

function Config({ bot, send }: { bot: Bot; send: (a: string, c?: BotConfig) => Promise<boolean> }) {
  const [draft, setDraft] = useState<Record<string, string> | null>(null); // null: chưa sửa, hiện theo EA
  const [mode, setMode] = useState<number | null>(null);
  const { fields: FIELDS, modes } = KIND[bot.kind];
  const [note, setNote] = useState('');
  const text = (k: string) => draft?.[k] ?? String(bot.config[k]);
  const val = (k: string) => Number(text(k).replace(',', '.'));
  const cur = { mode: mode ?? bot.config.mode, ...Object.fromEntries(FIELDS.map((f) => [f.k, val(f.k)])) } as BotConfig;
  const bad = FIELDS.find((f) => text(f.k).trim() === '' || !Number.isFinite(val(f.k)) || val(f.k) < f.lo || val(f.k) > f.hi);
  const changed = draft !== null || mode !== null;

  async function save() {
    if (bad) { setNote(`${bad.label}: nhập từ ${bad.lo} đến ${bad.hi}.`); return; }
    if (await send('CONFIG', cur)) { setNote('Đã gửi. Áp dụng cho lần vào lệnh sau.'); setTimeout(() => { setDraft(null); setMode(null); }, 4000); } else setNote('');
  }

  return (
    <section className="card">
      <h2 className="font-semibold">Cài đặt</h2>
      <div className={`grid gap-1 bg-surface rounded-lg p-1 mt-3 text-sm ${modes.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`} role="radiogroup" aria-label="Kiểu vào lệnh">
        {modes.map(({ label: t }, m) => (
          <button key={m} role="radio" aria-checked={cur.mode === m} onClick={() => setMode(m)} className={`py-2 rounded-md ${cur.mode === m ? 'bg-panel text-accent font-semibold' : 'text-gray-400'}`}>{t}</button>
        ))}
      </div>
      <p className="text-xs text-gray-500 mt-2">{modes[cur.mode]?.hint}</p>
      <div className="space-y-3 mt-4">
        {FIELDS.map((f) => (
          <label key={f.k} className="block text-sm">
            <span>{f.label}</span>
            <input className="input mt-1 tabular-nums" inputMode="decimal" value={text(f.k)} onChange={(e) => { setDraft({ ...(draft ?? {}), [f.k]: e.target.value }); setNote(''); }} />
            <span className="text-xs text-gray-500">{f.hint}</span>
          </label>
        ))}
      </div>
      {!bad && bot.kind === 'DCA' && <p className="text-sm mt-4 rounded-lg bg-surface px-3 py-2.5">Rổ thắng thì nhỏ, rổ thua mất tới <b className="text-accent">{fmt((bot.equity * cur.risk) / 100, 0)} {bot.currency}</b>. Trên 14 năm, thông số mặc định thắng 81% số rổ nhưng chỉ hoà vốn, và với 5% mỗi rổ có lúc mất 75% vốn. <Link href="/lab#dca" className="text-accent underline underline-offset-4">Xem kiểm định</Link></p>}
      {!bad && bot.kind === 'SCALP' && <p className="text-sm mt-4 rounded-lg bg-surface px-3 py-2.5">Với mức này bot phải thắng trên <b className="text-accent">{breakEven(cur).toFixed(0)}%</b> số lệnh mới có lãi.</p>}
      <div className="flex items-center gap-3 mt-4 flex-wrap">
        <button className="btn" onClick={save} disabled={!changed || !bot.online}>Lưu cài đặt</button>
        <span className="text-sm text-gray-400" aria-live="polite">{note}</span>
      </div>
    </section>
  );
}

const Side = ({ s }: { s: string }) => (
  <span className={`text-xs font-semibold px-1.5 py-0.5 rounded ${s === 'BUY' ? 'bg-sky-500/15 text-sky-300' : 'bg-orange-500/15 text-orange-300'}`}>{s}</span>
);

function Positions({ bot }: { bot: Bot }) {
  return (
    <section className="card">
      <h2 className="font-semibold">Lệnh đang mở</h2>
      {!bot.positions.length ? <p className="text-sm text-gray-400 mt-2">Không có lệnh nào.</p> : (
        <ul className="divide-y divide-border mt-1">
          {bot.positions.map((p) => (
            <li key={p.ticket} className="py-2.5 flex items-center justify-between gap-3 text-sm">
              <span className="flex items-center gap-2 min-w-0"><Side s={p.side} /><span className="text-gray-400">{p.lots} lot</span><span className="tabular-nums truncate">{fmt(p.open, bot.digits)} → {fmt(p.price, bot.digits)}</span></span>
              <span className={`font-semibold tabular-nums ${tone(p.profit)}`}>{signed(p.profit)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Journal({ events, digits }: { events: BotEvent[]; digits: number }) {
  const [n, setN] = useState(12);
  return (
    <section className="card">
      <h2 className="font-semibold">Nhật ký</h2>
      {!events.length && <p className="text-sm text-gray-400 mt-2">Chưa có hoạt động.</p>}
      <ul className="divide-y divide-border mt-1">
        {events.slice(0, n).map((e) => (
          <li key={`${e.t}-${e.id}`} className="py-2.5 flex items-center justify-between gap-3 text-sm">
            <span className="flex items-center gap-2 min-w-0 flex-wrap">
              <time className="text-gray-500 tabular-nums">{new Date(e.t).toLocaleTimeString('vi-VN', { hour12: false })}</time>
              {e.kind === 'INFO' ? <span className="text-gray-300">{e.text}</span> : <><span>{e.kind === 'OPEN' ? 'Mở' : 'Đóng'}</span><Side s={e.side} /><span className="tabular-nums text-gray-400">{fmt(e.price, digits)}</span></>}
            </span>
            {e.kind === 'CLOSE' && <span className={`font-semibold tabular-nums ${tone(e.profit)}`}>{signed(e.profit)}</span>}
            {e.kind === 'OPEN' && e.ms > 0 && <span className="text-gray-500 tabular-nums">{e.ms} ms</span>}
          </li>
        ))}
      </ul>
      {events.length > n && <button onClick={() => setN(n + 40)} className="w-full pt-3 text-sm text-accent">Xem thêm</button>}
    </section>
  );
}

function BasketCard({ bot }: { bot: Bot }) {
  const b = bot.basket;
  if (!b) return <section className="card"><h2 className="font-semibold">Rổ lệnh</h2><p className="text-sm text-gray-400 mt-2">Chưa có rổ nào. {bot.state === 'RUN' ? bot.note : ''}</p></section>;
  const price = b.side === 'BUY' ? bot.bid : bot.ask;
  const at = Math.max(0, Math.min(100, ((price - b.sl) / (b.tp - b.sl || 1)) * 100)); // 0 = SL, 100 = TP
  const avg = Math.max(0, Math.min(100, ((b.avg - b.sl) / (b.tp - b.sl || 1)) * 100));
  return (
    <section className="card">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold flex items-center gap-2">Rổ lệnh <Side s={b.side} /></h2>
        <span className="text-sm text-gray-400 tabular-nums">{b.count}/{b.max} lệnh</span>
      </div>
      <div className="relative h-2 rounded-full bg-surface mt-5" role="img" aria-label={`Giá đang ở ${at.toFixed(0)}% quãng đường từ cắt lỗ tới chốt lời`}>
        <div className="absolute inset-y-0 left-0 rounded-l-full bg-red-500/40" style={{ width: `${avg}%` }} />
        <div className="absolute inset-y-0 right-0 rounded-r-full bg-emerald-500/40" style={{ width: `${100 - avg}%` }} />
        <div className="absolute -top-1.5 w-1.5 h-5 rounded bg-accent -translate-x-1/2" style={{ left: `${at}%` }} />
      </div>
      <div className="flex justify-between text-xs text-gray-400 mt-2 tabular-nums"><span>Cắt lỗ {fmt(b.sl)}</span><span>Chốt lời {fmt(b.tp)}</span></div>
      <dl className="grid grid-cols-3 gap-3 mt-4 text-sm">
        <Stat k="Giá trung bình" v={fmt(b.avg)} />
        <Stat k="Vào thêm ở" v={b.next ? fmt(b.next) : 'Đã đủ lệnh'} />
        <Stat k="Lỗ nếu chạm SL" v={fmt(b.loss)} />
      </dl>
    </section>
  );
}

function Setup({ onSample }: { onSample: () => void }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2 items-start">
      <section className="card">
        <h2 className="font-semibold text-lg">Nối bot DCA hoặc Lướt nhanh</h2>
        <p className="text-sm text-gray-400 mt-1 mb-5">Bot chỉ chạy tài khoản demo. <button className="text-accent underline" onClick={onSample}>Xem thử với số liệu mẫu</button></p>
        <ol className="list-decimal pl-5 space-y-4 text-sm">
          <li>Lấy key ở <Link href="/accounts" className="text-accent underline">trang Tài khoản</Link>. Đã có key rồi thì dùng chung.</li>
          <li>Trong MT5: Tools → Options → Expert Advisors, tick “Allow WebRequest for listed URL” và thêm:<CopyBox value="https://appdaovang-api-olkp.onrender.com" /></li>
          <li>Tải EA <a href={`${EA_URL}AppDaoVang_BotDCA.mq5`} target="_blank" rel="noreferrer" className="text-accent underline">DCA</a> hoặc <a href={`${EA_URL}AppDaoVang_BotLuot.mq5`} target="_blank" rel="noreferrer" className="text-accent underline">Lướt nhanh</a>, chép vào MQL5/Experts, mở bằng MetaEditor và nhấn F7.</li>
          <li>Bật nút Algo Trading, kéo EA vào biểu đồ vàng và dán key vào ô InpKey. Bot đứng chờ đến khi bạn bấm Chạy ở đây.</li>
        </ol>
      </section>
      <section className="card"><h2 className="font-semibold text-lg mb-3">Cài app lên thiết bị</h2><InstallGuide /></section>
    </div>
  );
}
