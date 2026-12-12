import { ALL_MET as OK } from "../engine/requirements.ts";
import type { Baseline, Home } from "../engine/types.ts";

// Odpowiedzi opisują konkretne egzemplarze w tych domach, a nie całe klasy urządzeń.
const CHEAP_BULB: Baseline = { passwords: true, reports: false, updates: false, encryption: true };
const NO_NAME_CAMERA: Baseline = { passwords: false, reports: false, updates: false, encryption: null };

export const HOMES: Home[] = [
  {
    id: "dom_rodzinny",
    name: "Dom rodzinny",
    summary:
      "Kamery nagrywają na NAS, telewizor odtwarza z niego filmy, choć skończył się jego okres wsparcia. " +
      "Niania elektroniczna to tani model bez marki. Router obsługuje trzy sieci IoT.",
    router: { networks: 3, isolation: true },
    devices: [
      { id: "laptop", name: "Laptop", kind: "computer" },
      { id: "telefon", name: "Telefon", kind: "phone" },
      { id: "nas", name: "NAS", kind: "nas" },
      {
        id: "kamera_wejscie", name: "Kamera przy wejściu", kind: "camera", baseline: OK, internet: "none",
        uses: [{ to: "nas", what: "zapis nagrań", port: "tcp/445" }],
      },
      {
        id: "kamera_ogrod", name: "Kamera w ogrodzie", kind: "camera", baseline: OK,
        uses: [{ to: "nas", what: "zapis nagrań", port: "tcp/445" }],
      },
      { id: "zamek", name: "Zamek drzwi wejściowych", kind: "lock", baseline: OK },
      {
        id: "glosnik_salon", name: "Głośnik w salonie", kind: "speaker", baseline: OK,
        uses: [{ to: "glosnik_kuchnia", what: "wspólne odtwarzanie" }],
      },
      { id: "glosnik_kuchnia", name: "Głośnik w kuchni", kind: "speaker", baseline: OK },
      { id: "niania", name: "Niania elektroniczna", kind: "baby_monitor", baseline: NO_NAME_CAMERA },
      {
        id: "tv", name: "Telewizor", kind: "tv", baseline: { ...OK, updates: false },
        uses: [{ to: "nas", what: "odtwarzanie filmów", port: "tcp/445" }],
      },
      { id: "pralka", name: "Pralka", kind: "appliance", baseline: OK },
      { id: "termostat", name: "Termostat", kind: "thermostat", baseline: OK },
      { id: "zarowka_ogrod", name: "Żarówka w ogrodzie", kind: "bulb", baseline: CHEAP_BULB },
      { id: "zarowka_sypialnia", name: "Żarówka w sypialni", kind: "bulb", baseline: CHEAP_BULB },
      { id: "zarowka_gabinet", name: "Żarówka w gabinecie", kind: "bulb", baseline: CHEAP_BULB },
      { id: "hub", name: "Hub Zigbee", kind: "hub", baseline: OK },
      { id: "czujnik_drzwi", name: "Czujnik drzwi", kind: "zb_sensor", baseline: OK, hub: "hub" },
      { id: "czujnik_okna", name: "Czujnik okna w salonie", kind: "zb_sensor", baseline: OK, hub: "hub" },
      { id: "czujnik_ruchu", name: "Czujnik ruchu w korytarzu", kind: "zb_sensor", baseline: OK, hub: "hub" },
      { id: "lampa_salon", name: "Lampa w salonie", kind: "zb_bulb", baseline: OK, hub: "hub" },
      { id: "lampa_kuchnia", name: "Lampa w kuchni", kind: "zb_bulb", baseline: OK, hub: "hub" },
    ],
  },
  {
    id: "kawalerka",
    name: "Kawalerka",
    summary:
      "Router operatora ma poza siecią domowników tylko jedną sieć – jak sieć dla gości, z izolacją klientów. " +
      "Kamera do podglądu kota jest tania i bez marki, telewizor gra przez głośnik.",
    router: { networks: 1, isolation: true },
    devices: [
      { id: "telefon", name: "Telefon", kind: "phone" },
      { id: "laptop", name: "Laptop", kind: "computer" },
      { id: "zamek", name: "Zamek z aplikacją", kind: "lock", baseline: OK },
      { id: "kamera", name: "Kamera do podglądu kota", kind: "camera", baseline: NO_NAME_CAMERA },
      {
        id: "tv", name: "Telewizor", kind: "tv", baseline: OK,
        uses: [{ to: "glosnik", what: "dźwięk przez głośnik" }],
      },
      { id: "glosnik", name: "Głośnik", kind: "speaker", baseline: OK },
      { id: "zarowka_pokoj", name: "Żarówka w pokoju", kind: "bulb", baseline: CHEAP_BULB },
      { id: "zarowka_przedpokoj", name: "Żarówka w przedpokoju", kind: "bulb", baseline: CHEAP_BULB },
      { id: "pralka", name: "Pralka", kind: "appliance", baseline: { ...OK, reports: null } },
    ],
  },
  {
    id: "mieszkanie_zigbee",
    name: "Mieszkanie z siecią Zigbee",
    summary:
      "Prawie cała automatyka, łącznie z zamkiem drzwi, działa przez hub Zigbee. Jeden stary czujnik " +
      "nie dostaje już aktualizacji. Router ma dwie sieci IoT.",
    router: { networks: 2, isolation: true },
    devices: [
      { id: "telefon", name: "Telefon", kind: "phone" },
      { id: "laptop", name: "Laptop", kind: "computer" },
      {
        id: "hub", name: "Hub Zigbee", kind: "hub", baseline: OK,
        uses: [{ to: "glosnik", what: "komunikaty głosowe automatyki" }],
      },
      { id: "zamek", name: "Zamek drzwi wejściowych", kind: "zb_lock", baseline: OK, hub: "hub" },
      { id: "czujnik_kuchnia", name: "Stary czujnik w kuchni", kind: "zb_sensor", baseline: { ...OK, updates: false }, hub: "hub" },
      { id: "czujnik_balkon", name: "Czujnik drzwi balkonowych", kind: "zb_sensor", baseline: OK, hub: "hub" },
      { id: "czujnik_lazienka", name: "Czujnik zalania", kind: "zb_sensor", baseline: OK, hub: "hub" },
      { id: "czujnik_ruchu", name: "Czujnik ruchu", kind: "zb_sensor", baseline: OK, hub: "hub" },
      { id: "lampa_salon", name: "Lampa w salonie", kind: "zb_bulb", baseline: OK, hub: "hub" },
      { id: "lampa_sypialnia", name: "Lampa w sypialni", kind: "zb_bulb", baseline: OK, hub: "hub" },
      { id: "lampa_korytarz", name: "Lampa w korytarzu", kind: "zb_bulb", baseline: OK, hub: "hub" },
      { id: "kamera", name: "Kamera w przedpokoju", kind: "camera", baseline: OK },
      { id: "glosnik", name: "Głośnik w salonie", kind: "speaker", baseline: OK },
      { id: "tv", name: "Telewizor", kind: "tv", baseline: OK },
      { id: "gniazdko_biurko", name: "Gniazdko przy biurku", kind: "plug", baseline: OK },
      { id: "gniazdko_czajnik", name: "Gniazdko czajnika", kind: "plug", baseline: OK },
    ],
  },
];
