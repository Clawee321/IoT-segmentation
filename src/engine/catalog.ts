import type { Internet, Role } from "./types.ts";

export interface Kind {
  label: string;
  role: Role;
  /** Skutek przejęcia; tylko typy krytyczne. */
  impact?: string;
  internet: Internet;
  control: boolean;
}

// Krytyczne są typy wymienione w CRA (rozporządzenie (UE) 2024/2847), zał. III, klasa I:
// pkt 16 – asystenci głosowi inteligentnego domu, pkt 17 – produkty z funkcjami bezpieczeństwa
// (zamki, kamery, nianie elektroniczne, systemy alarmowe). Domyślne potrzeby to typowe użycie;
// konkretne urządzenie może je zmienić.
const kinds = {
  computer: { label: "Komputer", role: "household", internet: "open", control: false },
  phone: { label: "Telefon", role: "household", internet: "open", control: false },
  nas: { label: "Serwer plików (NAS)", role: "household", internet: "open", control: false },

  camera: { label: "Kamera", role: "iot", impact: "obraz z domu lub jego otoczenia", internet: "vendor", control: true },
  baby_monitor: { label: "Niania elektroniczna", role: "iot", impact: "obraz i dźwięk z pokoju dziecka", internet: "vendor", control: true },
  lock: { label: "Zamek do drzwi", role: "iot", impact: "otwiera drzwi", internet: "vendor", control: false },
  alarm: { label: "Centrala alarmowa", role: "iot", impact: "uzbraja i rozbraja alarm", internet: "vendor", control: true },
  speaker: { label: "Głośnik z asystentem", role: "iot", impact: "mikrofon w pomieszczeniu", internet: "open", control: true },
  tv: { label: "Telewizor", role: "iot", internet: "open", control: true },
  bulb: { label: "Żarówka Wi-Fi", role: "iot", internet: "vendor", control: false },
  plug: { label: "Gniazdko Wi-Fi", role: "iot", internet: "vendor", control: false },
  appliance: { label: "Sprzęt AGD", role: "iot", internet: "vendor", control: false },
  thermostat: { label: "Termostat", role: "iot", internet: "vendor", control: false },

  hub: { label: "Hub Zigbee", role: "hub", internet: "vendor", control: true },
  zb_sensor: { label: "Czujnik Zigbee", role: "radio", internet: "none", control: false },
  zb_bulb: { label: "Żarówka Zigbee", role: "radio", internet: "none", control: false },
  zb_lock: { label: "Zamek Zigbee", role: "radio", impact: "otwiera drzwi", internet: "none", control: false },
} satisfies Record<string, Kind>;

export type KindId = keyof typeof kinds;
export const KINDS: Record<KindId, Kind> = kinds;
export const KIND_IDS = Object.keys(kinds) as KindId[];
