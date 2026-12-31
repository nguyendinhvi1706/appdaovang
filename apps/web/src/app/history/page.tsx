'use client';
import { useState } from 'react';
import AppShell from '@/components/AppShell';
import { Body } from '@/components/DayReport';
import { LeanIcon } from '@/components/Reading';
import RunLog from '@/components/RunLog';
import { Dot, Icon, Loaded, Panel, Segmented, Skeleton } from '@/components/ui';
import type { SavedReport } from '@/lib/agents';
import { api, download } from '@/lib/api';
import { num, px } from '@/lib/daily';
import { After, AFTER, ENOUGH, Hits, Line, monthName, move, Overview, Page, pct, retOf, Tally, versionName } from '@/lib/history';
import { stamp } from '@/lib/market';
import { useLoad } from '@/lib/useLoad';

export default function HistoryPage() {
  const load = useLoad<Overview>('/agents/history', 300), [n, setN] = useState<After>(5);
  return (
    <AppShell>
      <div className="mx-auto max-w-7xl">
        <header>
          <h1 className="text-2xl font-bold tracking-tight">Lịch sử</h1>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-gray-400">Mọi báo cáo đã viết, và giá thật sự đi đâu sau 1, 3, 5 phiên. Báo cáo chỉ tả tình hình chứ không phải tín hiệu vào lệnh, nên chỗ này để biết nên tin phần nghiêng tăng hay giảm tới đâu.</p>
        </header>
        <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
          {/* Điện thoại: tỷ lệ đúng, rồi các báo cáo, bảng chi tiết để cuối. Máy tính: bảng nằm cột phải. */}
          <div className="contents min-w-0 lg:order-2 lg:block lg:space-y-4">
            <section className="card order-1 min-w-0" aria-label="Tỷ lệ đúng">
              <Loaded load={load} skeleton={<div className="space-y-4"><Skeleton className="h-10" /><Skeleton className="h-12 w-32" /><Skeleton /><Skeleton className="h-4 w-4/5" /></div>}>
                {(o) => <>
                  <Segmented label="Chấm sau" value={String(n)} options={AFTER.map((x) => [String(x), `Sau ${x} phiên`] as const)} onChange={(v) => setN(+v as After)} />
                  <Rate t={o.all} n={n} />
                  {o.brake.stop && <p role="status" className="mt-3 text-sm leading-relaxed text-red-300">Phần nhận định đang bị phanh vì đoán sai nhiều hơn hẳn đoán đúng.</p>}
                </>}
              </Loaded>
            </section>
            {load.data && load.data.total > 0 && <div className="order-3 min-w-0 space-y-4">
              <Table title="Theo tháng" rows={load.data.months} name={monthName} n={n} />
              <Table title="Theo phiên bản AI" rows={load.data.versions} name={versionName} n={n} />
              <How />
            </div>}
          </div>
          <Panel title="Các báo cáo" icon="clock" className="order-2 min-w-0 lg:order-1" side={load.data ? `${num(load.data.total)} bài` : undefined}>
            <Loaded load={load} empty={(o) => !o.total && 'Chưa có báo cáo nào. Các agent viết báo cáo lúc 13:30 và 21:00 mỗi ngày giao dịch.'}>{(o) => <List o={o} />}</Loaded>
          </Panel>
        </div>
      </div>
    </AppShell>
  );
}

