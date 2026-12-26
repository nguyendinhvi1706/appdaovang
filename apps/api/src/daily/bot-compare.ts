/** Nhận số liệu của bot phiên Mỹ trong MT5 và so từng ngày với lệnh app tự tính. Chỉ có hàm thuần. */
export type BotTrade = { d: string; side: 1 | -1; lot: number; en: number; sl: number; ex: number; r: number; money: number; ti: number; to: number };
export type BotPhase = 'CHO' | 'VUNG' | 'CHUA_DAT' | 'CHO_PHA' | 'CHAY' | 'XONG' | 'BO' | 'NGHI';
export type BotLive = {
  v: string; login: string; symbol: string; demo: boolean; algo: boolean; clock: string; risk: number; brake: boolean; spread: number; balance: number; currency: string;
  day: string; phase: BotPhase; why: string; side: 1 | -1 | 0; hi: number; lo: number;
  order: { price: number; sl: number; lot: number; t: number; profit: number } | null;
};
/** days: những ngày app biết chắc bot có bật trong lúc cần đặt lệnh, kèm lý do nếu bot bỏ */
export type BotStore = { login: string; seen: number; live: BotLive | null; trades: Record<string, BotTrade>; days: Record<string, { why: string; hi: number; lo: number }> };
type AppTrade = { d: string; side: 1 | -1; en: number; sl: number; ex: number; why: 'SL' | 'GIO'; r: number };

const DAY = /^20\d\d-\d\d-\d\d$/;
const PHASES: BotPhase[] = ['CHO', 'VUNG', 'CHUA_DAT', 'CHO_PHA', 'CHAY', 'XONG', 'BO', 'NGHI'];
const num = (v: unknown, max = 1e10) => { const n = Number(v); return Number.isFinite(n) ? Math.max(-max, Math.min(max, n)) : 0; };
const str = (v: unknown, max = 40) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f<>]/g, '').slice(0, max);
const side = (v: unknown) => (num(v) > 0 ? 1 : num(v) < 0 ? -1 : 0) as 1 | -1 | 0;

export function cleanBotReport(b: any): { live: BotLive; trades: BotTrade[] } | null {
  if (!/^\d{1,20}$/.test(str(b?.login)) || !DAY.test(str(b?.day)) || !PHASES.includes(b?.phase)) return null;
  const o = b.order;
  return {
    live: {
      v: str(b.v, 10), login: b.login, symbol: str(b.symbol, 32), demo: b.demo === true, algo: b.algo === true, clock: str(b.clock), risk: num(b.risk, 100), brake: b.brake === true,
      spread: num(b.spread, 1000), balance: num(b.balance), currency: str(b.currency, 8), day: b.day, phase: b.phase, why: str(b.why, 160), side: side(b.side), hi: num(b.hi), lo: num(b.lo),
      order: o && typeof o === 'object' && num(o.price) > 0 ? { price: num(o.price), sl: num(o.sl), lot: num(o.lot), t: num(o.t), profit: num(o.profit) } : null,
    },
    trades: (Array.isArray(b.trades) ? b.trades.slice(-40) : [])
      .filter((t: any) => DAY.test(str(t?.d)) && side(t.side) && num(t.en) > 0 && num(t.sl) > 0 && num(t.ex) > 0)
      .map((t: any): BotTrade => ({ d: t.d, side: side(t.side) as 1 | -1, lot: num(t.lot), en: num(t.en), sl: num(t.sl), ex: num(t.ex), r: num(t.r, 1000), money: num(t.money), ti: num(t.ti), to: num(t.to) })),
  };
}

