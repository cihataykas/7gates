// A short buzz on phones that have one (Android; iOS Safari has none): the demon's steps, a quake, a gesture taken.
export function buzz(pattern: number | number[]) {
  try {
    if (typeof navigator !== 'undefined') navigator.vibrate?.(pattern);
  } catch {
    // Not everywhere, and never worth a fault.
  }
}
