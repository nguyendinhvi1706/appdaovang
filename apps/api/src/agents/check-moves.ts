import { readNumbers, word } from './check-text';

/**
 * Soát chiều của từng thứ trong câu tóm tắt tin: tin gốc nói lạm phát tăng mà bài viết là giảm thì bắt, tin gốc không nói gì về chiều
 * mà bài tự thêm thì cũng bắt. Phép so với dự báo ("thấp hơn dự báo 190 nghìn") thì tính lại từ hai con số.
 *
 * Với bài viết thì đọc chặt, chữ nào gắn với thứ gì phải rõ. Với tin gốc thì đọc rộng, chỉ cần có khả năng là được, để không xử oan.
 */
const re = (list: string) => word(list, 'giu');
/** Các thứ hay được nói tăng hay giảm, gọi bằng tên để báo lỗi */
const THINGS: [string, RegExp][] = [
  ['vàng', re('vàng(?! (?:nhẫn|miếng))|kim loại quý|gold|bullion|XAU\\w*')], ['đồng đô la', re('USD|đô la|bạc xanh|DXY|dollar|greenback')], ['lợi suất', re('lợi suất|yields?')],
  ['lãi suất', re('lãi suất|(?:interest |fed |policy )?rates?|monetary policy')], ['lạm phát', re('lạm phát|CPI|PCE|PPI|giá tiêu dùng|giá sản xuất|inflation|consumer prices?|price index')],
  // Số đơn xin trợ cấp và tỷ lệ thất nghiệp là hai chuyện khác nhau, số này giảm không có nghĩa là số kia cũng giảm
  ['số đơn xin trợ cấp', re('(?:đơn )?(?:xin )?trợ cấp(?: thất nghiệp)?|đơn (?:xin )?thất nghiệp|(?:jobless |unemployment )?claims')], ['thất nghiệp', re('(?<!(?:trợ cấp|đơn|đơn xin) )thất nghiệp|(?:jobless|unemployment)(?! claims)')], ['việc làm', re('việc làm|bảng lương|payrolls?|jobs|employment')], ['dầu', re('dầu|năng lượng|oil|crude|energy')],
  ['chứng khoán', re('chứng khoán|cổ phiếu|phố wall|stocks?|equities|shares?|S&P(?: 500)?|Nasdaq|Dow')], ['nhà ở', re('nhà mới|nhà ở|bán nhà|home sales|housing')], ['đơn hàng', re('đơn (?:đặt )?hàng|durable goods|orders?')],
  ['kinh tế', re('GDP|tốc độ phát triển|kinh tế|economy|growth')], ['bán lẻ', re('bán lẻ|retail sales')],
];
const UP = 'tăng|lên|nhích|hồi phục|phục hồi|hồi|bật|leo|vượt|mạnh|nâng|cao|nóng', DOWN = 'giảm|xuống|hạ|lùi|rơi|tụt|mất|yếu|suy yếu|thấp|dịu|chậm|cắt|lao dốc|trượt|nguội';
const UP_EN = "ris(?:e|es|ing|en)|rose|gain(?:s|ed|ing)?|up|high(?:er|s|est)?|jump(?:s|ed)?|climb(?:s|ed|ing)?|surg(?:e|es|ed|ing)|rall(?:y|ies|ied)|hot(?:ter)?|beat(?:s|en)?|above|strong(?:er)?|firm(?:s|er|ed)?|accelerat(?:e|es|ed|ing)|hik(?:e|es|ed|ing)|rais(?:e|es|ed|ing)|increas(?:e|es|ed|ing)|rebound(?:s|ed|ing)?|advanc(?:e|es|ed|ing)|gr(?:ew|ow|ows|owing)|elevated|soar(?:s|ed)?|exceed(?:s|ed)?";
const DOWN_EN = 'fall(?:s|en|ing)?|fell|drop(?:s|ped|ping)?|down|low(?:er|s|est)?|declin(?:e|es|ed|ing)|slip(?:s|ped|ping)?|slid(?:e|es|ing)?|eas(?:e|es|ed|ing)|cool(?:s|ed|er|ing)?|weak(?:er|ens|ened|ening)?|soft(?:er|ens|ened)?|miss(?:es|ed)?|below|cut(?:s|ting)?|plung(?:e|es|ed|ing)|tumbl(?:e|es|ed|ing)|retreat(?:s|ed|ing)?|loss(?:es)?|slow(?:s|er|ed|ing)?|decreas(?:e|es|ed|ing)|shr(?:ink|inks|ank|unk)';
const RISES = re(`${UP}|${UP_EN}`), FALLS = re(`${DOWN}|${DOWN_EN}`);
type Hit = { at: number; end: number };
const hits = (r: RegExp, s: string): Hit[] => [...s.matchAll(r)].map((m) => ({ at: m.index!, end: m.index! + m[0].length }));

