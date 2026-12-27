import type { ConflictCode, Level } from './types';

/**
 * Nhận định của analyze.ts đáng tin tới đâu, đo trên nến thật từ 07/2013 đến 12/2026: mỗi ngày giao dịch hai mốc 13:30 và 21:00
 * giờ Việt Nam, mỗi mốc chỉ dùng nến đã đóng trước đó. Chưa có vĩ mô, vì app chưa lưu lịch sử vĩ mô, nên đây là kết quả của riêng phần giá.
 * Đổi cách tính trong analyze.ts thì phải đo lại các số dưới đây.
 */
export const MEASURED = {
  from: '07/2013', to: '12/2026', moments: 6906,
  /** Nhận định có chiều còn giữ nguyên sau một phiên, theo mức chắc chắn (%) */
  hold: { CAO: 90, VUA: 74, THAP: 58 } satisfies Record<Level, number>,
  /** Năm phiên sau, giá đi đúng phía đã nghiêng (%) và số tương ứng nếu lúc nào cũng đoán tăng */
  right: 52, always: 54,
};

/**
 * Những lần trước gặp mâu thuẫn này thì sau đó ra sao, tính theo ngày lúc 21:00. Một đợt là các ngày liền nhau, cách đợt sau hơn 5 phiên.
 * Hai câu quen thuộc "quá mua thì sắp giảm" và "quá bán thì sắp bật" đều không đúng trên số liệu này.
 */
export const PAST: Partial<Record<ConflictCode, string>> = {
  XU_HUONG_DA: 'Từ 2013 đã gặp 109 đợt. Sau 20 phiên, xu hướng đổi hẳn theo đà ở 21% số lần, lúc hai bên thuận nhau là 10%.',
  XU_HUONG_CAU_TRUC: 'Từ 2013 đã gặp 101 đợt. Sau 10 phiên, xu hướng lớn vẫn còn ở 81% số lần và đổi hẳn ở 13%.',
  KHUNG_4_GIO: 'Từ 2013 đã gặp 159 đợt. Sau 10 phiên, xu hướng lớn vẫn còn ở 90% số lần, gần bằng lúc không có mâu thuẫn nào (91%).',
  KHUNG_NHO: 'Từ 2013 đã gặp 107 đợt. Sau 5 phiên, khung nhỏ quay về theo khung ngày ở 47% số lần, khung ngày đổi theo khung nhỏ chỉ 6%.',
  QUA_MUA: 'Từ 2013 đã gặp 25 đợt. Trong 5 phiên sau, giá lên thêm hơn 1.5 lần biên độ ngày ở 58% số lần, rơi hơn chừng đó ở 38%. Quá mua không có nghĩa là sắp giảm.',
  QUA_BAN: 'Từ 2013 chỉ gặp 13 đợt. Trong 5 phiên sau, giá không bật mạnh nhiều hơn ngày thường.',
  CO_HEP: 'Lúc giá co hẹp, khung 4 giờ đổi chiều ngay phiên sau ở 33% số lần, lúc khác là 24%.',
};
