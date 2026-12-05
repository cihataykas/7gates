import type { Metadata } from 'next';
import Analytics from './analytics';
import './globals.scss';

export const metadata: Metadata = {
  metadataBase: new URL('https://7gates.cihataykas.com/'),
  description: 'Explore the idle gates between the realities.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