/** Chữ trông giống mà không nói về chiều */
const DECOY = re('chủ yếu|thiết yếu|tất yếu|trọng yếu|cấp cao|cao cấp|cao điểm|tối cao|nâng cao|nâng đỡ|mạnh mẽ|mạnh tay|hạ viện|leo thang|hồi (?=tháng|cuối|đầu|năm|tuần|giữa)|(?:nới lỏng|thắt chặt) (?:tiền tệ|chính sách)');
/** "3.650 USD" là đơn vị, "tăng trưởng" là một danh từ, "áp lực lên vàng" không phải vàng lên, "giảm mạnh" chỉ là giảm, "không giảm" là không giảm */
const tame = (s: string) => s.normalize('NFC').replace(/(?<=\d[\d.,]*\s?(?:nghìn |triệu |tỷ )?)(?:USD|đô la)(?:\/\p{L}+)?/giu, ' ').replace(/tăng trưởng/giu, 'tốc độ phát triển').replace(DECOY, ' ').replace(/(sức ép|áp lực|tác động|ảnh hưởng|đè nặng) lên/giu, '$1 tới')
  .replace(new RegExp(`((?<!\\p{L})(?:${UP}|${DOWN})(?: \\p{L}+)?) mạnh(?!\\p{L})`, 'giu'), '$1')
  .replace(new RegExp(`(?<!\\p{L})(?:không|chưa|chẳng|ngừng|hết|khó|bớt|not?|without|n't)\\s+(?:\\p{L}+\\s+){0,4}?(?:${UP}|${DOWN}|${UP_EN}|${DOWN_EN})(?:\\s+(?:${UP}|${DOWN}))*(?!\\p{L})`, 'giu'), ' ');
const BREAK = /[,;:!?()]|\.(?!\d)|(?<!\p{L})(?:và|nhưng|còn|khi|do|vì|bởi|nhờ|dù|bất chấp|trong khi|sau|trước|khiến|làm|đẩy|kéo|giúp|cho thấy|theo|cùng|với|nên|để|as|after|while|but|and|despite|amid|when|with|on|ahead of|before|because|though|although|following|since|sending|pushing|weighs?|weighed)(?!\p{L})/giu;
/** Phần so với dự báo hay kỳ trước không nói lên chiều, và đã được tính riêng */
const AGAINST = /(?:cao|thấp|nóng|mạnh|yếu|lớn|nhỏ|sâu|nhiều|ít|dịu|chậm|hạ nhiệt) hơn(?: \p{L}+){0,2}?(?: so với)?(?: (?:mức|con số|mốc))?(?: \p{L}+){0,2}? (?:dự báo|ước tính|kỳ vọng|dự kiến|kỳ trước|lần trước|tháng trước|quý trước|trung bình)|(?:vượt|dưới|trên) (?:mức )?(?:dự báo|ước tính|kỳ vọng)/giu;
const sentences = (s: string) => s.normalize('NFC').split(/[.;!?](?=\s|$)|\n/);
type Claim = { thing: string; way: 1 | -1 };
/** Vế chỉ gồm mấy chữ này đứng trước chữ tăng giảm thì vẫn đang nói tiếp về thứ ở vế trước: "nhưng vẫn gần mức thấp nhất" */
const GOING_ON = /^\s*(?:(?:vẫn|đã|đang|sẽ|có|lúc|rồi|lại|cũng|tiếp|tục|hướng|tới|đến|về|ở|sát|gần|quanh|dao|động|giao|dịch|neo|giữ|duy|trì|mức|vùng|tuần|phiên|nhưng|still|also|then|is|are|was|were|has|have|had|its|their|to|a|an|the|near|at|of|set|for|headed|remains?|stays?)\s+)*$/iu;

