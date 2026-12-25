import { useEffect, useRef } from 'react';

/** Tells the styles how tall a part is, so a part that stays in view while scrolling never has its last row cut off. */
export function useOwnHeight<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => el.style.setProperty('--dp-own-height', `${el.offsetHeight}px`));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return ref;
}
