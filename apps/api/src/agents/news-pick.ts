import { sessionsBack } from '../data/calendar';
import type { NewsItem } from '../market/news';

/**
 * Chọn tin đáng đọc với người theo dõi vàng trước khi đưa cho AI. Gói AI miễn phí chỉ nhận khoảng 8.000 token mỗi phút nên không gửi
 * hết được, và bỏ bớt tin lạc đề thì bản tóm tắt cũng sát hơn.
 */
/** Đọc tin từ đầu phiên đã đóng thứ ba tính lùi, để sau cuối tuần và ngày lễ vẫn còn tin của phiên gần nhất. Điểm liên quan phải đạt ENOUGH. */
const SESSIONS = 3, ENOUGH = 2, PER_DAY = 0.5;
/** [mẫu, điểm khi nằm ở tiêu đề, điểm khi chỉ nằm ở mô tả] */
const LIKE: [RegExp, number, number][] = [
  [/vàng thế giới|giá vàng|\bgold\b|\bXAU|bullion|precious metal/i, 4, 2],
  [/\bFed\b|FOMC|Federal Reserve|Cục Dự trữ Liên bang|Powell|\brate (?:cut|hike|path|decision)|cắt giảm lãi suất|tăng lãi suất/i, 4, 2],
  [/(?:\bU\.?S\.?\b|\bUS\b|Mỹ).{0,60}(?:\bCPI\b|\bPCE\b|\bPPI\b|inflation|lạm phát|payroll|jobless|unemployment|việc làm|\bGDP\b|retail sales|\bISM\b|\bPMI\b|durable goods|consumer confidence|home sales)|non-?farm|\bNFP\b/i, 4, 2],
  [/Treasur|\byields?\b|lợi suất|dollar index|\bDXY\b|US dollar|\bgreenback|đồng USD|đô la/i, 2, 1],
  [/tariff|thuế quan|sanction|trừng phạt|\bwar\b|ceasefire|missile|\bIran|\bIsrael|Houthi|Ukrain|Russia|\bNga\b|chiến sự|xung đột|địa chính trị|trade (?:truce|war)|export control|shutdown|debt ceiling|nợ công/i, 2, 1],
  [/central banks?.{0,40}\bgold\b|\bgold\b.{0,40}central banks?|ngân hàng trung ương.{0,40}vàng/i, 3, 2],
];
/** Chỉ xét tiêu đề: giá vàng miếng trong nước, tài sản khác, bài đoán giá */
const DISLIKE: [RegExp, number][] = [
  [/SJC|vàng nhẫn|vàng miếng|trong nước|triệu đồng/i, -4],
  [/Bitcoin|\bBTC|\bEther|crypto|\bSilver\b|\bPlatinum\b|\b(?:EUR|GBP|AUD|NZD)\/?USD|USD\/?(?:JPY|CAD|CHF)|\bCanada|\bJapan|\bTokyo|\bBOJ\b|\bIPO\b|OpenAI/i, -4],
  [/dự báo giá vàng|kỳ vọng.{0,40}giá vàng|giá vàng sẽ|có nên mua|price (?:target|forecast|prediction)|gold.{0,20}(?:forecast|outlook)/i, -4],
];
/** Bài chỉ có tín hiệu mua bán hoặc bảng liệt kê thì bỏ hẳn: không có gì để tóm tắt, và app không đưa lời khuyên của người khác */
const SKIP = /[⬆⬇]|\b(?:buy|sell) [–-]|Elliott|\bwave \d|support (?:zone|level)|resistance (?:zone|level|trendline)|^eco data|^summary \d|which markets are closed/i;

export function relevance(n: NewsItem): number {
  if (SKIP.test(`${n.title}\n${n.description}`)) return -99;
  const like = LIKE.reduce((s, [re, title, body]) => s + (re.test(n.title) ? title : re.test(n.description) ? body : 0), 0), dislike = DISLIKE.reduce((s, [re, x]) => s + (re.test(n.title) ? x : 0), 0);
  return like + dislike;
}
/** Tối đa `max` tin đáng đọc nhất, mới nhất trước. now tính bằng mili giây. */
export function pickNews(items: NewsItem[], now: number, max = 9): NewsItem[] {
  const from = sessionsBack(now / 1000, SESSIONS) * 1000, score = (n: NewsItem) => relevance(n) - ((now - Date.parse(n.pubDate)) / 86400_000) * PER_DAY;
  return items.filter((n) => { const t = Date.parse(n.pubDate); return t >= from && t <= now + 3600_000 && relevance(n) >= ENOUGH; })
    .sort((a, b) => score(b) - score(a)).slice(0, max).sort((a, b) => b.pubDate.localeCompare(a.pubDate));
}
