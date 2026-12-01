import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const font = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font-body' });

export const metadata: Metadata = {
  title: 'CutoffFlow PH — Cutoff Budget & Debt Planner',
  description: 'Plan every 15th/30th cutoff: track spending, schedule bills and debts, and see exactly how to pay them off.',
  robots: { index: false, follow: false },
  applicationName: 'CutoffFlow PH',
  appleWebApp: { capable: true, title: 'CutoffFlow', statusBarStyle: 'default' },
  icons: { icon: [{ url: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { url: '/icon-512.png', sizes: '512x512', type: 'image/png' }], apple: '/apple-icon.png' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#ffd3e0' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* apply a saved light/dark choice before the first paint so there is no flash */}
        <script dangerouslySetInnerHTML={{ __html: "try{var t=localStorage.getItem('cf-theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t)}catch(e){}" }} />
      </head>
      <body className={`${font.variable} antialiased`}>{children}</body>
    </html>
  );
}
