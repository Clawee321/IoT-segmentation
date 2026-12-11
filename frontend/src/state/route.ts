/* Adres widoku w części # adresu: #/strona albo #/strona/urządzenie (np. #/urzadzenia/kamera_wejscie).
 * Urządzenie w adresie otwiera panel z jego uzasadnieniem i konfiguracją na dowolnej stronie. */
import { useSyncExternalStore } from 'react';

export const PAGES = ['przeglad', 'urzadzenia', 'przeplywy', 'wrazliwosc', 'model', 'scenariusz'] as const;
export type Page = (typeof PAGES)[number];

export interface Route {
  page: Page;
  device: string | null;
}

function parse(hash: string): Route {
  const [p, d] = hash.replace(/^#\/?/, '').split('/');
  const page = (PAGES as readonly string[]).includes(p) ? (p as Page) : 'przeglad';
  return { page, device: d ? decodeURIComponent(d) : null };
}

let current = parse(location.hash);
const listeners = new Set<() => void>();
window.addEventListener('hashchange', () => {
  current = parse(location.hash);
  listeners.forEach(l => l());
});

export function useRoute(): Route {
  return useSyncExternalStore(
    l => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

export const href = (page: Page, device?: string | null): string =>
  `#/${page}${device ? '/' + encodeURIComponent(device) : ''}`;

export function navigate(page: Page, device?: string | null): void {
  location.hash = href(page, device);
}

/** Otwarcie / zamknięcie panelu urządzenia bez zmiany strony. */
export const openDevice = (id: string | null): void => navigate(current.page, id);
