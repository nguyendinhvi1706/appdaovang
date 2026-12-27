/**
 * Soát chữ do AI viết trước khi cho người dùng đọc: con số, tên riêng, lời khuyên, lời đoán giá, chữ rác.
 * Toàn hàm thuần. Thà bắt nhầm rồi để code viết thay, còn hơn để lọt một con số không có thật.
 */
const norm = (s: string) => s.normalize('NFC').replace(/[\u2010-\u2015]/g, '-').replace(/\u2212/g, '-');
/** Tìm từ tiếng Việt. \b của JavaScript không hiểu chữ có dấu nên phải tự chặn hai đầu. */
export const word = (list: string, flags = 'iu') => new RegExp(`(?<!\\p{L})(?:${list})(?!\\p{L})`, flags);

// ---------- Con số ----------
/** Một cách hiểu con số, đã nhân nghìn, triệu, tỷ. tol: sai số do làm tròn. */
type Value = { v: number; tol: number };
/** values có hai phần tử khi con số hiểu được hai cách: "1.652" là 1652 hoặc 1,652 */
type Num = { raw: string; values: Value[]; pct: boolean; sign: -1 | 0 | 1; at: number; unit: string };
const SCALE: [RegExp, number][] = [[/^(?:nghìn tỷ|nghìn tỉ|trillion|tn)$/i, 1e12], [/^(?:tỷ|tỉ|billion|bn|B)$/, 1e9], [/^(?:triệu|million|mn|mln|M)$/, 1e6], [/^(?:nghìn|ngàn|thousand|K|k)$/, 1e3]];
/** Đơn vị nào đi kèm thì được giữ lại để so, vì "4 giờ" và "4 phiên" là hai chuyện khác nhau */
const UNITS = 'phiên|tuần|tháng|năm|quý|lần|ngày|giờ|phút|điểm|phần trăm|nghìn|triệu|tỷ|đô|đồng';
const NUMBER = /(?<![\p{L}\d.,/:])([+-]\s?)?(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d+)?)(?!\d)(?:\s?(%|phần trăm|percent|pct|nghìn tỷ|nghìn tỉ|trillion|tn|tỷ|tỉ|billion|bn|B|triệu|million|mn|mln|M|nghìn|ngàn|thousand|K|k)(?!\p{L}))?/gu;
/** Ngày và giờ là một khối riêng, không phải hai con số */
const STAMP = /(?<!\d)\d{1,2}:\d{2}(?!\d)|(?<![\d/])\d{1,2}\/\d{1,2}(?:\/\d{2,4})?(?![\d/])/g;
/** Tên có số: EMA50, H4, Q3 */
const TAG = /(?<!\p{L})\p{L}{1,6} ?\d+(?!\d|[.,]\d)/gu, TAGGED = /^(?:EMA|MA|RSI|ATR|H|D|M|G|Q)\s?\d+$/i;

