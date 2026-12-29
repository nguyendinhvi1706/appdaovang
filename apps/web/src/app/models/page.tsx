'use client';
import { useState } from 'react';
import AppShell from '@/components/AppShell';
import Columns from '@/components/Columns';
import { Dot, Field, Icon, Loaded, Meter, Panel, Segmented, Skeleton } from '@/components/ui';
import { api, download } from '@/lib/api';
import { hm, left, num, rText } from '@/lib/daily';
import { stamp } from '@/lib/market';
import { conclusion, dayOf, ERRORS, Errors, Forecast, ForecastScore, long, Measure, ModelGroup, noon, Overview, Part, RuleScore, Score, short, Trading, TRADING, usd, VERDICT, Version } from '@/lib/models';
import { Load, useLoad } from '@/lib/useLoad';

/** Mô hình chỉ hơn cách đơn giản một chút, nên phải chừng này phiên chạy thật mới phân biệt được với may rủi */
const ENOUGH = 400;

export default function ModelsPage() {
  const [fast, setFast] = useState(false), load = useLoad<Overview>('/models', fast ? 3 : 300), o = load.data;
  if (!!o?.job !== fast) setFast(!!o?.job); // đang chấm thì hỏi mỗi 3 giây, xong thì mỗi 5 phút
  return (
    <AppShell>
      <div className="mx-auto max-w-7xl">
        <header>
          <h1 className="text-2xl font-bold tracking-tight">Mô hình</h1>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-gray-400">Đoán phiên tới giá đi rộng bao nhiêu, không nói lên hay xuống nên không phải tín hiệu vào lệnh. Mô hình nào cũng phải thi trên dữ liệu chưa từng thấy và hơn được cách đoán đơn giản.</p>
        </header>
        <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 space-y-4">
            <section className="card" aria-label="Dự báo phiên tới">
              <Loaded load={load} skeleton={<Blank />} empty={(d) => !d.next && (d.held ? `Mô hình đang dùng ${d.held === 'LECH' ? 'chạy thật kém hẳn cách đoán đơn giản' : d.held === 'KEM' ? 'không còn hơn cách đoán đơn giản' : 'có dấu hiệu nhìn trước tương lai'} nên không hiện dự báo. Xem lý do ở bảng điểm bên dưới.` : 'Chưa dự báo được vì kho nến chưa sẵn sàng. App sẽ tự thử lại.')}>{(d) => <Next f={d.next!} now={d.now} />}</Loaded>
              {o?.live && <Live live={o.live} />}
            </section>
            {o?.models.map((m) => <Group key={m.id} m={m} o={o} />)}
          </div>
          <div className="min-w-0 space-y-4">
            {o && <How o={o} />}
            <Again load={load} />
          </div>
        </div>
      </div>
    </AppShell>
  );
}
const Blank = () => <div className="space-y-4"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-12 w-40" /><Skeleton className="h-4 w-4/5" /><Skeleton className="h-3" /><Skeleton className="h-28" /></div>;

/** Phiên tới, hoặc phiên đang chạy, đi rộng bao nhiêu */
function Next({ f, now }: { f: Forecast; now: number }) {
  const day = dayOf(noon(f.date)), day1 = (i: number) => f.recent[i];
  return (
    <div className="grid gap-x-8 gap-y-6 xl:grid-cols-2">
      <div className="min-w-0">
        <h2 className="text-sm text-gray-300">Phiên {day} có thể đi khoảng</h2>
        <p className="mt-1 text-5xl font-bold tracking-tight text-gray-50">{usd(f.usd)}<span className="ml-2 text-2xl font-semibold text-gray-400">USD</span></p>
        <p className="mt-3 text-sm leading-relaxed text-gray-300">Tính từ giá thấp nhất tới giá cao nhất của phiên. Chừng một nửa số phiên đi rộng hơn mức này, và cứ mười phiên thì tám phiên nằm trong khoảng {usd(f.low)} đến {usd(f.high)} USD.</p>
        <Gauge f={f} />
        <p className="mt-4 text-sm leading-relaxed text-gray-400">
          {f.running ? `Phiên này đóng cửa lúc ${hm(f.close)}, còn ${left(f.close - now)}.` : `Mở cửa lúc ${hm(f.open)} ${dayOf(f.open)}, còn ${left(f.open - now)}.`} {f.why} ADR 14 nói {usd(f.adr)} USD{f.adr > f.usd * 1.03 ? ', con số đó là trung bình nên hay bị vài phiên rất rộng kéo lên' : ''}.
        </p>
        {f.waiting && <p role="status" className="mt-2 text-sm text-amber-300">Phiên vừa đóng chưa có đủ nến, con số này còn có thể đổi trong ít phút nữa.</p>}
      </div>
      <div className="min-w-0">
        <h3 className="mb-2 font-semibold">{f.recent.length} phiên gần nhất</h3>
        <Columns name={`Giá đi thật và mô hình đoán, ${f.recent.length} phiên gần nhất`} tone="real" axis={(v) => num(v)} items={f.recent.map((d) => ({ label: short(d.date), v: d.real, mark: d.guess }))}
          read={(i) => ({ title: `Phiên ${dayOf(noon(day1(i).date))}`, rows: [{ label: 'Giá đi thật', value: `${usd(day1(i).real)} USD`, key: 'bar' }, { label: 'Mô hình', value: `${usd(day1(i).guess)} USD`, key: 'mark' }, { label: 'ADR 14', value: `${usd(day1(i).adr)} USD` }] })} />
      </div>
    </div>
  );
}

