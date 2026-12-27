import { mean, quantile, trading } from './metrics';
import type { Forecaster, Model, Params, Play, Rule } from './model';
import { costOf, overAt } from './rules';
import { cutAt, dirtyFrom, flips, garbage, Rand, rangeOf, rng, shuffled, World } from './world';

/**
 * Dò rò rỉ: mô hình có lỡ nhìn trước tương lai không. Lỗi này hay gặp và làm kết quả đẹp giả, ra chạy thật mới lộ.
 *  1. Cắt tương lai: xoá hoặc thay số bịa cho mọi thứ xảy ra sau lúc dự báo. Câu trả lời phải y nguyên.
 *  2. Xáo trộn: ở thị trường mà quá khứ không nói gì về ngày mai thì không ai được đoán trúng hơn may rủi.
 *  3. Đẹp khó tin: không nhìn trộm mà hơn hẳn mức xưa nay từng ai làm được thì phải xem lại.
 * Phép còn lại, đếm số lần mở tập kiểm thử, nằm ở dịch vụ vì phải nhớ qua nhiều lần chấm.
 */
export type ProbeId = 'cat' | 'xao' | 'kho-tin';
export type Probe = { id: ProbeId; pass: boolean; n: number; value: number; text: string };

const CUTS = 200, SHUFFLES = 12, FLIPS = 8;
/** Số bước báo tiến độ khi chấm một mô hình, gần đúng với thời gian phải đợi */
export const STEPS = { DU_BAO: SHUFFLES, LUAT: 1 + FLIPS };
/** Hơn mức giữa quá 2% ở thị trường xáo trộn là đang biết trước điều gì đó */
const SKILL = 2;
/** Biên độ ngày xưa nay đoán giỏi lắm cũng chỉ bớt sai chừng 10 đến 15% so với trung bình trượt. Luật mỗi ngày một lệnh mà t trên 8 thì cũng vậy. */
const TOO_GOOD = { DU_BAO: 35, LUAT: 8 };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Bị cắt mất dữ liệu mà hỏng thì tức là đã đòi đọc thứ chưa có */
const attempt = <T>(f: () => T): T | 'HỎNG' => { try { const v = f(); return typeof v === 'number' && !Number.isFinite(v) ? 'HỎNG' : v; } catch { return 'HỎNG'; } };
const pick = (from: number, to: number, n: number, r: Rand) => Array.from({ length: n }, () => from + Math.floor(r() * (to - from)));

// ---------- 1. Cắt tương lai ----------
export function cutForecaster(m: Forecaster, w: World, learn: number[], warm: number): Probe {
  const r = rng(41), junk = garbage(w, r), p = m.fit(w, learn), end = learn[learn.length - 1] + 1;
  let bad = [cutAt(w, end), [...w.slice(0, end), ...junk.slice(end)]].some((x) => !same(attempt(() => m.fit(x, learn)), p)) ? 1 : 0;
  const taught = bad;
  for (const i of pick(warm, w.length, CUTS, r)) {
    const full = attempt(() => m.predict(w, i, p));
    if (full === 'HỎNG' || [cutAt(w, i), dirtyFrom(w, junk, i, r)].some((x) => attempt(() => m.predict(x, i, p)) !== full)) bad++;
  }
  return { id: 'cat', pass: !bad, n: CUTS, value: bad, text: bad ? (taught ? 'Lúc học đã dùng cả dữ liệu nằm ngoài tập học.' : `Đổi câu trả lời ở ${bad} trên ${CUTS} lần khi tương lai bị cắt bỏ, tức là đang nhìn trước.`) : `Cắt bỏ tương lai ${CUTS} lần, câu trả lời không đổi lần nào.` };
}

