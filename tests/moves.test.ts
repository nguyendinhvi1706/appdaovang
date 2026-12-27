/** Soát những điều không phải con số: tin gốc nói tăng mà bài viết giảm, tự thêm chiều, so sai với dự báo, tả sai vị trí giá. Mọi tin ở đây đều là tin bịa để thử. */
import { analyze } from '../apps/api/src/analysis/analyze';
import { wrongMoves } from '../apps/api/src/agents/check-moves';
import { wrongStates } from '../apps/api/src/agents/check-states';
import { wrongPoint } from '../apps/api/src/agents/research.agent';
import { isOpen } from '../apps/api/src/data/calendar';
import { Frames, group, READ } from '../apps/api/src/data/frames';
import { walk } from './walk';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const list = (l: string[]) => (l.length ? `: ${l.slice(0, 4).join(' | ')}` : '');
const N = (title: string, description = '') => ({ source: 'Báo thử', title, description, link: 'https://tin.thu/1', pubDate: '2026-01-01T00:00:00Z' }), text = (n: ReturnType<typeof N>) => `${n.title}. ${n.description}`;

const JOBS = N('US December non-farm payrolls 212K vs 160K expected', 'Prior was 143K (revised to 128K). Unemployment rate 4.2% vs 4.3% expected. Average hourly earnings +0.4% m/m vs +0.3% expected. Dollar jumps, gold tumbles in the aftermath');
const CPI = N('US CPI 2.7% y/y vs 2.9% expected', 'Core CPI 3.0% y/y vs 3.1% expected. Prior was 2.8%. The dollar slid and Treasury yields fell after the data as traders added to rate cut bets');
const CUT = N('Fed cuts rates by 25 basis points as expected', 'The vote was 9-3. Officials signalled only one more cut next year as inflation remains elevated'), HOLD = N('Fed holds rates steady at 3.50-3.75%', 'Statement says labour market has softened while inflation is still somewhat elevated');
const OIL = N('Oil surges 5% after drone strike on Saudi facility', 'Brent climbed above $88. Gold gained as investors sought safety, while stocks slipped');
const TOP = N('Vàng thế giới lập đỉnh mới khi Fed phát tín hiệu cắt giảm lãi suất', 'Giá vàng tăng 1,8% lên 4.120 USD/ounce, đồng USD xuống thấp nhất 3 tháng, lợi suất trái phiếu Mỹ kỳ hạn 10 năm giảm còn 3,9%');
const DROP = N('Vàng lao dốc hơn 60 USD', 'Giá vàng rơi mạnh trong phiên ngày 5/1 do nhà đầu tư chốt lời, chứng khoán Mỹ hồi phục và căng thẳng Trung Đông dịu bớt'), FLAT = N('Vàng đi ngang trước giờ công bố CPI', 'Giá vàng gần như không đổi, quanh 3.980 USD/ounce, khi thị trường chờ báo cáo lạm phát của Mỹ');
const PMI = N('US ISM manufacturing PMI 47.9 vs 48.8 expected', 'Prices paid 58.5 vs 57.0 prior. New orders fell to 45.2. Employment index improved to 46.8'), GDP = N('US Q3 GDP revised up to 3.3% from 3.0%', 'Consumer spending was the main driver. PCE prices +2.6%'), SHOP = N('US retail sales +0.2% vs +0.5% expected', 'Control group -0.1%. Prior month revised down to +0.1%');
const BANKS = N('Central banks bought 53 tonnes of gold in November, WGC says', 'Poland and Brazil were the largest buyers. Purchases slowed from 61 tonnes in October'), TAX = N('Trump threatens 25% tariffs on EU cars', 'US stock futures drop, euro weakens against the dollar'), YIELD = N('US 10-year yields hit highest since July', 'The move higher in yields weighed on gold and tech stocks');
const TALK = N("Fed's Waller: no rush to cut rates further", 'Says inflation progress has stalled and the jobs market looks solid'), PRESS = N('Vàng chịu áp lực từ đồng USD mạnh', 'Đồng USD tăng phiên thứ tư liên tiếp gây sức ép lên kim loại quý. Giá vàng lùi về 3.870 USD/ounce'), HOMES = N('US October housing starts -4.2% vs -1.0% estimate', 'Prior month +2.3%. Permits 1.31M vs 1.35M prior'), NOTES = N('Auction of $18 billion in 7-year notes, yield 3.145%', 'The previous auction was at 3.402%');

