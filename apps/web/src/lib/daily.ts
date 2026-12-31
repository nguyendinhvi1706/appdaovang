export type Phase = 'NGHI' | 'CHO' | 'VUNG' | 'CHO_PHA' | 'CHAY' | 'XONG' | 'BO';
export type DayState = {
  date: string; side: 1 | -1 | 0; phase: Phase; rangeStart: number; rangeEnd: number; closeAt: number;
  hi: number | null; lo: number | null; entry: number | null; sl: number | null; risk: number | null;
  fill: { t: number; price: number } | null; exit: { t: number; price: number; why: 'SL' | 'GIO' } | null; r: number | null; skip: string | null;
};
/** [giây UTC, mở, cao, thấp, đóng] */
export type Bar = [number, number, number, number, number];
export type LogTrade = { d: string; side: 1 | -1; en: number; sl: number; ex: number; why: 'SL' | 'GIO'; r: number };
export type Prefs = { capital: number; riskPct: number; lab: boolean };
export type Today = {
  now: number; price: number | null; bid: number | null; ask: number | null; state: DayState; bars: Bar[];
  prev: { state: DayState; bars: Bar[] } | null; next: number | null; feedError: string | null; trouble?: string | null;
  trend: { side: 1 | -1 | 0; last: number; ref: number; refDate: string } | null;
  size: { capital: number; from: 'nhap' | 'mt5' | null; riskPct: number; lot: number; loss: number; minPct: number; ready: boolean };
  prefs: Prefs;
  /** Bot phiên Mỹ trong MT5, null nếu chưa nối */
  bot: { online: boolean; ageSec: number; state: string; live: { algo: boolean; phase: string } } | null;
  score: { from: string; trades: LogTrade[]; skips: number; sum: number; dd: number; stop: boolean; why: string | null; minJudge: number; expect: { mean: number; sd: number; trades: number; maxDD: number } };
};

const TZ = 'Asia/Ho_Chi_Minh';
export const px = (v: number) => v.toFixed(2);
export const hm = (t: number) => new Date(t * 1000).toLocaleTimeString('vi-VN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
export const dayName = (t: number) => {
  const s = new Date(t * 1000).toLocaleDateString('vi-VN', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
export const rText = (r: number, d = 2) => {
  const a = Math.abs(r).toFixed(d);
  return `${Number(a) === 0 ? '' : r > 0 ? '+' : '−'}${a.replace('.', ',')}R`;
};
export const num = (v: number, d = 0) => v.toLocaleString('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d });
export const rTone = (r: number) => (r > 0.004 ? 'text-emerald-400' : r < -0.004 ? 'text-red-400' : 'text-gray-300');
export function left(sec: number) {
  const m = Math.max(1, Math.ceil(sec / 60));
  if (m < 60) return `${m} phút`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h} giờ ${m % 60} phút` : `${h} giờ`;
  return `${Math.floor(h / 24)} ngày${h % 24 ? ` ${h % 24} giờ` : ''}`;
}

/** Khoá lưu hội thoại AI trên máy, xoá khi đăng xuất */
export const CHAT_KEY = 'ai:chat';

const vnDay = (t: number) => Math.floor((t + 7 * 3600) / 86400);
/** Phiên Mỹ kéo qua nửa đêm, nên sáng hôm sau app vẫn đang hiện phiên tối qua. Phải gọi đúng tên, kẻo đọc nhầm là phiên của hôm nay. */
export function sessionName(start: number, now: number): string {
  const ago = vnDay(now) - vnDay(start);
  return ago < 1 ? 'phiên này' : ago === 1 ? 'phiên tối qua' : `phiên ${dayName(start).toLowerCase()}`;
}

/** Một câu tóm tắt trạng thái lệnh hôm nay, dùng ở trang Hôm nay và đầu trang AI */
export function headline(d: Today, now: number): { title: string; sub: string; tone?: string } {
  const s = d.state, buy = s.side > 0, only = s.side ? `Hôm nay chỉ ${buy ? 'mua' : 'bán'}` : 'Chưa rõ xu hướng';
  switch (s.phase) {
    case 'NGHI': return { title: s.skip === 'Cuối tuần' ? 'Thị trường nghỉ cuối tuần' : `Thị trường nghỉ ${s.skip}`, sub: d.next ? `Phiên tới lúc ${hm(d.next)} ${dayName(d.next).toLowerCase()}, còn ${left(d.next - now)}.` : '' };
    case 'CHO': return { title: only, sub: `Vùng giá đo từ ${hm(s.rangeStart)}, có lệnh lúc ${hm(s.rangeEnd)}. Còn ${left(s.rangeEnd - now)}.` };
    case 'VUNG': return { title: only, sub: `Đang đo vùng giá. Có lệnh lúc ${hm(s.rangeEnd)}, còn ${left(s.rangeEnd - now)}.` };
    case 'CHO_PHA': return { title: `${buy ? 'Mua khi giá vượt' : 'Bán khi giá thủng'} ${px(s.entry!)}`, sub: `Đặt lệnh chờ bây giờ. Giá ${buy ? `thủng ${px(s.lo!)}` : `vượt ${px(s.hi!)}`} trước thì huỷ.` };
    case 'CHAY': {
      const r = d.price != null ? (s.side * (d.price - s.entry!)) / s.risk! : null;
      return { title: r == null ? `Đang ${buy ? 'mua' : 'bán'} từ ${px(s.entry!)}` : `Đang ${buy ? 'mua' : 'bán'}, ${rText(r)}`, sub: `Vào ${px(s.entry!)} lúc ${hm(s.fill!.t)}. Đóng lúc ${hm(s.closeAt)}, còn ${left(s.closeAt - now)}.`, tone: r == null ? '' : rTone(r) };
    }
    case 'XONG': return { title: `${rText(s.r!)} ${sessionName(s.rangeStart, now)}`, sub: `${buy ? 'Mua' : 'Bán'} ${px(s.entry!)}, đóng ${px(s.exit!.price)}${s.exit!.why === 'SL' ? ' vì chạm cắt lỗ' : ' cuối phiên'}.`, tone: rTone(s.r!) };
    default: return { title: `${sessionName(s.rangeStart, now).replace('phiên', 'Phiên')} không vào lệnh`, sub: `${s.skip}.` };
  }
}
