'use client';
import { Dot, Icon, Loaded } from '@/components/ui';
import { Check, Issue, LEVEL, Point, Run, seconds, Step, STEP, VERDICT } from '@/lib/agents';
import { num } from '@/lib/daily';
import { fullDate, stamp } from '@/lib/market';
import { useLoad } from '@/lib/useLoad';

export const Issues = ({ list }: { list: Issue[] }) => (list.length ? <ul className="mt-1.5 space-y-1">{list.map((i) => <li key={i.code} className={`leading-relaxed ${i.level === 'CHAN' ? 'text-red-300' : i.level === 'CANH_BAO' ? 'text-amber-300' : 'text-gray-400'}`}>{i.text}</li>)}</ul> : null);

/** Nhật ký từng bước của một lượt chạy: agent nào nhận gì, trả gì */
export default function RunLog({ id }: { id: string }) {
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
