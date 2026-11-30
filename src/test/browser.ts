import { vi } from 'vitest';

type Listener = (e: { matches: boolean }) => void;

/** Installs a matchMedia stub; the returned function fires a breakpoint change. */
export function setViewport({ mobile, dark = false }: { mobile: boolean; dark?: boolean }) {
  const listeners = new Set<Listener>();
  window.innerWidth = mobile ? 390 : 1280;
  window.matchMedia = vi.fn((query: string) => ({
    media: query,
    matches: query.includes('prefers-color-scheme') ? dark : mobile,
    addEventListener: (_: string, l: Listener) => listeners.add(l),
    removeEventListener: (_: string, l: Listener) => listeners.delete(l),
    addListener: () => {},
    removeListener: () => {},
  })) as unknown as typeof window.matchMedia;
  return (matches: boolean) => listeners.forEach((l) => l({ matches }));
}
