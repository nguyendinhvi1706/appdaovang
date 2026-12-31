import TvWidget from '@/components/TvWidget';

export default function TradingViewChart({ symbol = 'OANDA:XAUUSD', height = '100%' }: { symbol?: string; height?: number | string }) {
  return <TvWidget script="advanced-chart" height={height} config={{ symbol, interval: '15', theme: 'dark', style: '1', locale: 'vi_VN', autosize: true, allow_symbol_change: true, studies: [] }} />;
}
