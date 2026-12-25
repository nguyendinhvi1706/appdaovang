'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import AppShell from '@/components/AppShell';
import { api } from '@/lib/api';
import ChatTab from '@/components/ChatTab';

type Setup = {
  id: string; symbol: string; direction: 'BUY' | 'SELL';
  entry: number; sl: number; tp: number; rr: number;
  reasoning: string; source: string; status: 'PENDING' | 'RUNNING' | 'WIN' | 'LOSS' | 'CANCELLED';
  createdAt: string; triggeredAt?: string; closedAt?: string;
};

const statusMeta: Record<Setup['status'], [string, string]> = {
  PENDING: ['⏳ Chờ khớp entry', 'text-yellow-400 border-yellow-400/40'],
  RUNNING: ['▶️ Đang chạy', 'text-blue-400 border-blue-400/40'],
  WIN: ['✅ Thắng (chạm TP)', 'text-green-400 border-green-400/40'],
  LOSS: ['❌ Thua (chạm SL)', 'text-red-400 border-red-400/40'],
  CANCELLED: ['🚫 Đã hủy', 'text-gray-500 border-border'],
};

type TelegramStatus = {
  connected: boolean; configured: boolean; hasToken: boolean; botUsername: string | null; linkUrl: string | null;
};

function TelegramCard() {
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [botToken, setBotToken] = useState('');
  const [botUsername, setBotUsername] = useState('');

  const load = useCallback(async () => {
    try {
      const s = await api<TelegramStatus>('/telegram/status');
      setStatus(s);
      setBotUsername(s.botUsername ?? '');
    } catch {}
  }, []);
  useEffect(() => { load(); }, [load]);

  async function saveConfig() {
    setBusy(true); setNotice('');
    try {
      await api('/telegram/config', { method: 'POST', body: JSON.stringify({ botToken: botToken || undefined, botUsername: botUsername || undefined }) });
      setBotToken('');
      setShowForm(false);
      setNotice('✅ Đã lưu cấu hình bot.');
      await load();
    } catch (err: any) {
      setNotice(`❌ ${err.message}`);
    } finally { setBusy(false); }
  }

  async function test() {
    setBusy(true); setNotice('');
    try {
      await api('/telegram/test', { method: 'POST' });
      setNotice('✅ Đã gửi tin nhắn thử — kiểm tra Telegram của bạn.');
    } catch (err: any) {
      setNotice(`❌ ${err.message}`);
    } finally { setBusy(false); }
  }

  async function disconnect() {
    setBusy(true); setNotice('');
    try { await api('/telegram/disconnect', { method: 'POST' }); await load(); }
    finally { setBusy(false); }
  }

  if (!status) return null;

  return (
    <div className="card mb-4">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-lg">📲</span>
        <span className="font-semibold">Báo lệnh qua Telegram</span>
        {status.connected && <span className="text-xs px-2 py-0.5 rounded-full border border-green-500/40 text-green-400">Đã kết nối</span>}
        {status.configured && (
          <button className="text-xs text-gray-500 hover:text-accent ml-auto" onClick={() => setShowForm((v) => !v)}>
            ⚙️ {showForm ? 'Đóng' : 'Đổi cấu hình bot'}
          </button>
        )}
      </div>

      {status.configured && !status.connected && (
        <div className="mt-2">
          <p className="text-sm text-gray-400 mb-2">Kết nối để nhận lệnh hằng ngày của trang <Link href="/today" className="text-accent underline underline-offset-4">Hôm nay</Link>: giá đặt, cắt lỗ, khối lượng, lúc cần huỷ và kết quả.</p>
          <a href={status.linkUrl!} target="_blank" rel="noreferrer" className="btn inline-block">🔗 Kết nối Telegram</a>
        </div>
      )}
      {status.connected && (
        <div className="mt-2">
          <p className="text-sm text-gray-400 mb-2">Tối các ngày giao dịch, app gửi lệnh của trang <Link href="/today" className="text-accent underline underline-offset-4">Hôm nay</Link>: báo trước 10 phút, giá đặt lệnh, lúc cần huỷ và kết quả.</p>
          <LabToggle />
          <div className="flex items-center gap-2 flex-wrap">
            <button className="px-3 py-2 rounded-lg border border-border hover:border-accent text-sm" onClick={test} disabled={busy}>Gửi thử</button>
            <button className="px-3 py-2 rounded-lg border border-border hover:border-red-400 text-sm text-gray-400" onClick={disconnect} disabled={busy}>Ngắt kết nối</button>
          </div>
        </div>
      )}

      {(!status.configured || showForm) && (
        <div className="mt-3 bg-surface rounded-lg p-3 border border-border">
          <p className="text-xs text-gray-400 mb-2">
            Tạo bot miễn phí (1 lần): mở Telegram, chat với <b>@BotFather</b> → gõ <code>/newbot</code> → đặt tên → BotFather trả về <b>token</b> và <b>username</b> bot (kết thúc bằng "bot"). Dán vào đây:
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <input
              className="input" type="password" placeholder={status.hasToken ? 'Token đã lưu — để trống nếu không đổi' : 'Bot Token (VD 123456:ABC-...)'}
              value={botToken} onChange={(e) => setBotToken(e.target.value)}
            />
            <input
              className="input" type="text" placeholder="Bot Username (VD appdaovang_bot, không có @)"
              value={botUsername} onChange={(e) => setBotUsername(e.target.value)}
            />
          </div>
          <button className="btn mt-2" onClick={saveConfig} disabled={busy || (!botToken && !botUsername)}>💾 Lưu cấu hình bot</button>
        </div>
      )}
      {notice && <p className="text-xs text-gray-400 mt-2">{notice}</p>}
    </div>
  );
}