/** Khoảng dự báo tô vàng nhạt, vạch vàng là mức giữa, vạch trắng là phiên đang chạy đã đi tới đâu */
function Gauge({ f }: { f: Forecast }) {
  const max = Math.max(f.high, f.done ?? 0) * 1.12, x = (v: number) => `${(100 * v) / max}%`, mark = 'absolute -translate-x-1/2 tabular-nums';
  return (
    <div className="mt-4" role="img" aria-label={`Khoảng thường gặp ${usd(f.low)} đến ${usd(f.high)} USD, mức giữa ${usd(f.usd)} USD${f.done != null ? `, phiên đang chạy đã đi ${usd(f.done)} USD` : ''}`}>
      {f.done != null && <p className="mb-2 text-sm text-gray-200">Đã đi {usd(f.done)} USD, bằng {num((100 * f.done) / f.usd)}% mức đoán</p>}
      <div className="relative h-3 rounded-full bg-surface">
        <span className="absolute inset-y-0 rounded-full bg-accent/30" style={{ left: x(f.low), right: `calc(100% - ${x(f.high)})` }} />
        {f.done != null && <span className="absolute inset-y-[3px] left-0 rounded-full bg-gray-200" style={{ width: x(f.done) }} />}
        <span className="absolute -inset-y-1 w-[3px] -translate-x-1/2 rounded bg-accent ring-2 ring-panel" style={{ left: x(f.usd) }} />
      </div>
      <div className="relative mt-2 h-4 text-xs text-gray-400" aria-hidden="true">
        <span className="absolute left-0">0</span>
        <span className={mark} style={{ left: x(f.low) }}>{usd(f.low)}</span>
        <span className={`${mark} font-semibold text-gray-100`} style={{ left: x(f.usd) }}>{usd(f.usd)}</span>
        <span className={mark} style={{ left: x(f.high) }}>{usd(f.high)}</span>
      </div>
    </div>
  );
}

/** Điểm của những phiên diễn ra sau khi công thức đã chốt */
function Live({ live }: { live: NonNullable<Overview['live']> }) {
  return (
    <p className="mt-5 border-t border-border pt-3 text-sm leading-relaxed text-gray-400">
      <span className="font-medium text-gray-200">Chạy thật: </span>
      {live.n ? `${num(live.n)} phiên từ ${short(live.from)}, mô hình đoán lệch trung bình ${num(live.mine!, 2)}% giá, ADR 14 lệch ${num(live.adr!, 2)}%. ${live.n < ENOUGH ? `Cần chừng ${ENOUGH} phiên mới đủ để kết luận.` : 'Đã đủ nhiều phiên để tin con số này.'}`
        : `bắt đầu tính từ phiên ${short(live.from)}. Đây là bài thi công bằng nhất, vì lúc chốt công thức chưa ai biết các phiên này.`}
    </p>
  );
}

const passed = (s: Score | null): s is ForecastScore | RuleScore => !!s && s.verdict !== 'BI_CHAN';
type Line = { name: string; parts: Part<any>[]; side: 'mine' | 'base' };

