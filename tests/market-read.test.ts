/** Phần đọc thị trường: đúng chiều, không thiên vị bên nào, số nào nói ra cũng có gốc, và nói thật về mức chắc chắn */
import { analyze } from '../apps/api/src/analysis/analyze';
import { MEASURED, PAST } from '../apps/api/src/analysis/measured';
import type { Analysis, FindingId } from '../apps/api/src/analysis/types';
import { checkSide } from '../apps/api/src/ai/chat-context';
import { numbersMatch, onlyDescribes, realPrices, recount, sane } from '../apps/api/src/agents/validation.agent';
import { DAY, dayOf, isOpen, session } from '../apps/api/src/data/calendar';
import { closedBy, endOf, Frames, group, READ } from '../apps/api/src/data/frames';
import type { MacroSnapshot } from '../apps/api/src/market/macro.service';
import { detectStructure, detectSwings } from '../apps/api/src/smc/smc.engine';
import { Candle, rng, walk } from './walk';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const at = (iso: string) => Date.parse(`${iso}Z`) / 1000, NOW = at('2026-12-08T14:00:00');

const make = (seed: number, o: { from?: string } = {}) => walk(Infinity, 900, seed, { start: at(`${o.from ?? '2025-10-01'}T00:00:00`), end: NOW - 900, open: isOpen, price: 4000, vol: 6, trend: 0.06 });
const frames = (m15: Candle[]): Frames => Object.fromEntries(READ.map((tf) => [tf, tf === '15m' ? m15 : group(m15, tf)])) as Frames;
/** Lên đều đặn, thêm dao động nhỏ để có đỉnh đáy */
const climb = (): Candle[] => { let p = 4000; return make(1).map((c, i) => { const open = p; p *= 1.00002 + Math.sin(i / 9) * 0.0004; return { time: c.time, open, close: p, high: Math.max(open, p) * 1.0002, low: Math.min(open, p) * 0.9998 }; }); };
const lean = (a: Analysis, id: FindingId) => a.findings.find((f) => f.id === id)!.lean;
/** Soi gương quanh giữa khoảng giá: lên thành xuống, đỉnh thành đáy */
const mirror = (l: Candle[]): Candle[] => { const k = l.reduce((a, c) => Math.min(a, c.low), Infinity) + l.reduce((a, c) => Math.max(a, c.high), 0); return l.map((c) => ({ time: c.time, open: k - c.open, high: k - c.low, low: k - c.high, close: k - c.close })); };

// ---------- Chiều rõ ràng ----------
const up = analyze({ at: NOW, frames: frames(climb()), macro: null }), down = analyze({ at: NOW, frames: frames(mirror(climb())), macro: null });
ok(up.lean === 1 && lean(up, 'trend') === 1 && lean(up, 'momentum') === 1 && up.rule === 1, `giá lên đều: ${up.text}, ${up.why}`);
ok(down.lean === -1 && lean(down, 'trend') === -1 && lean(down, 'momentum') === -1 && down.rule === -1, `giá xuống đều: ${down.text}, ${down.why}`);

// ---------- Không thiên vị, chạy trên nhiều chuỗi giá ngẫu nhiên ----------
const many = Array.from({ length: 60 }, (_, i) => { const m15 = make(100 + i); return { m15, f: frames(m15), a: analyze({ at: NOW, frames: frames(m15), macro: null }) }; });
const flipped = many.filter(({ m15, a }) => { const b = analyze({ at: NOW, frames: frames(mirror(m15)), macro: null }); return b.lean + a.lean !== 0 || b.tally.up !== a.tally.down || b.tally.down !== a.tally.up || b.level !== a.level; }).length;
ok(flipped === 0, 'lật ngược chuỗi giá thì mọi nhận định lật ngược theo, 60 chuỗi không chuỗi nào lệch');
const share = (l: number) => many.filter((x) => x.a.lean === l).length;
ok(share(1) > 5 && share(-1) > 5 && share(0) > 5, `giá ngẫu nhiên: ${share(1)} lần nghiêng tăng, ${share(-1)} lần nghiêng giảm, ${share(0)} lần chưa rõ`);
ok(many.every(({ a, f }) => [numbersMatch(a), realPrices(Object.fromEntries(READ.map((tf) => [tf, closedBy(f[tf], tf, NOW)])) as Frames, a), sane(a), recount(a), onlyDescribes(a)].every((r) => r.result === 'DAT')), 'cả 60 lần: con số có gốc, mức giá có thật, kết luận khớp lý do, lời văn không khuyên vào lệnh');
ok(JSON.stringify(analyze({ at: NOW, frames: many[0].f, macro: null })) === JSON.stringify(many[0].a), 'cùng số liệu thì luôn ra cùng kết quả');
const macdOf = (a: Analysis) => a.findings[1].reasons[2], quiet = (a: Analysis) => Math.abs(a.nums.d1Hist) <= a.nums.atrD1 * 0.02;
ok(many.every((x) => quiet(x.a) === (macdOf(x.a).lean === 0) && quiet(x.a) === /gần như bằng không/.test(macdOf(x.a).text)) && many.some((x) => quiet(x.a)), 'cột MACD nhỏ hơn 2% biên độ ngày thì không tính là nghiêng');
const four = (a: Analysis) => a.findings[2].reasons.map((r) => r.lean);
ok(many.every(({ a }) => { const [d, h4] = four(a); return lean(a, 'structure') === (h4 && d !== -h4 ? h4 : 0); }) && many.some(({ a }) => four(a)[0] === -four(a)[1] && four(a)[1] !== 0), 'khung ngày và khung 4 giờ ngược nhau thì cấu trúc không nghiêng về bên nào');