const core = (p: Play | 'HỎNG') => (p === 'HỎNG' ? p : [p.side, p.entry, p.sl, p.fill, p.exit, p.r]);
export function cutRule(m: Rule, w: World, warm: number): Probe {
  const r = rng(43), junk = garbage(w, r);
  let bad = 0;
  for (const i of pick(warm, w.length, CUTS, r)) {
    const us = w[i].us, over = overAt(w, i), now = us.length ? us[Math.floor(r() * us.length)].time : over;
    const mid = attempt(() => m.play(w, i, now)), end = attempt(() => m.play(w, i, over));
    const seen = [cutAt(w, i, now), dirtyFrom(w, junk, i, r, now)].every((x) => same(core(attempt(() => m.play(x, i, now))), core(mid)));
    // Lệnh đã khớp hay đã đóng lúc giữa phiên thì tới cuối phiên vẫn phải là lệnh đó, không được giấu đi hay đổi giá
    const kept = mid !== 'HỎNG' && end !== 'HỎNG' && (!mid.fill || same(mid.fill, end.fill)) && (!mid.exit || same(mid.exit, end.exit)) && (!end.fill || end.fill.t > now || same(mid.fill, end.fill));
    if (!seen || !kept) bad++;
  }
  return { id: 'cat', pass: !bad, n: CUTS, value: bad, text: bad ? `Quyết định khác đi ở ${bad} trên ${CUTS} lần khi tương lai bị cắt bỏ, tức là đang nhìn trước.` : `Dừng lại ở ${CUTS} thời điểm giữa phiên rồi cắt bỏ phần sau, quyết định không đổi lần nào.` };
}

// ---------- 2. Xáo trộn ----------
export function shuffleForecaster(m: Forecaster, w: World, learn: number[], test: number[], tick: () => void = () => {}): Probe {
  const gains: number[] = [];
  for (let k = 0; k < SHUFFLES; k++) {
    const x = shuffled(w, rng(100 + k)), p = attempt(() => m.fit(x, learn)), mid = quantile(learn.map((i) => rangeOf(x, i)), 0.5);
    const real = test.map((i) => rangeOf(x, i)), mine = mean(test.map((i, j) => { const g = p === 'HỎNG' ? p : attempt(() => m.predict(x, i, p as Params)); return g === 'HỎNG' ? 0 : Math.abs(g - real[j]); }));
    gains.push(100 * (1 - mine / mean(real.map((v) => Math.abs(v - mid)))));
    tick();
  }
  const value = Math.round(mean(gains) * 100) / 100, pass = value < SKILL;
  return { id: 'xao', pass, n: SHUFFLES, value, text: pass ? `Xáo trộn thứ tự các phiên ${SHUFFLES} lần, mô hình không còn đoán hơn may rủi.` : `Xáo trộn các phiên rồi mà vẫn đoán hơn may rủi ${value.toFixed(0)}%, tức là đang biết trước đáp án.` };
}
/** Ở thị trường tung đồng xu, lãi trước phí phải quanh số 0. Đo 40 lần thì luật thật ra khoảng 0,01R vì giả định khớp đúng giá chờ, nên chừa tới 0,03R. */
export function flipRule(m: Rule, w: World, warm: number, tick: () => void = () => {}): Probe {
  const gross: number[] = [], net: number[] = [];
  for (let k = 0; k < FLIPS; k++) {
    const x: World = [];
    for (const s of flips(w, rng(200 + k))) {
      const i = x.push(s) - 1, p = i >= warm ? m.play(x, i, overAt(x, i)) : null;
      if (p?.r != null) { net.push(p.r); gross.push(p.r + costOf(p)); }
      x[i] = { ...s, us: [] }; // chấm xong phiên này thì bỏ nến nhỏ của nó
    }
    tick();
  }
  const g = trading(gross), value = trading(net).avg, pass = !(g.t > 4 && g.avg > 0.03);
  return { id: 'xao', pass, n: FLIPS, value, text: pass ? `Tung đồng xu quyết định từng nến lên hay xuống rồi chạy lại cả ${FLIPS} lần: luật ${value < 0 ? `lỗ ${Math.abs(value).toFixed(2).replace('.', ',')}R mỗi lệnh vì phí` : 'không còn lợi thế'}, đúng như phải thế.` : 'Nến lên xuống hoàn toàn ngẫu nhiên mà luật vẫn lãi, tức là đang biết trước kết quả.' };
}

// ---------- 3. Đẹp khó tin ----------
/** value: phần trăm hơn cách đơn giản với mô hình dự báo, t với luật giao dịch */
export function tooGood(kind: Model['kind'], value: number): Probe {
  const pass = value < TOO_GOOD[kind];
  return { id: 'kho-tin', pass, n: 1, value, text: pass ? 'Kết quả ở mức bình thường, không đẹp tới mức đáng ngờ.' : 'Kết quả đẹp tới mức khó tin, gần như chắc chắn có chỗ nhìn trước.' };
}
