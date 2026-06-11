import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'RangeGuard — Hardware-Enforced Treasury Payout Agent',
  description: 'Prediction market payout agent secured by Ledger hardware',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="bg-zinc-950 text-zinc-100 font-mono antialiased min-h-screen">
        {children}
      </body>
    </html>
  );
}
