/* Hooki widoków: odczyt wyniku analizy i danych frameworku. */
import { useMemo } from 'react';
import type { DeviceResult, Explanation } from '../api/types';
import { isStale, useStore } from './store';

/** Klasa wyszarzająca treść zależną od wyniku, gdy wynik jest nieaktualny (przeliczanie albo błąd konfiguracji). */
export function useStaleClass(): string {
  const stale = useStore(isStale);
  return stale ? 'opacity-55 transition-opacity' : 'transition-opacity';
}

export function useDeviceResult(id: string | null): DeviceResult | null {
  return useStore(s => (id && s.res ? s.res.devices.find(d => d.id === id) ?? null : null));
}

export function useExplanation(id: string | null): Explanation | null {
  return useStore(s => (id && s.res ? s.res.explanations[id] ?? null : null));
}

/** Strefy do pokazania przy bieżącej liczbie sieci IoT: Rdzeń, strefy IoT i każda inna strefa obecna w wyniku
 * (np. „brak huba” dla Zigbee bez huba). */
export function useZonesShown(): string[] {
  const networks = useStore(s => s.rubric?.networks);
  const nets = useStore(s => String(s.scn.settings?.iot_networks ?? 3));
  const res = useStore(s => s.res);
  return useMemo(() => {
    const out = ['C', ...(networks?.[nets] ?? [])];
    for (const d of res?.devices ?? []) if (!out.includes(d.zone)) out.push(d.zone);
    return out;
  }, [networks, nets, res]);
}
