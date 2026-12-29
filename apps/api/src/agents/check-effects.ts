import type { Lean } from '../analysis/types';
import { word } from './check-text';

/**
 * Soát chiều tác động của lợi suất và đồng đô la tới vàng: hai thứ này đi lên thì bất lợi, đi xuống thì có lợi.
 * Câu "đô la tăng nhưng chưa đủ đẩy vàng lên" không sai con số nào mà người đọc vẫn hiểu ngược, vì nó ngầm bảo đô la tăng thì vàng lên.
 */
const THING = word('lợi suất(?: thực| (?:kỳ hạn )?(?:2|hai) năm)?|đô la|USD|DXY|bạc xanh', 'giu');
const nameOf = (s: string) => (/thực$/iu.test(s) ? 'lợi suất thực' : /năm$/iu.test(s) ? 'lợi suất 2 năm' : /^lợi/iu.test(s) ? 'lợi suất' : 'đồng đô la');
const UP = word('tăng|lên|hồi|mạnh lên|leo|nhích|vọt', 'giu'), DOWN = word('giảm|xuống|yếu đi|yếu|suy yếu|lùi|rơi|tụt|hạ|dịu', 'giu'), STILL = word('đứng yên|đi ngang|không đổi|ổn định|chưa rõ|trái chiều|ngược nhau|hai phía|hai chiều', 'iu');
/** "chưa giảm", "hết tăng" không phải là giảm hay tăng, mà cũng không cho biết chiều nào */
const DENIED = word('(?:chưa|không|ngừng|hết|thôi|bớt|khỏi|mất|đà|sức|lực) (?:\\p{L}+ )?(?:tăng|giảm|lên|xuống|yếu đi)', 'iu');

const GOLD = '(?:giá|vàng|kim loại quý)', TO = `(?: \\p{L}+){0,2}? ${GOLD}(?: ${GOLD})?(?: (?:đi|bật|nhích|trượt|leo|quay|đang|tiếp tục))?`;
/** Chữ nói thứ gì đó tốt cho vàng, và chữ nói nó xấu cho vàng. Xét cái xấu trước vì "không có lợi" chứa "có lợi". */
const EFFECTS: [Lean, RegExp][] = [
  [-1, word(`bất lợi|(?:không|chẳng) (?:có lợi|thuận|tốt)|(?:đẩy|kéo|khiến|làm|đưa|ép)${TO} (?:xuống|giảm|lùi|rơi|yếu)|(?<!(?:giảm|bớt|giải toả|giải tỏa|nới|hết) )(?:áp lực|sức ép)(?: giảm| bán)?|cản trở|kìm(?: hãm| chân)?|ghìm|đè nặng|làm khó|gây khó|ép ${GOLD}`, 'giu')],
  [1, word(`có lợi|thuận lợi|thuận cho|ủng hộ|nâng đỡ|tiếp sức|(?:đẩy|kéo|giúp|khiến|làm|đưa|nâng|hỗ trợ)${TO} (?:lên|tăng|hồi|mạnh)|(?<!(?:vùng|mức|ngưỡng|mốc|phá|thủng|về|trên|dưới) )hỗ trợ|(?:nâng|đỡ) ${GOLD}|giúp(?: (?:được|ích|gì|nhiều|cho))* ${GOLD}|(?:giảm|bớt|giải toả|giải tỏa|nới) (?:bớt )?(?:áp lực|sức ép)`, 'giu')],
];
/** Tác động tới thứ khác thì không bàn: "lợi suất tăng hỗ trợ đồng đô la" là đúng */
const ELSEWHERE = /^\s*(?:(?:cho|lên|với|tới|đối với|đến|vào)\s+)?(?:(?:đồng|giá|chỉ số|nhóm|thị trường|nhu cầu)\s+)*(?:đô la|USD|DXY|bạc xanh|chứng khoán|cổ phiếu|dầu|trái phiếu|lợi suất|lãi suất|kinh tế|lạm phát|euro|yên|trú ẩn)(?!\p{L})/iu;
/** Vế chỉ gồm những chữ này đứng trước tác động thì vẫn đang nói tiếp về thứ ở vế trước */
const GOING_ON = /^\s*(?:(?:nên|vì|vậy|do|đó|điều|việc|này|qua|từ|cả|hai|yếu|tố|đều|cũng|vẫn|đang|đã|lại|chưa|không|chẳng|đủ|sức|mạnh|để|có|thể|gì|nhiều|là|một|phần|nào|góp|hơi|khá|rất|càng|thêm|tạo|ra|gây|thành|mức|chút|tác|động|hẳn|thật|sự|rõ|được|trở|đà|kiện|lực)\s+)*$/iu;
const ENOUGH = /(?<!\p{L})(?:chưa|không|chẳng)(?: \p{L}+){0,2}? đủ(?!\p{L})[^,;:]*$/iu, NOT = /(?<!\p{L})(?:chưa|không(?! (?:chỉ|những))|chẳng)(?: \p{L}+){0,3}?\s*$/iu;