/** Thứ gì tăng, thứ gì giảm. loose: đọc rộng, dành cho tin gốc. */
function claims(text: string, loose: boolean): Claim[] {
  const out: Claim[] = [], reach = loose ? /^\s*(?:\p{L}+\s+){0,2}$/u : /^\s*(?:giá|mức|chỉ số)?\s*$/iu;
  for (const line of (loose ? tame(text).replace(/(?<!\p{L})đẩy (?=\p{L})/giu, 'đẩy nâng ') : tame(text).replace(AGAINST, ' ')).split(/[.;!?](?=\s|$)|\n/)) {
    let earlier: string[] = [];
    for (const part of line.split(BREAK)) {
      const found = THINGS.flatMap(([thing, r]) => hits(r, part).map((h) => ({ thing, ...h }))).sort((a, b) => a.at - b.at), mine: Claim[] = [];
      for (const way of [1, -1] as const) for (const d of hits(way > 0 ? RISES : FALLS, part)) {
        // "tăng lãi suất", "hạ giá dầu": thứ đứng ngay sau. Còn lại là thứ gần nhất đứng trước.
        const next = found.find((x) => x.at >= d.end && reach.test(part.slice(d.end, x.at))), before = found.filter((x) => x.end <= d.at).pop();
        const who = loose ? [next, before].filter((x) => !!x).map((x) => x!.thing) : [(next ?? before)?.thing].filter((x) => !!x) as string[];
        mine.push(...(who.length || !loose || !GOING_ON.test(part.slice(0, d.at)) ? who : earlier).map((thing) => ({ thing, way })));
      }
      // "kỳ vọng Fed tăng lãi suất giảm bớt": chữ giảm nói về kỳ vọng, không phải lãi suất
      const hope = !loose && /kỳ vọng|khả năng|đặt cược|dự đoán|cơ hội/iu.test(part) && new Set(mine.filter((c) => c.thing === 'lãi suất').map((c) => c.way)).size > 1;
      out.push(...mine.filter((c) => !(hope && c.thing === 'lãi suất')));
      if (found.length) earlier = [...new Set([...earlier, ...found.map((x) => x.thing)])];
    }
  }
  return out;
}
/** Con số tự nói lên chiều: "-1.6%", "+0.2% m/m", "3.4% y/y". Bỏ qua số kỳ trước và số dự báo. */
function byNumbers(source: string): Claim[] {
  const out: Claim[] = [];
  for (const line of source.normalize('NFC').split(/[.;!?](?=\s|$)|\n/)) for (const m of line.matchAll(/(?<![\d.,\p{L}])([+\-−])?\d[\d.,]*\s?%(\s*(?:[ymq]\/[ymq]|yoy|mom|qoq))?/gu)) {
    const before = line.slice(Math.max(0, m.index! - 40), m.index), after = line.slice(m.index! + m[0].length, m.index! + m[0].length + 14);
    if (/(?:vs\.?|prior(?: \S+){0,3}|previous|revised (?:to|from)|estimate was|from)\s*$/i.test(before) || /^\s*(?:prior|previous|expected|estimate)/i.test(after)) continue;
    const thing = THINGS.flatMap(([t, r]) => hits(r, before).map((h) => ({ t, ...h }))).sort((a, b) => a.at - b.at).pop()?.t;
    if (thing && (m[1] || m[2] || /^(?:lạm phát|kinh tế|bán lẻ)$/.test(thing))) out.push({ thing, way: m[1] && m[1] !== '+' ? -1 : 1 });
  }
  return out;
}

