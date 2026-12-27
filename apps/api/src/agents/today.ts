import type { AgentRun } from '@prisma/client';
import { DAY, dayText, lastClosed } from '../data/calendar';
import { eventName } from '../market/event-names';
import type { CalEvent, MacroSnapshot, Surprise } from '../market/macro.service';
import { DAILY_CALLS } from './brain';

/** Phần lịch tin và bảng trạng thái của trang Hôm nay. Toàn hàm thuần, số liệu do AgentsService đưa vào từ RAM. */

export type EventRow = { t: number; name: string; title: string; high: boolean; forecast: string | null; previous: string | null; actual: string | null };
const RECENT = 12 * 3600, NEAR = 36 * 3600, MAX_PAST = 3, MAX_NEXT = 6;
/** Tin của Mỹ vừa ra và sắp ra. Tin vừa thì chỉ hiện khi đã gần. stale: lịch đang có là của tuần đã qua, tuần mới chưa ai đăng. */
export function eventRows(events: CalEvent[], surprises: Surprise[], now: number): { rows: EventRow[]; stale: boolean } {
  const rows = events.filter((e) => e.country === 'USD' && (e.impact === 'High' || e.impact === 'Medium')).map((e) => {
    const s = surprises.find((x) => x.title === e.title && x.time === e.time);
    return { t: Date.parse(e.time) / 1000, name: eventName(e.title), title: e.title, high: e.impact === 'High', forecast: e.forecast || null, previous: e.previous || null, actual: s ? `${s.actual}${s.unit}` : null };
  }).filter((e) => e.t >= now - RECENT && (e.high || e.t <= now + NEAR)).sort((a, b) => a.t - b.t);
  return { rows: [...rows.filter((e) => e.t < now).slice(-MAX_PAST), ...rows.filter((e) => e.t >= now).slice(0, MAX_NEXT)], stale: events.length > 0 && events.every((e) => Date.parse(e.time) / 1000 < now) };
}

export type Tone = 'good' | 'warn' | 'bad' | 'idle';
export type StatusRow = { id: string; name: string; tone: Tone; text: string };
type Input = {
  now: number; off: boolean; run?: AgentRun; macro: MacroSnapshot | null; news: Record<string, number | string>; calls: number; closed: string | null;
  data: { kho: string; ghiToi: string | null; chatLuong: number | null }; incident: string | null;
};
const dm = (iso: string) => `${+iso.slice(8, 10)}/${+iso.slice(5, 7)}`;
/** Kho nến ghi thêm lúc 10 phút sau giờ đóng cửa. Quá hai giờ mà chưa thấy phiên vừa đóng thì là trễ. */
const behind = (to: string, now: number) => { const s = lastClosed(now); return to < dayText(now > s.close + 7200 ? s.day : lastClosed(s.open).day); };
export function statusRows({ now, off, run, macro, news, calls, closed, data, incident }: Input): StatusRow[] {
  const ok = Object.values(news).filter((x) => typeof x === 'number').length, all = Object.keys(news).length, dead = Object.entries(news).filter(([, x]) => typeof x !== 'number').map(([k]) => k), real = macro?.rates.real10?.last, dx = macro?.dxy;
  const store: [Tone, string] = data.kho === 'XONG' ? (data.ghiToi && behind(data.ghiToi, now) ? ['warn', `Mới ghi tới ${dm(data.ghiToi)}, đang đợi phiên vừa đóng`] : ['good', `Đủ${data.ghiToi ? `, ghi tới ${dm(data.ghiToi)}` : ''}${data.chatLuong != null ? `, sạch ${data.chatLuong}%` : ''}`])
    : data.kho === 'TAT' ? ['idle', 'Đang tắt, app lấy nến thẳng từ nguồn'] : /^NAP/.test(data.kho) ? ['warn', `Đang nạp ${data.kho.slice(4)}`] : /^LOI/.test(data.kho) ? ['bad', 'Không đọc được kho nến'] : ['idle', 'Đang mở kho'];
  const agent: [Tone, string] = off ? ['idle', 'Đang tắt'] : !run ? ['idle', 'Chưa chạy lượt nào'] : run.status === 'CHAY' ? ['good', 'Đang chạy'] : run.status === 'LOI' ? ['bad', `Lượt gần nhất hỏng: ${run.error ?? 'không rõ lý do'}`]
    : run.verdict === 'CHAN' ? ['bad', 'Lượt gần nhất bị chặn vì số liệu không khớp'] : run.verdict === 'CANH_BAO' ? ['warn', 'Lượt gần nhất xong, có cảnh báo'] : ['good', 'Lượt gần nhất xong, đạt'];
  return [
    { id: 'gia', name: 'Giá', tone: incident ? 'warn' : 'good', text: incident ?? 'Không có sự cố nào đang mở' },
    { id: 'kho', name: 'Kho nến', tone: store[0], text: store[1] },
    { id: 'vi-mo', name: 'Vĩ mô', tone: !macro ? 'idle' : !real || !dx ? 'warn' : now - Date.parse(real.date) / 1000 > 8 * DAY || dx.fallback ? 'warn' : 'good', text: !macro ? 'Chưa đọc từ lúc khởi động' : `${real ? `Lợi suất tới ${dm(real.date)}` : 'Thiếu lợi suất'}, ${dx ? (dx.fallback ? `đô la dùng số dự phòng tới ${dm(dx.asOf)}` : 'đô la tính trực tiếp') : 'thiếu chỉ số đô la'}` },
    { id: 'tin', name: 'Tin tức', tone: !all ? 'idle' : ok >= 3 ? 'good' : ok ? 'warn' : 'bad', text: all ? `${ok} trên ${all} nguồn đọc được${dead.length ? `, hỏng ${dead.join(', ')}` : ''}` : 'Chưa đọc từ lúc khởi động' },
    { id: 'agent', name: 'Agent', tone: agent[0], text: agent[1] },
    { id: 'ai', name: 'AI', tone: closed ? 'warn' : 'good', text: closed ? `${closed[0].toUpperCase()}${closed.slice(1)}, code viết thay` : `Đã gọi ${calls} trên ${DAILY_CALLS} lần hôm nay` },
  ];
}
