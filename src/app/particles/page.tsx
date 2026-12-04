import type { Metadata } from 'next';
import localFont from 'next/font/local';
import PageClient from './page-client';
import './particles.scss';

const display = localFont({
  src: [
    { path: '../fonts/InterTight-400.woff2', weight: '400' },
    { path: '../fonts/InterTight-500.woff2', weight: '500' },
    { path: '../fonts/InterTight-600.woff2', weight: '600' },
  ],
});

export const metadata: Metadata = {
  title: 'Cihat Aykaş — AI Product Engineer',
  description: 'AI products, built end to end.',
};

export default function Page() {
  return <PageClient fontClass={display.className} />;
}
