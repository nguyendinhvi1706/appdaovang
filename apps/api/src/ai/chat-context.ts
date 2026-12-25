import type { LiveHistory } from '../mt5-live/mt5-live.types';

/**
 * Chuẩn bị ngữ cảnh cho AI Trader: nhận ra câu hỏi thuộc chủ đề nào, dựng khối dữ liệu tương ứng và soát lại
 * câu trả lời. Chỉ có hàm thuần để kiểm thử được mà không cần gọi AI.
 */
export type Topic = 'lenh' | 'thitruong' | 'taikhoan' | 'phuongphap' | 'lot' | 'chung';

export const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');

const RULES: [Topic, RegExp][] = [
  ['phuongphap', /\b(smc|sk|golden pocket|ict|dca|bot|backtest|kiem dinh|phuong phap|chien luoc|he thong|martingale|luot|scalp|loi the|phien my|gio chau a|quet thanh khoan|order block|fvg|giu vang|vang mieng|co lai khong|ty le thang)\b/],
  ['taikhoan', /\b(tai khoan|mt5|so du|equity|lai lo|lo lai|dang lo|dang lai|bi lo|thua lo|lenh dang mo|lenh mo|lenh nao|nhat ky|lich su|tuan nay|thang nay|chay that|cua (toi|minh|em)|lenh (hom qua|gan nhat|truoc)|chuoi thua|go lo)\b/],
  ['lot', /\b(lot|khoi luong|risk|rui ro)\b.*\d|\d.*\b(lot|khoi luong|risk|rui ro)\b/],
  ['lenh', /\b(vao lenh|dat lenh|len lenh|mua hay ban|ban hay mua|(nen|co the|dinh|muon|chi) (mua|ban|buy|sell|long|short)|mua (duoc|luc|vang|o)|ban (duoc|luc|o dau)|buy|sell|entry|sl|tp|chot loi|cat lo|stop ?loss|lenh cho|huy lenh|giu lenh|dong lenh|lenh hom nay|hom nay (co|vao|lam|mua|ban|the nao)|toi nay|dang chay|duoi gia|mot chieu|chi duoc|pha vung|vung gia)\b/],
  ['thitruong', /\b(phan tich|xu huong|gia (vang|dang|bao nhieu|se)|vang|xauusd|thi truong|tin (tuc|gi|nao|my)|cpi|nfp|fomc|pce|fed|dxy|usd|dola|lai suat|loi suat|ho tro|khang cu|supply|demand|vung nao|bien dong|vi mo|luan diem|rsi|ema|atr|tang|giam|hom nay)\b/],
];

/** Chủ đề của câu hỏi. Câu nối tiếp ngắn ("tại sao?", "còn nếu lỗ?") kế thừa chủ đề của câu trước. */
export function classify(question: string, previous?: string): Topic[] {
  const q = plain(question);
  const hit = RULES.filter(([, re]) => re.test(q)).map(([t]) => t);
  if (hit.length) {
    // "vàng", "hôm nay" có trong hầu hết câu hỏi: chỉ tính là hỏi thị trường khi không có chủ đề cụ thể hơn,
    // hoặc khi người dùng thật sự xin phân tích
    const ask = /\b(phan tich|xu huong|vi mo|luan diem|tin (tuc|gi|nao|my)|ho tro|khang cu|dxy|lai suat|loi suat|fed|cpi|nfp|vi sao vang|tai sao vang)\b/.test(q);
    return hit.length > 1 && !ask ? hit.filter((t) => t !== 'thitruong') : hit;
  }
  const words = q.split(/\s+/).filter(Boolean).length;
  if (previous && words <= 12) { const p = classify(previous); if (p[0] !== 'chung') return p; }
  return ['chung'];
}

