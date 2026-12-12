import type { ReactNode } from "react";
import type { KindId } from "../engine/index.ts";

// Ikony rysowane w siatce 24×24, obrys 1,8 – bez zależności, bo aplikacja jest jednym plikiem.

interface IconProps {
  size?: number;
  className?: string;
}

function Svg({ size = 16, className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {children}
    </svg>
  );
}

const icon = (children: ReactNode) => (p: IconProps) => <Svg {...p}>{children}</Svg>;

// Interfejs
export const IconX = icon(<path d="M6 6l12 12M18 6 6 18" />);
export const IconPlus = icon(<path d="M12 5v14M5 12h14" />);
export const IconDownload = icon(<path d="M12 3.5V15M7 10.5l5 5 5-5M4.5 20h15" />);
export const IconReset = icon(
  <>
    <path d="M4 12a8 8 0 1 0 2.34-5.66L4 8.5" />
    <path d="M4 4v4.5h4.5" />
  </>,
);
export const IconArrowRight = icon(<path d="M5 12h14M13 6l6 6-6 6" />);
export const IconBan = icon(
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M6 6l12 12" />
  </>,
);
export const IconCheck = icon(<path d="M5 12.5 9.5 17 19 7.5" />);
export const IconShield = icon(<path d="M12 3 5 5.8v5.7c0 4.3 2.9 7.6 7 9.5 4.1-1.9 7-5.2 7-9.5V5.8z" />);
export const IconInfo = icon(
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 11.5v4.5M12 8h.01" />
  </>,
);
export const IconTrash = icon(
  <path d="M4.5 6.5h15M9.5 6.5v-2a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M6.5 6.5l.9 12.6a1.5 1.5 0 0 0 1.5 1.4h6.2a1.5 1.5 0 0 0 1.5-1.4l.9-12.6M10 10.5v6M14 10.5v6" />,
);
export const IconHouse = icon(
  <>
    <path d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19z" />
    <path d="M9.5 20.5V15h5v5.5" />
  </>,
);
export const IconPointer = icon(
  <>
    <path d="M5.5 4.5 18.5 10l-5.6 1.9-1.9 5.6z" />
    <path d="M13 13l5 5" />
  </>,
);
export const IconChevron = icon(<path d="m6 9 6 6 6-6" />);
export const IconCode = icon(<path d="M8.5 8 4.5 12l4 4M15.5 8l4 4-4 4M13.5 5.5l-3 13" />);

// Typy urządzeń
const laptop = icon(
  <>
    <rect x="4" y="4.5" width="16" height="11" rx="1.5" />
    <path d="M2 19.5h20" />
  </>,
);
const phone = icon(
  <>
    <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
    <path d="M11 18.5h2" />
  </>,
);
const server = icon(
  <>
    <rect x="3.5" y="3.5" width="17" height="7.5" rx="1.75" />
    <rect x="3.5" y="13" width="17" height="7.5" rx="1.75" />
    <path d="M7.5 7.25h.01M7.5 16.75h.01M11.5 7.25h5M11.5 16.75h5" />
  </>,
);
const camera = icon(
  <>
    <circle cx="12" cy="10" r="7" />
    <circle cx="12" cy="10" r="2.75" />
    <path d="M8.5 21h7M12 17v4" />
  </>,
);
const baby = icon(
  <>
    <circle cx="12" cy="12.5" r="8.5" />
    <path d="M9.5 11.5h.01M14.5 11.5h.01" />
    <path d="M10 15.5a2.8 2.8 0 0 0 4 0" />
    <path d="M12 4c-1.2 0-1.8.9-1.6 1.7.2.7 1 .9 1.6.5" />
  </>,
);
const lock = icon(
  <>
    <rect x="4.5" y="10.5" width="15" height="10.5" rx="2.25" />
    <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    <path d="M12 14.5v2.5" />
  </>,
);
const siren = icon(
  <>
    <path d="M7 17.5V12a5 5 0 0 1 10 0v5.5" />
    <rect x="4.5" y="17.5" width="15" height="3.5" rx="1.25" />
    <path d="M12 2.5v2M4.4 5.9l1.4 1.4M19.6 5.9l-1.4 1.4" />
  </>,
);
const speaker = icon(
  <>
    <rect x="5.5" y="2.5" width="13" height="19" rx="3" />
    <circle cx="12" cy="14.25" r="3.5" />
    <path d="M12 7h.01" />
  </>,
);
const tv = icon(
  <>
    <rect x="2.5" y="4" width="19" height="13" rx="2" />
    <path d="M7.5 20.5h9" />
  </>,
);
const bulb = icon(
  <>
    <path d="M9 15.5V15c0-1-.5-1.9-1.3-2.7a5.5 5.5 0 1 1 8.6 0C15.5 13.1 15 14 15 15v.5" />
    <path d="M9 18.5h6M10.5 21.5h3" />
  </>,
);
const plug = icon(
  <>
    <path d="M9 2.5v4M15 2.5v4" />
    <path d="M6.5 6.5h11v4a5.5 5.5 0 0 1-11 0z" />
    <path d="M12 16v5.5" />
  </>,
);
const washer = icon(
  <>
    <rect x="4" y="2.5" width="16" height="19" rx="2.5" />
    <path d="M4 7h16" />
    <circle cx="12" cy="14" r="4.25" />
    <path d="M7.5 4.75h.01M10.5 4.75h.01" />
  </>,
);
const thermometer = icon(
  <>
    <path d="M10 13.6V5a2 2 0 1 1 4 0v8.6a4 4 0 1 1-4 0z" />
    <path d="M12 9.5v7.5" />
  </>,
);
const hub = icon(
  <>
    <rect x="3" y="13.5" width="18" height="7" rx="2" />
    <path d="M7 17h.01M10.5 17h.01" />
    <path d="M9 10a4.2 4.2 0 0 1 6 0M6.4 7.4a7.9 7.9 0 0 1 11.2 0" />
  </>,
);
const sensor = icon(
  <>
    <rect x="3.5" y="6.5" width="9" height="11" rx="2" />
    <path d="M8 10h.01" />
    <path d="M15.5 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" />
  </>,
);

const KIND_ICONS: Record<KindId, (p: IconProps) => ReactNode> = {
  computer: laptop,
  phone,
  nas: server,
  camera,
  baby_monitor: baby,
  lock,
  alarm: siren,
  speaker,
  tv,
  bulb,
  plug,
  appliance: washer,
  thermostat: thermometer,
  hub,
  zb_sensor: sensor,
  zb_bulb: bulb,
  zb_lock: lock,
};

export function KindIcon({ kind, size }: { kind: KindId; size?: number }) {
  const Icon = KIND_ICONS[kind];
  return <Icon size={size} />;
}

/** Znak aplikacji: dom z czterema strefami w ich kolorach. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="8" className="logo-bg" />
      <path d="M8 14.5 16 8l8 6.5" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="9" y="16" width="2.6" height="8" rx="1.1" fill="#8db4e2" />
      <rect x="12.8" y="16" width="2.6" height="8" rx="1.1" fill="#e2a552" />
      <rect x="16.6" y="16" width="2.6" height="8" rx="1.1" fill="#72c79d" />
      <rect x="20.4" y="16" width="2.6" height="8" rx="1.1" fill="#f28b80" />
    </svg>
  );
}
