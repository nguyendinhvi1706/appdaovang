import type { Metadata, Viewport } from 'next';
import './globals.css';
import RegisterSW from '@/components/RegisterSW';

export const metadata: Metadata = {
  title: 'AppDaoVang — Trading Workspace',
  description: 'Phân tích biến động vàng XAUUSD bằng dữ liệu thật',
  manifest: '/manifest.webmanifest',
  applicationName: 'AppDaoVang',
  appleWebApp: { capable: true, title: 'DaoVang', statusBarStyle: 'black-translucent' },
  icons: {
    icon: [{ url: '/favicon.ico' }, { url: '/icons/icon-192.png', type: 'image/png', sizes: '192x192' }],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180' }],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0d1117',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body>
        {children}
        <RegisterSW />
      </body>
    </html>
  );
}