function valuesIn(s: string, scale: number): Value[] {
  const parts = s.split(/[.,]/), last = parts[parts.length - 1], whole = { v: parseFloat(parts.join('')) * scale, tol: 0.5 * scale };
  if (parts.length === 1) return [whole];
  const dec = { v: parseFloat(`${parts.slice(0, -1).join('')}.${last}`) * scale, tol: 0.5 * 10 ** -last.length * scale };
  return last.length !== 3 || parts[0].length > 3 ? [dec] : parts.length > 2 ? [whole] : [whole, dec];
}
export function readNumbers(text: string): Num[] {
  const s = norm(text).replace(STAMP, (m) => ' '.repeat(m.length)), out: Num[] = [];
  for (const m of s.matchAll(NUMBER)) {
    const suffix = m[3] ?? '', pct = /^(?:%|phần trăm|percent|pct)$/i.test(suffix), scale = pct ? 1 : SCALE.find(([re]) => re.test(suffix))?.[1] ?? 1;
    const after = s.slice(m.index! + m[0].length).replace(/^\s?tháng(?=\s+\d)/i, ''), unit = pct ? '%' : scale > 1 ? suffix : after.match(new RegExp(`^\\s?(\\$|(?:${UNITS})(?!\\p{L}))`, 'iu'))?.[1]?.toLowerCase() ?? '';
    out.push({ raw: m[0].trim(), values: valuesIn(m[2], scale), pct, sign: m[1]?.startsWith('-') ? -1 : m[1] ? 1 : 0, at: m.index!, unit });
  }
  return out;
}
const VI: Record<string, number> = { một: 1, mốt: 1, hai: 2, ba: 3, bốn: 4, tư: 4, năm: 5, lăm: 5, sáu: 6, bảy: 7, tám: 8, chín: 9 }, ROMAN: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4 };
const EN: Record<string, number> = { two: 2, second: 2, twice: 2, double: 2, three: 3, third: 3, triple: 3, four: 4, fourth: 4, five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8, nine: 9, ninth: 9, ten: 10, tenth: 10 };
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WORDS = 'một|mốt|hai|ba|bốn|tư|năm|lăm|sáu|bảy|tám|chín|mười|mươi|trăm|linh|lẻ';
/** "hai mươi lăm" ra 25 */
function wordValue(words: string): number {
  let sum = 0, unit = 0;
  for (const w of words.toLowerCase().split(/\s+/)) {
    if (w === 'mười') { sum += 10; unit = 0; } else if (w === 'mươi') { sum += (unit || 1) * 10; unit = 0; } else if (w === 'trăm') { sum += (unit || 1) * 100; unit = 0; } else if (VI[w]) unit = VI[w];
  }
  return sum + unit;
}
/** Số viết bằng chữ kèm đơn vị: "ba tuần", "tuần thứ ba", "quý III". Bỏ qua "một" vì thường chỉ là mạo từ, và "thứ Ba" viết hoa vì đó là ngày trong tuần. */
type Spelled = { raw: string; value: number; unit: string; at: number };
const spelled = (text: string): Spelled[] => {
  const s = norm(text), out: Spelled[] = [];
  for (const m of s.matchAll(new RegExp(`(?<!\\p{L})((?:${WORDS})(?:\\s+(?:${WORDS}))*)\\s+(${UNITS})(?!\\p{L})`, 'giu'))) if (!/(?:thứ|tháng|chủ)\s+$/i.test(s.slice(0, m.index)) && wordValue(m[1]) > 1) out.push({ raw: m[0], value: wordValue(m[1]), unit: m[2].toLowerCase(), at: m.index! });
  for (const m of s.matchAll(new RegExp(`(?<!\\p{L})([Pp]hiên|[Tt]uần|[Tt]háng|[Nn]ăm|[Qq]uý|[Ll]ần)(?:\\s+\\p{L}+){0,2}\\s+thứ\\s+(${WORDS})(?!\\p{L})`, 'gu'))) out.push({ raw: m[0], value: wordValue(m[2]), unit: m[1].toLowerCase(), at: m.index! });
  for (const m of s.matchAll(/(?<!\p{L})quý\s+(I{1,3}|IV)(?!\p{L})/giu)) out.push({ raw: m[0], value: ROMAN[m[1].toUpperCase()] ?? 0, unit: 'quý', at: m.index! });
  return out;
};
/** Mọi giá trị có trong nguồn, kể cả số viết bằng chữ và tên tháng tiếng Anh */
function valuesOf(source: string) {
  const s = norm(source), loose = new Set<number>(spelled(s).map((x) => x.value));
  for (const w of s.toLowerCase().match(/[a-z]+/g) ?? []) { if (EN[w]) loose.add(EN[w]); const m = MONTHS.findIndex((x) => x === w || (w.length === 3 && w !== 'may' && x.startsWith(w))); if (m >= 0) loose.add(m + 1); }
  for (const m of s.matchAll(/(?<!\p{L})Q([1-4])(?!\d)/gu)) loose.add(+m[1]);
  return { nums: readNumbers(s), loose, stamps: new Set([...(s.match(STAMP) ?? []), ...datesOf(s)]) };
}
/** "July 10" hay "10 July" là 10/7 */
function datesOf(s: string): string[] {
  const at = (name: string) => MONTHS.findIndex((x) => x.startsWith(name.toLowerCase().slice(0, 3))) + 1, names = MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join('|');
  return [...s.matchAll(new RegExp(`\\b(${names})\\.?\\s+(\\d{1,2})\\b|\\b(\\d{1,2})\\s+(${names})\\b`, 'gi'))].flatMap((m) => { const d = +(m[2] ?? m[3]), mo = at(m[1] ?? m[4]); return [`${d}/${mo}`, `${String(d).padStart(2, '0')}/${String(mo).padStart(2, '0')}`]; });
}
const close = (a: Num, b: Num) => a.values.some((x) => b.values.some((y) => Math.abs(x.v - y.v) <= Math.min(x.tol, Math.abs(x.v) * 0.01) + 1e-9));

