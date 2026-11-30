import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'CutoffFlow PH — Debt & Savings Tracker',
  description: 'Twice-monthly cutoff cash flow, debt payoff, and savings planner connected to Supabase.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased bg-slate-50 text-slate-900">{children}</body>
    </html>
  );
}
