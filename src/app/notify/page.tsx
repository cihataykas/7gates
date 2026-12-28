import type { Metadata } from 'next';
import NotifyClient from './notify-client';

// The owner's page: turns on notifications, in this browser, for when someone comes into the world.
export const metadata: Metadata = {
  title: '7 Gates bildirimleri',
  description: 'Biri 7 Gates\'e girince bu tarayıcıya haber ver.',
  robots: { index: false, follow: false },
};

export default function Page() {
  return <NotifyClient />;
}
