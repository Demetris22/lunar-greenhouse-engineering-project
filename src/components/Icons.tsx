// Small stroke icons (24×24 grid), drawn for this project.
import type { ReactNode } from 'react';
type P = { size?: number; className?: string };

function Svg({ size = 18, className, children }: P & { children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {children}
    </svg>
  );
}

export const IconThermo = (p: P) => (
  <Svg {...p}><path d="M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0z" /><path d="M12 9v7" /></Svg>
);
export const IconDrop = (p: P) => (
  <Svg {...p}><path d="M12 3c3.5 4.2 6 7.6 6 10.6A6 6 0 0 1 6 13.6C6 10.6 8.5 7.2 12 3z" /></Svg>
);
export const IconSoil = (p: P) => (
  <Svg {...p}><path d="M12 13V7" /><path d="M12 9c0-3 2-4.5 5-4.5 0 3-2 4.5-5 4.5z" /><path d="M12 10.5C12 8 10.4 6.5 7.5 6.5c0 2.5 1.6 4 4.5 4z" /><path d="M3 15h18" /><path d="M6 19h2M11 19h2M16 19h2" /></Svg>
);
export const IconTank = (p: P) => (
  <Svg {...p}><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M5 13c2.3-1.2 4.7 1.2 7 0s4.7 1.2 7 0" /></Svg>
);
export const IconLight = (p: P) => (
  <Svg {...p}><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" /></Svg>
);
export const IconFan = (p: P) => (
  <Svg {...p}><circle cx="12" cy="12" r="1.5" /><path d="M12 10.5C12 6 13.5 3 16 3.5c2 .4 1.5 4-4 7z" /><path d="M13.3 12.8c3.9 2.2 5.8 5 4.1 6.9-1.4 1.5-4.3-.7-4.1-6.9z" /><path d="M10.7 12.8c-3.9 2.2-7 2-7.3-.5-.3-2 3.2-2.8 7.3.5z" /></Svg>
);
export const IconPump = (p: P) => (
  <Svg {...p}><path d="M4 8h9a3 3 0 0 1 3 3v2" /><path d="M4 5v6" /><path d="M16 16c-1 1.4-1.5 2.3-1.5 3a1.5 1.5 0 0 0 3 0c0-.7-.5-1.6-1.5-3z" /></Svg>
);
export const IconAlert = (p: P) => (
  <Svg {...p}><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4M12 17h.01" /></Svg>
);
export const IconCheck = (p: P) => (
  <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></Svg>
);
export const IconCloudOff = (p: P) => (
  <Svg {...p}><path d="M3 3l18 18" /><path d="M8 7.5A6 6 0 0 1 17.5 11 4 4 0 0 1 20 17.5M17 19H7a5 5 0 0 1-1.6-9.7" /></Svg>
);
export const IconMoon = (p: P) => (
  <Svg {...p}><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></Svg>
);
export const IconSun = (p: P) => (
  <Svg {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></Svg>
);
export const IconArrowUp = (p: P) => <Svg {...p}><path d="M12 19V5M6 11l6-6 6 6" /></Svg>;
export const IconArrowDown = (p: P) => <Svg {...p}><path d="M12 5v14M6 13l6 6 6-6" /></Svg>;
export const IconFlat = (p: P) => <Svg {...p}><path d="M5 12h14M13 6l6 6-6 6" /></Svg>;
