import type { IconName } from '@/components/ui';

/** Mười khu của app. Khu nào có nhiều trang thì các trang hiện thành hàng tab ở đầu màn hình, trang đầu tiên là trang mở ra khi bấm vào khu. */
export type Area = { name: string; icon: IconName; pages: { href: string; label: string }[] };
export const AREAS: Area[] = [
  { name: 'Hôm nay', icon: 'target', pages: [{ href: '/today', label: 'Hôm nay' }, { href: '/dashboard', label: 'Tổng quan' }] },
  { name: 'Thị trường', icon: 'candles', pages: [{ href: '/market', label: 'Thị trường' }, { href: '/chart', label: 'Biểu đồ' }, { href: '/smc', label: 'SMC' }, { href: '/volatility', label: 'Biến động' }, { href: '/replay', label: 'Tua lại phiên' }, { href: '/watchlist', label: 'Theo dõi' }] },
  { name: 'Phân tích', icon: 'compass', pages: [{ href: '/thesis', label: 'Luận điểm' }, { href: '/ai', label: 'AI Trader' }, { href: '/news', label: 'Tin tức' }, { href: '/calendar', label: 'Lịch kinh tế' }] },
  { name: 'Agent', icon: 'nodes', pages: [{ href: '/agents', label: 'Agent' }] },
  { name: 'Kiểm định', icon: 'flask', pages: [{ href: '/lab', label: 'Kiểm định' }, { href: '/backtest', label: 'Backtest' }, { href: '/models', label: 'Mô hình' }] },
  { name: 'Giám sát', icon: 'pulse', pages: [{ href: '/monitor', label: 'Giám sát' }, { href: '/risk', label: 'Tính rủi ro' }] },
  { name: 'Lịch sử', icon: 'clock', pages: [{ href: '/history', label: 'Lịch sử' }, { href: '/journal', label: 'Nhật ký' }] },
  { name: 'Mô phỏng', icon: 'screen', pages: [{ href: '/accounts', label: 'Tài khoản MT5' }, { href: '/bot', label: 'Bot' }] },
  { name: 'Cộng đồng', icon: 'people', pages: [{ href: '/community', label: 'Cộng đồng' }, { href: '/marketplace', label: 'Chợ công cụ' }] },
  { name: 'Cài đặt', icon: 'sliders', pages: [{ href: '/settings', label: 'Cài đặt' }] },
];
/** Bốn khu nằm sẵn ở thanh dưới của điện thoại, còn lại mở bằng nút Thêm */
export const BAR = ['Hôm nay', 'Thị trường', 'Phân tích', 'Mô phỏng'];
export const areaAt = (path: string) => AREAS.find((a) => a.pages.some((p) => p.href === path));