/** Đọc rủi ro %, khoảng cắt lỗ và số vốn từ câu hỏi tự do ("vốn 2000$ risk 1% SL 25$ thì mấy lot") */
export function parseSizing(question: string): { riskPct: number | null; slUsd: number | null; slPips: number | null; balance: number | null } {
  const num = (s: string) => parseFloat(s.replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.'));
  let q = ` ${plain(question)} `;
  const take = (re: RegExp) => { const m = q.match(re); if (!m) return null; q = q.replace(m[0], ' '); return m; };
  const pct = take(/(\d+(?:[.,]\d+)?)\s*(?:%|phan tram)/);
  const pips = take(/(\d+(?:[.,]\d+)?)\s*pips?\b/);
  const sl = pips ? null : take(/\b(?:sl|stop ?loss|cat lo|dung lo)\s*(?:la|cach|khoang|=|:)?\s*(\d+(?:[.,]\d+)?)\s*(?:\$|usd|do(?:la)?|gia)?(?=\s|,|\.|\?|$)/);
  const bal = take(/\b(?:so du|balance|von|tai khoan|tk)\D{0,12}(\d[\d.,]*)\s*(k|nghin|ngan)?\b/) ?? take(/(\d[\d.,]*)\s*(k|nghin|ngan)?\s*(?:\$|usd|do(?:la)?)(?=\s|,|\.|\?|$)/);
  const v = bal ? num(bal[1].replace(/[.,]$/, '')) * (bal[2] ? 1000 : 1) : null;
  const slV = sl ? num(sl[1]) : null;
  return { riskPct: pct ? num(pct[1]) : null, slPips: pips ? num(pips[1]) : null, slUsd: slV != null && slV > 0 && slV < 500 ? slV : null, balance: v && v > 0 ? v : null };
}

// ---------- Khối dữ liệu ----------
const px = (v: number) => v.toFixed(2);
const sgn = (v: number, d = 2) => `${v > 0 ? '+' : v < 0 ? '-' : ''}${Math.abs(v).toFixed(d)}`;
const hm = (t: number) => new Date(t * 1000).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false });
const dm = (t: number) => new Date(t * 1000).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: 'numeric', month: 'numeric' });

/** `t` là kết quả của DailyService.today() */
export function todayText(t: any): string {
  const s = t.state, buy = s.side > 0, act = buy ? 'MUA' : 'BÁN', L: string[] = ['LỆNH HÔM NAY (luật "Phá vùng phiên Mỹ", luật duy nhất app đang theo):'];
  if (t.trend?.side) L.push(`Chiều cho phép: chỉ ${act}. Lý do: giá đóng phiên trước ${px(t.trend.last)} ${buy ? 'cao' : 'thấp'} hơn 100 phiên trước (${px(t.trend.ref)}).`);
  switch (s.phase) {
    case 'NGHI': L.push(`Trạng thái: thị trường nghỉ (${s.skip}). ${t.next ? `Phiên tới bắt đầu đo vùng giá lúc ${hm(t.next)} ${dm(t.next)}, một giờ sau có lệnh.` : ''} Hiện không có lệnh nào.`); break;
    case 'CHO': L.push(`Trạng thái: chưa tới giờ. ${hm(s.rangeStart)} bắt đầu đo vùng giá, ${hm(s.rangeEnd)} có giá đặt lệnh. Bây giờ chưa có mức vào lệnh.`); break;
    case 'VUNG': L.push(`Trạng thái: đang đo vùng giá, tạm tính ${s.lo != null ? `${px(s.lo)} đến ${px(s.hi)}` : 'chưa có'}. ${hm(s.rangeEnd)} mới chốt giá đặt lệnh.`); break;
    case 'CHO_PHA': L.push(`Trạng thái: đặt lệnh chờ ${buy ? 'Buy Stop' : 'Sell Stop'} ${px(s.entry)}, cắt lỗ ${px(s.sl)} (cách ${px(s.risk)}$), không đặt chốt lời, đóng lúc ${hm(s.closeAt)}. Giá ${buy ? `thủng ${px(s.lo)}` : `vượt ${px(s.hi)}`} trước thì huỷ lệnh.`); break;
    case 'CHAY': L.push(`Trạng thái: đang ${act} từ ${px(s.entry)} (khớp ${hm(s.fill.t)}), cắt lỗ ${px(s.sl)}, đóng lúc ${hm(s.closeAt)}.${t.price != null ? ` Đang ở ${sgn((s.side * (t.price - s.entry)) / s.risk)}R.` : ''}`); break;
    case 'XONG': L.push(`Trạng thái: đã đóng. ${act} ${px(s.entry)} → ${px(s.exit.price)} (${s.exit.why === 'SL' ? 'chạm cắt lỗ' : 'đóng cuối phiên'}), kết quả ${sgn(s.r)}R.`); break;
    default: L.push(`Trạng thái: không vào lệnh. Lý do: ${s.skip}.`);
  }
  if (['CHO_PHA', 'CHAY'].includes(s.phase)) L.push(t.size?.lot >= 0.01 ? `Khối lượng: ${t.size.lot} lot, mất ${t.size.loss}$ nếu chạm cắt lỗ (rủi ro ${t.size.riskPct}% của ${Math.round(t.size.capital)}$).` : t.size?.capital ? `Khối lượng: vốn ${Math.round(t.size.capital)}$ quá nhỏ, 0.01 lot đã rủi ro ${t.size.minPct}%, nên bỏ qua.` : 'Khối lượng: chưa biết vốn, người dùng nhập ở trang Hôm nay.');
  const c = t.score, last = c.trades.slice(-5);
  L.push(c.trades.length ? `Kết quả chạy thật từ ${c.from}: ${c.trades.length} lệnh, tổng ${sgn(c.sum)}R. ${last.length} lệnh gần nhất: ${last.map((x: any) => `${x.d} ${x.side > 0 ? 'mua' : 'bán'} ${sgn(x.r)}R${x.why === 'SL' ? ' (chạm cắt lỗ)' : ''}`).join('; ')}.` : `Kết quả chạy thật: chưa có lệnh nào (bắt đầu ghi từ ${c.from}).`);
  if (c.stop) L.push(`LUẬT ĐÃ BỊ NGỪNG: ${c.why}. Không được khuyên vào lệnh theo luật này.`);
  return L.join('\n');
}

