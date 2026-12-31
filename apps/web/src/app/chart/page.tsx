'use client';
import { useState } from 'react';
import Page from '@/components/Page';
import TradingViewChart from '@/components/TradingViewChart';

const SYMBOLS = [['OANDA:XAUUSD', 'Vàng XAUUSD'], ['OANDA:EURUSD', 'EURUSD'], ['OANDA:GBPUSD', 'GBPUSD'], ['OANDA:USDJPY', 'USDJPY'], ['BINANCE:BTCUSDT', 'Bitcoin']] as const;

export default function ChartPage() {
  const [symbol, setSymbol] = useState<string>(SYMBOLS[0][0]);
  return (
    <Page title="Biểu đồ" desc="Biểu đồ đầy đủ của TradingView để tự vẽ và tự thêm chỉ báo."
      side={<select className="input w-auto" aria-label="Mã" value={symbol} onChange={(e) => setSymbol(e.target.value)}>{SYMBOLS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>}>
      <div className="card overflow-hidden !p-0"><TradingViewChart symbol={symbol} height="max(26rem, calc(100dvh - 15rem))" /></div>
    </Page>
  );
}