const SPLIT = /[,:()]|(?<!\p{L})(?:nhưng|còn|trong khi|dù|mặc dù|tuy|song|trái lại|ngược lại|mà|nên)(?!\p{L})/u;
type Said = { name: string; way: Lean; blur: boolean };

/** Thứ nào được nhắc trong vế này và vế này nói nó đi về đâu. "Lợi suất và đô la đều tăng": cả hai cùng tăng. */
function mentions(part: string, actual: (name: string) => Lean): Said[] {
  const at = [...part.matchAll(THING)], way = (s: string): Lean | null => { const t = s.replace(new RegExp(DENIED.source, 'giu'), ' '), up = !!t.match(UP), down = !!t.match(DOWN); return up === down ? (up ? 0 : null) : up ? 1 : -1; };
  const after = at.map((m, i) => way(part.slice(m.index! + m[0].length, at[i + 1]?.index)));
  for (let i = at.length - 2; i >= 0; i--) after[i] ??= after[i + 1];
  const before = at.length && after[0] == null ? way(part.slice(0, at[0].index)) : null, vague = STILL.test(part) || DENIED.test(part);
  // Câu không nói chiều thì lấy chiều thật của số liệu
  return at.map((m, i) => { const name = nameOf(m[0]), told = after[i] ?? before; return { name, way: told ?? (vague ? 0 : actual(name)), blur: told === 0 || (told == null && vague) }; });
}

/** Những câu viết ngược vai của lợi suất và đô la. actual: chiều thật của từng thứ trong 5 phiên gần nhất, 0 nếu không rõ. */
export function wrongEffects(text: string, actual: (name: string) => Lean): string[] {
  const out: string[] = [];
  for (const line of text.normalize('NFC').split(/(?<=[.!?;])\s+|\n/)) {
    let group: Said[] = [], spent = false;
    for (const part of line.split(SPLIT)) {
      let rest = part; // chữ "lên" trong "đẩy vàng lên" không phải là chiều của đô la, nên cắt tác động ra trước
      const found = EFFECTS.flatMap(([side, re]) => [...rest.matchAll(re)].map((m) => { rest = rest.replace(m[0], ' '.repeat(m[0].length)); return { side, at: m.index!, end: m.index! + m[0].length }; }));
      const mine = mentions(rest.replace(/ {2,}(?:lên|cho|với|tới)(?= )/gu, (s) => ' '.repeat(s.length)), actual);
      if (mine.length) { group = spent ? mine : [...group, ...mine]; spent = false; }
      for (const { side, at, end } of found) {
        const head = part.slice(0, at), ways = new Set(group.map((g) => g.way));
        if (!group.length || ELSEWHERE.test(part.slice(end)) || (!mine.length && !GOING_ON.test(head))) continue;
        spent = true;
        if (group.some((g) => g.blur || !g.way) || ways.size !== 1 || (NOT.test(head) && !ENOUGH.test(head))) continue;
        const [way] = ways, names = [...new Set(group.map((g) => g.name))].join(' và ');
        if (side === way) out.push(`${names[0].toUpperCase()}${names.slice(1)} ${way > 0 ? 'đi lên là bất lợi' : 'đi xuống là có lợi'} cho vàng, câu lại viết như thể ngược lại: "${line.trim()}"`);
      }
    }
  }
  return [...new Set(out)];
}
