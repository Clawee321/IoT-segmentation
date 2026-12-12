import { ZONES, devicesN } from "../engine/index.ts";
import type { DeviceResult, Plan, Segment } from "../engine/index.ts";
import { endpointName, shortWhy } from "./common.tsx";

interface Props {
  plan: Plan;
  selected: string | null;
  onSelect: (id: string | null) => void;
}

export function PlanView({ plan, selected, onSelect }: Props) {
  const focus = selected ? plan.byId.get(selected) : undefined;
  // Zaznaczone urządzenie IoT: wyróżnione są urządzenia w jego zasięgu, pozostałe przygaszone.
  // Z urządzeniem Zigbee nie da się połączyć przez IP – sięga się najwyżej do jego huba.
  const reach = focus && focus.role !== "household" ? new Set(focus.reach) : undefined;
  const state = (d: DeviceResult) => {
    if (!reach || d.id === selected || d.hub === selected) return "";
    return d.role !== "radio" && reach.has(d.id) ? "reached" : "dim";
  };

  const row = (d: DeviceResult) => {
    const why = shortWhy(plan, d);
    const marks = plan.flows.filter((f) => f.type === "local" && f.from === d.id && f.status !== "allowed");
    return (
      <button
        type="button"
        className={`row ${state(d)}`}
        aria-pressed={d.id === selected}
        onClick={() => onSelect(d.id === selected ? null : d.id)}
      >
        <span className="name">{d.name}</span>
        <span className={why.warn ? "why warn" : "why"}>{why.text}</span>
        {marks.map((f) => (
          <span key={f.to + f.what} className={`mark ${f.status}`}>
            {f.status === "exception" ? "przejście" : "utracone"}: {f.what} → {endpointName(plan, f.to)}
          </span>
        ))}
      </button>
    );
  };

  const group = (s: Segment, zone: (typeof s.zones)[number]) => {
    const members = plan.devices.filter((d) => d.segment === s.index && d.zone === zone && d.role !== "radio");
    if (!members.length) return null;
    return (
      <div key={zone} className="group">
        {s.zones.length > 1 && <h4 className={`zone-${zone}`}>{ZONES[zone].label}</h4>}
        <ul>
          {members.map((d) => {
            const radio = plan.devices.filter((r) => r.hub === d.id);
            return (
              <li key={d.id}>
                {row(d)}
                {radio.length > 0 && (
                  <ul className="radio" aria-label={`Sieć Zigbee: ${d.name}`}>
                    {radio.map((r) => (
                      <li key={r.id}>{row(r)}</li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    );
  };

  return (
    <div className="segments">
      {plan.segments.map((s) => {
        const count = s.devices.length;
        return (
          <section key={s.index} className="segment" aria-label={s.name}>
            <div className="bar" aria-hidden>
              {s.zones.map((z) => (
                <span key={z} className={`bg-${z}`} />
              ))}
            </div>
            <header>
              <h3>
                {s.name}
                <span className="count" title={devicesN(count)}>
                  {count}
                </span>
              </h3>
              <p className="meta">
                {plan.router.networks ? `VLAN ${s.vlan}` : "wszystkie urządzenia razem"}
                {s.isolation && " · izolacja klientów"}
              </p>
            </header>
            {count ? s.zones.map((z) => group(s, z)) : <p className="empty">Brak urządzeń.</p>}
          </section>
        );
      })}
    </div>
  );
}