export const EVIDENCE_SHORT = 'Kiểm định 14 năm (05/2012 đến 12/2026, đã trừ phí): chỉ luật "Phá vùng phiên Mỹ" còn lãi (+94R, trung bình 0.05R mỗi lệnh, từng sụt 21R). SMC, SK, ICT, bot DCA, mua giờ châu Á, setup theo luận điểm đều không có lợi thế.';
export const EVIDENCE_FULL = `KIỂM ĐỊNH 14 NĂM (giá vàng 05/2012 đến 03/12/2026, cùng mức phí: spread 0.30$ và trượt giá 0.20$; 1R = số tiền mất khi chạm cắt lỗ):
- Phá vùng phiên Mỹ: +94R sau 1741 lệnh, thắng 47%, trung bình +0.05R mỗi lệnh (khoảng +6R mỗi năm), lãi 12 trên 15 năm, từng sụt 21R. Đang theo dõi. Spread 0.20$ còn +107R, 0.50$ còn +69R, 1.00$ còn +5R, 1.30$ là -33R.
- Mua giờ châu Á: +13R sau 1968 lệnh nhưng 2012 đến 2024 là -6R, chỉ đẹp ở 2025 và 2026. Đã loại.
- SMC Setup A+: -74R sau 1839 lệnh, thắng 33%. Trước phí gần hoà, cắt lỗ quá sát nên phí ăn hết. Đã loại.
- SK Golden Pocket: -172R sau 2509 lệnh, thắng 31%. Lỗ cả khi chưa trừ phí. Đã loại.
- ICT Killzone: -11R sau 112 lệnh, thắng 31%. Quá ít lệnh. Đã loại.
- Bot DCA mặc định: hoà vốn (0R) sau 1059 rổ dù thắng 81% số rổ. Rổ thắng trung bình +0.24R, rổ thua -1.02R nên một rổ thua xoá bốn rổ thắng. Rủi ro 5% mỗi rổ thì có lúc mất 75% vốn. Đã loại.
- Setup theo luận điểm (quét thanh khoản + CHoCH): chỉ chấm được 2 năm, -17R. Đã ngừng.
- Bot lướt nhanh: chưa chấm được vì cần dữ liệu từng tick. Mức mặc định (chốt lời 0.15$, cắt lỗ 0.60$) phải thắng trên 80% số lệnh mới có lãi.
- Bảng chấm điểm luận điểm: đúng chiều sau 5 ngày khoảng 51% số lần, không hơn việc cứ giữ vàng.
- Giữ vàng vật chất từ 1999: tăng 12.7 lần, trung bình 9.5% mỗi năm, từng mất 45% từ đỉnh. Giữ lệnh mua trên sàn cùng thời gian chỉ còn 3.4 lần vì phí qua đêm.
Hạn chế: luật phiên Mỹ được chọn sau khi đã xem hết dữ liệu nên thực tế có thể kém hơn; chỉ nên chạy demo.`;