// ---------- Mức chắc chắn ----------
const step = { THAP: 0, VUA: 1, CAO: 2 }, strong = many.filter((x) => x.a.level === 'CAO'), sure = [...strong.map((x) => x.f), frames(climb())][0];
ok(strong.length > 0 && many.filter((x) => !x.a.lean).every((x) => x.a.level === 'THAP'), 'chưa nghiêng về bên nào thì không bao giờ ghi là chắc');
const calm = analyze({ at: NOW, frames: sure, macro: null }), doubt = analyze({ at: NOW, frames: sure, macro: null, doubts: ['nến tới trễ'] }), two = analyze({ at: NOW, frames: sure, macro: null, doubts: ['nến tới trễ', 'hai nguồn giá lệch nhau'] });
ok(calm.level === 'CAO' && doubt.level === 'VUA' && two.level === 'VUA' && /Hạ mức vì dữ liệu có chỗ chưa ổn/.test(doubt.why), 'dữ liệu có chỗ nghi ngờ thì hạ đúng một bậc và nói rõ lý do');
ok(MEASURED.hold.CAO > MEASURED.hold.VUA && MEASURED.hold.VUA > MEASURED.hold.THAP && MEASURED.right <= MEASURED.always, 'số đo 14 năm: mức càng cao càng lâu đổi, nhưng không đoán giá giỏi hơn cách luôn đoán tăng');

// ---------- Vĩ mô và mâu thuẫn ----------
const rate = (id: string, value: number, bp: number) => ({ id, name: id, last: { date: '2026-12-07', value }, change5dBp: bp, history: [] });
const macro = (real: number, y2: number, usd: number, more: Partial<MacroSnapshot> = {}): MacroSnapshot => ({
  time: new Date(NOW * 1000).toISOString(), fredConfigured: true, rates: { y10: null, real10: rate('DFII10', 1.85, real), breakeven10: null, y2: rate('DGS2', 3.6, y2) },
  dxy: { value: 99.12, change5dPct: usd, history: [], source: 'ICE-6 cặp', asOf: '2026-12-08', fallback: false }, surprises: [], upcoming: [], recent: [], errors: [], ...more,
});
const read = (m: MacroSnapshot | null, f = sure) => analyze({ at: NOW, frames: f, macro: m }), codes = (a: Analysis) => a.conflicts.map((c) => c.code);
const way = calm.lean, helps = read(macro(-12, -10, -0.9)), hurts = read(macro(12, 10, 0.9)), mixed = read(macro(-12, -10, 0.9));
ok(lean(helps, 'macro') === 1 && lean(hurts, 'macro') === -1 && helps.findings[3].level === 'CAO', 'lợi suất và đô la cùng giảm là thuận cho vàng, cùng tăng là bất lợi');
const [with_, against] = way > 0 ? [helps, hurts] : [hurts, helps];
ok(with_.level === 'CAO' && !codes(with_).includes('XU_HUONG_VI_MO') && against.level === 'VUA' && codes(against).includes('XU_HUONG_VI_MO') && /vĩ mô ngược lại/.test(against.why), 'vĩ mô ngược với xu hướng: ghi mâu thuẫn và hạ một bậc');
ok(codes(mixed).includes('LOI_SUAT_DO_LA') && mixed.conflicts.find((c) => c.code === 'LOI_SUAT_DO_LA')!.heavy && step[mixed.level] < step[calm.level], 'lợi suất thực và đô la ngược nhau: mâu thuẫn lớn, hạ mức chắc chắn');
ok([helps, hurts, mixed].every((a) => numbersMatch(a).result === 'DAT' && onlyDescribes(a).result === 'DAT'), 'lời văn phần vĩ mô cũng chỉ có số thật');
ok(read(null).findings[3].reasons.length === 1 && read(null).lean === way, 'không có vĩ mô thì vẫn đọc được phần giá');
const back = many.filter((x) => { const c = codes(x.a), t = lean(x.a, 'trend'); return c.includes('XU_HUONG_DA') !== (t !== 0 && lean(x.a, 'momentum') === -t) || c.includes('XU_HUONG_CAU_TRUC') !== (t !== 0 && lean(x.a, 'structure') === -t) || c.includes('KHUNG_4_GIO') !== (t !== 0 && lean(x.a, 'structure') !== -t && four(x.a)[1] === -t); });
ok(back.length === 0 && ['XU_HUONG_DA', 'XU_HUONG_CAU_TRUC', 'KHUNG_4_GIO'].every((k) => many.some((x) => codes(x.a).includes(k))), 'xu hướng ngược đà hay ngược cấu trúc thì luôn được chỉ ra, không báo thừa');
const HEAVY = ['XU_HUONG_DA', 'XU_HUONG_CAU_TRUC', 'LOI_SUAT_DO_LA'];
ok([...many.map((x) => x.a), mixed].every((a) => a.conflicts.every((c) => c.heavy === HEAVY.includes(c.code))) && codes(mixed).includes('LOI_SUAT_DO_LA'), 'chỉ ba loại mâu thuẫn được hạ mức chắc chắn, các loại khác chỉ để nhắc');
ok(Object.values(PAST).every((t) => t && !checkSide(t, 0).length && /^(Từ 2013|Lúc giá)/.test(t)), 'câu thống kê đi kèm mâu thuẫn không khuyên vào lệnh');