const RISE = word('tăng|lên|hồi|gains?|ris(?:e|es|ing)|rose|up|higher|rall(?:y|ies|ied)|climb(?:s|ed)?'), FALL = word('giảm|xuống|lùi|loss(?:es)?|falls?|fell|falling|drops?|dropped|declines?|down|lower|slid(?:e|es)?');
/** Đầu và cuối của vế câu chứa vị trí at */
function clause(s: string, at: number): [number, number] {
  let from = 0;
  for (const m of s.matchAll(/[.,;:!?()\n]|(?<!\p{L})(?:và|nhưng|còn|trong khi|and|but|while)(?!\p{L})/gu)) {
    if (/\d/.test(s[m.index! + 1] ?? '') && /\d/.test(s[m.index! - 1] ?? '')) continue; // dấu chấm trong 3.250
    if (m.index! < at) from = m.index! + m[0].length; else return [from, m.index!];
  }
  return [from, s.length];
}
/** Đoạn chữ nói lên hay xuống, 0 nếu không nói hoặc nói cả hai */
const heading = (part: string) => +RISE.test(part) - +FALL.test(part);
/** Con số đang đếm thứ gì. Phiên và ngày coi như một. */
const KIN: [string, RegExp][] = [['phiên', word('phiên|ngày|sessions?|days?|daily')], ['tuần', word('tuần|weeks?|weekly')], ['tháng', word('tháng|months?|monthly')], ['quý', word('quý|quarters?|quarterly')], ['năm', word('năm|years?|yearly|annual|yr')]];
const STREAK = word('straight|consecutive|in a row|streak|liên tiếp|chuỗi');
/** Mọi con số đếm được trong đoạn, kèm thứ nó đếm và hướng của vế câu. vague: nguồn không nói rõ đếm gì. */
function counts(s: string) {
  const digits = readNumbers(s).map((n) => ({ raw: `${n.raw} ${n.unit}`.trim(), size: n.raw.length, value: n.values[0].v, unit: n.unit, at: n.at })), english = [...s.matchAll(/(?<!\p{L})[a-z]+(?!\p{L})/giu)].filter((m) => EN[m[0].toLowerCase()]).map((m) => ({ raw: m[0], size: m[0].length, value: EN[m[0].toLowerCase()], unit: '', at: m.index! }));
  return [...digits, ...spelled(s).map((x) => ({ ...x, size: x.raw.length })), ...english].map((x) => {
    const [from, to] = clause(s, x.at), rest = s.slice(x.at + x.size, to).trim(), near = [...s.slice(from, x.at).trim().split(/\s+/).slice(-3), s.slice(x.at, x.at + x.size), ...rest.split(/\s+/).slice(0, 4)].join(' '), kin = KIN.filter(([, re]) => re.test(near)).map(([k]) => k);
    return { ...x, way: heading(s.slice(from, to)), kin, vague: !kin.length && (!rest || STREAK.test(near)) };
  });
}
/** Con số có thật nhưng bị gắn sang chuyện khác ("9 phiếu" thành "chín phiên") hoặc bị kể ngược ("9 phiên tăng" thành "giảm chín phiên") */
function miscounted(text: string, source: string): string[] {
  const src = counts(source);
  return counts(text).flatMap((x) => {
    const kind = x.unit === 'ngày' ? 'phiên' : x.unit, all = src.filter((y) => y.value === x.value);
    if (!KIN.some(([k]) => k === kind) || !all.length) return [];
    const same = all.filter((y) => y.vague || y.kin.includes(kind));
    return !same.length ? [`${x.raw} (nguồn đếm chuyện khác)`] : x.way && same.every((y) => y.way === -x.way) ? [`${x.raw} (nguồn nói ngược lại)`] : [];
  });
}