/** Bảng điểm của một mô hình: các bản đứng cạnh cách đoán đơn giản trên cùng những phiên */
function Group({ m, o }: { m: ModelGroup; o: Overview }) {
  const all: Measure<any>[] = m.kind === 'DU_BAO' ? (ERRORS as Measure<Errors>[]) : (TRADING as Measure<Trading>[]);
  const [id, setId] = useState(all[0].id), [busy, setBusy] = useState(false), [msg, setMsg] = useState(''), use = all.find((x) => x.id === id)!;
  const ok = [...m.versions].reverse().flatMap((v) => (passed(v.score) ? [{ v, s: v.score }] : [])), head = ok[ok.length - 1]?.s;
  const lines: Line[] = head ? [{ name: m.kind === 'DU_BAO' ? 'ADR 14' : 'Cứ phá là theo', parts: head.parts, side: 'base' }, ...ok.map(({ v, s }): Line => ({ name: m.kind === 'DU_BAO' ? `Bản ${v.version}` : 'Luật này', parts: s.parts, side: 'mine' }))] : [];
  const save = async () => { setBusy(true); setMsg(''); try { await download(`/models/${m.id}/csv`, `${m.id}.csv`); } catch (e: any) { setMsg(e.message); } finally { setBusy(false); } };
  return (
    <Panel title={m.kind === 'DU_BAO' ? 'Bảng điểm: đoán biên độ phiên' : 'Bảng điểm: luật phá vùng phiên Mỹ'} icon="table">
      {head ? <>
        <Segmented label="Thước đo" value={id} options={all.map((x) => [x.id, x.label] as const)} onChange={setId} />
        <Board lines={lines} use={use} />
        <p className="mt-3 text-xs leading-relaxed text-gray-500">{use.what} {m.kind === 'LUAT' ? 'Cứ phá là theo: giá phá cạnh nào của vùng trước thì theo cạnh đó, không xét xu hướng.' : 'ADR 14 là trung bình 14 phiên gần nhất. Ở đây phiên được cắt theo giờ New York nên con số lệch chút ít so với trang Biến động.'}</p>
      </> : !m.versions.some((v) => v.score) && <Waiting o={o} />}
      {m.versions.some((v) => v.score) && <ul className="mt-4 divide-y divide-border border-y border-border">{m.versions.map((v) => <Entry key={v.version} m={m} v={v} />)}</ul>}
      {head && <>
        <h3 className="mb-2 mt-5 font-semibold">Qua từng năm</h3>
        <Years s={head} version={ok[ok.length - 1].v.version} />
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-4">
          <button onClick={save} disabled={busy} className="flex min-h-[2.75rem] items-center gap-2 rounded-lg border border-border px-4 text-sm hover:border-accent disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"><Icon name="save" className="h-4 w-4" />Tải CSV từng {m.kind === 'DU_BAO' ? 'phiên' : 'lệnh'}</button>
          {msg ? <p role="alert" className="text-sm text-red-400">{msg}</p> : <p className="min-w-0 flex-1 basis-48 text-xs leading-relaxed text-gray-500">{m.kind === 'DU_BAO' ? 'Các bản nằm cạnh nhau trên cùng một phiên, mở được bằng Excel hay Google Sheets.' : 'Mỗi lệnh một dòng: ngày, chiều, giá vào, cắt lỗ, giá ra và R.'}</p>}
        </div>
      </>}
    </Panel>
  );
}
function Waiting({ o }: { o: Overview }) {
  if (o.job) return <div><p className="mb-2 text-sm text-gray-300">Đang chấm lần đầu, mất 1 đến 3 phút.</p><Meter part={o.job.part} label="Tiến độ chấm" /></div>;
  return <p className="text-sm leading-relaxed text-gray-400">{o.error ?? 'Chưa có điểm. Máy chủ tự chấm khi rảnh, thường trong vòng 5 phút sau khi khởi động.'}</p>;
}

