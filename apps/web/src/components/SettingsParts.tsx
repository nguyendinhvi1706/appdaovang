'use client';
import Link from 'next/link';
import { ReactNode, useState } from 'react';
import Capital from '@/components/Capital';
import Mt5Setup from '@/components/Mt5Setup';
import SecurityCard from '@/components/SecurityCard';
import { Dot, Field, Icon, Loaded, Meter, Oops, Switch } from '@/components/ui';
import { api, logout } from '@/lib/api';
import { left, num, type Today } from '@/lib/daily';
import { stamp } from '@/lib/market';
import { KEY, KeyView, SectionId, Settings } from '@/lib/settings';
import { useAction } from '@/lib/useAction';
import { useLoad } from '@/lib/useLoad';

type Part = { s: Settings; reload: () => void };
const post = (path: string, body?: object, method = 'POST') => api(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
const Box = ({ title, children }: { title?: string; children: ReactNode }) => <section className="card">{title && <h3 className="mb-3 font-semibold">{title}</h3>}{children}</section>;

/** Khoá nằm trên Render nên app chỉ nói được tình trạng, không hiện khoá và cũng không nhận khoá ở đây */
function Keys({ list }: { list: KeyView[] }) {
  return (
    <>
      <ul className="-my-1 divide-y divide-border">
        {list.map((k) => (
          <li key={k.id} className="py-3 text-sm leading-relaxed">
            <p className="flex items-center gap-2"><Dot tone={k.state === 'DA_DAT' && k.warn ? 'warn' : KEY[k.state].tone} /><span className="font-medium text-gray-100">Khoá {k.name}</span><span className={`ml-auto shrink-0 ${k.state === 'LOI' ? 'text-red-300' : k.state === 'CHUA_DAT' ? 'text-amber-300' : 'text-gray-300'}`}>{KEY[k.state].text}</span></p>
            <p className="mt-1 text-gray-400">{k.use}. {k.note}</p>
            <p className="mt-1 text-xs text-gray-500">Biến <code className="select-all text-gray-400">{k.env}</code>{k.at ? `, dùng gần nhất lúc ${stamp(k.at)}` : ''}</p>
          </li>
        ))}
      </ul>
      <details className="mt-3 border-t border-border pt-2 text-sm">
        <summary className="cursor-pointer py-2 text-gray-300">Đặt hoặc đổi khoá thế nào</summary>
        <ol className="mt-1 list-decimal space-y-1.5 pl-5 leading-relaxed text-gray-400">
          <li>Vào Render, mở máy chủ appdaovang-api, chọn Environment.</li>
          <li>Tìm đúng tên biến ở trên, dán khoá mới rồi lưu. Chưa có thì thêm biến mới.</li>
          <li>Máy chủ tự khởi động lại trong vài phút, rồi mục này đổi trạng thái.</li>
        </ol>
        <p className="mt-2 leading-relaxed text-gray-500">Khoá chỉ nằm trên Render. App không hiện lại khoá và cũng không gửi khoá xuống trình duyệt.</p>
      </details>
    </>
  );
}

function Sources({ s, reload }: Part) {
  const { busy, error, run } = useAction();
  return (
    <>
      <Box><Keys list={s.keys.filter((k) => k.id !== 'ai')} /></Box>
      <Box title="Lượt gọi giá hôm nay">
        <Meter part={s.price.used / s.price.limit} label={`Đã gọi ${s.price.used} trên ${s.price.limit} lượt`} />
        <p className="mt-2 text-sm text-gray-400">Đã gọi {num(s.price.used)} trên {num(s.price.limit)} lượt. Đếm lại từ đầu lúc 7:00 sáng.</p>
      </Box>
      <Box title="Nguồn tin và lịch">
        {s.feeds.length ? <ul className="space-y-2.5 text-sm">{s.feeds.map((f) => <li key={f.name} className="flex items-baseline gap-2.5"><Dot tone={f.ok ? 'good' : 'warn'} /><span className="text-gray-200">{f.name}</span><span className="ml-auto text-right text-gray-400">{f.text}</span></li>)}</ul>
          : <p className="text-sm text-gray-400">Chưa đọc lần nào từ lúc máy chủ khởi động.</p>}
      </Box>
      <Box>
        <Switch on={!s.storeOff} busy={!!busy} onChange={(on) => run('kho', () => post('/data/switch', { on }).then(reload))} label="Dùng kho nến 14 năm" hint={s.storeOff ? 'Đang tắt. App lấy 500 nến thẳng từ nguồn, nến trong kho vẫn còn nguyên.' : 'Tắt đi thì app lấy nến thẳng từ nguồn như trước khi có kho.'} />
        <Oops text={error} />
        <p className="mt-2 text-sm"><Link href="/market" className="link">Xem độ sạch của dữ liệu ở trang Thị trường</Link></p>
      </Box>
    </>
  );
}

const KIND = { chat: 'Hỏi đáp', agent: 'Agent viết báo cáo', setup: 'Setup lệnh', journal: 'Phân tích nhật ký' } as const;
function Ai({ s }: Part) {
  const { today: t, quota: q, model } = s.ai, rows = (Object.keys(KIND) as (keyof typeof KIND)[]).filter((k) => t.by[k]);
  return (
    <>
      <Box><Keys list={s.keys.filter((k) => k.id === 'ai')} /></Box>
      <Box title="Hôm nay">
        <dl className="-my-1 divide-y divide-border">
          <Field label="Model đang dùng"><span className="break-all">{model}</span></Field>
          <Field label="Đã gọi" hint={[t.failed && `${t.failed} lần lỗi`, t.limited && `${t.limited} lần bị chặn vì hết lượt`].filter(Boolean).join(', ') || undefined}>{num(t.calls)} lượt</Field>
          {rows.map((k) => <Field key={k} label={KIND[k]}>{num(t.by[k]!)}</Field>)}
          {q && <Field label="Nhà cung cấp báo còn" tone={q.left < 10 ? 'warn' : undefined} hint={`lúc ${stamp(q.at)}`}>{num(q.left)}/{num(q.limit)} lượt</Field>}
        </dl>
        <p className="mt-3 text-sm leading-relaxed text-gray-400">Đổi model bằng biến <code>AI_MODEL</code> trên Render. Model bị gỡ thì app tự chọn model khác còn chạy.</p>
      </Box>
    </>
  );
}

function Agent({ s, reload }: Part) {
  const { busy, error, run } = useAction(), a = s.agent;
  return (
    <Box>
      <Switch on={!a.off} busy={!!busy} onChange={(on) => run('agent', () => post('/agents/switch', { on }).then(reload))} label="Cho agent chạy" hint={a.off ? 'Đang tắt. Kết quả cũ vẫn còn để xem.' : 'Tắt thì không chạy theo lịch và không bấm tay được. Các trang khác không đổi.'} />
      <Oops text={error} />
      <dl className="mt-2 divide-y divide-border border-t border-border">
        <Field label="Giờ chạy" hint="mỗi ngày giao dịch">13:30 và 21:00</Field>
        <Field label="Lượt gọi AI hôm nay" tone={a.closed ? 'warn' : undefined}>{a.used}/{a.limit}</Field>
      </dl>
      {a.closed && <p className="mt-1 text-sm leading-relaxed text-amber-300">Lúc này không gọi AI được: {a.closed}. Báo cáo do code viết.</p>}
      <p className="mt-3 text-sm leading-relaxed text-gray-400">Năm agent chỉ viết báo cáo, không đặt lệnh và không nối tới bot. <Link href="/agents" className="link">Xem từng agent</Link></p>
    </Box>
  );
}

type Bot = { connected: boolean; configured: boolean; hasToken: boolean; broken: boolean; canChange: boolean; botUsername: string | null; linkUrl: string | null };
function Telegram({ s, reload }: Part) {
  const load = useLoad<Bot>('/telegram/status'), { busy, error, run, clear } = useAction(), [token, setToken] = useState(''), [edit, setEdit] = useState(false), [done, setDone] = useState('');
  const go = async (id: string, fn: () => Promise<unknown>, ok: string) => { setDone(''); if (await run(id, fn)) { setDone(ok); load.reload(); reload(); return true; } return false; };
  const pref = (body: object) => run('pref', () => post('/daily/prefs', body).then(reload));
  return (
    <>
      <Box>
        <Loaded load={load}>
          {(b) => {
            const form = b.canChange && (edit || !b.configured || s.telegram.state === 'LOI');
            return (
              <>
                {s.telegram.note && <p role="status" className={`mb-3 text-sm leading-relaxed ${s.telegram.state === 'LOI' ? 'text-red-300' : 'text-amber-300'}`}>{s.telegram.note}</p>}
                {b.connected ? (
                  <>
                    <p className="flex items-center gap-2 text-sm text-gray-200"><Dot tone={s.telegram.state === 'LOI' ? 'bad' : 'good'} />Đã nối với bot {b.botUsername ? `@${b.botUsername}` : ''}</p>
                    <p className="mt-1 text-sm leading-relaxed text-gray-400">Tối các ngày giao dịch, app gửi lệnh của trang Hôm nay: báo trước 10 phút, giá đặt, lúc cần huỷ và kết quả.</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button className="btn-line" disabled={!!busy} onClick={() => go('test', () => post('/telegram/test'), 'Đã gửi tin thử, xem trong Telegram.')}>{busy === 'test' ? 'Đang gửi' : 'Gửi thử'}</button>
                      <button className="btn-line" disabled={!!busy} onClick={() => go('off', () => post('/telegram/disconnect'), 'Đã ngắt kết nối.')}>Ngắt kết nối</button>
                    </div>
                  </>
                ) : b.configured ? (
                  <>
                    <p className="text-sm leading-relaxed text-gray-300">Nối để nhận lệnh hằng ngày và tin báo sự cố ngay trên Telegram.</p>
                    <div className="mt-3 flex flex-wrap items-center gap-2"><a href={b.linkUrl!} target="_blank" rel="noreferrer" className="btn">Kết nối Telegram</a><button className="btn-line" onClick={load.reload}>Tôi đã bấm Start</button></div>
                  </>
                ) : <p className="text-sm leading-relaxed text-gray-300">App chưa có bot để gửi tin. Tạo một bot miễn phí rồi dán token vào đây.</p>}
                {b.configured && b.canChange && s.telegram.state !== 'LOI' && <button className="mt-3 min-h-[2.5rem] text-sm text-gray-400 hover:text-gray-100" aria-expanded={edit} onClick={() => { setEdit(!edit); clear(); }}>{edit ? 'Thôi đổi bot' : 'Đổi sang bot khác'}</button>}
                {form && (
                  <form className="mt-3 max-w-lg border-t border-border pt-3" onSubmit={async (e) => { e.preventDefault(); if (await go('token', () => post('/telegram/config', { botToken: token }), 'Đã lưu token.')) { setToken(''); setEdit(false); } }}>
                    <p className="text-sm leading-relaxed text-gray-400">Trong Telegram, chat với <b className="text-gray-200">@BotFather</b>, gõ <code>/newbot</code> rồi đặt tên. Chép token BotFather gửi và dán vào đây.</p>
                    <label className="mt-3 block text-sm text-gray-400">Token của bot<input className="input mt-1" type="password" autoComplete="off" placeholder="123456789:ABC…" value={token} onChange={(e) => setToken(e.target.value)} /></label>
                    <button className="btn mt-3" disabled={!!busy || !token.trim()}>{busy === 'token' ? 'Đang kiểm tra token' : 'Lưu token'}</button>
                    <p className="mt-2 text-xs leading-relaxed text-gray-500">Token được mã hoá trước khi cất và không hiện lại ở đâu.</p>
                  </form>
                )}
                {!b.canChange && <p className="mt-3 text-xs text-gray-500">Bot này đang được một tài khoản khác dùng, nên bạn không đổi token được.</p>}
              </>
            );
          }}
        </Loaded>
        <Oops text={error} className="mt-3" />
        {done && !error && <p role="status" className="mt-3 text-sm text-emerald-300">{done}</p>}
      </Box>
      <Box title="Nhận tin gì">
        <div className="divide-y divide-border">
          <div className="pb-2"><Switch on={s.telegram.alerts} busy={!!busy} onChange={(alerts) => pref({ alerts })} label="Nhắn khi app có sự cố" hint="Từ nửa đêm tới 7 giờ sáng chỉ nhắn chuyện nặng. Tắt ở đây không ảnh hưởng tin báo lệnh." /></div>
          <div className="pt-2"><Switch on={s.telegram.lab} busy={!!busy} onChange={(lab) => pref({ lab })} label="Nhận cả tín hiệu thử nghiệm SMC, SK, ICT" hint="Cả ba đều lỗ khi chấm trên 14 năm, chỉ bật để học." /></div>
        </div>
      </Box>
    </>
  );
}

function Mt5({ s, reload }: Part) {
  const m = s.mt5, { busy, error, run } = useAction(), [pct, setPct] = useState(String(m.lossPct)), [ok, setOk] = useState(false);
  const save = (body: object) => run('luu', () => post('/mt5-live/settings', body, 'PATCH').then(() => { setOk(true); setTimeout(() => setOk(false), 2000); reload(); }));
  return (
    <>
      {m.accounts.length > 0 && <Box title="Tài khoản đang nối">
        <ul className="-my-1 divide-y divide-border">
          {m.accounts.map((a) => (
            <li key={a.login} className="flex min-h-[3rem] items-center gap-2.5 text-sm"><Dot tone={a.online ? 'good' : 'idle'} /><span className="tabular-nums text-gray-100">{a.login}</span><span className="text-gray-400">{a.demo ? 'demo' : 'tiền thật'}, {a.online ? 'đang gửi số liệu' : 'ngoại tuyến'}</span>
              <button disabled={!!busy} onClick={() => { if (confirm(`Xoá số liệu tài khoản ${a.login} khỏi app? Tài khoản MT5 không bị ảnh hưởng.`)) run('xoa', () => api(`/mt5-live/${a.login}`, { method: 'DELETE' }).then(reload)); }} className="ml-auto grid h-11 w-11 shrink-0 place-items-center text-gray-500 hover:text-red-400" aria-label={`Xoá tài khoản ${a.login} khỏi app`}><Icon name="trash" className="h-[1.125rem] w-[1.125rem]" /></button></li>
          ))}
        </ul>
        <p className="mt-2 text-sm"><Link href="/accounts" className="link">Xem số dư và lệnh</Link></p>
      </Box>}
      {m.hasKey && <Box title="Báo qua Telegram">
        <Switch on={m.offlineAlert} busy={!!busy} onChange={(offlineAlert) => save({ offlineAlert })} label="Báo khi MT5 mất kết nối lúc còn lệnh mở" />
        <form className="mt-3 border-t border-border pt-3" onSubmit={(e) => { e.preventDefault(); save({ lossPct: Number(pct.replace(',', '.')) }); }}>
          <label className="block text-sm text-gray-300">Báo khi lỗ trong ngày chạm mức (%)
            <span className="mt-1 flex max-w-xs gap-2"><input className="input" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} /><button className="btn-line" disabled={!!busy}>Lưu</button></span></label>
          <p className="mt-2 text-xs text-gray-500">Tính cả lệnh đã chốt và đang thả nổi. Nhập 0 để tắt.</p>
        </form>
      </Box>}
      {(error || ok) && <p role={error ? 'alert' : 'status'} className={`text-sm ${error ? 'text-red-400' : 'text-emerald-300'}`}>{error || 'Đã lưu'}</p>}
      {m.accounts.length ? <details className="card"><summary className="cursor-pointer text-sm text-gray-300">Nối thêm tài khoản hoặc đổi key</summary><div className="mt-4"><Mt5Setup hasKey={m.hasKey} onKey={reload} /></div></details>
        : <Box><p className="mb-5 text-sm leading-relaxed text-gray-400">Nối để xem số dư, lệnh mở và lãi lỗ ngay trên điện thoại. App chỉ xem, không đặt hay đóng lệnh. <Link href="/accounts" className="link">Xem thử với số liệu mẫu</Link></p><Mt5Setup hasKey={m.hasKey} onKey={reload} /></Box>}
    </>
  );
}

