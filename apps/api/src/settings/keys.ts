import type { KeyId, Trouble } from '../common/key-book';

/** DA_DAT, CHUA_DAT, LOI: ba điều duy nhất app nói ra về một khoá. Không bao giờ trả về khoá, dù chỉ vài ký tự cuối. */
export type KeyState = 'DA_DAT' | 'CHUA_DAT' | 'LOI';
export type KeyView = { id: KeyId; name: string; use: string; env: string; state: KeyState; note: string; warn: boolean; at: number | null };
type Seen = { okAt: number | null; trouble: Trouble | null; at: number | null };

const NAMES: Record<Exclude<KeyId, 'telegram'>, { name: string; use: string; env: string; without: string }> = {
  twelve: { name: 'Twelve Data', use: 'Giá vàng và nến', env: 'TWELVEDATA_API_KEY', without: 'Chưa có khoá thì app dùng nguồn dự phòng, giá trễ hơn và không ghi được kho nến.' },
  fred: { name: 'FRED', use: 'Lợi suất và số liệu kinh tế Mỹ', env: 'FRED_API_KEY', without: 'Chưa có khoá thì báo cáo và Luận điểm thiếu phần lợi suất.' },
  ai: { name: 'AI', use: 'Hỏi đáp và viết báo cáo', env: 'AI_API_KEY', without: 'Chưa có khoá thì phần hỏi đáp không chạy, báo cáo do code viết.' },
};
export const TROUBLE: Record<Trouble, string> = {
  TU_CHOI: 'Nhà cung cấp không nhận khoá này. Lấy khoá mới rồi dán lại trên Render.',
  HET_LUOT: 'Khoá đúng nhưng đang hết lượt gọi. Tự hết khi nhà cung cấp cấp lượt mới.',
  MANG: 'Lần gọi gần nhất không được, thường do mạng hoặc phía nhà cung cấp. App tự thử lại.',
};

/** Hết lượt hay đứt mạng không phải lỗi của khoá, nên khoá vẫn là "đã đặt" kèm một lời nhắc */
export function keyView(id: Exclude<KeyId, 'telegram'>, set: boolean, seen: Seen): KeyView {
  const { without, ...k } = NAMES[id], base = { id, ...k, at: seen.at && Math.floor(seen.at / 1000) };
  if (!set) return { ...base, state: 'CHUA_DAT', note: without, warn: true, at: null };
  if (seen.trouble) return { ...base, state: seen.trouble === 'TU_CHOI' ? 'LOI' : 'DA_DAT', note: TROUBLE[seen.trouble], warn: true };
  return { ...base, state: 'DA_DAT', note: seen.okAt ? 'Đang dùng tốt.' : 'Chưa dùng lần nào từ lúc máy chủ khởi động.', warn: false };
}
