'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import FactsCard, { Facts } from '@/components/FactsCard';
import Markdown from '@/components/Markdown';
import ThesisCard, { Thesis } from '@/components/ThesisCard';
import { api } from '@/lib/api';
import { CHAT_KEY, headline, type Today } from '@/lib/daily';

type Msg = {
  role: 'user' | 'assistant'; content: string; at: number; error?: boolean; verified?: boolean; issues?: string[]; next?: string[];
  facts?: Facts | null; thesis?: Thesis | null;
};
type ChatRes = { reply: string; facts?: Facts | null; thesis?: Thesis | null; verified?: boolean; issues?: string[]; next?: string[] };

type Usage = { today: { calls: number }; quota: { limit: number; left: number } | null };

const STARTERS = [
  'Hôm nay vào lệnh thế nào?',
  'Phân tích vàng lúc này',
  'Tài khoản của tôi thế nào?',
  'Phương pháp nào thật sự có lãi?',
  'Vốn 5.000$, rủi ro 1%, cắt lỗ 20$ thì mấy lot?',
];
const KEEP = 30, FRESH = 6 * 3600_000;

/** Nhớ hội thoại trên máy này, chỉ phần chữ. Trình duyệt chặn lưu thì vẫn dùng bình thường. */
const load = (): Msg[] => { try { const v = JSON.parse(localStorage.getItem(CHAT_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((m) => m && typeof m.content === 'string') : []; } catch { return []; } };
const save = (msgs: Msg[]) => { try { localStorage.setItem(CHAT_KEY, JSON.stringify(msgs.filter((m) => !m.error).slice(-KEEP).map(({ facts, thesis, ...m }) => m))); } catch { /* bỏ qua */ } };

const when = (t: number) => {
  const d = new Date(t), time = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });
  return d.toDateString() === new Date().toDateString() ? time : `${time} ngày ${d.getDate()}/${d.getMonth() + 1}`;
};

function TodayStrip() {
  const [d, setD] = useState<Today | null>(null);
  useEffect(() => {
    const go = () => { if (!document.hidden) api<Today>('/daily').then(setD).catch(() => {}); };
    go(); const id = setInterval(go, 60_000);
    return () => clearInterval(id);
  }, []);
  if (!d) return <div className="h-[3.75rem] shrink-0" aria-hidden />;
  const h = headline(d, Date.now() / 1000);
  return (
    <Link href="/today" className="flex min-h-[3.75rem] shrink-0 items-center gap-3 border-y border-border py-2 hover:border-accent/60">
      <span className="min-w-0 flex-1">
        <b className={`block truncate tabular-nums ${h.tone ?? 'text-gray-100'}`}>{h.title}</b>
        <span className="block truncate text-sm text-gray-400">{h.sub}</span>
      </span>
      <span className="text-sm text-accent">Xem lệnh</span>
    </Link>
  );
}

function Answer({ m, last, onAsk, onRetry }: { m: Msg; last: boolean; onAsk: (s: string) => void; onRetry: () => void }) {
  const [open, setOpen] = useState<'facts' | 'thesis' | 'issues' | null>(null);
  if (m.error) return (
    <div role="alert" className="text-sm">
      <p className="text-red-400">{m.content}</p>
      {last && <button onClick={onRetry} className="mt-2 min-h-[2.75rem] rounded-lg border border-border px-4 hover:border-accent">Hỏi lại</button>}
    </div>
  );
  const tab = (k: 'facts' | 'thesis' | 'issues', label: string, tone = 'text-gray-400') => (
    <button onClick={() => setOpen(open === k ? null : k)} aria-expanded={open === k} className={`min-h-[2.75rem] underline decoration-border underline-offset-4 hover:text-gray-100 ${open === k ? 'text-gray-100' : tone}`}>{label}</button>
  );
  return (
    <div>
      <Markdown text={m.content} />
      <div className="flex flex-wrap items-center gap-x-4 text-xs text-gray-500">
        <span>{when(m.at)}{m.verified ? ', số liệu đã đối chiếu' : ''}</span>
        {m.issues?.length ? tab('issues', `${m.issues.length} chỗ chưa khớp dữ liệu`, 'text-amber-300') : null}
        {m.facts && tab('facts', 'Số liệu thị trường')}
        {m.thesis && tab('thesis', 'Bảng điểm vĩ mô')}
      </div>
      {open === 'issues' && <ul className="mb-2 list-disc pl-5 text-sm text-amber-200/90">{m.issues!.map((x) => <li key={x}>{x}</li>)}</ul>}
      {open === 'facts' && m.facts && <FactsCard f={m.facts} />}
      {open === 'thesis' && m.thesis && <ThesisCard t={m.thesis} compact />}
      {last && !!m.next?.length && (
        <div className="mt-2 flex flex-wrap gap-2">
          {m.next.map((s) => <button key={s} onClick={() => onAsk(s)} className="min-h-[2.75rem] rounded-xl border border-border px-3 text-left text-sm hover:border-accent">{s}</button>)}
        </div>
      )}
    </div>
  );
}