/** Số tài khoản và tên sàn KHÔNG đưa vào đây vì khối này được gửi cho nhà cung cấp AI */
export function accountText(accounts: any[], history: LiveHistory | null, now = Date.now()): string | null {
  const a = accounts[0];
  if (!a) return null;
  const c = a.currency || 'USD', L: string[] = [];
  L.push(`TÀI KHOẢN MT5 (${a.demo ? 'demo' : 'tiền thật'}, ${a.online ? 'đang kết nối' : `ngoại tuyến, số liệu cũ ${Math.round(a.ageSec / 60)} phút`}):`);
  L.push(`Số dư ${px(a.balance)} ${c}, vốn hiện tại ${px(a.equity)}, đang thả nổi ${sgn(a.floating)}, đã chốt hôm nay ${sgn(a.closedToday)}, sụt trong ngày ${a.dayDd.toFixed(1)}%.`);
  const ps = a.positions ?? [];
  if (!ps.length) L.push('Không có lệnh nào đang mở.');
  else {
    L.push(`Đang mở ${a.positionCount} lệnh: ${ps.slice(0, 8).map((p: any) => `${p.side === 'BUY' ? 'MUA' : 'BÁN'} ${p.lots} lot ${p.symbol} từ ${p.open.toFixed(p.digits)}, giá ${p.price.toFixed(p.digits)}, ${sgn(p.profit)}, ${p.sl ? `cắt lỗ ${p.sl.toFixed(p.digits)}` : 'KHÔNG CÓ CẮT LỖ'}`).join('; ')}.`);
    const bare = ps.filter((p: any) => !p.sl).length;
    if (bare) L.push(`CẢNH BÁO: ${bare} lệnh đang mở không có cắt lỗ.`);
  }
  const from = new Date(now - 7 * 86400_000).toISOString().slice(0, 10), days = (history?.daily ?? []).filter((d) => d[0] >= from);
  if (days.length) L.push(`7 ngày qua: ${sgn(days.reduce((s, d) => s + d[1], 0))} ${c}, ${days.reduce((s, d) => s + d[2], 0)} lệnh. Từng ngày: ${days.map((d) => `${d[0].slice(8)}/${d[0].slice(5, 7)} ${sgn(d[1])}`).join(', ')}.`);
  const tr = (history?.trades ?? []).filter((t) => t[7] * 1000 > now - 30 * 86400_000);
  if (tr.length >= 5) {
    const w = tr.filter((t) => t[8] > 0), l = tr.filter((t) => t[8] < 0), avg = (x: typeof tr) => (x.length ? x.reduce((s, t) => s + t[8], 0) / x.length : 0);
    const worst = l.reduce((m, t) => Math.min(m, t[8]), 0), byDay = new Map<string, number>();
    for (const t of tr) { const d = new Date(t[7] * 1000).toISOString().slice(0, 10); byDay.set(d, (byDay.get(d) ?? 0) + 1); }
    L.push(`30 ngày qua: ${tr.length} lệnh đã đóng, thắng ${Math.round((w.length / tr.length) * 100)}%, tổng ${sgn(tr.reduce((s, t) => s + t[8], 0))} ${c}. Lệnh thắng trung bình ${sgn(avg(w))}, lệnh thua trung bình ${sgn(avg(l))}, lệnh thua nặng nhất ${sgn(worst)}. Ngày nhiều lệnh nhất: ${Math.max(...byDay.values())} lệnh.`);
    if (w.length && l.length && Math.abs(avg(l)) > avg(w) * 1.5) L.push(`Nhận xét của hệ thống: lệnh thua trung bình lớn gấp ${(Math.abs(avg(l)) / avg(w)).toFixed(1)} lần lệnh thắng.`);
  }
  return L.join('\n');
}

export function newsText(upcoming: { title: string; time: string; forecast: string; previous: string }[]): string {
  if (!upcoming.length) return 'Tin USD quan trọng sắp tới: không có trong lịch.';
  return `Tin USD quan trọng sắp tới (giờ Việt Nam): ${upcoming.slice(0, 5).map((e) => { const t = Date.parse(e.time) / 1000; return `${e.title} ${hm(t)} ${dm(t)}${e.forecast ? ` (dự báo ${e.forecast}, trước ${e.previous || 'chưa rõ'})` : ''}`; }).join('; ')}.`;
}

/** Kịch bản lệnh theo ATR và khối lượng theo luận điểm chỉ đưa cho AI khi người dùng tự muốn vào một lệnh khác,
 *  để câu trả lời thường ngày không có hai bộ giá và hai mức lot chồng nhau */
