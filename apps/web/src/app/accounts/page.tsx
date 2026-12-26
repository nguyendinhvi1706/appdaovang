'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AppShell from '@/components/AppShell';
import ManualAccounts from '@/components/ManualAccounts';
import Mt5Setup from '@/components/Mt5Setup';
import PnlCalendar from '@/components/PnlCalendar';
import SecurityCard from '@/components/SecurityCard';
import { api } from '@/lib/api';
import {
  ago, clock, closedIn, fmt, sample, signed, tone,
  type Day, type History, type LiveAccount, type Overview, type Position, type Trade,
} from '@/lib/mt5live';

const TABS = ['Lệnh mở', 'Lịch', 'Lịch sử', 'Bot'] as const;
const EMPTY: History = { trades: [], daily: [] };

export default function AccountsPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [hist, setHist] = useState<History>(EMPTY);
  const [login, setLogin] = useState('');
  const [tab, setTab] = useState<(typeof TABS)[number]>('Lệnh mở');
  const [err, setErr] = useState('');
  const [demo, setDemo] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api<Overview>('/mt5-live'));
      setErr('');
    } catch (e: any) {
      setErr(e.message || 'Không tải được số liệu');
    }
  }, []);

  // Chỉ hỏi máy chủ khi app đang mở trước mắt
  useEffect(() => {
    if (demo) return;
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 5000);
    const wake = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', wake);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', wake); };
  }, [load, demo]);

  const mock = useMemo(() => (demo ? sample() : null), [demo]);
  const view = mock?.overview ?? data;
  const acc = view?.accounts.find((a) => a.login === login) ?? view?.accounts[0];
  const history = mock?.history ?? hist;

  // Lịch sử nặng hơn nên chỉ tải lại khi EA gửi bản mới
  const seq = useRef(0);
  const accLogin = acc?.login, historyAt = acc?.historyAt;
  useEffect(() => { setHist(EMPTY); }, [accLogin]);
  useEffect(() => {
    if (demo || !accLogin || !historyAt) return;
    const id = ++seq.current;
    api<History>(`/mt5-live/${accLogin}/history`).then((h) => { if (id === seq.current) setHist(h); }).catch(() => {});
  }, [accLogin, historyAt, demo]);

  return (
    <AppShell>
      <div className="max-w-3xl mx-auto space-y-4">
        <h1 className="text-2xl font-bold">Tài khoản</h1>

        {demo && (
          <div className="rounded-xl border border-accent/60 bg-accent/10 px-4 py-3 text-sm flex items-center justify-between gap-3">
            <span><b>Số liệu mẫu</b>, không phải tài khoản của bạn.</span>
            <button className="text-accent font-semibold shrink-0" onClick={() => setDemo(false)}>Thoát</button>
          </div>
        )}
        {err && !demo && <div className="card text-sm text-red-400">Chưa tải được số liệu mới: {err}. App sẽ tự thử lại.</div>}
        {!view && !err && <div className="card text-gray-400">Đang tải...</div>}

        {view && !acc && (
          <div className="card">
            <h2 className="font-semibold text-lg mb-1">{view.hasKey ? 'Đang chờ MT5 gửi số liệu' : 'Kết nối MT5'}</h2>
            <p className="text-sm text-gray-400 mb-5">
              Xem số dư, lệnh mở và lãi/lỗ ngay trên điện thoại. App chỉ xem, không đặt hay đóng lệnh.{' '}
              <button className="text-accent underline" onClick={() => setDemo(true)}>Xem thử với số liệu mẫu</button>
            </p>
            <Mt5Setup hasKey={view.hasKey} onKey={load} />
          </div>
        )}

        {view && acc && (
          <>
            {view.accounts.length > 1 && (
              <div className="flex gap-2 overflow-x-auto">
                {view.accounts.map((a) => (
                  <button key={a.login} onClick={() => setLogin(a.login)}
                    className={`shrink-0 px-3 py-2 rounded-lg border text-sm tabular-nums ${a.login === acc.login ? 'border-accent text-accent' : 'border-border text-gray-400'}`}>
                    {a.login}{a.demo ? ' · demo' : ''}
                  </button>
                ))}
              </div>
            )}

            <Hero acc={acc} daily={history.daily} />

            <div className="grid grid-cols-4 gap-1 bg-panel border border-border rounded-xl p-1" role="tablist">
              {TABS.map((t) => (
                <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                  className={`py-2.5 rounded-lg text-sm ${tab === t ? 'bg-surface text-accent font-semibold' : 'text-gray-400'}`}>{t}</button>
              ))}
            </div>

            {tab === 'Lệnh mở' && <Positions acc={acc} />}
            {tab === 'Lịch' && <PnlCalendar daily={withToday(history.daily, acc)} today={acc.day} />}
            {tab === 'Lịch sử' && <Trades trades={history.trades} />}
            {tab === 'Bot' && <Bots acc={acc} />}

            {!demo && <Settings view={view} acc={acc} onChange={load} />}
          </>
        )}

        {!demo && (
          <details className="card">
            <summary className="cursor-pointer text-sm text-gray-400">Tài khoản ghi tay</summary>
            <div className="mt-4"><ManualAccounts /></div>
          </details>
        )}
        {!demo && <SecurityCard />}
      </div>
    </AppShell>
  );
}