const good: [ReturnType<typeof N>, string][] = [
  [JOBS, 'Mỹ có thêm 212 nghìn việc làm trong tháng 12, cao hơn nhiều so với dự báo 160 nghìn.'], [JOBS, 'Bảng lương phi nông nghiệp Mỹ tháng 12 đạt 212K, vượt dự báo 160K, làm đô la tăng mạnh và vàng lao dốc.'], [JOBS, 'Tỷ lệ thất nghiệp ở Mỹ là 4,2%, thấp hơn dự báo 4,3%.'],
  [CPI, 'Lạm phát CPI của Mỹ là 2,7% so với cùng kỳ, thấp hơn dự báo 2,9%.'], [CPI, 'CPI Mỹ tăng 2,7% so với cùng kỳ, dưới dự báo, đô la và lợi suất trái phiếu cùng giảm.'], [CPI, 'Lạm phát Mỹ hạ nhiệt hơn dự báo, đồng đô la yếu đi.'],
  [CUT, 'Fed hạ lãi suất 25 điểm cơ bản đúng như dự báo, với 9 phiếu thuận và 3 phiếu chống.'], [CUT, 'Fed cắt giảm lãi suất 25 điểm cơ bản nhưng chỉ báo hiệu thêm một lần cắt giảm trong năm tới vì lạm phát còn cao.'], [HOLD, 'Fed giữ nguyên lãi suất ở 3,50-3,75%, nhận định thị trường lao động đã yếu đi còn lạm phát vẫn hơi cao.'],
  [OIL, 'Giá dầu tăng 5% sau vụ tấn công bằng máy bay không người lái vào cơ sở của Ả Rập Xê Út, vàng cũng tăng nhờ nhu cầu trú ẩn.'], [OIL, 'Dầu Brent vượt 88 USD sau vụ tấn công ở Ả Rập Xê Út, chứng khoán giảm còn vàng đi lên.'],
  [TOP, 'Vàng lập đỉnh mới, tăng 1,8% lên 4.120 USD, khi Fed phát tín hiệu cắt giảm lãi suất.'], [TOP, 'Đồng USD xuống thấp nhất 3 tháng và lợi suất trái phiếu Mỹ 10 năm giảm còn 3,9%, giúp vàng lập đỉnh mới.'], [DROP, 'Vàng rơi mạnh hơn 60 USD ngày 5/1 do nhà đầu tư chốt lời và chứng khoán Mỹ hồi phục.'], [FLAT, 'Vàng gần như không đổi quanh 3.980 USD khi thị trường chờ số liệu lạm phát của Mỹ.'],
  [PMI, 'Chỉ số PMI sản xuất ISM của Mỹ là 47,9, thấp hơn dự báo 48,8.'], [PMI, 'PMI sản xuất của Mỹ chỉ đạt 47,9 so với dự báo 48,8, đơn hàng mới giảm còn 45,2.'], [GDP, 'Tăng trưởng GDP quý III của Mỹ được điều chỉnh lên 3,3% từ 3,0%.'], [GDP, 'Kinh tế Mỹ tăng trưởng 3,3% trong quý 3, cao hơn con số 3,0% công bố trước đó.'], [SHOP, 'Doanh số bán lẻ Mỹ tăng 0,2%, thấp hơn dự báo 0,5%.'],
  [BANKS, 'Các ngân hàng trung ương mua 53 tấn vàng trong tháng 11, ít hơn mức 61 tấn của tháng 10.'], [BANKS, 'Ngân hàng trung ương các nước mua ròng 53 tấn vàng trong tháng 11, chậm lại so với tháng 10, dẫn đầu là Ba Lan và Brazil.'], [TAX, 'Ông Trump dọa áp thuế 25% lên ô tô châu Âu, hợp đồng tương lai chứng khoán Mỹ giảm và đồng euro yếu đi so với đô la.'], [YIELD, 'Lợi suất trái phiếu Mỹ 10 năm lên cao nhất từ tháng 7, gây áp lực lên vàng và cổ phiếu công nghệ.'],
  [TALK, 'Ông Waller của Fed nói không vội cắt giảm lãi suất thêm vì lạm phát chưa giảm tiếp và thị trường việc làm vẫn vững.'], [PRESS, 'Vàng lùi về 3.870 USD khi đồng USD tăng phiên thứ tư liên tiếp.'], [PRESS, 'Đồng USD mạnh gây sức ép lên vàng, giá lùi về 3.870 USD.'], [HOMES, 'Số nhà khởi công ở Mỹ tháng 10 giảm 4,2%, mạnh hơn mức giảm 1,0% được dự báo.'], [HOMES, 'Số nhà khởi công ở Mỹ tháng 10 giảm 4,2%, thấp hơn dự báo giảm 1,0%.'], [NOTES, 'Trái phiếu 7 năm bán được 18 tỷ USD với lợi suất 3,145%, thấp hơn lần trước là 3,402%.'],
  [N('US Q1 GDP growth slowed to 1.2%'), 'Tăng trưởng GDP quý I của Mỹ giảm còn 1,2%.'], [N('US economic growth slows, Fed survey shows'), 'Khảo sát của Fed cho thấy kinh tế Mỹ tăng trưởng chậm lại.'],
];
const bad: [ReturnType<typeof N>, string][] = [
  [JOBS, 'Tỷ lệ thất nghiệp ở Mỹ là 4,2%, cao hơn dự báo.'], [JOBS, 'Đô la giảm mạnh còn vàng tăng sau báo cáo việc làm Mỹ.'], [JOBS, 'Mỹ có 212 nghìn việc làm mới, thấp hơn dự báo.'], [CPI, 'Lạm phát Mỹ nóng hơn dự báo, đẩy lợi suất trái phiếu tăng.'], [CPI, 'CPI Mỹ là 2,7%, khớp với dự báo.'], [CPI, 'Lạm phát Mỹ thấp hơn dự báo nhưng đồng đô la vẫn tăng.'],
  [CUT, 'Fed tăng lãi suất 25 điểm cơ bản đúng như dự báo.'], [HOLD, 'Fed cắt giảm lãi suất xuống 3,50-3,75%.'], [HOLD, 'Fed giữ lãi suất và cho rằng lạm phát đã giảm rõ.'], [OIL, 'Giá dầu giảm 5% sau vụ tấn công ở Ả Rập Xê Út.'], [OIL, 'Dầu tăng mạnh kéo chứng khoán đi lên.'], [OIL, 'Vàng giảm khi giá dầu tăng 5%.'],
  [TOP, 'Vàng lập đỉnh mới dù đồng USD tăng giá.'], [TOP, 'Lợi suất trái phiếu Mỹ tăng lên 3,9%.'], [DROP, 'Vàng tăng hơn 60 USD ngày 5/1.'], [DROP, 'Vàng lao dốc khi chứng khoán Mỹ giảm sâu.'], [FLAT, 'Vàng tăng nhẹ quanh 3.980 USD trước giờ công bố CPI.'], [FLAT, 'Vàng đi ngang vì lạm phát của Mỹ tăng.'],
  [PMI, 'PMI sản xuất của Mỹ vượt dự báo.'], [PMI, 'PMI sản xuất Mỹ đạt 47,9, cao hơn dự báo 48,8.'], [SHOP, 'Doanh số bán lẻ của Mỹ giảm 0,2%.'], [SHOP, 'Doanh số bán lẻ Mỹ tăng 0,2%, vượt dự báo.'], [GDP, 'Tăng trưởng GDP quý III của Mỹ bị hạ còn 3,0% từ 3,3%.'], [BANKS, 'Các ngân hàng trung ương mua 53 tấn vàng trong tháng 11, nhiều hơn mức 61 tấn của tháng 10.'],
  [TAX, 'Chứng khoán Mỹ tăng sau khi ông Trump dọa áp thuế 25% lên ô tô châu Âu.'], [YIELD, 'Lợi suất trái phiếu Mỹ xuống thấp nhất từ tháng 7.'], [YIELD, 'Lợi suất trái phiếu Mỹ lên cao nhất từ tháng 7, vàng vẫn tăng.'], [TALK, 'Ông Waller của Fed nói lạm phát đang giảm nhanh.'], [PRESS, 'Đồng USD giảm phiên thứ tư liên tiếp.'], [PRESS, 'Vàng hồi về 3.870 USD khi đồng USD yếu đi.'], [HOMES, 'Số nhà khởi công, nhà mới ở Mỹ tăng 2,3%.'], [NOTES, 'Trái phiếu 7 năm có lợi suất 3,145%, cao hơn lần trước là 3,402%.'], [N('US new home sales -3.1% vs +4.4% prior'), 'Doanh số nhà mới của Mỹ tăng mạnh.'],
];
const wronged = good.flatMap(([n, t]) => { const w = wrongMoves(t, text(n)); return w.length ? [`${t} (${w.join(', ')})`] : []; }), slipped = bad.filter(([n, t]) => !wrongMoves(t, text(n)).length).map(([, t]) => t);
ok(!wronged.length, `${good.length} câu tóm tắt đúng chiều, không câu nào bị xử oan${list(wronged)}`);
ok(!slipped.length, `${bad.length} câu nói ngược chiều, tự thêm chiều hoặc so sai với dự báo, không câu nào lọt${list(slipped)}`);
const whole = good.flatMap(([n, t]) => { const w = wrongPoint(t, [n]); return w ? [`${t} (${w})`] : []; });
ok(!whole.length, `cả bộ soát cộng lại cũng không xử oan câu nào${list(whole)}`);
ok(wrongMoves('Lạm phát thấp hơn dự báo.', 'Số đơn xin trợ cấp thất nghiệp thấp hơn dự báo.').length === 1 && !wrongMoves('Số đơn xin trợ cấp thất nghiệp thấp hơn dự báo.', 'Số đơn xin trợ cấp thất nghiệp thấp hơn dự báo.').length, '"thấp hơn dự báo" của tin này không được gán sang tin khác');

