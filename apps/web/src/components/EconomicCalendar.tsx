import TvWidget from '@/components/TvWidget';

export default function EconomicCalendar({ height = 600 }: { height?: number }) {
  return <TvWidget script="events" height={height} config={{ colorTheme: 'dark', isTransparent: true, locale: 'vi_VN', importanceFilter: '0,1', width: '100%', height }} />;
}
