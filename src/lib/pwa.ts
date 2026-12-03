import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

// The installed app: keeps itself available offline and tells you when a new version is ready, rather than
// reloading on its own (which could happen mid-page).

let ready = false;
let apply: ((reload?: boolean) => Promise<void>) | null = null;
const listeners = new Set<() => void>();

export const isInstalled = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function startPwa() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  apply = registerSW({
    onNeedRefresh() { ready = true; listeners.forEach((f) => f()); },
    onRegisteredSW(_url, reg) { if (reg) setInterval(() => void reg.update(), 60 * 60 * 1000); },
  });
  // Ask the browser to keep this app's data (books, library copy) even when space runs low
  if (isInstalled()) void navigator.storage?.persist?.();
}

export function useUpdateReady(): [boolean, () => void] {
  const [r, setR] = useState(ready);
  useEffect(() => { const f = () => setR(true); listeners.add(f); return () => { listeners.delete(f); }; }, []);
  return [r, () => void apply?.(true)];
}