function Money({ reload }: Part) {
  const load = useLoad<Today>('/daily'), [d, setD] = useState<Today | null>(null);
  return <Box><p className="mb-4 text-sm leading-relaxed text-gray-400">App dùng hai số này để tính khối lượng lệnh ở trang Hôm nay.</p><Loaded load={load}>{(x) => <Capital d={d ?? x} onChange={(n) => { setD(n); reload(); }} />}</Loaded></Box>;
}

function Safety({ s }: Part) {
  return (
    <>
      <Box><SecurityCard s={s.security} /></Box>
      <Box title="Trên máy này"><p className="text-sm leading-relaxed text-gray-400">Đăng xuất sẽ xoá phiên đăng nhập và đoạn chat với AI đang lưu trên máy này.</p><button onClick={logout} className="btn-line mt-3"><Icon name="leave" className="h-4 w-4" />Đăng xuất</button></Box>
    </>
  );
}

function Errors({ s }: Part) {
  const { lines, total } = s.errors, [all, setAll] = useState(false), shown = all ? lines : lines.slice(0, 12), v = s.server;
  return (
    <>
      <Box title="Máy chủ">
        <dl className="-my-1 divide-y divide-border">
          <Field label="Phiên bản">{v.version}</Field>
          <Field label="Chạy liên tục" hint={`từ ${stamp(v.since)}`}>{left(s.now - v.since)}</Field>
          <Field label="Bộ nhớ" tone={v.ramMB > v.ramLimit * 0.85 ? 'warn' : undefined}>{num(v.ramMB)}/{num(v.ramLimit)} MB</Field>
        </dl>
      </Box>
      <Box title="Lỗi và cảnh báo từ lúc khởi động">
        {lines.length ? <>
          <ul className="-my-1 divide-y divide-border">
            {shown.map((l) => (
              <li key={`${l.where}${l.first}${l.text}`} className="flex gap-3 py-2.5 text-sm">
                <span className="flex h-5 items-center"><Dot tone={l.level === 'LOI' ? 'bad' : 'warn'} /></span>
                <div className="min-w-0"><p className="leading-relaxed text-gray-200 [overflow-wrap:anywhere]">{l.text}</p><p className="mt-0.5 text-xs text-gray-500">{l.where}, {l.count > 1 ? `${num(l.count)} lần, gần nhất lúc ${stamp(l.at)}` : `lúc ${stamp(l.at)}`}</p></div>
              </li>
            ))}
          </ul>
          {!all && lines.length > shown.length && <button onClick={() => setAll(true)} className="mt-2 flex min-h-[2.75rem] items-center gap-1.5 text-sm text-accent"><Icon name="down" className="h-4 w-4" />Xem cả {lines.length} loại</button>}
        </> : <p className="text-sm text-gray-400">Chưa có lỗi hay cảnh báo nào{total ? ' đáng ghi' : ''}.</p>}
        <p className="mt-3 text-xs leading-relaxed text-gray-500">Đây là nhật ký kỹ thuật, máy chủ khởi động lại thì ghi từ đầu. Khoá, mật khẩu và email đã được xoá khỏi từng dòng. Sự cố ảnh hưởng tới bạn nằm ở <Link href="/monitor" className="link">Giám sát</Link>.</p>
      </Box>
    </>
  );
}

export const PARTS: Record<SectionId, (p: Part) => ReactNode> = { nguon: Sources, ai: Ai, agent: Agent, telegram: Telegram, mt5: Mt5, von: Money, 'bao-mat': Safety, loi: Errors };