/** Con số trong câu tóm tắt tin mà tin gốc không có, hoặc có nhưng ngược dấu */
export function strangeNumbers(text: string, source: string): string[] {
  const { nums, loose, stamps } = valuesOf(source), s = norm(text), out: string[] = [];
  for (const t of s.match(STAMP) ?? []) if (!stamps.has(t)) out.push(t);
  for (const n of readNumbers(s)) {
    const same = nums.filter((x) => close(n, x) && (!n.pct || x.pct));
    if (!same.length) { if (!(n.values.length === 1 && loose.has(n.values[0].v) && !n.pct)) out.push(n.raw); continue; }
    const verb = s.slice(Math.max(0, n.at - 14), n.at).match(/(tăng|giảm)(?:\s\p{L}+)?\s*$/iu)?.[1]?.toLowerCase(), want = verb === 'tăng' ? -1 : verb === 'giảm' ? 1 : 0;
    if (want && same.every((x) => x.sign === want)) out.push(`${verb} ${n.raw} (tin gốc ghi ngược dấu)`);
  }
  const known = [...nums.flatMap((x) => x.values.map((y) => y.v)), ...loose];
  for (const w of spelled(s)) if (!known.includes(w.value)) out.push(w.raw);
  return [...new Set([...out, ...miscounted(s, norm(source))])];
}

/** Chặt hơn, dùng cho báo cáo: con số phải đi đúng với đơn vị như trong dữ liệu ("4 giờ", "100 phiên", "EMA50") */
export function strangePairs(text: string, source: string): string[] {
  const s = norm(text), src = norm(source), key = (x: string) => x.replace(/\s/g, '').toUpperCase(), nums = readNumbers(src), words = spelled(src), out: string[] = [];
  const stamps = new Set(src.match(STAMP) ?? []), tags = new Set((src.match(TAG) ?? []).map(key));
  for (const t of s.match(STAMP) ?? []) if (!stamps.has(t)) out.push(t);
  for (const t of s.match(TAG) ?? []) if (TAGGED.test(t) && !tags.has(key(t))) out.push(t);
  const bare = s.replace(TAG, (m) => (TAGGED.test(m) ? ' '.repeat(m.length) : m));
  for (const n of readNumbers(bare)) if (!nums.some((x) => close(n, x) && x.pct === n.pct && (x.unit === n.unit || !n.unit || (n.unit === '$' && !x.unit && /[.,]/.test(x.raw))))) out.push(n.raw.endsWith(n.unit) ? n.raw : `${n.raw} ${n.unit}`);
  for (const w of spelled(bare)) if (!nums.some((x) => x.values.some((y) => y.v === w.value) && x.unit === w.unit) && !words.some((x) => x.value === w.value && x.unit === w.unit)) out.push(w.raw);
  return [...new Set([...out, ...miscounted(bare, src)])];
}

