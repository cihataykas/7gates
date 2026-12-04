import type { Metadata } from 'next';
import { Pixelify_Sans } from 'next/font/google';
import '../particles/particles.scss';
import PageClient from './page-client';
import './world.scss';

const pixel = Pixelify_Sans({ subsets: ['latin', 'latin-ext'], weight: ['500', '600'] });

export const metadata: Metadata = {
  title: 'Cihat Aykaş — AI Product Engineer',
  description: 'AI products, built end to end.',
};

export default function Page() {
  return (
    <div className={pixel.className}>
      <PageClient />
    </div>
  );
}