/** SMC/SK/ICT đều lỗ khi chấm 14 năm nên mặc định không tự gửi; ai muốn thử nghiệm thì bật lại */
function LabToggle() {
  const [on, setOn] = useState<boolean | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api<{ lab: boolean }>('/daily/prefs').then((p) => setOn(p.lab)).catch(() => {}); }, []);
  if (on === null) return null;
  const flip = async () => {
    setOn(!on); setErr('');
    try { await api('/daily/prefs', { method: 'POST', body: JSON.stringify({ lab: !on }) }); } catch (e: any) { setOn(on); setErr(`Chưa lưu được: ${e.message}`); }
  };
  return (
    <div className="mb-3">
      <button role="switch" aria-checked={on} onClick={flip} className="w-full min-h-[48px] flex items-center justify-between gap-4 text-left text-sm">
        <span>Nhận cả tín hiệu thử nghiệm SMC, SK, ICT<span className="block text-xs text-gray-500">Cả ba đều lỗ khi chấm trên 14 năm. {err}</span></span>
        <span className={`shrink-0 w-11 h-6 rounded-full p-0.5 transition-colors ${on ? 'bg-accent' : 'bg-border'}`}><span className={`block w-5 h-5 rounded-full bg-white transition-transform ${on ? 'translate-x-5' : ''}`} /></span>
      </button>
    </div>
  );
}

