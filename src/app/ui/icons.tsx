/** Outlines on a 16 by 16 grid. */
const SHAPES = {
  select: 'M4 2.5l8.5 5.2-3.8.9-2 3.6z',
  text: 'M3.5 4.5v-1.500h9v1.500M8 3v10M6.2 13h3.6',
  rect: 'M3 4h10v8H3z',
  ellipse: 'M8 3a5 5 0 100 10A5 5 0 008 3z',
  pen: 'M3 13l1-3.500L10.5 3 13 5.5 6.5 12 3 13zM9 4.500L11.5 7',
  image: 'M2.5 3.500h11v9h-11zM2.5 10.500l3-3 3 3 2-2 3 3',
  film: 'M2.5 4h11v8h-11zM5 4v8M11 4v8M2.500 6.700H5M2.500 9.300H5M11 6.700h2.500M11 9.300h2.500',
  sound: 'M3 6.500h2.200L8.500 4v8L5.200 9.500H3zM10.500 6.200a2.600 2.600 0 010 3.600M12.300 4.500a5 5 0 010 7',
  music: 'M6 11.500V4l6.500-1.500V10M6 11.500a1.700 1.500 0 11-3.400 0 1.700 1.500 0 013.400 0zM12.500 10a1.700 1.500 0 11-3.400 0 1.700 1.500 0 013.400 0z',
  mask: 'M8 3a5 5 0 100 10A5 5 0 008 3zM8 3v10M8 5h3.800M8 8h5M8 11h3.8',
  hand: 'M5 8V4.500a1 1 0 012 0V7m0-3a1 1 0 012 0v3m0-2.200a1 1 0 012 0V9.500A3.5 3.5 0 017.5 13C5.6 13 5 12 3.2 9.300a1 1 0 011.6-1.100L5 8.5',
  undo: 'M5.5 3.500L3 6l2.5 2.500M3 6h6a3.5 3.5 0 010 7H6',
  redo: 'M10.5 3.500L13 6l-2.5 2.500M13 6H7a3.5 3.5 0 000 7h3',
  pause: 'M5.5 3.5v9M10.5 3.5v9',
  play: 'M5 3.200v9.600L12.5 8z',
  first: 'M4 3.500v9M12 3.500L6 8l6 4.500z',
  back: 'M10.5 3.500L5.5 8l5 4.5',
  next: 'M5.5 3.500l5 4.5-5 4.5',
  loop: 'M3 8a3.5 3.5 0 013.5-3.500H13M11 2.500l2 2-2 2M13 8a3.5 3.5 0 01-3.5 3.500H3M5 13.500l-2-2 2-2',
  group: 'M2.5 5V3.500H6L7.5 5h6v7.500h-11z',
  fx: 'M2.5 5h4M10 5h3.500M8 3.200a1.8 1.8 0 100 3.600 1.8 1.8 0 000-3.600M2.500 11h2M8 11h5.500M6.2 9.200a1.8 1.8 0 100 3.600 1.8 1.8 0 000-3.600',
  particles: 'M5 9.500l1-2.500 1 2.500 2.500 1-2.500 1-1 2.500-1-2.500-2.500-1zM11 2.500v3M9.500 4h3M12.500 8v2M11.500 9h2',
  open: 'M4.5 6.500L8 10l3.5-3.5',
  shut: 'M6.5 4.500L10 8l-3.5 3.5',
  eye: 'M1.8 8S4 4 8 4s6.2 4 6.2 4S12 12 8 12 1.8 8 1.8 8zM8 6.300a1.7 1.7 0 100 3.4 1.7 1.7 0 000-3.400z',
  lock: 'M4 7.500h8v5H4zM5.7 7.500V5.300a2.3 2.3 0 014.6 0v2.2',
  plus: 'M8 3.500v9M3.5 8h9',
  search: 'M7 3a4 4 0 100 8 4 4 0 000-8zM10 10l3 3',
  chat: 'M2.5 3.500h11v7.500H8l-3 2.500V11H2.500z',
  move: 'M2.5 11.500c3 0 2.5-7 5.5-7s2.5 7 5.5 7',
  al: 'M3 4h10M3 7h6M3 10h10M3 13h6',
  ac: 'M3 4h10M5 7h6M3 10h10M5 13h6',
  ar: 'M3 4h10M7 7h6M3 10h10M7 13h6',
  snap: 'M4 3v5a4 4 0 008 0V3M4 5.500h2.200M9.8 5.500H12M6.2 3v5a1.8 1.8 0 003.6 0V3',
  minus: 'M3.5 8h9',
  up: 'M4.5 9.5L8 6l3.5 3.5',
  warn: 'M8 2.800l5.700 10H2.300zM8 6.500v3M8 11.200h.01',
  more: 'M4 8h.01M8 8h.01M12 8h.01',
  aim: 'M7 7l6 2.200-2.600 1.200L9.200 13zM2.500 5V2.500H5M9 2.500h2.500V5M2.500 9v2.500H5',
  through: 'M2.500 4h5v8h-5zM10 5.500l2.500 2.500L10 10.500M12.500 8H7.500',
  layers: 'M8 2.500l5.500 3L8 8.500l-5.500-3zM2.500 8.500l5.500 3 5.500-3',
  export: 'M8 10V2.500M5 5.500l3-3 3 3M3 9.500V13h10V9.5',
}
export type IconName = keyof typeof SHAPES
export const Icon = ({ name, className = '' }: { name: IconName; className?: string }) => (
  <svg className={`ic ${className}`} viewBox="0 0 16 16" aria-hidden="true">
    <path d={SHAPES[name]} />
  </svg>
)
/** A button that is only an icon: the tip is also its name for screen readers. */
export const IconButton = ({ icon, tip, on, className = '', ...rest }: { icon: IconName; tip: string; on?: boolean } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'title'>) => (
  <button type="button" className={`ib ${on ? 'on' : ''} ${className}`} title={tip} aria-label={tip} aria-pressed={on} {...rest}>
    <Icon name={icon} />
  </button>
)
