import { isTouch } from './controls';

// On phones the world takes the whole screen: the first touch after the phone is turned sideways (a browser asks
// for a touch before it lets a page go fullscreen) hides the browser's bars and holds the screen sideways. Where the
// browser has no fullscreen for pages (iPhone Safari), nothing happens; added to the home screen it opens bare.

type Prefixed = { webkitRequestFullscreen?: () => Promise<void> | void };
type PrefixedDoc = { webkitFullscreenElement?: Element | null };
type Lockable = { lock?: (o: string) => Promise<void> };

export const isFull = () => !!(document.fullscreenElement || (document as Document & PrefixedDoc).webkitFullscreenElement);

export function goFull() {
  if (!isTouch() || isFull() || window.innerHeight > window.innerWidth) return;
  const root = document.documentElement as HTMLElement & Prefixed;
  const asked = root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : root.webkitRequestFullscreen?.();
  void Promise.resolve(asked)
    .then(() => (screen.orientation as ScreenOrientation & Lockable | undefined)?.lock?.('landscape'))
    .catch(() => {});
}
