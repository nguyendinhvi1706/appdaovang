import type { IconName, Tone } from '@/components/ui';
import { dayName, hm, num } from './daily';

export type KeyState = 'DA_DAT' | 'CHUA_DAT' | 'LOI';
export type KeyView = { id: 'twelve' | 'fred' | 'ai'; name: string; use: string; env: string; state: KeyState; note: string; warn: boolean; at: number | null };
export type Sec = { users: number; registerOpen: boolean; weakSecret: boolean; cronOpen: boolean; resetLeft: boolean };
export type LogLine = { at: number; first: number; level: 'LOI' | 'CANH_BAO'; where: string; text: string; count: number };
export type Settings = {
  now: number; server: { version: string; since: number; ramMB: number; ramLimit: number };
  keys: KeyView[]; feeds: { name: string; ok: boolean; text: string }[]; price: { used: number; limit: number }; storeOff: boolean;
  ai: { model: string; today: { calls: number; failed: number; limited: number; by: Partial<Record<'chat' | 'setup' | 'journal' | 'agent', number>> }; quota: { limit: number; left: number; at: number } | null };
  agent: { off: boolean; running: boolean; next: number | null; used: number; limit: number; closed: string | null };
  telegram: { state: KeyState; note: string | null; linked: boolean; alerts: boolean; lab: boolean };
  mt5: { hasKey: boolean; accounts: { login: string; demo: boolean; online: boolean }[]; lossPct: number; offlineAlert: boolean };
  risk: { capital: number; riskPct: number }; security: Sec; errors: { total: number; lines: LogLine[] };
};

export const KEY: Record<KeyState, { text: string; tone: Tone }> = { DA_DAT: { text: 'Đã đặt', tone: 'good' }, CHUA_DAT: { text: 'Chưa đặt', tone: 'warn' }, LOI: { text: 'Đang lỗi', tone: 'bad' } };

/** Những việc bảo mật nên làm, vì nằm trong cài đặt trên Render nên app không tự sửa được */
export const todos = (s: Sec) => [
  s.users > 1 && `Có ${s.users} tài khoản trong app. Nếu bạn chỉ tạo một, những tài khoản còn lại là của người khác.`,
  s.registerOpen && 'Đăng ký đang mở, người lạ có thể tạo tài khoản. Xoá biến ALLOW_REGISTER trên Render để khoá lại.',
  s.weakSecret && 'JWT_SECRET trên Render quá yếu. Đổi thành một chuỗi ngẫu nhiên dài từ 32 ký tự, rồi đăng nhập lại và dán lại token Telegram.',
  s.cronOpen && 'Chưa đặt CRON_SECRET trên Render, ai cũng gọi được lệnh quét nền.',
  s.resetLeft && 'Biến RESET_PASSWORD vẫn còn trên Render và đang chứa mật khẩu của bạn. Xoá biến này đi.',
].filter((x): x is string => !!x);

export type SectionId = 'nguon' | 'ai' | 'agent' | 'telegram' | 'mt5' | 'von' | 'bao-mat' | 'loi';
export const SECTIONS: { id: SectionId; name: string; icon: IconName }[] = [
  { id: 'nguon', name: 'Nguồn dữ liệu', icon: 'database' }, { id: 'ai', name: 'AI', icon: 'spark' }, { id: 'agent', name: 'Agent', icon: 'nodes' }, { id: 'telegram', name: 'Telegram', icon: 'send' },
  { id: 'mt5', name: 'Kết nối MT5', icon: 'plug' }, { id: 'von', name: 'Vốn và rủi ro', icon: 'scale' }, { id: 'bao-mat', name: 'Bảo mật', icon: 'shield' }, { id: 'loi', name: 'Nhật ký lỗi', icon: 'page' },
];
type Line = { tone: Tone; text: string };
/** Khoá nào đáng nói nhất thì nói trước: đang lỗi, rồi chưa đặt, rồi có lời nhắc */
const worst = (keys: KeyView[]): Line | null => {
  const bad = keys.find((k) => k.state === 'LOI'), none = keys.find((k) => k.state === 'CHUA_DAT');
  return bad ? { tone: 'bad', text: `Khoá ${bad.name} đang lỗi` } : none ? { tone: 'warn', text: `Chưa đặt khoá ${none.name}` } : null;
};
/** Một dòng tình trạng cho từng mục, để nhìn danh sách là biết chỗ nào cần sửa */
export function brief(id: SectionId, s: Settings): Line {
  switch (id) {
    case 'nguon': {
      const down = s.feeds.filter((f) => !f.ok).length;
      return worst(s.keys.filter((k) => k.id !== 'ai')) ?? (s.storeOff ? { tone: 'warn', text: 'Kho nến đang tắt' } : { tone: 'good', text: down ? `Khoá đã đặt đủ, ${down} nguồn tin không đọc được` : 'Khoá đã đặt đủ' });
    }
    case 'ai': return worst(s.keys.filter((k) => k.id === 'ai')) ?? { tone: s.ai.quota && s.ai.quota.left < 10 ? 'warn' : 'good', text: `Hôm nay gọi ${num(s.ai.today.calls)} lượt${s.ai.quota ? `, còn ${num(s.ai.quota.left)}` : ''}` };
    case 'agent': return s.agent.off ? { tone: 'idle', text: 'Đang tắt' } : s.agent.running ? { tone: 'good', text: 'Đang chạy' } : { tone: 'good', text: s.agent.next ? `Lượt kế tiếp ${hm(s.agent.next)} ${dayName(s.agent.next).toLowerCase()}` : 'Đang bật' };
    case 'telegram': { const t = s.telegram; return t.state === 'LOI' ? { tone: 'bad', text: 'Token đang lỗi' } : t.state === 'CHUA_DAT' ? { tone: 'warn', text: 'Chưa có bot' } : !t.linked ? { tone: 'warn', text: 'Chưa nối, chưa nhận được tin' } : { tone: 'good', text: 'Đã nối' }; }
    case 'mt5': { const a = s.mt5.accounts, on = a.filter((x) => x.online).length; return !s.mt5.hasKey ? { tone: 'idle', text: 'Chưa nối tài khoản nào' } : !a.length ? { tone: 'warn', text: 'Đang chờ MT5 gửi số liệu' } : { tone: on ? 'good' : 'idle', text: `${a.length} tài khoản, ${on ? `${on} đang gửi số liệu` : 'đang ngoại tuyến'}` }; }
    case 'von': return { tone: s.risk.capital || s.mt5.accounts.length ? 'good' : 'warn', text: `${s.risk.capital ? `${num(s.risk.capital)} USD` : s.mt5.accounts.length ? 'Vốn lấy từ MT5' : 'Chưa nhập vốn'}, rủi ro ${String(s.risk.riskPct).replace('.', ',')}% mỗi lệnh` };
    case 'bao-mat': { const n = todos(s.security).length; return n ? { tone: 'warn', text: `${n} việc nên làm` } : { tone: 'good', text: 'Không có gì phải sửa' }; }
    case 'loi': { const n = s.errors.lines.filter((l) => l.level === 'LOI').length, w = s.errors.lines.length - n; return n ? { tone: 'warn', text: `${n} loại lỗi từ lúc khởi động` } : { tone: 'good', text: w ? `Không có lỗi, ${w} loại cảnh báo` : 'Chưa có lỗi nào' }; }
  }
}