/** Ô hôm nay trên lịch dùng số trực tiếp, không chờ lần gửi lịch sử kế tiếp */
const withToday = (daily: Day[], acc: LiveAccount): Day[] =>
  daily.map((d) => (d[0] === acc.day ? [d[0], acc.closedToday, d[2], d[3], acc.balance, Math.max(d[5], acc.dayDd)] : d));

function Hero({ acc, daily }: { acc: LiveAccount; daily: Day[] }) {
  const marginLevel = acc.margin > 0 ? (acc.equity / acc.margin) * 100 : 0;
  const status = !acc.online ? { c: 'bg-gray-500', t: `Ngoại tuyến · số liệu ${ago(acc.ageSec)}` }
    : !acc.connected ? { c: 'bg-amber-400', t: 'MT5 đang mở nhưng mất kết nối sàn' }
    : { c: 'bg-emerald-400', t: `Đang cập nhật · ${ago(acc.ageSec)}` };
  const maxDd = daily.length ? Math.max(acc.dayDd, ...daily.slice(0, 30).map((d) => d[5])) : acc.dayDd;
  return (
    <section className="card">
      <div className="flex items-center gap-2 text-sm text-gray-400">
        <span className={`w-2 h-2 rounded-full shrink-0 ${status.c}`} />{status.t}
      </div>
      <div className="mt-4 text-sm text-gray-400">Vốn hiện tại (Equity)</div>
      <div className="text-4xl font-bold tabular-nums tracking-tight">{fmt(acc.equity)} <span className="text-base font-normal text-gray-400">{acc.currency}</span></div>
      <div className="mt-1 text-sm tabular-nums text-gray-400">
        Đang thả nổi <span className={`font-semibold ${tone(acc.floating)}`}>{signed(acc.floating)}</span>
      </div>

      <Curve daily={daily} />

      <div className="grid grid-cols-3 gap-2 mt-4 pt-4 border-t border-border">
        {([['Hôm nay', acc.closedToday], ['7 ngày', closedIn(acc, daily, 7)], ['30 ngày', closedIn(acc, daily, 30)]] as const).map(([t, v]) => (
          <div key={t} className="min-w-0">
            <div className="text-xs text-gray-400">{t}, đã chốt</div>
            <div className={`font-semibold tabular-nums truncate ${tone(v)}`}>{signed(v)}</div>
          </div>
        ))}
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 mt-4 pt-4 border-t border-border text-sm">
        <Row k="Số dư" v={fmt(acc.balance)} />
        <Row k="Ký quỹ trống" v={fmt(acc.freeMargin)} />
        <Row k="Mức ký quỹ" v={marginLevel ? `${fmt(marginLevel, 0)}%` : 'Không có lệnh'} />
        <Row k="Sụt giảm 30 ngày" v={`${maxDd.toFixed(1)}%`} />
      </dl>
      <div className="mt-4 text-xs text-gray-500 break-words">{[acc.login, acc.server, acc.demo ? 'Tài khoản demo' : 'Tài khoản thật'].filter(Boolean).join(' · ')}</div>
    </section>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex flex-col sm:flex-row sm:justify-between"><dt className="text-gray-400">{k}</dt><dd className="tabular-nums font-medium">{v}</dd></div>;
}

/** Đường số dư cuối ngày */
function Curve({ daily }: { daily: Day[] }) {
  const pts = useMemo(() => [...daily].reverse().filter((d) => d[2] > 0 || d[3] !== 0), [daily]);
  if (pts.length < 3) return null;
  const v = pts.map((d) => d[4]);
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const xy = v.map((b, i) => `${((i / (v.length - 1)) * 300).toFixed(1)},${(52 - ((b - lo) / span) * 48).toFixed(1)}`);
  return (
    <figure className="mt-4">
      <svg viewBox="0 0 300 56" preserveAspectRatio="none" className="w-full h-16" role="img" aria-label={`Số dư từ ${fmt(v[0])} đến ${fmt(v[v.length - 1])}`}>
        <polygon points={`0,56 ${xy.join(' ')} 300,56`} fill="#d4a017" opacity="0.12" />
        <polyline points={xy.join(' ')} fill="none" stroke="#d4a017" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <figcaption className="flex justify-between text-xs text-gray-500 mt-1">
        <span>{pts[0][0].slice(8)}/{pts[0][0].slice(5, 7)}</span><span>Số dư cuối ngày</span><span>{pts[pts.length - 1][0].slice(8)}/{pts[pts.length - 1][0].slice(5, 7)}</span>
      </figcaption>
    </figure>
  );
}

const Side = ({ s }: { s: 'BUY' | 'SELL' }) => (
  <span className={`text-xs font-semibold px-1.5 py-0.5 rounded ${s === 'BUY' ? 'bg-sky-500/15 text-sky-300' : 'bg-orange-500/15 text-orange-300'}`}>{s}</span>
);
const Empty = ({ children }: { children: React.ReactNode }) => <div className="card text-center text-gray-400 text-sm py-8">{children}</div>;

function Positions({ acc }: { acc: LiveAccount }) {
  if (!acc.positionCount) return <Empty>Không có lệnh nào đang mở.</Empty>;
  return (
    <div className="card !p-0 divide-y divide-border">
      {acc.positions.map((p: Position) => (
        <div key={p.ticket} className="px-4 py-3 flex justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2"><Side s={p.side} /><span className="font-semibold">{p.symbol}</span><span className="text-sm text-gray-400">{p.lots} lot</span></div>
            <div className="text-sm text-gray-400 tabular-nums mt-1">{fmt(p.open, p.digits)} → {fmt(p.price, p.digits)}</div>
            <div className="text-xs text-gray-500 tabular-nums mt-0.5">
              {p.sl ? `SL ${fmt(p.sl, p.digits)}` : <span className="text-amber-400">Chưa có SL</span>}{p.tp ? ` · TP ${fmt(p.tp, p.digits)}` : ''}
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className={`font-semibold tabular-nums ${tone(p.profit)}`}>{signed(p.profit)}</div>
            <div className="text-xs text-gray-500 mt-1">{clock(p.time)}</div>
          </div>
        </div>
      ))}
      {acc.positionCount > acc.positions.length && <div className="px-4 py-3 text-sm text-gray-400">Còn {acc.positionCount - acc.positions.length} lệnh khác không hiện ở đây.</div>}
    </div>
  );
}

function Trades({ trades }: { trades: Trade[] }) {
  const [n, setN] = useState(30);
  if (!trades.length) return <Empty>Chưa có lệnh nào đã đóng.</Empty>;
  return (
    <div className="card !p-0 divide-y divide-border">
      {trades.slice(0, n).map((t) => (
        <div key={t[0]} className="px-4 py-3 flex justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2"><Side s={t[2]} /><span className="font-semibold">{t[1]}</span><span className="text-sm text-gray-400">{t[3]} lot</span></div>
            <div className="text-sm text-gray-400 tabular-nums mt-1">{t[4] ? `${fmt(t[4], t[9])} → ` : 'Đóng tại '}{fmt(t[5], t[9])}</div>
          </div>
          <div className="text-right shrink-0">
            <div className={`font-semibold tabular-nums ${tone(t[8])}`}>{signed(t[8])}</div>
            <div className="text-xs text-gray-500 mt-1">{clock(t[7])}</div>
          </div>
        </div>
      ))}
      {trades.length > n && <button onClick={() => setN(n + 50)} className="w-full py-3 text-sm text-accent">Xem thêm</button>}
      {trades.length <= n && trades.length >= 200 && <div className="px-4 py-3 text-sm text-gray-500">Chỉ hiện 200 lệnh gần nhất.</div>}
    </div>
  );
}

function Bots({ acc }: { acc: LiveAccount }) {
  const running = acc.online && acc.algo;
  return (
    <div className="space-y-3">
      {!acc.online && <div className="card text-sm text-amber-300">MT5 đang ngoại tuyến. Danh sách dưới là lần gửi cuối, bot hiện không chạy trên máy này.</div>}
      {acc.online && !acc.algo && <div className="card text-sm text-amber-300">Nút Algo Trading trong MT5 đang tắt nên bot không đặt được lệnh.</div>}
      {!acc.bots.length ? <Empty>Không có bot nào đang gắn trên biểu đồ.</Empty> : (
        <div className="card !p-0 divide-y divide-border">
          {acc.bots.map((b, i) => (
            <div key={i} className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0"><div className="font-semibold break-words">{b.name}</div><div className="text-sm text-gray-400">{b.symbol}</div></div>
              <span className={`shrink-0 text-sm ${running ? 'text-emerald-400' : 'text-gray-400'}`}>{running ? 'Đang gắn' : 'Đang dừng'}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Settings({ view, acc, onChange }: { view: Overview; acc: LiveAccount; onChange: () => void }) {
  const [pct, setPct] = useState(String(view.lossPct));
  const [off, setOff] = useState(view.offlineAlert);
  const [msg, setMsg] = useState('');

  async function save() {
    try {
      await api('/mt5-live/settings', { method: 'PATCH', body: JSON.stringify({ lossPct: Number(pct.replace(',', '.')), offlineAlert: off }) });
      setMsg('Đã lưu');
      onChange();
    } catch (e: any) { setMsg(e.message); }
  }
  async function remove() {
    if (!confirm(`Xóa số liệu tài khoản ${acc.login} khỏi app? Tài khoản MT5 không bị ảnh hưởng.`)) return;
    try {
      await api(`/mt5-live/${acc.login}`, { method: 'DELETE' });
      onChange();
    } catch (e: any) { setMsg(e.message); }
  }

  return (
    <>
      <details className="card">
        <summary className="cursor-pointer text-sm text-gray-400">Cảnh báo Telegram</summary>
        <div className="mt-4 space-y-4 text-sm">
          <label className="block">
            <span>Báo khi lỗ trong ngày chạm mức (%)</span>
            <input className="input mt-1" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} />
            <span className="text-xs text-gray-500">Tính cả lệnh đã chốt và đang thả nổi. Nhập 0 để tắt.</span>
          </label>
          <label className="flex items-center gap-3">
            <input type="checkbox" className="w-5 h-5 accent-[#d4a017]" checked={off} onChange={(e) => setOff(e.target.checked)} />
            <span>Báo khi MT5 mất kết nối lúc còn lệnh mở</span>
          </label>
          <div className="flex items-center gap-3"><button className="btn" onClick={save}>Lưu</button><span className="text-gray-400">{msg}</span></div>
        </div>
      </details>
      <details className="card">
        <summary className="cursor-pointer text-sm text-gray-400">Kết nối và key</summary>
        <div className="mt-4"><Mt5Setup hasKey={view.hasKey} onKey={onChange} /></div>
        <button onClick={remove} className="text-red-400 text-sm mt-5">Xóa tài khoản {acc.login} khỏi app</button>
      </details>
    </>
  );
}