export default function ChatTab() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [use, setUse] = useState<Usage | null>(null);
  const box = useRef<HTMLDivElement>(null), lastQ = useRef<HTMLDivElement>(null), run = useRef(0);

  useEffect(() => { setMsgs(load()); }, []);
  // Đếm lại sau mỗi câu trả lời
  useEffect(() => { if (!busy) api<Usage>('/ai/usage').then(setUse).catch(() => {}); }, [busy]);
  // Đưa câu hỏi lên đầu khung để đọc câu trả lời từ dòng đầu, không bị kéo xuống cuối
  useEffect(() => {
    const b = box.current, q = lastQ.current;
    if (b && q) b.scrollTo({ top: q.offsetTop - b.offsetTop - 12, behavior: 'smooth' });
  }, [msgs.length]);
  useEffect(() => { if (!busy) { setSlow(false); return; } const id = setTimeout(() => setSlow(true), 9000); return () => clearTimeout(id); }, [busy]);

  const ask = useCallback(async (text: string, base: Msg[]) => {
    const content = text.trim();
    if (!content || busy) return;
    const id = ++run.current, at = Date.now(), next: Msg[] = [...base, { role: 'user', content, at }];
    setMsgs(next); save(next); setInput(''); setBusy(true);
    let a: Msg;
    try {
      // Câu trả lời cũ quá 6 giờ thì không gửi kèm, tránh AI bám vào giá cũ
      const send = next.filter((m) => !m.error && at - m.at < FRESH).slice(-12).map(({ role, content }) => ({ role, content }));
      const r = await api<ChatRes>('/ai/chat', { method: 'POST', body: JSON.stringify({ messages: send }) });
      a = { role: 'assistant', content: r.reply, at: Date.now(), verified: r.verified, issues: r.issues, next: r.next, facts: r.facts, thesis: r.thesis };
    } catch (e: any) {
      a = { role: 'assistant', content: e?.message === 'Failed to fetch' || e?.message === 'Load failed' ? 'Không kết nối được máy chủ. Kiểm tra mạng rồi hỏi lại.' : String(e?.message ?? e), at: Date.now(), error: true };
    }
    if (run.current !== id) return; // đã bấm "Cuộc trò chuyện mới" trong lúc chờ
    const done = [...next, a];
    setMsgs(done); save(done); setBusy(false);
  }, [busy]);

  const retry = () => { const i = msgs.map((m) => m.role).lastIndexOf('user'); if (i >= 0) ask(msgs[i].content, msgs.slice(0, i)); };
  const reset = () => { run.current++; setMsgs([]); save([]); setBusy(false); };
  const qi = msgs.map((m) => m.role).lastIndexOf('user');

  return (
    <div className="flex min-h-0 w-full max-w-3xl flex-1 flex-col">
      <TodayStrip />
      <div ref={box} className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-4" aria-live="polite">
        {msgs.length === 0 ? (
          <div className="flex flex-col items-start gap-2">
            <p className="mb-1 text-gray-400">Mình xem được lệnh hôm nay, tài khoản MT5, tin sắp ra và kết quả kiểm định 14 năm.</p>
            {STARTERS.map((s) => <button key={s} onClick={() => ask(s, msgs)} className="min-h-[2.75rem] rounded-xl border border-border px-4 py-2 text-left text-sm hover:border-accent">{s}</button>)}
          </div>
        ) : (
          <div className="space-y-5">
            {msgs.map((m, i) => (
              <div key={`${m.at}-${i}`} ref={i === qi ? lastQ : undefined}>
                {m.role === 'user'
                  ? <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-accent px-4 py-2.5 text-sm text-black">{m.content}</p>
                  : <Answer m={m} last={i === msgs.length - 1} onAsk={(s) => ask(s, msgs)} onRetry={retry} />}
              </div>
            ))}
            {busy && <p className="text-sm text-gray-400">{slow ? 'Máy chủ vừa thức dậy, có thể mất tới một phút.' : 'Đang lấy số liệu và đối chiếu câu trả lời…'}</p>}
            {/* Khoảng trống để câu hỏi mới lên được đầu khung */}
            {(busy || msgs.length > 2) && <div className="h-[35vh]" aria-hidden />}
          </div>
        )}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); ask(input, msgs); }} className="flex gap-2 pt-2">
        <input className="input min-h-[2.75rem]" aria-label="Câu hỏi" placeholder="Hỏi về lệnh, tài khoản, thị trường" enterKeyHint="send" maxLength={1000} value={input} onChange={(e) => setInput(e.target.value)} />
        <button className="btn shrink-0" disabled={busy || !input.trim()}>Gửi</button>
      </form>
      <div className="-mb-2 flex min-h-[2.5rem] flex-wrap items-center justify-between gap-x-4 text-sm">
        {msgs.length > 0 ? <button onClick={reset} className="min-h-[2.5rem] text-gray-400 hover:text-gray-100">Cuộc trò chuyện mới</button> : <span />}
        {use && (use.quota || use.today.calls > 0) && (
          <span className={`text-xs tabular-nums ${use.quota && use.quota.left < 15 ? 'text-amber-300' : 'text-gray-500'}`}>
            Hôm nay gọi AI {use.today.calls} lượt{use.quota ? `, còn ${use.quota.left}` : ''}
          </span>
        )}
      </div>
    </div>
  );
}