/** Gộp gói mới vào sổ. Trả về true nếu có thay đổi đáng lưu xuống database. */
export function merge(store: BotStore, rep: { live: BotLive; trades: BotTrade[] }, now: number): boolean {
  let changed = false;
  if (store.login !== rep.live.login) { Object.assign(store, { login: rep.live.login, trades: {}, days: {} }); changed = true; }
  store.seen = now;
  store.live = rep.live;
  for (const t of rep.trades) {
    const old = store.trades[t.d];
    if (!old || old.ex !== t.ex || old.r !== t.r) { store.trades[t.d] = t; changed = true; }
  }
  // Có mặt từ lúc vùng giá đã chốt trở đi mới tính là bot có bật hôm đó
  const l = rep.live;
  if (['CHUA_DAT', 'CHO_PHA', 'CHAY', 'XONG', 'BO'].includes(l.phase)) {
    const why = ['BO', 'CHUA_DAT'].includes(l.phase) ? l.why : '', old = store.days[l.day];
    if (!old || old.why !== why || (!old.hi && l.hi)) { store.days[l.day] = { why, hi: l.hi || old?.hi || 0, lo: l.lo || old?.lo || 0 }; changed = true; }
  }
  for (const k of ['trades', 'days'] as const) {
    const ks = Object.keys(store[k]).sort();
    for (const d of ks.slice(0, Math.max(0, ks.length - 260))) delete (store[k] as any)[d];
  }
  return changed;
}

export type Verdict = 'KHOP' | 'LECH' | 'BOT_BO' | 'APP_BO' | 'BOT_TAT';
export type Row = {
  d: string; verdict: Verdict; note: string;
  app: { side: 1 | -1; en: number; ex: number; r: number } | null; bot: { side: 1 | -1; en: number; ex: number; r: number; lot: number; money: number } | null;
  /** Vào lệnh xấu hơn app bao nhiêu đô (âm = tốt hơn) */ slip: number | null;
};
const usd = (x: number) => `${x.toFixed(2).replace('.', ',')}$`;

/** R của bot tính lại theo khoảng cắt lỗ của app, để hai bên cùng một thước đo */
const sameScale = (b: BotTrade, a: AppTrade) => { const ra = Math.abs(a.en - a.sl), rb = Math.abs(b.en - b.sl); return ra > 0 && rb > 0 ? (b.r * rb) / ra : b.r; };

export function compareDays(trades: AppTrade[], skips: { d: string; why: string }[], store: BotStore): Row[] {
  const first = [...Object.keys(store.trades), ...Object.keys(store.days)].sort()[0];
  if (!first) return [];
  const at = new Map(trades.map((t) => [t.d, t])), sk = new Map(skips.map((s) => [s.d, s.why])), rows: Row[] = [];
  const days = [...new Set([...at.keys(), ...sk.keys()])].filter((d) => d >= first).sort();
  for (const d of days) {
    const a = at.get(d), b = store.trades[d], day = store.days[d];
    const app = a ? { side: a.side, en: a.en, ex: a.ex, r: a.r } : null;
    if (a && b) {
      const r = Math.round(sameScale(b, a) * 1000) / 1000, slip = Math.round(b.side * (b.en - a.en) * 100) / 100, risk = Math.abs(a.en - a.sl), diff = r - a.r;
      const bot = { side: b.side, en: b.en, ex: b.ex, r, lot: b.lot, money: b.money }, hitSl = b.side > 0 ? b.ex <= b.sl + risk * 0.02 : b.ex >= b.sl - risk * 0.02;
      let verdict: Verdict = 'KHOP', note = '';
      if (a.side !== b.side) { verdict = 'LECH'; note = 'Bot và app đánh ngược chiều nhau. Kiểm tra giờ sàn trong bot'; }
      else if (hitSl !== (a.why === 'SL') && Math.abs(diff) > 0.1) { verdict = 'LECH'; note = hitSl ? 'Giá trên sàn chạm cắt lỗ, nguồn giá của app thì chưa' : 'App tính là chạm cắt lỗ, trên sàn thì chưa'; }
      else if (Math.abs(diff) > 0.1) { verdict = 'LECH'; note = slip > risk * 0.08 ? `Khớp xấu hơn ${usd(slip)}` : `Giá đóng lệch ${usd(Math.abs(b.ex - a.ex))}`; }
      rows.push({ d, verdict, note, app, bot, slip });
    } else if (a) {
      rows.push(day ? { d, verdict: 'BOT_BO', note: day.why || 'Bot không báo lý do', app, bot: null, slip: null } : { d, verdict: 'BOT_TAT', note: 'Bot không bật lúc có lệnh', app, bot: null, slip: null });
    } else if (b) {
      rows.push({ d, verdict: 'APP_BO', note: `App bỏ ngày này: ${(sk.get(d) ?? '').toLowerCase()}`, app: null, bot: { side: b.side, en: b.en, ex: b.ex, r: b.r, lot: b.lot, money: b.money }, slip: null });
    } else if (day) rows.push({ d, verdict: 'KHOP', note: 'Cả hai không vào lệnh', app: null, bot: null, slip: null });
  }
  return rows;
}