/** Tỷ lệ đúng hướng, luôn đứng cạnh sai số và cách đoán đơn giản nhất */
function Rate({ t, n }: { t: Tally; n: After }) {
  const h = t.after[n];
  if (!h.n) return <><p className="mt-4 text-lg font-semibold text-gray-100">Chưa có báo cáo nào tới hạn chấm</p><p className="mt-1 text-sm leading-relaxed text-gray-400">{t.leaning ? `${t.leaning} phiên có nhận định nghiêng về một bên, đang đợi đủ ${n} phiên.` : 'Các báo cáo tới nay đều chưa nghiêng về bên nào, nên không có gì để chấm đúng sai.'}</p></>;
  return (
    <>
      <p className="mt-4 text-sm text-gray-300">Đoán đúng hướng</p>
      <p className="text-4xl font-bold tracking-tight tabular-nums text-gray-50">{h.right}<span className="text-2xl font-semibold text-gray-400"> trên {h.n} phiên</span></p>
      <Bar h={h} />
      <p className="mt-3 text-sm leading-relaxed text-gray-300">Lúc nào cũng đoán tăng thì đúng {h.up} trên {h.n}.</p>
      <p className="mt-1 text-sm leading-relaxed text-gray-400">{h.n < ENOUGH ? `Còn quá ít để kết luận, tỷ lệ này có thể lệch tới ${h.err} điểm phần trăm. Cần chừng ${ENOUGH} phiên.` : `Tỷ lệ này có thể lệch khoảng ${h.err} điểm phần trăm.`}</p>
    </>
  );
}
/** Vạch vàng là tỷ lệ đúng, đoạn mờ là khoảng sai số, vạch xám ở giữa là tung đồng xu */
function Bar({ h }: { h: Hits }) {
  const p = (100 * h.right) / h.n, lo = Math.max(0, p - h.err!), hi = Math.min(100, p + h.err!);
  return (
    <div className="mt-3" role="img" aria-label={`Đúng ${pct(h)}, có thể nằm trong khoảng ${num(lo)}% đến ${num(hi)}%. Tung đồng xu là 50%.`}>
      <div className="relative h-3 rounded-full bg-surface">
        <span className="absolute inset-y-0 rounded-full bg-accent/30" style={{ left: `${lo}%`, right: `${100 - hi}%` }} />
        <span className="absolute -inset-y-1 left-1/2 w-px bg-gray-400" />
        <span className="absolute -inset-y-1 w-[3px] -translate-x-1/2 rounded bg-accent ring-2 ring-panel" style={{ left: `${Math.min(99.2, Math.max(0.8, p))}%` }} />
      </div>
      <div className="mt-2 flex justify-between text-xs tabular-nums text-gray-400" aria-hidden="true"><span>0%</span><span>50%, tung đồng xu</span><span>100%</span></div>
    </div>
  );
}

function Table({ title, rows, name, n }: { title: string; rows: (Tally & { key: string })[]; name: (k: string) => string; n: After }) {
  return (
    <Panel title={title} icon="table">
      <table className="w-full text-sm tabular-nums">
        <thead><tr className="border-b border-border text-xs text-gray-500"><th scope="col" className="pb-2 text-left font-normal"><span className="sr-only">{title}</span></th><th scope="col" className="pb-2 pl-3 text-right font-normal">Báo cáo</th><th scope="col" className="pb-2 pl-3 text-right font-normal">Đúng</th><th scope="col" className="pb-2 pl-3 text-right font-normal">Luôn đoán tăng</th></tr></thead>
        <tbody className="divide-y divide-border">
          {rows.map((r) => { const h = r.after[n]; return (
            <tr key={r.key}><th scope="row" className="break-words py-2.5 text-left font-normal leading-snug text-gray-200">{name(r.key)}</th><td className="py-2.5 pl-3 text-right text-gray-400">{r.reports}</td><td className="whitespace-nowrap py-2.5 pl-3 text-right font-medium text-gray-100">{h.n ? `${h.right}/${h.n}` : <span className="font-normal text-gray-500">chưa có</span>}</td><td className="whitespace-nowrap py-2.5 pl-3 text-right text-gray-400">{h.n ? `${h.up}/${h.n}` : ''}</td></tr>
          ); })}
        </tbody>
      </table>
    </Panel>
  );
}

function How() {
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const save = async () => { setBusy(true); setMsg(''); try { await download('/agents/history/csv', 'lich-su-bao-cao.csv'); } catch (e: any) { setMsg(e.message); } finally { setBusy(false); } };
  return (
    <Panel title="Cách chấm" icon="scale">
      <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-gray-400 marker:text-gray-500">
        <li>Lấy giá lúc viết so với giá đúng giờ đó 1, 3 và 5 phiên sau. Báo cáo viết lúc nghỉ thì so theo giá đóng cửa.</li>
        <li>Nói nghiêng tăng mà giá cao hơn là đúng hướng, nghiêng giảm cũng vậy. Không nghiêng về bên nào thì không chấm.</li>
        <li>Một phiên có nhiều báo cáo thì chỉ tính bài đầu tiên, vì các bài sau gần như cùng một chuyện.</li>
      </ul>
      <button onClick={save} disabled={busy} className="mt-4 flex min-h-[2.75rem] items-center gap-2 rounded-lg border border-border px-4 text-sm hover:border-accent disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"><Icon name="save" className="h-4 w-4" />Tải CSV mọi báo cáo</button>
      {msg && <p role="alert" className="mt-2 text-sm text-red-400">{msg}</p>}
    </Panel>
  );
}

