import type { Metadata } from 'next';
import { Inter_Tight } from 'next/font/google';
import PageClient from './page-client';
import './particles.scss';

const display = Inter_Tight({ subsets: ['latin', 'latin-ext'], weight: ['400', '500', '600'] });

export const metadata: Metadata = {
  title: 'Cihat Aykaş — AI Product Engineer',
  description: 'AI products, built end to end.',
};

export default function Page() {
  return <PageClient fontClass={display.className} />;
}