// ---------- Câu tả tình hình không có con số ----------
const NOW = Date.parse('2026-12-08T14:00:00Z') / 1000, frames = (seed: number): Frames => { const m15 = walk(Infinity, 900, seed, { start: Date.parse('2025-10-01T00:00:00Z') / 1000, end: NOW - 900, open: isOpen, price: 4000, vol: 6, trend: 0.06 }); return Object.fromEntries(READ.map((tf) => [tf, tf === '15m' ? m15 : group(m15, tf)])) as Frames; };
const seen = new Set<string>(), loud = new Set<string>(), oan: string[] = [], lot: string[] = []; let n = 0;
for (let i = 0; i < 40; i++) {
  const a = analyze({ at: NOW, frames: frames(500 + i), macro: null }), trend = a.findings[0].reasons, breaks = a.findings.find((f) => f.id === 'structure')!.reasons, rsi = a.nums.rsiD1, say = (t: string, right: boolean) => { n++; const w = wrongStates(t, a); if (right && w.length) oan.push(`${t} (${w.join(', ')})`); if (!right && !w.length) lot.push(t); };
  for (const [k, name] of [[1, 'Khung ngày'], [2, 'Khung 4 giờ'], [3, 'Khung 1 giờ']] as const) {
    const side = trend[k].text.match(/giá (trên cả hai|dưới cả hai|ở giữa)/)![1], ema = trend[k].text.match(/EMA(\d+) [\d.]+ nằm (trên|dưới) EMA(\d+)/)!, l = breaks[k - 1].lean; seen.add(`${side}${l}`);
    for (const s of ['trên', 'dưới']) { say(`${name}: giá nằm ${s} các đường trung bình.`, side.startsWith(s)); say(`Giá đang ${s} cả EMA${ema[1]} và EMA${ema[3]} của ${name.toLowerCase()}.`, side.startsWith(s)); say(`${name}, EMA${ema[1]} nằm ${s} EMA${ema[3]}.`, ema[2] === s); }
    say(`${name}: giá đang ở giữa hai đường trung bình.`, side === 'ở giữa'); say(`${name} vừa phá đỉnh gần nhất.`, l === 1); say(`${name} đóng dưới đáy {h4Break}, đi tiếp như cũ.`, l === -1);
  }
  const at = (k: number) => trend[k].text.match(/giá (trên|dưới) cả hai/)?.[1];
  for (const d of ['trên', 'dưới']) for (const h of ['trên', 'dưới']) say(`Giá đang ${d} EMA50 và EMA200 ngày, và ${h} EMA20, EMA50 khung 4 giờ.`, at(1) === d && at(2) === h);
  say('RSI ngày cho thấy bên mua mạnh hơn.', rsi >= 55); say('RSI ngày cho thấy bên bán đang mạnh hơn.', rsi <= 45); say('RSI ngày đã vào vùng quá mua.', rsi >= 70); say('RSI ngày đang quá bán.', rsi <= 30); say('RSI ngày chưa vào vùng quá mua.', true); say('Lực bán ở khung 4 giờ mạnh lên.', true);
  // Nói quá: "mạnh", "tăng vọt", "áp đảo" chỉ được dùng khi số liệu mạnh thật
  const pace = a.findings.find((f) => f.id === 'momentum')!, usual = (a.nums.atrD1 / a.price) * 340, big = (d: 1 | -1) => (d > 0 ? rsi >= 65 : rsi <= 35) || d * a.nums.ret20 >= usual || (pace.level === 'CAO' && pace.lean === d);
  loud.add(`${big(1)}${big(-1)}`);
  say('RSI ngày cho thấy áp lực bán.', rsi <= 45); say('RSI ngày {rsiD1} nói rằng lực mua đang có.', rsi >= 55); say('RSI ngày {rsiD1} cho thấy áp lực bán mạnh.', rsi <= 35); say('RSI ngày cho thấy lực mua rất mạnh.', rsi >= 65); say('RSI ngày cho thấy bên mua nhỉnh hơn.', rsi >= 55);
  say('Vàng đang giảm mạnh.', big(-1)); say('Giá tăng vọt trong tháng qua.', big(1)); say('Vàng lao dốc.', big(-1)); say('Xu hướng bứt phá.', big(1)); say('Phe bán đang áp đảo.', rsi <= 45 && big(-1)); say('Vàng không giảm mạnh.', true); say('Khung 4 giờ có lực tăng mạnh dần.', true);
}
ok(seen.size >= 5 && loud.size === 4 && !oan.length, `${n} câu tả vị trí giá, phá đỉnh, phá đáy, RSI, mức độ mạnh yếu ở 40 thị trường: không xử oan${list(oan)}`);
ok(!lot.length, `và câu nào tả sai cũng bị bắt${list(lot)}`);

