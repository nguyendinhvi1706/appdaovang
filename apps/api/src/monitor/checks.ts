import type { Brake } from '../evaluation/brake';
import { Incident, PRIVATE } from '../data/incidents';

/**
 * Sáu chuyện app tự canh, toàn hàm thuần. Đưa vào tình hình lúc này, trả về những sự cố đang có. Cách báo thì nằm ở monitor.service.ts.
 */
export type AreaId = 'du-lieu' | 'nguon' | 'ai' | 'agent' | 'mo-hinh' | 'tai-khoan';
export type ModelState = { id: string; name: string; brake: Brake; why: string | null };
export type Account = { userId: string; login: string; demo: boolean; pct: number; at: number };
export type Now = {
  /** Kho nến không nạp được */
  store: string | null;
  news: Record<string, number | string>;
  /** Lợi suất và đô la: có hay không. null là chưa đọc từ lúc khởi động. */
  macro: { rates: boolean; dxy: boolean } | null;
  ai: string | null; agent: string | null; models: ModelState[]; accounts: Account[];
};
/** Tài khoản thấp hơn đỉnh quá mức này thì báo, và cứ sụt thêm 10 điểm phần trăm thì ghi lại chữ mới */
export const SLUMP = 20;
const STEP = 10;

export const AREAS: { id: AreaId; name: string; rule: string }[] = [
  { id: 'du-lieu', name: 'Dữ liệu nến', rule: 'Báo khi 5 phiên gần nhất đủ và sạch dưới 95%, hoặc kho nến không đọc được.' },
  { id: 'nguon', name: 'Nguồn giá, tin, vĩ mô', rule: 'Báo khi nguồn giá chết hoặc trễ quá nửa giờ, hoặc mọi nguồn tin cùng hỏng.' },
  { id: 'ai', name: 'AI viết báo cáo', rule: 'Báo khi AI hết lượt hoặc không gọi được. Lúc đó code viết thay.' },
  { id: 'agent', name: 'Lượt phân tích', rule: 'Báo khi các agent hỏng hai lượt liền, hoặc số liệu bị chặn.' },
  { id: 'mo-hinh', name: 'Mô hình và luật', rule: 'Ngừng dùng khi chạy thật kém tới mức khó đổ cho xui, sớm nhất là sau 20 phiên.' },
  { id: 'tai-khoan', name: 'Tài khoản MT5', rule: `Báo khi vốn thấp hơn đỉnh trong 100 ngày quá ${SLUMP}%.` },
];
export function areaOf(key: string): AreaId {
  if (key.startsWith(PRIVATE)) return 'tai-khoan';
  if (/^(kho|ngay|chat-luong)(:|$)/.test(key)) return 'du-lieu';
  return key.startsWith('ai') ? 'ai' : key.startsWith('agent') ? 'agent' : key.startsWith('mo-hinh') ? 'mo-hinh' : 'nguon';
}
export const accountKey = (a: Pick<Account, 'userId' | 'login'>) => `${PRIVATE}${a.userId}:sut:${a.login}`;
export const ownerOf = (key: string) => (key.startsWith(PRIVATE) ? key.split(':')[1] : null);
const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

/** key: những mã lượt này có xem xét. Mã nào được xem mà không có sự cố thì sự cố cũ của nó đã hết. */
export function problems(x: Now): { seen: string[]; found: Incident[] } {
  const seen: string[] = [], found: Incident[] = [], look = (key: string, bad: false | null | undefined | '' | Omit<Incident, 'key'>) => { seen.push(key); if (bad) found.push({ key, ...bad }); };
  look('kho:nap', x.store && { level: 'NANG', source: 'Kho nến', code: 'KHO_NAP', text: 'Không nạp được kho nến. App vẫn chạy bằng nến lấy thẳng từ nguồn.' });
  const news = Object.values(x.news);
  if (news.length) look('tin:chet', news.every((v) => typeof v !== 'number') && { level: 'CANH_BAO', source: 'Nguồn tin', code: 'TIN_CHET', text: `Cả ${news.length} nguồn tin đều không đọc được. Báo cáo sẽ thiếu phần tin tức.` });
  if (x.macro) look('vi-mo:chet', !x.macro.rates && !x.macro.dxy && { level: 'CANH_BAO', source: 'FRED', code: 'VI_MO_CHET', text: 'Không lấy được lợi suất lẫn chỉ số đô la. Báo cáo sẽ thiếu phần vĩ mô.' });
  look('ai:het', x.ai && { level: 'CANH_BAO', source: 'AI', code: 'AI_HET', text: `AI không viết được báo cáo: ${x.ai}. Code viết thay cho tới khi gọi lại được.` });
  look('agent:hong', x.agent && { level: 'CANH_BAO', source: 'Agent', code: 'AGENT_HONG', text: cap(x.agent) });
  for (const m of x.models) look(`mo-hinh:${m.id}`, m.why && { level: 'CANH_BAO', source: m.name, code: 'MO_HINH_LECH', text: m.why });
  for (const a of x.accounts) look(accountKey(a), a.pct >= SLUMP && { level: 'NANG', source: 'MT5', code: 'SUT_VON', text: `Tài khoản ${a.login}${a.demo ? ' (demo)' : ''} đang thấp hơn đỉnh hơn ${Math.floor(a.pct / STEP) * STEP}%.` });
  return { seen, found };
}

// ---------- Khi nào thì nhắn ----------
const MIN = 60_000;
/** Nguồn giá hay chập chờn vài phút rồi tự khỏi, mà cứ nửa tiếng app mới soát một lần, nên đợi qua lần soát kế tiếp mới nhắn */
const patience = (key: string) => (key.startsWith('nguon') || key.startsWith('chat-luong') ? 35 * MIN : key.startsWith('kho') ? 10 * MIN : 0);
/** Ngày cũ thiếu nến thì app tự lấp dần. Luật phiên Mỹ bị phanh thì chính nó đã gửi tin riêng. */
const QUIET = /^ngay:|^mo-hinh:phien-my$/;
const AGAIN = 6 * 60 * MIN;
export type Sent = { ids: string[]; keys: Record<string, number> };
type Open = { id: string; key: string; level: string; firstAt: Date };
/** tell: gửi tin. hush: coi như đã báo, vì cùng chuyện này vừa báo trong 6 giờ qua. Còn lại để lượt sau xét tiếp. */
export function due(open: Open[], sent: Sent, now: number): { tell: Open[]; hush: Open[] } {
  const tell: Open[] = [], hush: Open[] = [], hour = Math.floor(((now / 3600_000) + 7) % 24);
  for (const e of open) {
    if (e.level === 'INFO' || QUIET.test(e.key) || sent.ids.includes(e.id) || now - +e.firstAt < patience(e.key)) continue;
    if (now - (sent.keys[e.key] ?? 0) < AGAIN) hush.push(e);
    else if (hour >= 7 || e.level === 'NANG') tell.push(e); // nửa đêm tới 7 giờ sáng chỉ nhắn chuyện nặng
  }
  return { tell, hush };
}
export const told = (e: { key: string }) => !QUIET.test(e.key);
