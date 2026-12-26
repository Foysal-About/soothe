// A small line-icon set (24×24, stroke) for the in-game buttons. No icon font, no dependency.
const P: Record<string, string> = {
  pond: 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z',
  tree: 'M12 22v-6M7 16h10l-2.5-4H16l-4-9-4 9h1.5z',
  hill: 'M3 20l6-9 4 5 3-4 5 8zM9 11V5l4 2-4 2',
  breathe: 'M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7',
  boat: 'M3 15h18l-2.5 5h-13zM12 15V3l6 9h-6',
  ridge: 'M2 20l7-12 4 6 3-4 6 10zM7.5 11l1.5 1.5 1.5-1.5',
  leaf: 'M5 19c0-9 6-14 15-14 0 9-5 15-14 15M5 19l7-7',
  heart: 'M12 20s-7.5-4.6-9.2-9.2C1.6 7.5 3.9 4.5 7 4.5c2 0 3.6 1.2 5 3 1.4-1.8 3-3 5-3 3.1 0 5.4 3 4.2 6.3C19.5 15.4 12 20 12 20z',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  sound: 'M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12',
  mute: 'M4 9v6h4l5 4V5L8 9zM17 9l5 5M22 9l-5 5',
  photo: 'M4 7h3l2-2.5h6L17 7h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  menu: 'M4 7h16M4 12h16M4 17h16',
  wave: 'M8 13V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5a1.5 1.5 0 0 1 3 0V11m0-4.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7c-2.5 0-4-1.2-5.5-3L3 15a1.5 1.5 0 0 1 2.3-1.9L8 15.5',
  hug: 'M12 20s-7.5-4.6-9.2-9.2C1.6 7.5 3.9 4.5 7 4.5c2 0 3.6 1.2 5 3 1.4-1.8 3-3 5-3 3.1 0 5.4 3 4.2 6.3C19.5 15.4 12 20 12 20zM8 11h8',
  kiss: 'M4 12c2-3 5-3 8 0 3-3 6-3 8 0-2 3.5-5 5-8 5s-6-1.5-8-5zM4 12h16',
  dance: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  flower: 'M12 22V12M12 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 6V3M15 9h3M9 9H6M12 16c-2 0-4-1-5-3M12 18c2 0 4-1 5-3',
  walk: 'M13 4.5a1.5 1.5 0 1 0 0-.01M9 21l3-7 3 3v4M10 10l3-2 3 4 3 1M13 8l-2 6-4 1',
  sit: 'M6 3v9h12M6 12v9M18 12v9M8 9h8',
  picnic: 'M3 10h18l-2 10H5zM7 10l3-6M17 10l-3-6M3 14h18',
  sunset: 'M3 18h18M5 14a7 7 0 0 1 14 0M12 3v3M4.2 7.2l2 2M19.8 7.2l-2 2M8 21h8',
  stars: 'M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z',
  magnet: 'M5 4h4v8a3 3 0 0 0 6 0V4h4v8a7 7 0 0 1-14 0zM5 8h4M15 8h4',
  chain: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  unchain: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7M3 3l18 18',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-4.5-6.5',
  exit: 'M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10',
  coffee: 'M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V9zM16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3c0 1.5 1 1.5 1 3M11.5 3c0 1.5 1 1.5 1 3',
  seat: 'M5 11h14v3H5zM7 14v6M17 14v6M7 11V5h10v6',
  car: 'M3 16v-4l2-5h14l2 5v4zM3 16v2h3v-2M18 16v2h3v-2M7 12h.01M17 12h.01',
  bed: 'M3 19V6M3 13h18v6M21 13a3 3 0 0 0-3-3h-7v3M7 11.5a1.5 1.5 0 1 0 0-.01',
  hand: 'M18 11V6a1.5 1.5 0 0 0-3 0M15 10V4.5a1.5 1.5 0 0 0-3 0V10M12 9.5V6a1.5 1.5 0 0 0-3 0v8l-2-2a1.5 1.5 0 0 0-2 2l4 5c1 1.3 2.5 2 4 2h1a5 5 0 0 0 5-5v-5a1.5 1.5 0 0 0-3 0',
  whistle: 'M8 19a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 11l9-3v4l-5 1.5M8 11V9',
  ball: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM4 9c5 2 11 2 16 0M4 15c5-2 11-2 16 0',
  paw: 'M12 20c-3 0-5-1.5-5-4s2.5-4.5 5-4.5 5 2 5 4.5-2 4-5 4zM6 10.5a1.8 1.8 0 1 0 0-.01M18 10.5a1.8 1.8 0 1 0 0-.01M9.5 6.5a1.8 1.8 0 1 0 0-.01M14.5 6.5a1.8 1.8 0 1 0 0-.01',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  fire: 'M12 21a6 6 0 0 0 6-6c0-4-3-6-4-10-2 2-3 4-3 6-1-1-1.5-2-1.5-3C7 10 6 12.5 6 15a6 6 0 0 0 6 6z',
  home: 'M3 11l9-7 9 7M5 9.5V20h14V9.5M10 20v-5h4v5',
  barn: 'M3 10l9-6 9 6v10H3zM9 20v-6h6v6M9 14l6 6M15 14l-6 6M10 9h4',
  push: 'M5 12h12M13 7l5 5-5 5',
  map: 'M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2zM9 4v14M15 6v14',
  chat: 'M4 5h16v10H9l-5 4zM8 9h8M8 12h5',
  music: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0a3 3 0 0 1 6 0M20 16a3 3 0 1 1-6 0a3 3 0 0 1 6 0',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z',
}
export type IconName = keyof typeof P

/** A line icon. Decorative by default: give the button its own label. */
export function Icon({ n, size = 18, className = '' }: { n: IconName | string; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`shrink-0 ${className}`}>
      <path d={P[n] ?? P.heart} />
    </svg>
  )
}
