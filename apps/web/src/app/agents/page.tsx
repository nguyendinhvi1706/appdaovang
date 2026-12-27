'use client';
import { useState } from 'react';
import AppShell from '@/components/AppShell';
import { Conflicts, Findings, Ladder, LeanIcon, Verdict } from '@/components/Reading';
import { Dot, Icon, Loaded, Panel, Skeleton, Switch } from '@/components/ui';
import { Check, Finding, Issue, leanWord, LEVEL, Overview, Point, Run, seconds, Step, STEP, TRIGGER, VERDICT, whyNot } from '@/lib/agents';
import { api } from '@/lib/api';
import { dayName, hm, num } from '@/lib/daily';
import { fullDate, stamp } from '@/lib/market';
import { Load, useLoad } from '@/lib/useLoad';

export default function AgentsPage() {
  const [fast, setFast] = useState(false), load = useLoad<Overview>('/agents', fast ? 2 : 60), o = load.data;
  const [open, setOpen] = useState<Finding['id'] | null>(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const send = async (path: string, body?: object) => {
    setBusy(true); setMsg('');
    try { await api(path, { method: 'POST', ...(body ? { body: JSON.stringify(body) } : {}) }); } catch (e: any) { setMsg(e.message); } finally { setBusy(false); load.reload(); }
  };
  if (!!o?.running !== fast) setFast(!!o?.running); // đang chạy thì hỏi mỗi 2 giây, xong thì mỗi phút
  const pick = (id: Finding['id']) => { setOpen(id); requestAnimationFrame(() => document.getElementById(`y-${id}`)?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })); };
  // Điện thoại: bảng điều khiển nằm tận cuối trang, nên có thêm một nút chạy gọn ngay trên kết luận
  const quick = o && !whyNot(o, hm) && (
    <button onClick={() => send('/agents/run')} disabled={busy || !!o.running} className="flex min-h-[2.5rem] shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 text-sm text-gray-200 disabled:text-gray-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent lg:hidden">
      <Icon name="refresh" className={`h-4 w-4 ${o.running ? 'animate-spin motion-reduce:animate-none' : ''}`} />{o.running ? 'Đang chạy' : 'Chạy lại'}
    </button>
  );
  return (
    <AppShell>
      <div className="mx-auto max-w-7xl">
        <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h1 className="text-2xl font-bold tracking-tight">Agent</h1>
          {o && <span className="text-sm text-gray-400">{o.running ? 'Đang chạy' : o.off ? 'Đang tắt' : o.next ? `Lượt kế tiếp ${hm(o.next)} ${dayName(o.next).toLowerCase()}` : ''}</span>}
          <p className="w-full text-sm leading-relaxed text-gray-400">Năm agent đọc giá, vĩ mô và tin tức vào 13:30 và 21:00 mỗi ngày giao dịch, rồi viết báo cáo cho trang Hôm nay. Chúng không đặt lệnh và không nối tới bot.</p>
        </header>
        <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 space-y-4">
            {o?.latest ? <>
              {load.error && <p role="status" className="text-sm text-amber-300">Mất kết nối máy chủ, đang hiện kết quả đã tải trước đó.</p>}
              {msg && <p role="alert" className="text-sm text-red-400 lg:hidden">{msg}</p>}
              <Verdict d={o.latest} measured={o.measured} onPick={pick} action={quick} />
              {o.latest.validation.verdict !== 'CHAN' && <>
                <Findings findings={o.latest.analysis.findings} open={open} onToggle={setOpen} />
                <Conflicts a={o.latest.analysis} />
                <Ladder a={o.latest.analysis} />
              </>}
            </> : <section className="card" aria-label="Kết luận"><Loaded load={load} skeleton={<Blank />} empty={() => 'Chưa có lượt nào chạy xong. Lượt đầu tự chạy sau khi máy chủ khởi động khoảng một phút, hoặc bấm Chạy ngay.'}>{() => null}</Loaded></section>}
          </div>
          <div className="min-w-0 space-y-4">
            <Control load={load} busy={busy} msg={msg} send={send} />
            <Runs load={load} />
          </div>
        </div>
      </div>
    </AppShell>
  );
}
const Blank = () => <div className="space-y-4"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-8 w-4/5" /><Skeleton className="h-16" /><Skeleton className="h-4 w-2/3" /></div>;

