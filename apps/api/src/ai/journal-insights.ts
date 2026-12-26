import { PrismaService } from '../prisma/prisma.service';
import { ask } from './llm';

/** Tìm điểm yếu trong nhật ký giao dịch. Số liệu và phát hiện do code tính, AI chỉ viết lời tổng kết. */
export async function journalInsights(prisma: PrismaService, userId: string) {
  const entries = await prisma.journalEntry.findMany({
    where: { userId, result: { not: 'OPEN' } },
    orderBy: { openedAt: 'desc' },
    take: 200,
  });
  if (entries.length < 5) {
    return {
      enough: false,
      message: `Cần ít nhất 5 lệnh đã đóng để phân tích (hiện có ${entries.length}). Hãy ghi thêm nhật ký!`,
      stats: null, findings: [], aiSummary: null,
    };
  }

  type Agg = { trades: number; wins: number; pnl: number };
  const bump = (m: Map<string, Agg>, key: string, e: (typeof entries)[number]) => {
    const a = m.get(key) ?? { trades: 0, wins: 0, pnl: 0 };
    a.trades++; if (e.result === 'WIN') a.wins++; a.pnl += e.pnl ?? 0;
    m.set(key, a);
  };
  const sessionOf = (d: Date) => {
    const h = d.getUTCHours();
    if (h < 7) return 'Phiên Á';
    if (h < 13) return 'Phiên London';
    if (h < 21) return 'Phiên New York';
    return 'Ngoài phiên';
  };
  const weekdays = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

  const bySession = new Map<string, Agg>();
  const bySymbol = new Map<string, Agg>();
  const byDirection = new Map<string, Agg>();
  const byEmotion = new Map<string, Agg>();
  const byWeekday = new Map<string, Agg>();
  for (const e of entries) {
    const d = new Date(e.openedAt);
    bump(bySession, sessionOf(d), e);
    bump(bySymbol, e.symbol, e);
    bump(byDirection, e.direction, e);
    if (e.emotion?.trim()) bump(byEmotion, e.emotion.trim().toLowerCase(), e);
    bump(byWeekday, weekdays[d.getUTCDay()], e);
  }
  const toRows = (m: Map<string, Agg>) =>
    [...m.entries()]
      .map(([key, a]) => ({ key, trades: a.trades, winRate: +((a.wins / a.trades) * 100).toFixed(0), pnl: +a.pnl.toFixed(2) }))
      .sort((x, y) => y.trades - x.trades);
  const stats = {
    total: entries.length,
    bySession: toRows(bySession),
    bySymbol: toRows(bySymbol),
    byDirection: toRows(byDirection),
    byEmotion: toRows(byEmotion),
    byWeekday: toRows(byWeekday),
  };

  // Findings dựa trên luật — luôn đúng với số liệu, không phụ thuộc AI
  const findings: string[] = [];
  const worst = (rows: { key: string; trades: number; winRate: number }[], min = 3) =>
    rows.filter((r) => r.trades >= min).sort((a, b) => a.winRate - b.winRate)[0];
  const best = (rows: { key: string; trades: number; winRate: number }[], min = 3) =>
    rows.filter((r) => r.trades >= min).sort((a, b) => b.winRate - a.winRate)[0];

  const ws = worst(stats.bySession);
  if (ws && ws.winRate < 45) findings.push(`Bạn thường thua khi giao dịch trong ${ws.key} (win rate ${ws.winRate}% trên ${ws.trades} lệnh).`);
  const bs = best(stats.bySession);
  if (bs && bs.winRate >= 55 && bs.key !== ws?.key) findings.push(`${bs.key} là khung giờ tốt nhất của bạn (win rate ${bs.winRate}% trên ${bs.trades} lệnh).`);
  const buy = stats.byDirection.find((r) => r.key === 'BUY');
  const sell = stats.byDirection.find((r) => r.key === 'SELL');
  if (buy && sell && buy.trades >= 3 && sell.trades >= 3 && Math.abs(buy.winRate - sell.winRate) >= 20) {
    const [good, bad] = buy.winRate > sell.winRate ? [buy, sell] : [sell, buy];
    findings.push(`Lệnh ${good.key} của bạn tốt hơn hẳn ${bad.key} (${good.winRate}% so với ${bad.winRate}%).`);
  }
  const we = worst(stats.byEmotion, 2);
  if (we && we.winRate < 40) findings.push(`Khi cảm xúc là "${we.key}", bạn thua nhiều bất thường (win rate ${we.winRate}% trên ${we.trades} lệnh).`);
  const wd = worst(stats.byWeekday);
  if (wd && wd.winRate < 40) findings.push(`${wd.key} là ngày tệ nhất của bạn (win rate ${wd.winRate}% trên ${wd.trades} lệnh).`);
  const wsym = worst(stats.bySymbol);
  if (wsym && wsym.winRate < 40) findings.push(`Cân nhắc tránh ${wsym.key}: win rate chỉ ${wsym.winRate}% trên ${wsym.trades} lệnh.`);
  const mistakes = entries.map((e) => e.mistakes?.trim()).filter(Boolean) as string[];
  if (mistakes.length >= 3) {
    const freq = new Map<string, number>();
    mistakes.forEach((m) => freq.set(m.toLowerCase(), (freq.get(m.toLowerCase()) ?? 0) + 1));
    const top = [...freq.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top[1] >= 2) findings.push(`Lỗi lặp lại nhiều nhất: "${top[0]}" (${top[1]} lần).`);
  }
  if (!findings.length) findings.push('Chưa thấy điểm yếu rõ rệt nào — hãy tiếp tục ghi chép đầy đủ cảm xúc và lỗi để phân tích sâu hơn.');

  // AI viết tổng kết từ số liệu (nếu AI khả dụng)
  const aiSummary = await ask('journal', [
    {
      role: 'system',
      content: 'Bạn là huấn luyện viên giao dịch nói tiếng Việt. Dựa HOÀN TOÀN vào số liệu được cung cấp, viết 3-4 câu nhận xét thẳng thắn, cụ thể và 1 lời khuyên hành động. Không bịa số liệu. Không dùng markdown.',
    },
    {
      role: 'user',
      content:
        `Thống kê ${stats.total} lệnh đã đóng của tôi:\n` +
        `Theo phiên: ${stats.bySession.map((r) => `${r.key}: ${r.winRate}% win/${r.trades} lệnh/PnL ${r.pnl}$`).join(' | ')}\n` +
        `Theo chiều: ${stats.byDirection.map((r) => `${r.key}: ${r.winRate}%/${r.trades} lệnh`).join(' | ')}\n` +
        `Theo cảm xúc: ${stats.byEmotion.map((r) => `${r.key}: ${r.winRate}%/${r.trades}`).join(' | ') || 'không ghi'}\n` +
        `Theo thứ: ${stats.byWeekday.map((r) => `${r.key}: ${r.winRate}%/${r.trades}`).join(' | ')}\n` +
        `Phát hiện chính: ${findings.join(' ')}`,
    },
  ]);

  return { enough: true, message: null, stats, findings, aiSummary };
}
