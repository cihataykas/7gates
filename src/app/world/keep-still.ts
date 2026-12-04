import { useEffect } from 'react';
import { isTouch } from './scene/controls';

// On a phone, a keyboard coming up must not carry the page (and what is being typed into) off: while `active`, any
// scroll the browser makes to show the field is undone at once. The fields that use it sit at the top, clear of it.
export function useKeepStill(active: boolean) {
  useEffect(() => {
    if (!active || !isTouch()) return;
    const still = () => {
      if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
    };
    window.addEventListener('scroll', still);
    window.visualViewport?.addEventListener('resize', still);
    window.visualViewport?.addEventListener('scroll', still);
    return () => {
      window.removeEventListener('scroll', still);
      window.visualViewport?.removeEventListener('resize', still);
      window.visualViewport?.removeEventListener('scroll', still);
    };
  }, [active]);
}
