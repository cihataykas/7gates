import type { Metadata } from 'next';
import NotifyClient from './notify-client';

// For the owner: left open in a tab, it shows a notification when someone comes into the world.
export const metadata: Metadata = {
  title: '7 Gates bildirimleri',
  description: "Biri 7 Gates'e girince haber verir.",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <NotifyClient />;
}
