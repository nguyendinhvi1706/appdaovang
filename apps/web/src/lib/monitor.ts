import type { Tone } from '@/components/ui';

export type Event = { id: string; area: string; level: string; source: string; code: string; text: string; count: number; firstAt: string; lastAt: string; resolvedAt: string | null; /** Đã nhắn Telegram */ sent: boolean; /** Loại sự cố chỉ ghi sổ, không nhắn */ silent: boolean };
export type Overview = {
  now: number; at: number | null; telegram: { linked: boolean; on: boolean };
  areas: { id: string; name: string; rule: string; tone: Tone; text: string }[];
  models: { id: string; name: string; n: number; min: number; stop: boolean; why: string | null }[];
  accounts: { login: string; demo: boolean; pct: number; limit: number; at: number; open: boolean }[];
  events: Event[];
};
/** Một câu cho cả trang */
export function summary(o: Overview): { title: string; tone: Tone } {
  const bad = o.areas.filter((a) => a.tone === 'bad' || a.tone === 'warn');
  if (!bad.length) return { title: 'Mọi thứ đang chạy bình thường', tone: 'good' };
  return { title: bad.length === 1 ? `Cần xem: ${bad[0].name}` : `${bad.length} chuyện cần xem`, tone: bad.some((a) => a.tone === 'bad') ? 'bad' : 'warn' };
}