/** Năm agent: việc của từng cái, lần chạy gần nhất ra sao, nút chạy tay và công tắc */
function Control({ load, busy, msg, send }: { load: Load<Overview>; busy: boolean; msg: string; send: (path: string, body?: object) => void }) {
  return (
    <Panel title="Năm agent" icon="steps">
      <Loaded load={load}>
        {(o) => {
          const no = whyNot(o, hm), left = o.manual.limit - o.manual.used, at = o.running ? o.agents.findIndex((a) => a.id === o.running!.agent) : -1;
          return (
            <>
              <ol className="-my-1 divide-y divide-border">
                {o.agents.map((a, i) => {
                  const now = o.running ? (i < o.running.done ? 'done' : i === at ? 'now' : 'wait') : null, last = a.last;
                  return (
                    <li key={a.id} className="flex gap-3 py-3">
                      <span className="flex h-5 items-center">{now === 'now' ? <span className="h-2 w-2 animate-pulse rounded-full bg-accent motion-reduce:animate-none" aria-hidden="true" /> : <Dot tone={now === 'wait' ? 'idle' : now === 'done' ? 'good' : last ? STEP[last.status].tone : 'idle'} />}</span>
                      <div className="min-w-0 flex-1 text-sm">
                        <p className="flex justify-between gap-3"><span className="font-medium text-gray-100">{a.name}</span><span className="shrink-0 tabular-nums text-gray-400">{now === 'now' ? 'đang chạy' : now === 'wait' ? 'đang chờ' : last ? seconds(last.ms) : ''}</span></p>
                        <p className="mt-0.5 leading-relaxed text-gray-400">{a.task}</p>
                        {!now && last && <Issues list={last.issues} />}
                      </div>
                    </li>
                  );
                })}
              </ol>
              <button onClick={() => send('/agents/run')} disabled={busy || !!o.running || !!no} className="btn mt-3 flex min-h-[2.75rem] w-full items-center justify-center gap-2"><Icon name="play" className="h-4 w-4" />{o.running ? 'Đang chạy' : 'Chạy ngay'}</button>
              <p className="mt-2 text-xs leading-relaxed text-gray-500">{no ?? `Còn ${left} lượt bấm tay hôm nay. Lượt theo lịch không tính vào đây.`} {o.ai.closed ? `Lúc này không gọi AI được: ${o.ai.closed}. Báo cáo do code viết.` : `Các agent đã gọi AI ${o.ai.used} trên ${o.ai.limit} lần hôm nay.`}</p>
              <div className="mt-3 border-t border-border pt-2"><Switch on={!o.off} busy={busy} onChange={(on) => send('/agents/switch', { on })} label="Cho agent chạy" hint={o.off ? 'Đang tắt. Kết quả cũ vẫn còn để xem.' : 'Tắt thì không chạy theo lịch và không bấm tay được. Các trang khác không đổi.'} /></div>
              {msg && <p role="alert" className={`mt-2 text-sm text-red-400 ${o.latest ? 'hidden lg:block' : ''}`}>{msg}</p>}
            </>
          );
        }}
      </Loaded>
    </Panel>
  );
}
const Issues = ({ list }: { list: Issue[] }) => (list.length ? <ul className="mt-1.5 space-y-1">{list.map((i) => <li key={i.code} className={`leading-relaxed ${i.level === 'CHAN' ? 'text-red-300' : i.level === 'CANH_BAO' ? 'text-amber-300' : 'text-gray-400'}`}>{i.text}</li>)}</ul> : null);

