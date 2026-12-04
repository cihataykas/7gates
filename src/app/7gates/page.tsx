import type { Metadata } from 'next';
import localFont from 'next/font/local';
import '../particles/particles.scss';
import PageClient from '../world/page-client';
import '../world/world.scss';

const pixel = localFont({
  src: [
    { path: '../fonts/PixelifySans-500.woff2', weight: '500' },
    { path: '../fonts/PixelifySans-600.woff2', weight: '600' },
  ],
});

// The world goes by its own name, at its own address (7gates.cihataykas.com): its tab, its icon (icon.png, apple-icon.png) and its card where a link to it is shared (opengraph-image.png,
// twitter-image.png, all in this folder). Everything else of it lives in ../world.
const TITLE = '7 Gates';
// Its own address: served there alone, as index.html (tools/split-7gates.sh, seven-gates.wrangler.jsonc).
const HOME = 'https://7gates.cihataykas.com/';
const DESCRIPTION = 'Explore the idle gates between the realities. Cihat Aykaş 2026';

export const metadata: Metadata = {
  metadataBase: new URL(HOME),
  title: TITLE,
  description: DESCRIPTION,
  applicationName: TITLE,
  alternates: { canonical: HOME },
  openGraph: { type: 'website', url: HOME, siteName: TITLE, title: TITLE, description: DESCRIPTION },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
  // Added to an iPhone's home screen, the world opens with no browser bars (Safari there has no fullscreen for pages).
  appleWebApp: { capable: true, title: TITLE, statusBarStyle: 'black-translucent' },
};

export default function Page() {
  return (
    <div className={pixel.className}>
      <PageClient />
    </div>
  );
}
