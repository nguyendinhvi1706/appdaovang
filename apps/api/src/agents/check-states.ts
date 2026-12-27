import type { Analysis, Lean } from '../analysis/types';
import { word } from './check-text';

/**
 * Soát những câu tả tình hình mà không nhắc con số nào: "giá nằm dưới các đường trung bình", "bên mua đang mạnh hơn", "khung 4 giờ vừa phá đáy", "áp lực bán mạnh".
 * Mỗi câu như vậy đều tính lại được từ số liệu, nên sai hay nói quá đều bắt được.
 */
const FRAMES: [string, RegExp, string, number[]][] = [['khung ngày', word('khung ngày|(?:EMA ?(?:50|200)|RSI) ngày|D1', 'giu'), 'd1', [50, 200]], ['khung 4 giờ', word('(?:4|bốn) giờ|H4', 'giu'), 'h4', [20, 50]], ['khung 1 giờ', word('(?:1|một) giờ|H1', 'giu'), 'h1', [20, 50]]];
/** Khung giờ được nhắc gần nhất trước vị trí at, không có thì khung nhắc ngay sau đó, vẫn không có thì là khung ngày */
function frameAt(s: string, at: number) {
  const all = FRAMES.flatMap((f) => [...s.matchAll(f[1])].map((m) => ({ f, at: m.index! }))).sort((a, b) => a.at - b.at);
  return (all.filter((x) => x.at < at).pop() ?? all[0])?.f ?? FRAMES[0];
}
/** Khung của đường trung bình đang được nhắc. "EMA20, EMA50 khung 4 giờ": tên khung đứng ngay sau thì theo nó, không thì theo khung nhắc trước đó. */
function frameOf(s: string, from: number, end: number, emas: string[], a: Analysis) {
  const tail = s.slice(end).match(/^[^.,;:]{0,28}/)![0], after = /^\s*(?:khung )?ngày(?!\p{L})/iu.test(tail) ? FRAMES[0] : FRAMES.find((f) => tail.match(f[1])), first = after ?? frameAt(s, from), has = (f: (typeof FRAMES)[number]) => emas.every((n) => a.nums[`${f[2]}Ema${n}`] != null);
  return has(first) ? first : FRAMES.filter((f) => has(f) && s.match(f[1]))[0] ?? first;
}
const SIDE = /(?<!\p{L})(trên|dưới)\s+(?:(?:cả|mọi|tất cả|hai|các|những|đường|mốc|mức)\s+)*(EMA ?\d+(?:(?:,? (?:và|lẫn)|,) (?:cả )?EMA ?\d+)*|đường trung bình|trung bình|đường EMA|EMA|cả hai|hai đường này)/giu;
const BREAK = /(?:phá|vượt|thủng|xuyên|đóng (?:trên|dưới)|đánh mất|mất)(?: \p{L}+){0,3}? (đỉnh|đáy)(?!\p{L})/giu, FAIL = word('chưa|không|suýt|giữ được', 'iu');

