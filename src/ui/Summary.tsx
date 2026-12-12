import { RULES, ZONES, ZONE_ORDER, measures } from "../engine/index.ts";
import type { Plan, Rule } from "../engine/index.ts";
import { Zone, endpointName } from "./common.tsx";
import { IconInfo, IconPointer } from "./icons.tsx";

function Measure({ label, flat, now, flatU, nowU }: { label: string; flat: number; now: number; flatU: number; nowU: number }) {
  return (
    <div className="kpi">
      <h3>{label}</h3>
      <p className="value">
        <span className="was">{flat} →</span> {now}
      </p>
      <p className="sub">
        w tym niezaufanych: {flatU} → <span className={nowU ? "warn" : ""}>{nowU}</span>
      </p>
    </div>
  );
}

export function Effect({ plan }: { plan: Plan }) {
  const m = measures(plan);
  const f = measures(plan.flat);
  const lost = plan.flows.filter((x) => x.status === "blocked");
  return (
    <section className="effect" aria-label="Efekt podziału">
      <div className="kpis">
        <Measure label="Dostęp do urządzeń krytycznych" flat={f.critical} now={m.critical} flatU={f.untrustedCritical} nowU={m.untrustedCritical} />
        <Measure label="Dostęp do sieci domowników" flat={f.household} now={m.household} flatU={f.untrustedHousehold} nowU={m.untrustedHousehold} />
        <div className="kpi">
          <h3>Utracone funkcje</h3>
          <p className="value">{lost.length}</p>
          <p className="sub">
            {lost.length ? lost.map((x) => `${endpointName(plan, x.from)}: ${x.what}`).join("; ") : "wszystkie połączenia działają"}
          </p>
        </div>
      </div>
      <p className="note">
        <IconInfo size={14} />
        <span>
          Ile urządzeń IoT po przejęciu może samo nawiązać połączenie z innym urządzeniem krytycznym albo z siecią
          domowników. Pierwsza liczba dotyczy tego samego domu w sieci płaskiej.
        </span>
      </p>
    </section>
  );
}

/** Strefa z reguły jako odznaka; „strefa jego huba” zostaje tekstem. */
function RuleZone({ rule }: { rule: Rule }) {
  const zone = ZONE_ORDER.find((z) => ZONES[z].label === RULES[rule].zone);
  return zone ? <Zone id={zone} /> : <strong>{RULES[rule].zone}</strong>;
}

export function Rules({ plan }: { plan: Plan }) {
  const count = (r: Rule) => plan.devices.filter((d) => d.rule === r).length;
  return (
    <div className="panel rules-panel">
      <p className="hint">
        <IconPointer size={15} />
        <span>Kliknij urządzenie, aby zobaczyć uzasadnienie, zasięg po przejęciu i zmienić odpowiedzi.</span>
      </p>
      <h2>Jak urządzenie trafia do strefy</h2>
      <p className="intro">Reguły sprawdza się po kolei; decyduje pierwsza pasująca.</p>
      <ol className="rules">
        {([1, 2, 3, 4, 5] as Rule[]).map((r) => (
          <li key={r}>
            <span>
              {RULES[r].when} → <RuleZone rule={r} />
            </span>
            <span className="count">{count(r)}</span>
          </li>
        ))}
      </ol>
      <h3>Minimum bezpieczeństwa</h3>
      <p>
        Cztery wymagania obowiązkowe ETSI EN 303 645: brak uniwersalnych haseł domyślnych, polityka zgłaszania
        podatności, aktualizacje w okresie wsparcia, szyfrowanie. „Nie wiadomo” liczy się jak „nie”. Hub spełnia
        minimum tylko razem z całą swoją siecią Zigbee.
      </p>
      <h3>Urządzenia krytyczne</h3>
      <p>
        Zamki, kamery, nianie elektroniczne, alarmy i asystenci głosowi – klasy z załącznika III do CRA. Hub, który
        steruje takim urządzeniem, też jest krytyczny.
      </p>
      <h3>Połączenia</h3>
      <p>
        Sieć bardziej chroniona może łączyć się z mniej chronioną. W drugą stronę tylko wąskie przejście dla
        zaufanego urządzenia, do którego nie sięga żadne niezaufane. W sieci IoT z urządzeniem niezaufanym działa
        izolacja klientów.
      </p>
    </div>
  );
}