/** Các lượt gần đây, mở từng lượt để xem nhật ký từng bước */
function Runs({ load }: { load: Load<Overview> }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Panel title="Các lượt chạy" icon="clock">
      <Loaded load={load} empty={(o) => !o.runs.length && 'Chưa có lượt nào.'}>
        {(o) => (
          <ul className="-my-1 divide-y divide-border">
            {o.runs.map((r) => {
              const on = open === r.id;
              return (
                <li key={r.id}>
                  <button aria-expanded={on} onClick={() => setOpen(on ? null : r.id)} disabled={r.status === 'CHAY'} className="flex min-h-[3.25rem] w-full items-center gap-3 py-2 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                    {r.status === 'XONG' && r.verdict !== 'CHAN' ? <LeanIcon lean={r.lean} /> : <span className="flex w-4 justify-center"><Dot tone={r.status === 'LOI' || r.verdict === 'CHAN' ? 'bad' : 'idle'} /></span>}
                    <span className="min-w-0 flex-1"><span className="block tabular-nums text-gray-100">{stamp(Date.parse(r.startedAt) / 1000)}</span><span className="block truncate text-gray-400">{line(r)}</span></span>
                    <Icon name="chevron" className={`h-4 w-4 shrink-0 text-gray-500 transition-transform ${on ? 'rotate-90' : ''}`} />
                  </button>
                  {on && <RunLog id={r.id} />}
                </li>
              );
            })}
          </ul>
        )}
      </Loaded>
    </Panel>
  );
}
const line = (r: Run) => (r.status === 'CHAY' ? 'Đang chạy' : r.status === 'LOI' ? `Lỗi, ${TRIGGER[r.trigger]}` : `${VERDICT[r.verdict ?? 'DAT'].text}, ${leanWord(r.lean)}, ${TRIGGER[r.trigger]}`);

function RunLog({ id }: { id: string }) {
  const load = useLoad<{ run: Run; steps: Step[] }>(`/agents/runs/${id}`);
  return (
    <div className="pb-4 text-sm">
      <Loaded load={load}>
        {({ run, steps }) => (
          <>
            {run.error && <p className="mb-3 break-words text-red-300">{run.error}</p>}
            <ol className="space-y-4 border-l border-border pl-4">
              {steps.map((s) => (
                <li key={s.n} className="relative">
                  <span className="absolute -left-[1.3125rem] top-0 flex h-5 items-center"><span className="flex rounded-full ring-4 ring-panel"><Dot tone={STEP[s.status].tone} /></span></span>
                  <p className="font-medium text-gray-100">{nameOf(s)}<span className="ml-2 font-normal text-gray-400">{STEP[s.status].text}{s.status !== 'BO_QUA' && `, ${seconds(s.ms)}`}{s.attempts > 1 && `, thử ${s.attempts} lần`}</span></p>
                  <Told s={s} />
                  <Issues list={s.agent === 'validation' ? [] : s.issues} />
                  {s.error && <p className="mt-1.5 break-words text-red-300">{s.error}</p>}
                </li>
              ))}
            </ol>
            <p className="mt-4 text-xs text-gray-500">Bản code {run.version}. {steps.some((s) => s.calls) ? `Gọi AI ${steps.reduce((a, s) => a + s.calls, 0)} lần, ${num(steps.reduce((a, s) => a + s.tokens, 0))} token.` : 'Không gọi AI.'}</p>
          </>
        )}
      </Loaded>
    </div>
  );
}
const NAMES: Record<string, string> = { data: 'Dữ liệu', technical: 'Phân tích', research: 'Tin tức', validation: 'Kiểm tra số liệu', report: 'Báo cáo' };
const nameOf = (s: Step) => (s.input?.stage === 'bao-cao' ? 'Kiểm tra báo cáo' : NAMES[s.agent] ?? s.agent);

