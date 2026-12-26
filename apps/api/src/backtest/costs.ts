import { SLIP_BP, SPREAD_BP } from '../daily/us-open';

/** Phí tính theo phần vạn của giá, để dữ liệu nhiều năm không bị tính sai khi giá đổi xa mức hiện tại */
export type Costs = {
  spreadBp: number; // mất một lần mỗi lệnh
  slipBp: number;   // mất ở mỗi lần khớp theo giá thị trường hoặc lệnh dừng
};

/** Vàng dùng đúng mức phí của trang Kiểm định và luật phiên Mỹ. Các mã khác là ước tính cho tài khoản thường. */
const TABLE: Record<string, Costs> = {
  XAUUSD: { spreadBp: SPREAD_BP, slipBp: SLIP_BP },
  EURUSD: { spreadBp: 0.9, slipBp: 0.3 },
  GBPUSD: { spreadBp: 1, slipBp: 0.3 },
  USDJPY: { spreadBp: 0.9, slipBp: 0.3 },
  'BTC-USD': { spreadBp: 4, slipBp: 1 },
};
export const costsOf = (symbol: string): Costs => TABLE[symbol.replace('=X', '').toUpperCase()] ?? { spreadBp: 1.5, slipBp: 0.5 };

/** Phí của một lệnh quy ra R. slips: số lần khớp có trượt giá. */
export const costInR = (k: Costs | undefined, entry: number, slDist: number, slips: number) =>
  k && slDist > 0 ? ((k.spreadBp + k.slipBp * slips) * 1e-4 * entry) / slDist : 0;