// ---------- So với dự báo ----------
const VERSUS = /([+-]?\d[\d.,]*\s?(?:%|[KMB](?!\p{L}))?)\s*(?:[ymq]\/[ymq]|yoy|mom|qoq)?\s*(?:vs\.?|so với)\s*(?:mức |dự báo )?([+-]?\d[\d.,]*\s?(?:%|[KMB](?!\p{L}))?)\s*(?:[ymq]\/[ymq]|yoy|mom|qoq)?\s*(?:expected|estimate|est\b|exp\b|forecast|consensus|dự báo)/giu;
/** Cách viết không có chữ vs: "214K, forecast 223K", "at 2.6%, forecast was 2.6%" */
const FORECASTED = /([+-]?\d[\d.,]*\s?(?:%|[KMB](?!\p{L}))?)(?:\s*(?:[ymq]\/[ymq]|yoy|mom|qoq))?[^.;\d]{0,30}?(?:forecasts?|expected|expectations?|estimates?|consensus|dự báo|ước tính)\s*(?:was|is|were|of|at|là|:)?\s*([+-]?\d[\d.,]*\s?(?:%|[KMB](?!\p{L}))?)/giu;
const HIGHER = /cao hơn|nóng hơn|vượt|trên|lớn hơn/iu, STRONGER = /mạnh hơn|sâu hơn|nhiều hơn/iu, SPAN = /^(?:phiên|tuần|tháng|năm|quý|ngày|giờ|lần)$/, DATED = /(?:tháng|ngày|quý|năm|kỳ hạn|thứ|sau|trong)\s*$/iu, GUESS = /dự báo|ước tính|kỳ vọng|dự kiến/iu, EARLIER = /kỳ trước|lần trước|tháng trước|quý trước|trung bình/iu;
const MEETS = /as (?:expected|forecast)|in[- ]?line|match(?:es|ed|ing)?|\bme(?:et|ets|t)\b|(?:đúng|khớp|bằng)[^.]{0,8}(?:dự báo|kỳ vọng|ước tính|dự kiến)/i;
const BEATS = /(?:above|beat|hotter|stronger|higher|exceed|top)[^.]{0,30}(?:expect|forecast|estimate)|(?:cao|nóng|mạnh) hơn[^.]{0,12}(?:dự báo|kỳ vọng)|vượt (?:dự báo|kỳ vọng)/i, MISSES = /(?:below|miss|cooler|softer|weaker|lower|under)[^.]{0,30}(?:expect|forecast|estimate)|misses|(?:thấp|yếu|dịu|hạ nhiệt|chậm) hơn[^.]{0,12}(?:dự báo|kỳ vọng)|dưới (?:dự báo|kỳ vọng)/i;
const size = (raw: string) => { const n = readNumbers(raw)[0]; return n ? n.values[0].v * (n.sign || 1) : NaN; };
/** Con số đo được trong đoạn, bỏ ngày tháng và số đếm phiên. "giảm 1,6%" đọc là -1,6. */
const amounts = (s: string) => readNumbers(s).filter((n) => !DATED.test(s.slice(0, n.at)) && !SPAN.test(n.unit)).map((n) => ({ ...n, all: n.values.map((x) => x.v * (/giảm(?: \p{L}+)?\s*$/iu.test(s.slice(Math.max(0, n.at - 14), n.at)) ? -1 : n.sign || 1)) }));
/** "cao hơn", "thấp hơn", "đúng dự báo" có khớp với hai con số không. Bài không ghi con số dự báo thì tìm trong tin gốc. */
function wrongCompare(text: string, source: string): string[] {
  const out: string[] = [], lines = sentences(source);
  for (const line of text.normalize('NFC').split(/(?<=[.!?;])\s+/)) for (const m of line.matchAll(/(?:cao|nóng|lớn|thấp|nhỏ|ít|dịu|chậm|hạ nhiệt|mạnh|sâu|nhiều) hơn|(?:vượt|trên|dưới)(?= (?:mức |xa )?(?:dự báo|ước tính|kỳ vọng))|(?:đúng|khớp)(?: như| với| bằng)?(?= (?:mức )?(?:dự báo|ước tính|kỳ vọng|dự kiến))/giu)) {
    const how = m[0].toLowerCase(), same = /^(?:đúng|khớp)/.test(how), tail = line.slice(m.index! + m[0].length).match(/^(?:[^.,;!?]|[.,](?=\d)){0,60}?(?=[,.](?!\d)|[;!?]|\s(?:nhưng|còn|và|khi|với|trong khi)\s|$)/u)?.[0] ?? '', before = line.slice(0, m.index);
    const guess = GUESS.test(tail), theirs = same ? undefined : amounts(tail)[0], a = amounts(before).filter((n) => !theirs || n.pct === theirs.pct).pop();
    if (!guess && !theirs && !EARLIER.test(tail)) continue;
    const fits = (x: number, y: number) => (same ? Math.abs(x - y) <= Math.abs(y) * 0.002 + 1e-9 : STRONGER.test(how) ? Math.abs(x) > Math.abs(y) : HIGHER.test(how) ? x > y : x < y);
    if (theirs) {
      const both = (a?.all ?? []).flatMap((x) => theirs.all.map((y) => [x, y])).filter(([x, y]) => Math.max(Math.abs(x), Math.abs(y)) <= 20 * Math.min(Math.abs(x), Math.abs(y)) || !x || !y); // "2,712" đọc được hai cách, chỉ so hai số cùng cỡ
      if (both.length && !both.some(([x, y]) => fits(x, y))) out.push(`${a!.raw} không ${how} ${theirs.raw}`);
      continue;
    }
    if (!guess) continue;
    // Chỉ đối chiếu với câu của tin gốc đang nói về đúng thứ đó
    const topic = THINGS.flatMap(([, r]) => hits(r, before).map((h) => ({ r, at: h.at }))).sort((x, y) => x.at - y.at).pop(), who = topic?.r, own = who ? lines.filter((x) => hits(who, x).length) : lines, pairsIn = (list: string[]) => list.flatMap((x) => [...x.matchAll(VERSUS), ...x.matchAll(FORECASTED)].map((v) => [size(v[1]), size(v[2])])), pairs = pairsIn(own);
    // Câu có nêu con số của thứ đó thì cặp số chứa đúng con số ấy là chắc nhất, dù tin gốc không nhắc lại tên: "Headline +2.9%, forecast +2.8%".
    // Con số đứng trước cả tên thứ đang nói thì là của chuyện khác, trừ khi dính liền: "214 nghìn đơn xin trợ cấp"
    const its = a && (!topic || topic.at < a.at || topic.at - a.at - a.raw.length <= 2) ? a : null, about = (list: number[][]) => (its ? list.filter(([x]) => its.all.some((v) => Math.abs(Math.abs(x) - Math.abs(v)) <= Math.abs(x) * 0.006 + 1e-9)) : []), mine = about(pairs), near = mine.length ? mine : about(pairsIn(lines)), use = near.length ? near : pairs;
    if (use.length ? !use.some(([x, y]) => fits(x, y)) : !(same ? MEETS : HIGHER.test(how) ? BEATS : STRONGER.test(how) ? /./ : MISSES).test(own.join('\n'))) out.push(`tin gốc không cho thấy "${how} dự báo"`);
  }
  return out;
}

/** Mọi chỗ bài nói sai chiều. skip: những thứ đã có phần soát khác lo. */
export function wrongMoves(text: string, source: string, skip: string[] = []): string[] {
  const out = wrongCompare(text, source), known = [...claims(source, true), ...byNumbers(source)];
  for (const { thing, way } of claims(text, false)) {
    if (skip.includes(thing) || known.some((k) => k.thing === thing && k.way === way)) continue;
    out.push(known.some((k) => k.thing === thing) ? `tin gốc nói ${thing} ${way > 0 ? 'giảm' : 'tăng'}, bài lại viết ${way > 0 ? 'tăng' : 'giảm'}` : `tin gốc không nói ${thing} ${way > 0 ? 'tăng' : 'giảm'}`);
  }
  return [...new Set(out)];
}