export type Summary = { days: number; same: number; both: number; slip: number; appR: number; botR: number; missed: number; missedR: number; /** trong số lệnh lỡ, bao nhiêu lần vì bot không bật */ off: number; money: number };
export function summarize(rows: Row[]): Summary {
  const both = rows.filter((r) => r.app && r.bot), miss = rows.filter((r) => r.verdict === 'BOT_BO' || r.verdict === 'BOT_TAT'), sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const seen = rows.filter((r) => r.verdict !== 'BOT_TAT');
  return {
    days: seen.length, same: seen.filter((r) => r.verdict === 'KHOP').length, both: both.length, slip: both.length ? sum(both.map((r) => r.slip!)) / both.length : 0,
    appR: sum(both.map((r) => r.app!.r)), botR: sum(both.map((r) => r.bot!.r)), missed: miss.length, missedR: sum(miss.map((r) => r.app!.r)), off: rows.length - seen.length, money: sum(rows.map((r) => r.bot?.money ?? 0)),
  };
}

/** Khối dữ liệu cho AI Trader */
export function botText(live: BotLive, online: boolean, rows: Row[]): string {
  const s = summarize(rows), sg = (x: number) => `${x >= 0 ? '+' : '-'}${Math.abs(x).toFixed(2)}R`;
  const L = [`BOT PHIÊN MỸ TRONG MT5 (${live.demo ? 'demo' : 'tiền thật'}, ${online ? 'đang nối' : 'đang ngoại tuyến'}): ${online ? botState(live) : 'không rõ trạng thái hiện tại'}.`];
  if (!rows.length) L.push('Chưa có ngày nào để so bot với app.');
  else {
    L.push(`So với app: ${s.same} trên ${s.days} ngày giống nhau. ${s.both} ngày cả hai cùng vào lệnh: app ${sg(s.appR)}, bot ${sg(s.botR)}, bot khớp xấu hơn trung bình ${s.slip.toFixed(2)}$. Bot lỡ ${s.missed} lệnh.`);
    const bad = rows.filter((r) => r.verdict !== 'KHOP').slice(-3);
    if (bad.length) L.push(`Các ngày lệch gần nhất: ${bad.map((r) => `${r.d} ${r.note}`).join('; ')}.`);
  }
  return L.join('\n');
}

/** Một câu mô tả bot đang làm gì */
export function botState(l: BotLive): string {
  const act = l.side > 0 ? 'mua' : 'bán', f = (x: number) => x.toFixed(2);
  if (!l.algo) return 'nút Algo Trading trong MT5 đang tắt nên bot không đặt được lệnh';
  switch (l.phase) {
    case 'CHO': return 'đang chờ tới giờ đo vùng giá';
    case 'VUNG': return 'đang đo vùng giá';
    case 'CHUA_DAT': return `chưa đặt lệnh${l.why ? `: ${l.why.charAt(0).toLowerCase()}${l.why.slice(1)}` : ''}`;
    case 'CHO_PHA': return l.order ? `đã đặt lệnh chờ ${act} ${f(l.order.price)}, cắt lỗ ${f(l.order.sl)}, ${l.order.lot} lot` : 'đã đặt lệnh chờ';
    case 'CHAY': return l.order ? `đang ${act} từ ${f(l.order.price)}, ${l.order.lot} lot, ${l.order.profit >= 0 ? '+' : '-'}${Math.abs(l.order.profit).toFixed(2)} ${l.currency}` : `đang ${act}`;
    case 'XONG': return 'đã đóng lệnh hôm nay';
    case 'NGHI': return 'thị trường nghỉ';
    default: return `hôm nay không vào lệnh${l.why ? `: ${l.why.charAt(0).toLowerCase()}${l.why.slice(1)}` : ''}`;
  }
}