// ---------- Mức độ của lợi suất và đô la ----------
const base = analyze({ at: NOW, frames: frames(500), macro: null }), calm = { ...base, nums: { ...base.nums, rsiD1: 43.1, ret20: -1, real10Bp: 9, y2Bp: 18, dxyPct: -0.1 }, findings: base.findings.map((f) => (f.id === 'momentum' ? { ...f, lean: 0 as const, level: 'THAP' as const } : f)) }, wild = { ...calm, nums: { ...calm.nums, real10Bp: -26, y2Bp: -21, dxyPct: -1.4 } };
const said: [typeof calm, string, boolean][] = [
  [calm, 'RSI ngày {rsiD1} cho thấy áp lực bán mạnh.', false], [calm, 'RSI ngày {rsiD1} cho thấy bên bán nhỉnh hơn.', true], [calm, 'Vàng đang rơi rất mạnh.', false],
  [calm, 'Lợi suất thực tăng mạnh.', false], [calm, 'Lợi suất thực tăng nhẹ.', true], [calm, 'Lợi suất 2 năm tăng mạnh, lợi suất thực chỉ nhích lên.', true], [calm, 'Lợi suất 2 năm nhích lên.', false], [calm, 'Lợi suất thực nhích lên, lợi suất 2 năm tăng mạnh.', true], [calm, 'Lợi suất thực tăng mạnh hơn lần trước.', true],
  [calm, 'Chỉ số đô la giảm nhẹ.', true], [calm, 'Đồng đô la giảm mạnh.', false], [wild, 'Đồng đô la giảm mạnh.', true], [wild, 'Đồng đô la giảm nhẹ.', false], [wild, 'Đồng đô la tăng mạnh.', false], [wild, 'Lợi suất giảm sâu nên có lợi cho vàng.', true], [wild, 'Lợi suất giảm nhẹ.', false],
  [calm, 'Giá dầu tăng mạnh sau vụ tấn công.', true], [calm, 'Số đơn xin trợ cấp giảm mạnh.', true], [calm, 'Áp lực từ lợi suất khiến vàng bị bán mạnh.', false], [calm, 'Tin lạm phát ra thì vàng bật mạnh.', true],
];
const news = 'Vàng bật mạnh sau tin lạm phát.', off = said.filter(([a, t, right]) => right === wrongStates(t, a, news).length > 0).map(([, t]) => t);
ok(!off.length, `${said.length} câu nói mức độ: nói quá, nói giảm thì bắt, nhắc lại đúng lời của tin thì cho qua${list(off)}`);
