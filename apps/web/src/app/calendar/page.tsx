'use client';
import EconomicCalendar from '@/components/EconomicCalendar';
import Page from '@/components/Page';

export default function CalendarPage() {
  return <Page title="Lịch kinh tế" desc="Tin sắp ra trong tuần của mọi nước, lấy từ TradingView. Tin Mỹ ảnh hưởng tới vàng có danh sách riêng ở trang Hôm nay." wide="vua"><div className="card"><EconomicCalendar height={640} /></div></Page>;
}
