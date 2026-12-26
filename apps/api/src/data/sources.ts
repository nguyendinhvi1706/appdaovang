import { createHash } from 'crypto';

/**
 * Hai kho nến công khai đã dùng để kiểm định 14 năm. Máy chủ tự tải thẳng từ nơi gốc, repo này không chép lại dữ liệu của họ.
 * Địa chỉ ghim theo phiên bản và có mã băm, nên thứ nạp vào kho luôn đúng là thứ đã được kiểm.
 *
 *  - ejtraderLabs/historical-data (Apache 2.0): nến 15 phút 05/2012–03/2022, giờ máy chủ Đông Âu, giá nhân 100.
 *  - SoberCTrader/xauusd (không ghi giấy phép): nến 100 và 500 tick, giờ UTC, gộp lại thành nến 5 phút.
 */
export type Part = {
  id: string; label: string; url: string; sha256: string; bytes: number;
  /** m15: nến 15 phút theo giờ Đông Âu. tick: nến theo số tick, phải gộp thành nến 5 phút. */
  kind: 'm15' | 'tick';
  /** Chỉ lấy dòng trong [from, to) giây UTC */
  from: number; to: number;
  /** Số tick quá thưa nên giờ vắng bị hụt nến. Chỉ dùng cho khung 5 phút, các khung lớn đoạn này lấy từ phần 2012. */
  sparse?: boolean;
};
const at = (iso: string) => Date.parse(`${iso}Z`) / 1000;
const EJT = 'https://raw.githubusercontent.com/ejtraderLabs/historical-data/fbd29b3cd85c0eea4f6e8b81c053f98fb3de22fd/XAUUSD';
const SOBER = 'https://raw.githubusercontent.com/SoberCTrader/xauusd/ef9e39d08ad9171a3719621a850df72c7a4a3846/phase2/CCMonthCapture%20XAUUSD%20';
/** Từ đây trở đi có nến 100 tick, đủ dày để dựng nến 5 phút */
const DENSE = at('2021-01-03T23:00:00');
/** Hai file 100 tick chồng nhau trong ngày này, cắt ở một mốc 15 phút mà cả hai đều đủ. Nến lớn của ngày này được gộp lại sau khi nạp xong. */
const SEAM = at('2026-11-05T00:15:00');

export const PARTS: Part[] = [
  { id: '2012', label: '2012 đến 2020', kind: 'm15', from: 0, to: DENSE, url: `${EJT}/XAUUSDm15.csv`, bytes: 15_559_071, sha256: '4a179fd47494169508165ae74e5d7c642647ace83cb048947193770927621d9e' },
  { id: '2020', label: 'cuối 2020', kind: 'tick', sparse: true, from: at('2020-10-02T00:00:00'), to: DENSE, url: `${SOBER}t500%2020201002-20261113.csv.gz`, bytes: 5_527_240, sha256: '04a60cbd0045460071ff57f05a25ab994954fa17f0e2b810df7f069cf4e88412' },
  { id: '2021', label: '2021 đến 2026', kind: 'tick', from: DENSE, to: SEAM, url: `${SOBER}t100%2020210101-20261105.csv.gz`, bytes: 23_785_071, sha256: '5a1ab562786370fe3659d8aa7f92729e17de06395db525df1a3c3e4ad425639c' },
  { id: '2026', label: 'tháng 11/2026', kind: 'tick', from: SEAM, to: at('2026-12-03T22:00:00'), url: `${SOBER}t100%2020261105-20261203.csv.gz`, bytes: 734_473, sha256: '3e3f37f99adc2d2ce903b36e874fe690fa256f158d18700c27004b296e8e5290' },
];

/** Tải một phần về RAM. Sai dung lượng hoặc sai mã băm thì ném lỗi, không nạp gì. */
export async function download(p: Part, onProgress?: (part: number) => void): Promise<Uint8Array> {
  const res = await fetch(p.url, { signal: AbortSignal.timeout(5 * 60_000) });
  if (!res.ok || !res.body) throw new Error(`Không tải được dữ liệu ${p.label}: HTTP ${res.status}`);
  const out = new Uint8Array(p.bytes), hash = createHash('sha256');
  let n = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    if (n + chunk.length > p.bytes) throw new Error(`Dữ liệu ${p.label} dài hơn bản đã kiểm`);
    out.set(chunk, n); hash.update(chunk); n += chunk.length;
    onProgress?.(n / p.bytes);
  }
  if (n !== p.bytes || hash.digest('hex') !== p.sha256) throw new Error(`Dữ liệu ${p.label} không đúng bản đã kiểm`);
  return out;
}
