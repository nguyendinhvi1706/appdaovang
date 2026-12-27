/** Nghiêng về phía nào của vàng: 1 là tăng, −1 là giảm, 0 là không nghiêng */
export type Lean = -1 | 0 | 1;
export type Level = 'THAP' | 'VUA' | 'CAO';
export type FindingId = 'trend' | 'momentum' | 'structure' | 'macro' | 'volatility';

/** Một nhận định. reasons là các số đo dẫn tới nó, mỗi số đo tự nghiêng về một phía. level: các số đo đó đồng thuận tới đâu. */
export type Finding = { id: FindingId; name: string; lean: Lean; text: string; reasons: { text: string; lean: Lean }[]; level: Level; why: string };
/** Hai số đo nói ngược nhau. heavy: đủ nặng để hạ mức chắc chắn của cả nhận định. past: những lần trước gặp cảnh này thì sau đó ra sao. */
export type Conflict = { code: ConflictCode; a: FindingId; b: FindingId; heavy: boolean; text: string; past?: string };
export type ConflictCode = 'XU_HUONG_DA' | 'XU_HUONG_CAU_TRUC' | 'KHUNG_4_GIO' | 'KHUNG_NHO' | 'XU_HUONG_VI_MO' | 'LOI_SUAT_DO_LA' | 'QUA_MUA' | 'QUA_BAN' | 'CO_HEP';

export type Analysis = {
  /** Giây UTC. Mọi số liệu tính tới lúc này, không dùng nến nào đóng sau nó. */
  at: number; price: number;
  lean: Lean; text: string; level: Level; why: string;
  /** Số đo của giá đang nghiêng tăng, nghiêng giảm và không nghiêng */
  tally: { up: number; down: number; flat: number };
  findings: Finding[]; conflicts: Conflict[]; notes: string[];
  /** Nến 4 giờ đóng qua mức này thì cấu trúc đổi chiều */
  flip: { price: number; text: string } | null;
  /** Đỉnh và đáy 4 giờ gần giá nhất mà chưa bị phá */
  levels: { up: number[]; down: number[] };
  /** Chiều luật phiên Mỹ đang cho phép */
  rule: Lean;
  /** Chỗ dữ liệu chưa ổn, đã làm hạ mức chắc chắn */
  doubts: string[];
  /** Số gốc của mọi con số lẻ trong lời văn, để bước kiểm tra đối chiếu */
  nums: Record<string, number>;
};