function Board({ lines, use }: { lines: Line[]; use: Measure<any> }) {
  const value = (l: Line, k: number) => use.of(l.parts[k][l.side]);
  const best = lines[0].parts.map((_, k) => { const v = lines.map((l) => value(l, k)).filter((x): x is number => x != null); return use.id === 'n' || new Set(v).size < 2 ? null : use.low ? Math.min(...v) : Math.max(...v); });
  return (
    <table className="mt-4 w-full table-fixed text-sm tabular-nums">
      <caption className="sr-only">{use.what}</caption>
      <thead>
        <tr className="border-b border-border text-xs text-gray-500">
          <th scope="col" className="w-[31%] pb-2 text-left font-normal"><span className="sr-only">Cách làm</span></th>
          {lines[0].parts.map((p) => <th key={p.id} scope="col" className="pb-2 text-right font-normal"><span className="block text-gray-300">{p.name}</span>{p.from.slice(0, 4)}–{p.to.slice(2, 4)}</th>)}
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {lines.map((l) => (
          <tr key={l.name}>
            <th scope="row" className={`py-2.5 pr-2 text-left font-normal leading-snug ${l.side === 'mine' ? 'text-gray-100' : 'text-gray-400'}`}>{l.name}</th>
            {l.parts.map((p, k) => { const v = value(l, k); return <td key={p.id} className={`py-2.5 text-right ${v != null && v === best[k] ? 'font-semibold text-gray-50' : 'text-gray-400'}`}>{v == null ? 'chưa có' : use.text(v)}</td>; })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Kết luận của một bản, và các phép dò nó đã qua */
function Entry({ m, v }: { m: ModelGroup; v: Version }) {
  const s = v.score, w = s && VERDICT[s.verdict], old = s && passed(s) && s.kind === 'DU_BAO' ? s.against[s.against.length - 1] : null, wrong = s && passed(s) && s.kind === 'DU_BAO' && !s.frozen;
  return (
    <li className="py-3 text-sm">
      <p className="flex items-center gap-2"><Dot tone={w?.tone ?? 'idle'} /><span className="font-medium text-gray-100">{m.kind === 'DU_BAO' ? `Bản ${v.version}` : m.name}</span>{v.active && m.versions.length > 1 && <span className="text-gray-400">đang dùng</span>}<span className="ml-auto font-medium text-gray-200">{w?.text ?? 'Chưa chấm'}</span></p>
      <p className="mt-1 leading-relaxed text-gray-300">{conclusion(m, v)}</p>
      {old && <p className="mt-1 leading-relaxed text-gray-400">So với bản {old.version} trên cùng những phiên kiểm thử: {old.test.gain > 0 ? 'sát hơn' : 'kém hơn'} {num(Math.abs(old.test.gain), 1)}%, chắc 95% là nằm trong khoảng {num(old.test.low, 1)}% đến {num(old.test.high, 1)}%.</p>}
      {wrong && <p className="mt-1 leading-relaxed text-amber-300">Hệ số đang dùng khác với hệ số học lại được từ dữ liệu này.</p>}
      <details className="group mt-1">
        <summary className="flex min-h-[2.5rem] cursor-pointer list-none items-center gap-1.5 text-gray-400 hover:text-gray-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden"><Icon name="chevron" className="h-4 w-4 transition-transform group-open:rotate-90 motion-reduce:transition-none" />Cách làm và các phép dò</summary>
        <p className="leading-relaxed text-gray-400">{v.how} {v.tried > 1 ? `Chọn ra từ ${num(v.tried)} cách đã thử.` : 'Cách đầu tiên được thử.'}</p>
        {s && <ul className="mt-2 space-y-2">{s.probes.map((p) => <li key={p.id} className="flex gap-2 leading-relaxed text-gray-400"><span className="flex h-[1.4rem] items-center"><Dot tone={p.pass ? 'good' : 'bad'} /></span><span>{p.text}</span></li>)}</ul>}
      </details>
    </li>
  );
}

/** Hơn cách đơn giản đều qua các năm, hay chỉ nhờ một hai năm đẹp */
function Years({ s, version }: { s: ForecastScore | RuleScore; version: string }) {
  if (s.kind === 'LUAT') return (
    <Columns name="Lãi lỗ của luật qua từng năm" tone="gain" axis={(v) => `${num(v)}R`} items={s.years.map((y) => ({ label: `${y.y}`, v: y.mine.sum }))}
      read={(i) => { const y = s.years[i]; return { title: `Năm ${y.y}, ${num(y.mine.n)} lệnh`, rows: [{ label: 'Luật này', value: rText(y.mine.sum, 1), key: 'bar' }, { label: 'Cứ phá là theo', value: rText(y.base.sum, 1) }, { label: 'Tỉ lệ thắng', value: `${num(100 * y.mine.win)}%` }] }; }} />
  );
  const gain = s.years.map((y) => 100 * (1 - y.mine.mae / y.base.mae));
  return (
    <Columns name="Mô hình đoán sát hơn ADR 14 bao nhiêu qua từng năm" tone="model" axis={(v) => `${num(v)}%`} items={s.years.map((y, i) => ({ label: `${y.y}`, v: gain[i] }))}
      read={(i) => { const y = s.years[i]; return { title: `Năm ${y.y}, ${num(y.mine.n)} phiên`, rows: [{ label: gain[i] < 0 ? 'Kém ADR 14' : 'Sát hơn', value: `${num(Math.abs(gain[i]), 1)}%`, key: 'bar' }, { label: `Bản ${version} lệch`, value: `${num(y.mine.mae, 3)}%` }, { label: 'ADR 14 lệch', value: `${num(y.base.mae, 3)}%` }] }; }} />
  );
}

function How({ o }: { o: Overview }) {
  const opens = o.models.find((m) => m.kind === 'DU_BAO')?.opens ?? 0;
  return (
    <Panel title="Cách chấm" icon="scale">
      <ol className="list-decimal space-y-2.5 pl-5 text-sm leading-relaxed text-gray-400 marker:text-gray-500">
        <li>Chia nến theo thời gian thành ba đoạn: học, xác thực, kiểm thử. Giữa hai đoạn bỏ trống {o.gap} phiên cho khỏi dính nhau.</li>
        <li>Mô hình học ở đoạn đầu, chọn cách làm ở đoạn giữa, rồi mới thi ở đoạn cuối.</li>
        <li>Dò xem có lỡ nhìn trước tương lai không. Không qua thì điểm bị giấu đi.{o.self && ` Trước khi chấm, bộ dò được thử bằng ${o.self.of} mô hình cố tình gian lận và bắt được ${o.self.caught === o.self.of ? `cả ${o.self.of}` : o.self.caught}.`}</li>
        <li>So với cách đoán đơn giản nhất. Thi nhiều lần trên cùng một đề thì dễ đẹp nhờ may, nên khả năng may rủi được nhân với số lần đã thi{opens > 1 ? `, tới nay là ${opens} lần với mô hình biên độ` : ''}.</li>
      </ol>
    </Panel>
  );
}

function Again({ load }: { load: Load<Overview> }) {
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const go = async () => { setBusy(true); setMsg(''); try { await api('/models/score', { method: 'POST' }); } catch (e: any) { setMsg(e.message); } finally { setBusy(false); load.reload(); } };
  return (
    <Panel title="Chấm lại" icon="refresh">
      <Loaded load={load}>
        {(o) => {
          const s = o.models.flatMap((m) => m.versions.flatMap((v) => v.score ?? [])), at = Math.max(...s.map((x) => Date.parse(x.at))), times = Math.max(...s.map((x) => x.times)), rest = o.manual.limit - o.manual.used, no = o.manual.no ?? (rest < 1 ? `Hôm nay đã chấm lại đủ ${o.manual.limit} lần.` : null);
          return (
            <>
              {o.data && s.length > 0 && (
                <dl className="-mt-2 mb-2 divide-y divide-border">
                  <Field label="Dữ liệu" hint={`${long(o.data.from)} đến ${long(o.data.to)}`}>{num(o.data.sessions)} phiên</Field>
                  <Field label="Mã dữ liệu" hint="Đổi một nến là mã này khác ngay"><span className="break-all">{o.data.hash}</span></Field>
                  <Field label="Lần gần nhất" hint={!s.every((x) => x.same) ? 'Khác lần trước, vì dữ liệu hoặc cách chấm đã đổi' : times > 1 ? `Đã chấm ${times} lần, lần nào cũng ra đúng kết quả này` : 'Chấm lại phải ra đúng kết quả này'}>{stamp(at / 1000)}</Field>
                </dl>
              )}
              {o.job && <div className="mb-3"><p className="mb-2 flex justify-between text-sm text-gray-300"><span>Đang chấm</span><span className="tabular-nums">{Math.round(o.job.part * 100)}%</span></p><Meter part={o.job.part} label="Tiến độ chấm" /></div>}
              {o.error && <p role="alert" className="mb-3 text-sm leading-relaxed text-red-300">{o.error}</p>}
              <button onClick={go} disabled={busy || !!o.job || !!no} className="btn flex min-h-[2.75rem] w-full items-center justify-center gap-2"><Icon name="refresh" className={`h-4 w-4 ${o.job ? 'animate-spin motion-reduce:animate-none' : ''}`} />{o.job ? 'Đang chấm' : 'Chấm lại'}</button>
              <p className="mt-2 text-xs leading-relaxed text-gray-500">{no ?? `Mất 1 đến 3 phút, app vẫn dùng bình thường. Còn ${rest} lượt hôm nay.`}</p>
              {msg && <p role="alert" className="mt-2 text-sm text-red-400">{msg}</p>}
            </>
          );
        }}
      </Loaded>
    </Panel>
  );
}