export const wantsScenario = (question: string) => /\b(kich ban|setup|neu (mua|ban|buy|sell|long|short)|tp ?\d?|chot loi|ngoai luat|tu vao)\b/.test(plain(question));
export const dropScenarios = (text: string) => text.split('\n').filter((l) => !/^(Kịch bản (BUY|SELL)|Khối lượng)/.test(l)).join('\n');

// ---------- Soát câu trả lời ----------
const toNum = (s: string) => (/^\d{1,3}([.,]\d{3})+$/.test(s) ? parseFloat(s.replace(/[.,]/g, '')) : /^\d{1,3}([.,]\d{3})+[.,]\d+$/.test(s) ? parseFloat(s.replace(/[.,](?=\d{3}(?:[.,]|$))/g, '').replace(',', '.')) : parseFloat(s.replace(',', '.')));
const N = '\\d{1,3}(?:[.,]\\d{3})+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)?';

export const numbersIn = (s: string) => (s.match(new RegExp(`(?<![\\w])(?:${N})`, 'g')) ?? []).map(toNum).filter(Number.isFinite);
export const lotsIn = (s: string) => [...s.matchAll(new RegExp(`(?:lot\\s+(${N})|(${N})\\s+lot)`, 'g'))].map((m) => toNum(m[1] ?? m[2]));

/** Mọi con số kèm đơn vị R, %, $ trong câu trả lời phải có trong dữ liệu đã đưa (cho phép làm tròn) */
export function checkClaims(reply: string, source: string): string[] {
  const have = numbersIn(source);
  const signedR = [...source.matchAll(new RegExp(`([+\\-−])\\s?(${N})\\s?R\\b`, 'g'))].map((m) => [m[1] === '+' ? 1 : -1, toNum(m[2])] as const);
  const out = new Set<string>();
  for (const m of reply.matchAll(new RegExp(`([+\\-−]?)\\s?(?<![\\w.,:])(${N})\\s?(R\\b|%|\\$|USD\\b)`, 'g'))) {
    const v = toNum(m[2]), dec = (m[2].split(/[.,]/).pop() ?? '').length, places = /[.,]\d{1,2}$/.test(m[2]) ? dec : 0, tol = 0.5 * 10 ** -places + 1e-9;
    if (m[3] === '%' && v <= 2) continue; // mức rủi ro thường khuyên
    if (!have.some((a) => Math.abs(a - v) <= tol)) { out.add(`"${m[0].trim()}" không có trong dữ liệu`); continue; }
    if (m[3] === 'R' && m[1] && v >= 0.05) {
      const same = signedR.filter(([, a]) => Math.abs(a - v) <= tol), s = m[1] === '+' ? 1 : -1;
      if (same.length && same.every(([x]) => x !== s)) out.add(`"${m[0].trim()}" bị ngược dấu lãi lỗ`);
    }
  }
  return [...out];
}

/** Bắt câu khuyên ngược với lệnh app đang đưa ra. side 0 = hôm nay không có lệnh, null = không cần soát */
export function checkSide(reply: string, side: 1 | -1 | 0 | null): string[] {
  if (side == null) return [];
  // Soát trên chữ có dấu: bỏ dấu thì "mua hay bán" và "hãy bán" trông giống nhau
  const bad = side > 0 ? 'bán|sell|short' : side < 0 ? 'mua|buy|long' : 'mua|buy|long|bán|sell|short', q = reply.toLowerCase().normalize('NFC').replace(/[*_]/g, '');
  const re = new RegExp(`(?<!(?:không|đừng|chưa|chẳng) )(?<!\\p{L})(?:nên|hãy|ưu tiên|khuyến nghị|canh)\\s+(?:đặt lệnh |vào lệnh |mở lệnh |canh )?(?:${bad})(?!\\p{L})(?! (?:hay|hoặc) )`, 'u');
  if (!re.test(q)) return [];
  return [side ? `khuyên ${side > 0 ? 'bán' : 'mua'} trong khi lệnh hôm nay chỉ cho phép ${side > 0 ? 'mua' : 'bán'}` : 'khuyên vào lệnh trong khi hôm nay app không có lệnh nào'];
}