/** Mỗi agent nhận gì và trả gì, viết thành câu */
function Told({ s }: { s: Step }) {
  const o = s.output, cls = 'mt-1 space-y-1 leading-relaxed text-gray-400';
  if (!o) return null;
  if (s.agent === 'data') return (
    <ul className={cls}>
      <li>Nến tới {stamp(o.at)}{o.score != null && `, đủ và sạch ${num(o.score, o.score % 1 ? 1 : 0)}%`}</li>
      <li>{Object.entries<any>(o.bars).map(([tf, b]) => `${tf.replace(/(\d+)(\w)/, (_, n, u) => `${u.toUpperCase()}${n}`)} ${num(b.n)}`).join(', ')} nến, mã đối chiếu <span className="break-all">{o.print}</span></li>
      {o.macro ? <li>{[o.macro.real10 && `lợi suất tới ${fullDate(Date.parse(o.macro.real10.date) / 1000).slice(0, 5)}`, o.macro.dxy && `đô la ${o.macro.dxy.value.toFixed(2)}`, `${o.macro.upcoming} tin lớn sắp ra`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase())}</li> : <li>Không có vĩ mô</li>}
    </ul>
  );
  if (s.agent === 'technical') return <ul className={cls}><li>{o.text}, mức chắc chắn {LEVEL[o.level as Run['level'] & string].toLowerCase()}</li><li>{o.why}</li><li>{o.conflicts.length ? `${o.conflicts.length} chỗ ngược nhau` : 'Không có chỗ ngược nhau'}</li></ul>;
  if (s.agent === 'research') {
    const news = (o.points as Point[]).filter((p) => p.kind === 'TIN'), macro = o.points.length - news.length;
    return (
      <div className={cls}>
        <p>{s.input.news.length ? `Đọc ${s.input.news.length} tin đáng chú ý nhất. ${o.by === 'AI' ? (o.quiet ? 'AI thấy không có gì đáng kể với vàng.' : `AI rút ra ${news.length} ý.`) : 'Giữ nguyên tiêu đề gốc.'}` : 'Không có tin nào để đọc.'} {macro > 0 && `${macro} ý vĩ mô.`}</p>
        <More label="Tin đã đọc" n={s.input.news.length}>{(s.input.news as { source: string; title: string; link: string }[]).map((x, i) => <li key={i}><a href={x.link} target="_blank" rel="noopener noreferrer nofollow" className="underline decoration-border underline-offset-4 hover:text-accent">{x.title}</a>, {x.source}</li>)}</More>
        <More label="Ý bị bỏ" n={o.dropped.length}>{(o.dropped as { text: string; why: string }[]).map((x, i) => <li key={i}>{x.text} <span className="text-amber-300">Bỏ vì {x.why}.</span></li>)}</More>
      </div>
    );
  }
  if (s.agent === 'report') return (
    <div className={cls}>
      <p>{o.by === 'AI' ? `AI viết (${o.model})` : 'Code viết'}, {o.points.length} ý kèm nguồn, {o.wrong.length} điều làm nhận định sai.</p>
      <More label="Bài AI đã nộp" n={o.drafts.length}>{(o.drafts as { text: string; faults: string[] }[]).map((x, i) => <li key={i}><span className={x.faults.length ? 'text-amber-300' : 'text-emerald-400'}>{x.faults.length ? `Lần ${i + 1} chưa đạt: ${x.faults.join('; ')}.` : `Lần ${i + 1} đạt.`}</span><span className="mt-1 block whitespace-pre-wrap break-words">{x.text}</span></li>)}</More>
    </div>
  );
  return (
    <ul className="mt-1.5 space-y-1.5">
      {(o.checks as Check[]).map((c) => <li key={c.id} className="flex gap-2 leading-relaxed"><span className="flex h-5 items-center"><Dot tone={VERDICT[c.result].tone} /></span><span className={c.result === 'DAT' ? 'text-gray-400' : c.result === 'CHAN' ? 'text-red-300' : 'text-amber-300'}>{c.text}</span></li>)}
    </ul>
  );
}
/** Phần chi tiết của một bước, bấm mới mở */
const More = ({ label, n, children }: { label: string; n: number; children: React.ReactNode }) => (n ? <details className="group"><summary className="flex min-h-[2rem] cursor-pointer list-none items-center gap-1.5 text-gray-300 hover:text-gray-100 [&::-webkit-details-marker]:hidden"><Icon name="chevron" className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />{label} ({n})</summary><ul className="space-y-2 pb-1 pl-5">{children}</ul></details> : null);