function SetupsTab() {
  const [setups, setSetups] = useState<Setup[]>([]);
  const [symbol, setSymbol] = useState('XAUUSD');
  const [direction, setDirection] = useState<'AUTO' | 'BUY' | 'SELL'>('AUTO');
  const [method, setMethod] = useState<'SMC' | 'SK' | 'ICT' | 'THESIS'>('SMC');
  const [creating, setCreating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [clearing, setClearing] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      setSetups(await api<Setup[]>('/ai/setups'));
    } catch {} finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  /** Xoá lịch sử setup để tính lại thống kê từ đầu. Hỏi xác nhận vì thao tác này không hoàn tác được. */
  async function clearHistory() {
    const keepOpen = confirm(
      'Xoá lịch sử setup và tính lại thống kê từ đầu?\n\n' +
      'OK = giữ lại các lệnh ĐANG CHỜ / ĐANG CHẠY, chỉ xoá lệnh đã đóng.\n' +
      'Cancel = quay lại, không xoá gì.',
    );
    if (!keepOpen) return;
    setClearing(true); setError(''); setNotice('');
    try {
      const res = await api<{ deleted: number }>('/ai/setups?keepOpen=1', { method: 'DELETE' });
      setNotice(`Đã xoá ${res.deleted} lệnh đã đóng. Thống kê sẽ tính lại từ các lệnh mới.`);
      await load();
    } catch (e: any) {
      setError(e?.message || 'Không xoá được lịch sử');
    } finally {
      setClearing(false);
    }
  }

  async function create() {
    setCreating(true); setError(''); setNotice('');
    try {
      const res = await api<any>('/ai/setup', { method: 'POST', body: JSON.stringify({ symbol, direction, method }) });
      if (res?.noTrade) {
        setNotice(res.reason);
      } else {
        load();
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  }

  async function cancel(id: string) {
    await api(`/ai/setups/${id}/cancel`, { method: 'PATCH' });
    load();
  }

  const closed = setups.filter((s) => s.status === 'WIN' || s.status === 'LOSS');
  const wins = closed.filter((s) => s.status === 'WIN').length;

  return (
    <div className="flex-1 overflow-y-auto min-h-0">
      <TelegramCard />
      <div className="card mb-4">
        <div className="flex items-center gap-3 flex-wrap">
          <select className="input w-auto" value={symbol} onChange={(e) => setSymbol(e.target.value)}>
            {['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'BTC-USD'].map((s) => <option key={s}>{s}</option>)}
          </select>
          <select className="input w-auto disabled:opacity-40" disabled={method === 'THESIS'} value={direction} onChange={(e) => setDirection(e.target.value as any)}
            title={method === 'THESIS' ? 'Chiều lệnh do luận điểm quyết định' : "Auto: theo đúng xu hướng H1 (an toàn nhất). Buộc BUY/SELL: tự chọn hướng, kể cả ngược xu hướng (rủi ro cao hơn)."}>
            <option value="AUTO">Auto (theo xu hướng H1)</option>
            <option value="BUY">Buộc BUY</option>
            <option value="SELL">Buộc SELL</option>
          </select>
          <select className="input w-auto" value={method} onChange={(e) => setMethod(e.target.value as any)}
            title="SMC: Setup A+ (Sweep → CHOCH → Order Block + FVG). SK System: Golden Pocket 0.705-0.786 + xác nhận. ICT: quét thanh khoản + Killzone + Premium/Discount (chỉ ra setup trong giờ London 14-17h và New York 19-22h giờ VN). Cả ba đều lỗ khi chấm trên 14 năm dữ liệu.">
            <option value="SMC">SMC — Setup A+</option>
            <option value="SK">SK System — Golden Pocket</option>
            <option value="ICT">ICT — quét thanh khoản</option>
            <option value="THESIS">Quét + CHoCH theo luận điểm</option>
          </select>
          <button className="btn" onClick={create} disabled={creating}>
            {creating ? '🤖 AI đang phân tích...' : '🎯 Tạo setup mới'}
          </button>
          <button className="px-3 py-2 rounded-lg border border-border hover:border-accent text-sm"
            onClick={load} disabled={refreshing}>
            {refreshing ? 'Đang cập nhật...' : '🔄 Cập nhật kết quả'}
          </button>
          <button className="px-3 py-2 rounded-lg border border-border hover:border-red-400 text-sm text-gray-400 hover:text-red-400"
            title="Xoá toàn bộ lịch sử setup và làm lại thống kê từ đầu. Dùng khi số liệu cũ không còn đáng tin (VD sau khi sửa lỗi tính kết quả hoặc đổi logic phương pháp)."
            onClick={clearHistory} disabled={clearing}>
            {clearing ? 'Đang xoá...' : '🗑 Xoá lịch sử'}
          </button>
          {closed.length > 0 && (
            <span className="text-sm text-gray-400 ml-auto">
              Thành tích AI: <b className="text-accent">{wins}W/{closed.length - wins}L</b> ({closed.length ? Math.round((wins / closed.length) * 100) : 0}% win)
            </span>
          )}
        </div>
        {error && <p className="text-sm text-red-400 mt-2">{error}</p>}
        {notice && (
          <p className="text-sm text-yellow-400 mt-2 border border-yellow-400/30 rounded-lg p-3 bg-yellow-400/5">
            ✋ Đứng ngoài: {notice}
          </p>
        )}
        <p className="text-sm text-gray-300 mt-3">Các tín hiệu ở đây để học và thử nghiệm. Chấm trên 14 năm, SMC mất 74R, SK mất 172R, ICT mất 11R. <Link href="/lab" className="text-accent underline underline-offset-4">Xem kiểm định</Link></p>
        <p className="text-xs text-gray-500 mt-2">
          Thuật toán (SMC: Order Block/FVG + thanh khoản, hoặc SK System: Fibonacci Retracement/Extension) chốt Entry/SL/TP theo một quy trình cố định, AI chỉ viết lại lý do bằng lời — không tự đổi số. Hệ thống tự theo dõi giá: khớp entry → đang chạy → chạm TP thắng / chạm SL thua. Không đặt lệnh thật.
        </p>
      </div>

      <div className="space-y-3">
        {setups.map((s) => {
          const [label, cls] = statusMeta[s.status];
          const slPct = Math.abs(s.entry - s.sl);
          const tpPct = Math.abs(s.tp - s.entry);
          return (
            <div key={s.id} className="card">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold">{s.symbol}</span>
                <span className={`font-semibold ${s.direction === 'BUY' ? 'text-green-400' : 'text-red-400'}`}>
                  {s.direction === 'BUY' ? '▲ BUY' : '▼ SELL'}
                </span>
                <span className={`text-xs px-2 py-0.5 rounded-full border ${cls}`}>{label}</span>
                {s.source === 'THESIS' && <span className="text-xs text-accent">(Theo luận điểm Bài 15)</span>}
                {s.source === 'ASIA' && <span className="text-xs text-accent">(Mua giờ châu Á · đóng 14h VN)</span>}
                {s.source === 'SMC' && <span className="text-xs text-blue-400">(SMC · AI diễn giải)</span>}
                {s.source === 'SMC-ALGO' && <span className="text-xs text-gray-500">(SMC · lời giải mẫu)</span>}
                {s.source === 'SK' && <span className="text-xs text-purple-400">(SK System · AI diễn giải)</span>}
                {s.source === 'SK-ALGO' && <span className="text-xs text-gray-500">(SK System · lời giải mẫu)</span>}
                {s.source === 'ALGO' && <span className="text-xs text-gray-500">(thuật toán)</span>}
                <span className="text-xs text-gray-500 ml-auto">{new Date(s.createdAt).toLocaleString('vi-VN')}</span>
                {(s.status === 'PENDING' || s.status === 'RUNNING') && (
                  <button onClick={() => cancel(s.id)} className="text-gray-500 hover:text-red-400 text-sm">Hủy</button>
                )}
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3 text-sm">
                <div className="bg-surface rounded-lg p-2 border border-border">
                  <div className="text-xs text-gray-500">Entry</div>
                  <div className="font-bold">{s.entry}</div>
                </div>
                <div className="bg-surface rounded-lg p-2 border border-red-400/30">
                  <div className="text-xs text-gray-500">Stop Loss</div>
                  <div className="font-bold text-red-400">{s.sl} <span className="text-xs font-normal">(-{slPct.toFixed(2)})</span></div>
                </div>
                <div className="bg-surface rounded-lg p-2 border border-green-400/30">
                  <div className="text-xs text-gray-500">Take Profit</div>
                  <div className="font-bold text-green-400">{s.tp} <span className="text-xs font-normal">(+{tpPct.toFixed(2)})</span></div>
                </div>
                <div className="bg-surface rounded-lg p-2 border border-border">
                  <div className="text-xs text-gray-500">RR</div>
                  <div className="font-bold text-accent">1 : {s.rr}</div>
                </div>
              </div>
              <button className="text-sm text-accent mt-2" onClick={() => setExpanded(expanded === s.id ? null : s.id)}>
                {expanded === s.id ? 'Ẩn lý do ▲' : 'Xem lý do ▼'}
              </button>
              {expanded === s.id && (
                <p className="text-sm text-gray-400 mt-1 whitespace-pre-wrap">{s.reasoning}</p>
              )}
            </div>
          );
        })}
        {setups.length === 0 && (
          <div className="card text-center text-gray-500 py-10">Chưa có setup nào — bấm "Tạo setup mới" để AI phân tích và đề xuất lệnh.</div>
        )}
      </div>
    </div>
  );
}

export default function AiPage() {
  const [tab, setTab] = useState<'chat' | 'setups'>('chat');
  return (
    <AppShell>
      <div className="flex flex-col h-[calc(100dvh-10rem)] md:h-[calc(100vh-3rem)]">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">AI Trader</h1>
          <div className="flex overflow-hidden rounded-lg border border-border">
            {([['chat', 'Hỏi đáp'], ['setups', 'Setup lệnh']] as const).map(([k, label]) => (
              <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k}
                className={`min-h-[2.5rem] px-4 text-sm ${tab === k ? 'bg-accent font-semibold text-black' : 'hover:bg-panel'}`}>{label}</button>
            ))}
          </div>
        </div>
        {tab === 'chat' ? <ChatTab /> : <SetupsTab />}
      </div>
    </AppShell>
  );
}
