/** Dựng file lịch sử giả đúng định dạng của hai kho nến công khai, để kiểm bộ đọc mà không cần dữ liệu thật trong repo */
import { eetOffset } from '../apps/api/src/data/calendar';
import type { Candle } from './walk';

const text = (t: number) => new Date(t * 1000).toISOString().slice(0, 19).replace('T', ' ');
/** Nến 15 phút theo giờ máy chủ Đông Âu, giá nhân 100 */
export const m15File = (c: Candle[]) => 'Date,open,high,low,close,tick_volume\n' + c.map((x) => `${text(x.time + eetOffset(x.time))},${[x.open, x.high, x.low, x.close].map((p) => Math.round(p * 100)).join()},100`).join('\n') + '\n';
/** Nến theo số tick, giờ UTC: mỗi nến 5 phút cắt thành ba đoạn, đoạn giữa chạm đỉnh và đáy */
export const tickFile = (c: Candle[]) => 'time,open,high,low,close,volume\n' + c.map((x) => [[3, x.open, x.open, x.open, x.open], [120, x.open, x.high, x.low, x.close], [290, x.close, x.close, x.close, x.close]]
  .map(([s, ...p]) => `${text(x.time + s)},${p.map((v) => v.toFixed(2)).join()},100`).join('\n')).join('\n') + '\n';