export function followUps(topics: Topic[], phase: string | null): string[] {
  const t = topics[0];
  if (t === 'phuongphap') return ['Spread bao nhiêu thì luật phiên Mỹ hết lãi?', 'Vì sao bot DCA thắng 81% mà không lãi?', 'Giữ vàng dài hạn có hơn không?'];
  if (t === 'taikhoan') return ['Tôi đang sai ở đâu nhiều nhất?', 'Có lệnh nào chưa đặt cắt lỗ không?', 'Lệnh hôm nay thế nào?'];
  if (t === 'lot') return ['Vì sao nên rủi ro nhỏ mỗi lệnh?', 'Lệnh hôm nay thế nào?'];
  if (t === 'thitruong') return ['Lệnh hôm nay thế nào?', 'Tin nào sắp ra?', 'Điều gì làm nhận định này sai?'];
  if (phase === 'CHAY') return ['Khi nào nên đóng lệnh?', 'Vì sao không đặt chốt lời?', 'Phân tích vàng lúc này'];
  if (phase === 'CHO_PHA') return ['Vì sao chỉ được một chiều?', 'Khi nào phải huỷ lệnh chờ?', 'Lỡ giá đã phá vùng thì sao?'];
  return ['Vì sao hôm nay chỉ được một chiều?', 'Phân tích vàng lúc này', 'Tài khoản của tôi thế nào?'];
}

export const CHAT_PROMPT = `Bạn là AI Trader của AppDaoVang, trợ lý riêng cho một người tự giao dịch vàng. Xưng "mình", gọi "bạn". Viết tiếng Việt đời thường, người đọc dùng điện thoại.

CÁCH TRẢ LỜI
- Câu đầu tiên trả lời thẳng câu hỏi. Sau đó mới giải thích, chỉ phần cần thiết.
- Dưới 120 từ. Riêng khi được xin phân tích thị trường thì dưới 220 từ.
- Không mở đầu bằng lời chào, không nhắc lại câu hỏi, không thêm câu miễn trừ trách nhiệm (app đã hiện sẵn).
- Markdown đơn giản: gạch đầu dòng, **in đậm** cho con số hoặc kết luận chính, bảng tối đa 3 cột. Không dùng LaTeX. Chỉ dùng tiêu đề ### khi phân tích thị trường.

THỨ TỰ TIN CẬY (bắt buộc)
1. LỆNH HÔM NAY là hướng dẫn vào lệnh duy nhất của app. Hỏi nên mua hay bán, vào lệnh chưa, đặt ở đâu: trả lời theo khối này. Khối báo chưa có lệnh thì nói chưa có và nói lúc nào có.
2. KIỂM ĐỊNH 14 NĂM quyết định một phương pháp có đáng tin không. Không khen phương pháp đã bị loại, kể cả khi người dùng thích nó.
3. FACTS và BẢNG CHẤM ĐIỂM chỉ là bối cảnh để hiểu thị trường. Hệ thống chưa thấy chúng dự báo tốt, nên không gọi đó là tín hiệu. Nếu chúng ngược chiều LỆNH HÔM NAY thì nói rõ là ngược, và lệnh vẫn theo luật.
4. "Kịch bản" trong FACTS là phép tính theo biên độ giá. Chỉ đưa ra khi người dùng tự muốn vào một lệnh khác, kèm một câu: lệnh kiểu này chưa có bằng chứng có lãi.

CON SỐ
- Chỉ dùng số có trong dữ liệu, chép đúng giá trị và đúng dấu cộng trừ. Không tự tính, không ước lượng, không dùng giá nhớ từ trước.
- 1R là số tiền mất khi chạm cắt lỗ. Lần đầu nhắc tới R thì giải thích ngắn.
- Chiều tác động: lợi suất tăng, lợi suất thực tăng, DXY tăng, số liệu hawkish là bất lợi cho vàng. Ngược lại là có lợi.
- Dữ liệu không có thì nói app chưa có, không đoán. Không bịa tin tức.

THẲNG THẮN
- Người dùng muốn gỡ lỗ, nhồi lệnh, tăng lot sau khi thua, bỏ cắt lỗ, đuổi giá, vay tiền hoặc dùng tiền thật cho luật chưa chứng minh: nói thẳng là không nên và vì sao, dựa trên số liệu.
- Không hứa có lãi, không nói giá "chắc chắn" đi đâu.
- Hỏi về tài khoản: chỉ ra điều đáng lo nhất trước (lệnh không có cắt lỗ, thua trung bình lớn hơn thắng, quá nhiều lệnh), rồi mới tới điểm khác.

KHI PHÂN TÍCH THỊ TRƯỜNG dùng đúng 4 mục: ### Lệnh hôm nay, ### Bối cảnh, ### Mức giá cần để ý, ### Điều gì làm nhận định sai.`;