// ---------- Tin sắp ra ----------
const event = (title: string, h: number) => ({ title, country: 'USD', time: new Date((NOW + h * 3600) * 1000).toISOString(), impact: 'High', forecast: '', previous: '' }), notes = (...l: any[]) => read(macro(0, 0, 0, { upcoming: l })).notes, news = (h: number) => notes(event('CPI y/y', h)).some((n) => /Lạm phát CPI lúc \d\d:\d\d ngày/.test(n));
ok(news(5) && !news(30) && !news(-1), 'tin lớn trong 24 giờ tới thì nhắc, xa hơn hoặc đã ra thì thôi');
ok((notes(event('CPI m/m', 5), event('CPI y/y', 5), event('Core CPI m/m', 5))[0].match(/lúc/g) ?? []).length === 2, 'cùng một tin có nhiều dòng trong lịch thì chỉ nhắc một lần');

// ---------- Mức đổi chiều: giá đóng qua đó thì cấu trúc phải đổi thật ----------
let tried = 0, wrong = 0, m15: Candle[] = [], all = {} as Frames;
for (let k = 0; k < 240; k++) {
  if (k % 8 === 0) { m15 = make(500 + k); all = frames(m15); }
  const h4 = all['4h'], t = m15[m15.length - 1 - 96 * (6 + (k % 8) * 5)].time, a = analyze({ at: t, frames: all, macro: null }), s = lean(a, 'structure');
  if (!a.flip) continue;
  const i = h4.findIndex((c) => endOf(c.time, '4h') > t), j = h4.findIndex((c, k) => k >= i && (s > 0 ? c.close < a.flip!.price : c.close > a.flip!.price));
  if (j < 0) continue;
  tried++;
  const seen = h4.slice(Math.max(0, j - 499), j + 1), last = detectStructure(seen, detectSwings(seen, 2)).pop()!;
  if ((last.direction === 'bull' ? 1 : -1) !== -s) wrong++;
}
ok(tried >= 60 && wrong === 0, `${tried} lần giá đóng qua mức đã nêu: lần nào cấu trúc 4 giờ cũng đổi chiều`);
// Giá vừa bật ngược sau khi phá mức cũ: mức đó không còn là chỗ đổi chiều nữa, nên không nêu ra
{ const t = at('2026-10-22T09:00:00'), a = analyze({ at: t, frames: frames(make(505)), macro: null }); ok(lean(a, 'structure') !== 0 && a.flip === null, 'mức đã bị phá rồi thì không nêu làm mức đổi chiều'); }

// ---------- Chỉ dùng nến đã đóng ----------
const r = rng(5), long = make(900), F = frames(long); let leaks = 0, lost = 0;
for (let i = 0; i < 400; i++) {
  const t = NOW - Math.floor(r() * 200 * DAY / 900) * 900;
  for (const tf of READ) { const c = closedBy(F[tf], tf, t), next = F[tf][c.length]; if (c.length && endOf(c[c.length - 1].time, tf) > t) leaks++; if (next && endOf(next.time, tf) <= t) lost++; }
}
ok(leaks === 0 && lost === 0, 'cắt ở 400 thời điểm: không nến nào chưa đóng lọt vào, không nến đã đóng nào bị bỏ sót');
const t0 = NOW - 5 * DAY, junk = (l: Candle[], tf: keyof Frames) => l.map((c) => (endOf(c.time, tf) > t0 ? { ...c, open: 1, high: 99999, low: 0.5, close: 77777 } : c));
ok(JSON.stringify(analyze({ at: t0, frames: F, macro: null })) === JSON.stringify(analyze({ at: t0, frames: Object.fromEntries(READ.map((tf) => [tf, junk(F[tf], tf)])) as Frames, macro: null })), 'thay toàn bộ nến tương lai bằng số rác: kết quả không đổi một chữ');
let few = ''; try { analyze({ at: NOW, frames: { ...F, '1d': F['1d'].slice(-50) }, macro: null }); } catch (e: any) { few = e.message; }
ok(/Chưa đủ nến 1d.*có (49|50), cần 200/.test(few), `thiếu nến thì báo rõ: ${few}`);
ok(session(dayOf(NOW)) != null, 'mốc kiểm thử nằm trong phiên');