function List({ o }: { o: Overview }) {
  const [extra, setExtra] = useState<Page | null>(null), [open, setOpen] = useState<string | null>(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const rows = [...o.rows, ...(extra?.rows ?? []).filter((x) => !o.rows.some((r) => r.id === x.id))], more = extra ? extra.more : o.more;
  const next = async () => { setBusy(true); setMsg(''); try { const p = await api<Page>(`/agents/history?before=${rows[rows.length - 1].id}`); setExtra((e) => ({ rows: [...(e?.rows ?? []), ...p.rows], more: p.more })); } catch (e: any) { setMsg(e.message); } finally { setBusy(false); } };
  return (
    <>
      <ul className="-my-1 divide-y divide-border">
        {rows.map((l) => {
          const on = open === l.id;
          return (
            <li key={l.id}>
              <button aria-expanded={on} onClick={() => setOpen(on ? null : l.id)} className="flex min-h-[3.5rem] w-full items-center gap-3 py-2.5 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                <LeanIcon lean={l.lean} />
                <span className="min-w-0 flex-1"><span className="block tabular-nums text-gray-100">{stamp(l.asOf)}, giá {px(l.price)}</span><span className="block text-gray-400">{l.text}</span></span>
                <Result l={l} />
                <Icon name="chevron" className={`h-4 w-4 shrink-0 text-gray-500 transition-transform ${on ? 'rotate-90' : ''}`} />
              </button>
              {on && <Detail l={l} now={o.now} />}
            </li>
          );
        })}
      </ul>
      {more && <button onClick={next} disabled={busy} className="mt-3 min-h-[2.75rem] w-full rounded-lg border border-border text-sm hover:border-accent disabled:opacity-60">{busy ? 'Đang tải' : 'Xem báo cáo cũ hơn'}</button>}
      {msg && <p role="alert" className="mt-2 text-sm text-red-400">{msg}</p>}
    </>
  );
}
function Result({ l }: { l: Line }) {
  if (l.outcome === 'DUNG' || l.outcome === 'SAI') { const ok = l.outcome === 'DUNG'; return <span className={`flex shrink-0 items-center gap-1 font-medium ${ok ? 'text-emerald-400' : 'text-red-400'}`}><Icon name={ok ? 'check' : 'cross'} className="h-4 w-4" />{ok ? 'Đúng' : 'Sai'}</span>; }
  return <span className="shrink-0 text-gray-500">{l.outcome === 'THIEU_NEN' ? 'Thiếu nến' : l.outcome || !l.lean ? 'Không chấm' : 'Đang đợi'}</span>;
}

/** Giá đã đi đâu, rồi tới nội dung bài và số liệu đầu vào của lượt đó */
function Detail({ l, now }: { l: Line; now: number }) {
  const load = useLoad<SavedReport>(`/agents/reports/${l.id}`), [log, setLog] = useState(false);
  return (
    <div className="space-y-4 pb-5 pt-1">
      <dl className="grid grid-cols-3 divide-x divide-border rounded-lg border border-border bg-surface/60 py-2.5 text-center text-sm">
        {l.due.map((d) => { const v = retOf(l, d.n), ok = v != null && l.lean ? l.lean * v > 0 : null; return (
          <div key={d.n} className="px-1"><dt className="text-xs text-gray-400">Sau {d.n} phiên</dt><dd className={`mt-0.5 font-semibold tabular-nums ${ok == null ? 'text-gray-200' : ok ? 'text-emerald-400' : 'text-red-400'}`}>{v != null ? move(v) : <span className="font-normal text-gray-500">{now > d.close ? 'thiếu nến' : stamp(d.at)}</span>}</dd></div>
        ); })}
      </dl>
      {!l.counted && <p className="text-sm leading-relaxed text-gray-400">Phiên này đã có một báo cáo viết trước, nên bài này không tính vào tỷ lệ đúng.</p>}
      <Loaded load={load}>{(r) => <Body r={r.body} />}</Loaded>
      <p className="flex items-center gap-2 text-sm text-gray-400"><Dot tone={l.verdict === 'DAT' ? 'good' : 'warn'} />{versionName(`${l.version}|${l.model}`)}</p>
      {l.runId && <div>
        <button aria-expanded={log} onClick={() => setLog(!log)} className="flex min-h-[2.75rem] items-center gap-1.5 text-sm text-gray-300 hover:text-gray-100"><Icon name="chevron" className={`h-4 w-4 transition-transform ${log ? 'rotate-90' : ''}`} />Số liệu đầu vào và từng bước đã chạy</button>
        {log && <div className="mt-2"><RunLog id={l.runId} /></div>}
      </div>}
    </div>
  );
}