// ---------- Tên riêng ----------
const US = /\bU\.?S\.?\b|America|Mỹ|Hoa Kỳ|Washington|\bFed\b|FOMC|Federal|Treasury|Trump|White House|Congress/;
/** Tên tiếng Việt và cách nguồn tiếng Anh gọi nó */
const ALIAS: [RegExp, RegExp][] = [
  [/trái phiếu (?:Kho bạc|Chính phủ|chính phủ)(?: Mỹ| Hoa Kỳ)?/g, /Treasur|\byields?\b|\bbonds?\b|trái phiếu|lợi suất/i],
  [/Cục Dự trữ Liên bang(?: Mỹ)?|(?<!\p{L})Fed(?!\p{L})/gu, /\bFed\b|FOMC|Federal Reserve|Cục Dự trữ Liên bang/], [/Bộ Tài chính(?: Mỹ)?|Kho bạc(?: Mỹ)?/g, /Treasur|Bộ Tài chính|Kho bạc/], [/Bộ Lao động(?: Mỹ)?/g, /Labor|BLS|Bộ Lao động/],
  [/Nhà Trắng/g, /White House|Nhà Trắng/], [/Quốc hội(?: Mỹ)?|Thượng viện|Hạ viện/g, /Congress|Senate|House|Quốc hội|Thượng viện|Hạ viện/], [/Phố Wall/g, /Wall Street|stocks?|S&P|Dow|Nasdaq|Phố Wall/i], [/Donald(?= Trump)/g, /Trump/], [/Jerome(?= Powell)/g, /Powell/],
  [/Trung Quốc|Bắc Kinh|(?<=(?:Mỹ|Hoa Kỳ)\s?-\s?)Trung(?!\p{L})/gu, /Chin(?:a|ese)|PBOC|Beijing|yuan|Trung/], [/Nhật Bản|(?<!\p{L})Nhật(?!\p{L})/gu, /Japan|BOJ|Tokyo|yen\b|JPY|Nhật/i], [/Hàn Quốc/g, /Korea|Hàn Quốc/], [/Triều Tiên/g, /North Korea|Triều Tiên/], [/Đài Loan/g, /Taiwan|Đài Loan/], [/Ấn Độ/g, /India|Ấn Độ/],
  [/[Cc]hâu Á/g, /Asia|châu Á/i], [/Trung Đông/g, /Middle East|Trung Đông|Iran|Israel|Houthi|Gaza|Yemen|Syria|Lebanon|Hormuz|Red Sea/], [/Biển Đỏ/g, /Red Sea|Biển Đỏ/], [/Ả Rập Xê Út|Ả Rập Saudi/g, /Saudi|Ả Rập/], [/Thổ Nhĩ Kỳ/g, /Turk|Türk|Thổ Nhĩ Kỳ/],
  [/Liên minh châu Âu|(?:khu vực )?[Cc]hâu Âu|(?<!\p{L})EU(?!\p{L})/gu, /Europ|\bEU\b|euro|ECB|châu Âu/i], [/(?<!\p{L})Đức(?!\p{L})/gu, /German|Đức/], [/(?<!\p{L})Pháp(?!\p{L})/gu, /Fr(?:ance|ench)|Pháp/], [/(?<!\p{L})Anh(?!\p{L})/gu, /\bU\.?K\b|Brit|BOE|England|GBP|Anh/], [/(?<!\p{L})Nga(?!\p{L})/gu, /Russia|Kremlin|Putin|Moscow|Nga/],
  [/Ukraina/g, /Ukrain/], [/Ba Lan/g, /Pol(?:and|ish)|Ba Lan/], [/Hồng Kông/g, /Hong Kong|Hồng Kông/], [/Nam Phi/g, /South Africa|Nam Phi/], [/Tây Ban Nha/g, /Spa(?:in|nish)|Tây Ban Nha/], [/Hà Lan/g, /Netherlands|Dutch|Hà Lan/], [/Thụy Điển/g, /Swed|Thụy Điển/], [/Na Uy/g, /Norw|Na Uy/], [/Thái Lan/g, /Thai/], [/Ai Cập/g, /Egypt|Ai Cập/], [/(?:Cộng hòa )?Séc(?!\p{L})/gu, /Czech|Séc/], [/Italia/g, /Ital/], [/(?<!\p{L})Úc(?!\p{L})/gu, /Australia|RBA|AUD|Úc/], [/Thụy Sĩ/g, /Swiss|Switzerland|SNB|Thụy Sĩ/], [/Giáng [Ss]inh/g, /Christmas|Giáng [Ss]inh|holiday/i], [/Hoa Kỳ|(?<!\p{L})Mỹ(?!\p{L})/gu, US], [/(?<!\p{L})USD(?!\p{L})/gu, /\$|USD|dollar|đô/i],
];
/** Từ viết hoa mà câu nào cũng được dùng */
const COMMON = new Set(['việt', 'nam', 'hai', 'ba', 'tư', 'năm', 'sáu', 'bảy', 'nhật', 'chủ', 'app', 'ema', 'rsi', 'macd', 'atr', 'dxy', 'usd', 'xauusd', 'h1', 'h4', 'd1']);
/** Chữ không thể là một tiếng Việt ("Powell", "GDP"), nên dù đứng đầu câu vẫn là tên riêng hoặc chữ viết tắt */
const foreign = (w: string) => !/^(?:ngh?|gh?|gi|kh|nh|ph|qu|th|tr|ch|[bcdhklmnprstvx])?[aeiouy]{1,3}(?:ch|ng|nh|[cmnpt])?$/.test(w.toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/\p{M}/gu, ''));
/** Tên riêng trong bài mà nguồn không hề nhắc tới */
export function strangeNames(text: string, source: string): string[] {
  const src = norm(source), have = new Set((src.match(/[\p{L}\d&]+/gu) ?? []).map((w) => w.toLowerCase())), out: string[] = [];
  let s = norm(text);
  for (const [vi, en] of ALIAS) s = s.replace(vi, (m) => { if (!en.test(src) && !src.includes(m)) out.push(m); return ' '; });
  for (const line of s.split(/[.!?:;"“”()\n]+/)) {
    const words = line.trim().split(/\s+/);
    words.forEach((raw, i) => {
      const w = raw.replace(/^[^\p{L}]+|[^\p{L}\d]+$/gu, '');
      if (/^\d/.test(raw) || !/^\p{Lu}/u.test(w) || have.has(w.toLowerCase()) || COMMON.has(w.toLowerCase())) return;
      if ((i === 0 && !foreign(w)) || /^(?:I{1,3}|IV)$/.test(w)) return; // chữ đầu câu viết hoa là chuyện thường
      if (w.split(/[-/&]/).every((p) => !p || have.has(p.toLowerCase()))) return;
      out.push(w);
    });
  }
  return [...new Set(out)];
}

// ---------- Lời khuyên và lời đoán giá ----------
const WILL = 'sẽ|sắp|có thể|có khả năng|nhiều khả năng|khả năng cao|dự kiến|dự báo|kỳ vọng|hướng tới(?! (?:tuần|tháng|quý|năm))|nhắm tới|tiến tới|chuẩn bị', MOVE = 'tăng|giảm|lên|xuống|chạm|kiểm tra|phá|vượt|thủng|hồi|bật|rơi|tiếp tục|quay|đảo chiều|đổi chiều|lùi|leo|tích lũy|đi ngang|về (?:mốc|mức|vùng)|(?:mất|giữ) (?:mốc|mức|vùng)';
const OTHER = 'fed|lãi suất|lợi suất|lạm phát|usd|đô la|kinh tế|việc làm|chính phủ|ngân hàng';
const FORECAST = [
  new RegExp(`(?<!\\p{L})(?:giá|vàng|kim loại quý|xau\\w*|xu hướng|đà|cấu trúc)(?!\\p{L})[^.;!?\\n]{0,60}?(?<!\\p{L})(?:${WILL})(?!\\p{L})(?:(?!${OTHER})[^.,;!?\\n]){0,30}?(?<!\\p{L})(?:${MOVE})(?!\\p{L})(?!\\s+(?:${OTHER}))`, 'iu'),
  new RegExp(`(?<!\\p{L})(?:có thể|sẽ|sắp)\\s+(?:khiến|làm|đẩy|kéo|giúp|đưa)[^.,;!?\\n]{0,30}(?:vàng|giá)[^.,;!?\\n]{0,20}(?:${MOVE})(?!\\p{L})`, 'iu'),
  word('(?:sẽ|sắp) (?:tăng|giảm|lên|xuống|bật|rơi|phá|vượt|thủng|hồi)(?! (?:lãi suất|lợi suất|thuế))'),
  word('(?:chưa|không)(?: \\p{L}+){0,2}? phản (?:ánh|ứng)'), // "giá chưa phản ánh tin này" là ngầm bảo giá còn phải chạy
  /(?<!mức |mức độ |độ )(?:chắc chắn|nhất định|đảm bảo|cam kết)(?!\p{L})(?! (?:thấp|vừa|cao|ở mức))/iu,
];
const TRADE = 'mua|bán|buy|sell|long|short|vào lệnh|đặt lệnh|mở lệnh|gom|chốt|cắt lỗ|nắm giữ|giữ lệnh|đứng ngoài|chờ đợi';
const ADVICE = [
  new RegExp(`(?<!\\p{L})(?:nên|hãy|cần|canh|ưu tiên|cân nhắc|khuyến nghị|khuyên)\\s+(?:(?:đặt lệnh|vào lệnh|mở lệnh|canh|chờ|xem xét|cân nhắc|ưu tiên)\\s+)?(?:${TRADE})(?!\\p{L})`, 'iu'),
  /(?<!\p{L})(?:nhà đầu tư|nhà giao dịch|người giao dịch|trader|bạn)(?!\p{L})[^.;\n]{0,24}(?<!\p{L})(?:nên|cần|hãy|phải)(?!\p{L})/iu,
  word('điểm (?:vào|mua|bán)|vùng (?:mua|bán)|cơ hội (?:mua|bán|vào)|tín hiệu (?:mua|bán|vào)|lệnh (?:mua|bán|chờ)|vào lệnh|đặt lệnh|(?<!(?:nhà đầu tư|giới đầu tư|thị trường|hoạt động|áp lực|lực|bán|làn sóng|nhu cầu)\\s(?:\\p{L}+\\s){0,2})chốt lời|cắt lỗ|stop ?loss|take ?profit|SL|TP|buy|sell|lot|đòn bẩy'),
];
const first = (list: RegExp[], text: string) => { for (const re of list) { const m = norm(text).match(re); if (m) return m[0].trim(); } return null; };
/** Đoạn chữ đang đoán giá sẽ đi đâu */
export const forecastIn = (text: string) => first(FORECAST, text);
/** Đoạn chữ đang khuyên giao dịch */
export const adviceIn = (text: string) => first(ADVICE, text);

// ---------- Chữ rác ----------
const MARKS = 'àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ';
/** Đường dẫn, ký hiệu định dạng, câu còn nguyên tiếng Anh. Trả lý do, null nếu sạch. */
export function junkIn(text: string): string | null {
  const s = norm(text).toLowerCase(), letters = (s.match(/\p{L}/gu) ?? []).length, marked = [...s].filter((c) => MARKS.includes(c)).length;
  if (/https?:|www\.|(?<!\p{L})[\w-]+\.(?:com|net|org|vn|io|me|xyz|ru|top|info|gov)(?!\p{L})|@\w/u.test(s)) return 'có đường dẫn hoặc địa chỉ lạ';
  if (/[<>{}[\]|`#*_~\\]|\p{Extended_Pictographic}/u.test(s)) return 'có ký hiệu lạ';
  if (letters < 12) return 'quá ngắn';
  const english = s.match(/(?<!\p{L})(?:macro|trend|momentum|bullish|bearish|breakout|sideways?|hawkish|dovish|outlook|yields?|core|headline|jobless|claims|support|resistance|rebound|pullback|upside|downside|neutral|bias)(?!\p{L})/u)?.[0];
  if (english) return `còn chữ tiếng Anh "${english}"`;
  if (marked * 9 < letters || (s.match(/(?<!\p{L})(?:the|and|with|from|that|this|which|while|after|before|said|will|would|has|have)(?!\p{L})/gu) ?? []).length > 1) return 'chưa viết bằng tiếng Việt';
  return null;
}
/** Bỏ những thứ vô hại mà AI hay thêm: in đậm, gạch đầu dòng, dấu nháy bao quanh, khoảng trắng thừa */
export const tidy = (text: string) => text.normalize('NFC').replace(/\*\*|__/g, '').replace(/^[\s\-•*>"“]+|["”\s]+$/g, '').replace(/[ \t\u00a0\u202f]+/g, ' ').replace(/ ([,.;:!?%])/g, '$1').trim();
