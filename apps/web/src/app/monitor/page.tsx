'use client';
import Link from 'next/link';
import { useState } from 'react';
import AppShell from '@/components/AppShell';
import { Dot, Icon, Loaded, Meter, Panel, Skeleton, Switch } from '@/components/ui';
import { api } from '@/lib/api';
import { hm, num } from '@/lib/daily';
import { stamp } from '@/lib/market';
import { Event, Overview, summary } from '@/lib/monitor';
import { Load, useLoad } from '@/lib/useLoad';

const TONE = { good: 'text-gray-50', warn: 'text-amber-300', bad: 'text-red-300', idle: 'text-gray-50' } as const;
const WHERE: Record<string, [string, string]> = { 'phien-my': ['/today', 'lệnh'], 'bien-do': ['/models', 'phiên'], 'nhan-dinh': ['/history', 'phiên'] };

export default function MonitorPage() {
  const load = useLoad<Overview>('/monitor', 60), sum = load.data && summary(load.data);
  return (
    <AppShell>
      <div className="mx-auto max-w-7xl">
        <header>
          <h1 className="text-2xl font-bold tracking-tight">Giám sát</h1>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-gray-400">App tự canh sáu chuyện mỗi phút. Có sự cố thì ghi vào sổ và nhắn Telegram đúng một lần.</p>
        </header>
        <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 space-y-4">
            <section className="card" aria-label="Tình hình lúc này">
              <Loaded load={load} skeleton={<div className="space-y-4"><Skeleton className="h-7 w-3/5" />{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10" />)}</div>}>
                {(o) => <>
                  <h2 className={`text-xl font-bold leading-snug tracking-tight ${TONE[sum!.tone]}`} aria-live="polite">{sum!.title}</h2>
                  <p className="mt-1 text-sm text-gray-400">{o.at ? `Xem lần cuối lúc ${hm(o.at)}.` : 'Máy chủ vừa khởi động, lượt canh đầu tiên bắt đầu sau vài phút.'}</p>
                  <ul className="mt-3 divide-y divide-border">
                    {o.areas.map((a) => (
                      <li key={a.id} className="flex gap-3 py-3 text-sm leading-relaxed">
                        <span className="flex h-[1.4rem] items-center"><Dot tone={a.tone} /></span>
                        <div className="min-w-0"><p className="font-medium text-gray-100">{a.name}</p><p className={`break-words ${a.tone === 'bad' ? 'text-red-300' : a.tone === 'warn' ? 'text-amber-300' : 'text-gray-300'}`}>{a.text}</p><p className="mt-0.5 text-xs text-gray-500">{a.rule}</p></div>
                      </li>
                    ))}
                  </ul>
                </>}
              </Loaded>
            </section>
            <Events load={load} />
          </div>
          {load.data && <div className="min-w-0 space-y-4">
            <Brakes o={load.data} />
            <Accounts o={load.data} />
            <Tell o={load.data} reload={load.reload} />
          </div>}
        </div>
      </div>
    </AppShell>
  );
}

/** Mô hình nào đang chạy thật tới đâu, đã đủ số lần để phanh có hiệu lực chưa */
function Brakes({ o }: { o: Overview }) {
  return (
    <Panel title="Phanh" icon="scale">
      {o.models.length ? (
        <ul className="-my-1 divide-y divide-border">
          {o.models.map((m) => {
            const [href, unit] = WHERE[m.id] ?? ['/models', 'lần'], left = m.min - m.n;
            return (
              <li key={m.id} className="py-3 text-sm">
                <p className="flex items-center gap-2"><Dot tone={m.stop ? 'bad' : left > 0 ? 'idle' : 'good'} /><Link href={href} className="font-medium text-gray-100 underline-offset-4 hover:underline">{m.name}</Link><span className="ml-auto tabular-nums text-gray-400">{m.stop ? 'Đã ngừng' : `${num(m.n)} ${unit}`}</span></p>
                {m.why ? <p className="mt-1 leading-relaxed text-red-300">{m.why}</p>
                  : left > 0 ? <><p className="mb-2 mt-1 leading-relaxed text-gray-400">Thêm {left} {unit} nữa mới đủ để xét.</p><Meter part={m.n / m.min} label={`${m.name}: ${m.n} trên ${m.min} ${unit}`} /></>
                  : <p className="mt-1 leading-relaxed text-gray-400">Kết quả còn trong mức chấp nhận được.</p>}
              </li>
            );
          })}
        </ul>
      ) : <p className="text-sm text-gray-400">Chưa xem lượt nào từ lúc khởi động.</p>}
    </Panel>
  );
}

function Accounts({ o }: { o: Overview }) {
  return (
    <Panel title="Sụt vốn từ đỉnh" icon="pulse" side={<Link href="/accounts" className="text-accent underline-offset-4 hover:underline">Tài khoản</Link>}>
      {o.accounts.length ? (
        <ul className="space-y-4">
          {o.accounts.map((a) => (
            <li key={a.login} className="text-sm">
              <p className="mb-2 flex justify-between gap-3"><span className="min-w-0 truncate text-gray-200">{a.login}{a.demo && ' (demo)'}</span><span className={`tabular-nums ${a.open ? 'font-medium text-red-300' : 'text-gray-300'}`}>{num(a.pct, 1)}%</span></p>
              <Meter part={a.pct / a.limit} label={`Tài khoản ${a.login} sụt ${a.pct}%, mức báo ${a.limit}%`} />
              <p className="mt-1.5 text-xs text-gray-500">Báo ở mức {a.limit}%. Số liệu lúc {stamp(a.at)}.</p>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm leading-relaxed text-gray-400">Chưa nối tài khoản MT5 nào. Nối ở trang Tài khoản thì app canh được mức sụt vốn.</p>}
    </Panel>
  );
}

function Tell({ o, reload }: { o: Overview; reload: () => void }) {
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const set = async (alerts: boolean) => { setBusy(true); setMsg(''); try { await api('/daily/prefs', { method: 'POST', body: JSON.stringify({ alerts }) }); } catch (e: any) { setMsg(`Chưa đổi được: ${e.message}`); } finally { setBusy(false); reload(); } };
  return (
    <Panel title="Nhắn Telegram" icon="alert">
      {!o.telegram.linked && <p className="mb-2 text-sm leading-relaxed text-amber-300">Bạn chưa nối Telegram nên app chưa nhắn được. Nối ở trang AI Trader, mục Setup lệnh.</p>}
      <Switch on={o.telegram.on} busy={busy} onChange={set} label="Nhắn khi có sự cố" hint="Từ nửa đêm tới 7 giờ sáng chỉ nhắn chuyện nặng. Tắt ở đây không ảnh hưởng tin báo lệnh." />
      {msg && <p role="alert" className="mt-2 text-sm text-red-400">{msg}</p>}
    </Panel>
  );
}

const at = (iso: string) => stamp(Date.parse(iso) / 1000);
const state = (e: Event) => (e.code === 'NEN_NGAY' ? (e.resolvedAt ? 'Đã lấp đủ' : 'Chưa lấp được') : `${at(e.firstAt)}${e.resolvedAt ? `, hết lúc ${at(e.resolvedAt)}` : ', chưa hết'}`);
function Events({ load }: { load: Load<Overview> }) {
  const [all, setAll] = useState(false);
  return (
    <Panel title="Sổ sự cố" icon="clock">
      <Loaded load={load} empty={(o) => !o.events.length && 'Chưa ghi nhận sự cố nào.'}>
        {(o) => <>
          <ul className="-my-1 divide-y divide-border">
            {o.events.slice(0, all ? undefined : 8).map((e) => (
              <li key={e.id} className="flex gap-3 py-2.5 text-sm">
                <span className="flex h-5 items-center"><Dot tone={e.resolvedAt ? 'idle' : e.level === 'NANG' ? 'bad' : e.level === 'CANH_BAO' ? 'warn' : 'idle'} /></span>
                <div className="min-w-0"><p className="break-words leading-relaxed text-gray-200">{e.text}</p><p className="mt-0.5 text-xs text-gray-500">{state(e)}{e.sent && '. Đã nhắn Telegram'}</p></div>
              </li>
            ))}
          </ul>
          {!all && o.events.length > 8 && <button onClick={() => setAll(true)} className="mt-2 flex min-h-[2.75rem] items-center gap-1.5 text-sm text-accent hover:underline"><Icon name="down" className="h-4 w-4" />Xem cả {o.events.length} sự cố</button>}
        </>}
      </Loaded>
    </Panel>
  );
}