// ---------- Nói quá, nói giảm ----------
const LOUD = /(?<!\p{L})(?:(tăng|giảm|lên|xuống|hồi|bật|rơi|lùi|trượt|mua|bán)(?: (?:vào|ra|đang|còn|vẫn|khá|rất|cực|quá))* (?:mạnh|sâu|sốc|vọt|dữ dội|ồ ạt|áp đảo)(?!\p{L})(?! (?:hơn|lên|dần|thêm|nhất)(?!\p{L}))|(lao dốc|bán tháo|sụp đổ|rơi tự do)|(bứt phá|bùng nổ))(?!\p{L})/giu;
const SOFT = /(?<!\p{L})(?:(?:tăng|giảm|lên|xuống|hạ|lùi|yếu đi|mạnh lên)(?: \p{L}+)? (?:nhẹ|chút ít|chút đỉnh|không đáng kể)|nhích)(?!\p{L})/giu;
/** Chữ nói mức độ đang nói về thứ gì. "khác" là chuyện trong tin tức, đã có phần soát tin lo. */
const ABOUT: [string, RegExp][] = [['khác', word('dầu|năng lượng|lạm phát|CPI|PCE|PPI|GDP|việc làm|bảng lương|đơn hàng|đơn xin|đơn đặt|trợ cấp|thất nghiệp|chứng khoán|cổ phiếu|bán lẻ|nhà mới|kinh tế|lãi suất|giá (?:tiêu dùng|sản xuất|dầu|nhà)', 'giu')], ['lợi suất', word('lợi suất', 'giu')], ['đô la', word('đô la|USD|DXY|bạc xanh', 'giu')], ['vàng', word('vàng|giá|đà|động lượng|RSI|lực|áp lực|sức ép|bên|phe|khung|xu hướng|cấu trúc', 'giu')]];
/** Thứ được nhắc gần nhất trước vị trí at. Bằng nhau thì lấy tên dài hơn: "giá dầu" là dầu. */
const about = (s: string, at: number) => ABOUT.flatMap(([k, re]) => [...s.slice(0, at).matchAll(re)].map((m) => ({ k, end: m.index! + m[0].length }))).sort((x, y) => x.end - y.end).pop()?.k ?? 'vàng';
/** Mạnh là cỡ nào: giá thì app phải thấy đà rõ, RSI ra khỏi vùng 35 tới 65, hoặc 20 phiên qua đi xa hơn nhịp thường. Lợi suất từ 15 điểm cơ bản, đô la từ 1% sau 5 phiên. */
function degree(s: string, a: Analysis, news: string): string[] {
  const out: string[] = [], { rsiD1: rsi, ret20 = 0, atrD1 = 0, dxyPct: usd = 0, real10Bp: real = 0, y2Bp: two = 0 } = a.nums, pace = a.findings.find((f) => f.id === 'momentum')!, heard = news.toLowerCase(), words = pace.reasons[1].text.replace(/^[^,]*, |\.$/g, ''); // "RSI ngày 43.1, bên bán nhỉnh hơn."
  const bp = (at: number) => { const head = s.slice(0, at).toLowerCase(), r = head.lastIndexOf('lợi suất thực'), t = Math.max(head.lastIndexOf('2 năm'), head.lastIndexOf('hai năm')); return r < 0 && t < 0 ? [real, two] : r > t ? [real] : [two]; };
  for (const m of s.matchAll(LOUD)) {
    const who = about(s, m.index!), way = m[2] || /^(?:giảm|xuống|rơi|lùi|trượt|bán)$/iu.test(m[1] ?? '') ? -1 : 1, clause = s.slice(0, m.index).split(/[,;:]|(?<!\p{L})(?:nhưng|còn|trong khi)(?!\p{L})/iu).pop()!;
    if (who === 'khác' || FAIL.test(clause.slice(-14)) || heard.includes(m[0].toLowerCase())) continue; // tin đã soát viết vậy thì được nhắc lại
    const zone = way > 0 ? rsi >= 65 : rsi <= 35, far = atrD1 > 0 && (way * ret20) / 100 >= (3.4 * atrD1) / a.price;
    const fair = who === 'lợi suất' ? bp(m.index!).some((x) => way * x >= 15) : who === 'đô la' ? way * usd >= 1 : /RSI/iu.test(clause) ? zone : zone || far || (pace.level === 'CAO' && pace.lean === way);
    if (!fair) out.push(`"${m[0]}" là nói quá, ${/RSI/iu.test(clause) ? `dữ liệu chỉ viết là ${words}` : `số liệu ${who === 'vàng' ? '' : `${who} `}không mạnh tới vậy`}`);
  }
  for (const m of s.matchAll(SOFT)) {
    const who = about(s, m.index!);
    if (who === 'lợi suất' ? bp(m.index!).every((x) => Math.abs(x) > 12) : who === 'đô la' && Math.abs(usd) > 0.8) out.push(`"${m[0]}" là nói giảm, ${who} thay đổi nhiều hơn vậy`);
  }
  if (/nhỉnh/iu.test(s) && Math.abs(rsi - 50) >= 15) out.push(`"nhỉnh hơn" là nói giảm, dữ liệu viết là ${words}`);
  // "RSI ngày 43 cho thấy áp lực mua": bên mua hay bên bán phải đúng với RSI
  for (const part of s.split(/[,;:]|(?<!\p{L})(?:nhưng|còn|trong khi|dù)(?!\p{L})/iu)) {
    const side = /RSI/iu.test(part) && !FAIL.test(part) && part.match(/(?<!\p{L})(?:áp lực|sức ép|lực|sức) (mua|bán)(?!\p{L})(?! (?:\p{L}+ )?(?:giảm|yếu|dịu|hạ))/iu)?.[1]?.toLowerCase();
    if (side && !(side === 'mua' ? rsi >= 55 : rsi <= 45)) out.push(`RSI ngày không cho thấy lực ${side}`);
  }
  return out;
}

/** news: phần tin đã soát, để biết chữ nào là nhắc lại tin */
export function wrongStates(text: string, a: Analysis, news = ''): string[] {
  const out: string[] = [], structure = a.findings.find((f) => f.id === 'structure')!.reasons, rsi = a.nums.rsiD1, speed: Lean = rsi >= 55 ? 1 : rsi <= 45 ? -1 : 0;
  for (const s of text.normalize('NFC').replace(/ ?\{\w+\}/g, '').split(/(?<=[.!?;])\s+/)) {
    for (const m of s.matchAll(SIDE)) {
      const before = s.slice(0, m.index), clause = before.split(/[,;:]/).pop()!, named = [...m[2].matchAll(/EMA ?(\d+)/gi)].map((x) => x[1]), f = frameOf(s, m.index!, m.index! + m[0].length, named, a), ema = (n: number | string) => a.nums[`${f[2]}Ema${n}`];
      const left = [...clause.matchAll(/EMA ?(\d+)|(?<!\p{L})(?:giá|vàng)(?!\p{L})/giu)].pop(), mine = left?.[1] ? ema(left[1]) : a.price, theirs = (named.length ? named : f[3]).map(ema);
      if (mine == null || theirs.some((x) => x == null) || FAIL.test(clause)) continue;
      const up = m[1].toLowerCase() === 'trên';
      if (!theirs.every((x) => (up ? mine > x! : mine < x!))) out.push(`${left?.[1] ? `EMA${left[1]}` : 'Giá'} không nằm ${m[1].toLowerCase()} ${named.length ? named.map((n) => `EMA${n}`).join(' và ') : 'các đường trung bình'} của ${f[0]}`);
    }
    const mid = s.search(/(?:giá|vàng)[^.,;:]{0,14} ở giữa(?!\p{L})/iu);
    if (mid >= 0) { const f = frameAt(s, mid), two = f[3].map((n) => a.nums[`${f[2]}Ema${n}`]); if (two.every((x) => x != null) && (a.price > Math.max(...two) || a.price < Math.min(...two))) out.push(`Giá không nằm giữa hai đường trung bình của ${f[0]}`); }
    for (const m of s.matchAll(BREAK)) {
      const f = FRAMES.some((x) => s.match(x[1])) ? frameAt(s, m.index!) : null, lean = f && structure[FRAMES.indexOf(f)]?.lean, want = m[1].toLowerCase() === 'đỉnh' ? 1 : -1;
      if (f && !FAIL.test(s.slice(Math.max(0, m.index! - 14), m.index)) && lean !== want) out.push(`${f[0][0].toUpperCase()}${f[0].slice(1)} ${lean ? `vừa phá ${lean > 0 ? 'đỉnh' : 'đáy'}` : 'chưa phá đỉnh hay đáy nào'}, câu lại viết phá ${m[1].toLowerCase()}`);
    }
    const side = s.match(/(?<!\p{L})(?:bên|phe) (mua|bán)(?: \p{L}+){0,2}? (?:mạnh|nhỉnh|thắng|áp đảo|chiếm ưu thế|lấn át|kiểm soát)/iu)?.[1]?.toLowerCase(), zone = s.match(/quá (mua|bán)/iu);
    const still = s.match(/(đô la|USD|DXY|lợi suất(?: thực)?)[^.,;]{0,24}?(?:đứng yên|đi ngang|không đổi|không thay đổi|ổn định)/iu);
    if (still) { const usd = !/lợi suất/iu.test(still[1]), moved = usd ? Math.abs(a.nums.dxyPct ?? 0) > 0.3 : Math.max(Math.abs(a.nums.real10Bp ?? 0), /thực/iu.test(still[1]) ? 0 : Math.abs(a.nums.y2Bp ?? 0)) > 4; if (moved) out.push(`${usd ? 'Chỉ số đô la' : 'Lợi suất'} có thay đổi đáng kể, câu lại viết là đứng yên`); }
    if (side && speed !== (side === 'mua' ? 1 : -1)) out.push(`RSI ngày cho thấy ${speed > 0 ? 'bên mua mạnh hơn' : speed < 0 ? 'bên bán mạnh hơn' : 'hai bên cân bằng'}, câu lại viết bên ${side}`);
    if (zone && !FAIL.test(s.slice(Math.max(0, zone.index! - 20), zone.index)) && !(zone[1].toLowerCase() === 'mua' ? rsi >= 70 : rsi <= 30)) out.push(`RSI ngày chưa vào vùng ${zone[0].toLowerCase()}`);
    out.push(...degree(s, a, news));
  }
  return [...new Set(out)];
}
