// Every sign in the game, drawn on a 24 grid in one manner: solid blocks with cut lines, like the machines themselves. And the name over the door.
const DOT = (x: number, y: number, r: number): string => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
export const ICONS = {
  // Modes
  road: `M1 7h13v9H1zM15 9h4l4 4v3h-8zM17 10.500v2.500h3.600L18.200 10.500z${DOT(6, 18, 2.4)}${DOT(18, 18, 2.4)}`,
  extract: 'M12 2l6.500 7H14v6h-4V9H5.500zM3 14h3v4h12v-4h3v7H3z',
  holdout: 'M2 4h4v3h4V4h4v3h4V4h4v17h-7v-6H9v6H2z',
  skirmish: 'M12 2l9 6.500V13l-9-6.500L3 13V8.500zM12 11l9 6.500V22l-9-6.500L3 22v-4.500z',
  range: `${DOT(12, 12, 10)}${DOT(12, 12, 7)}${DOT(12, 12, 3.6)}`,
  yard: 'M10.500 1h3v9h-3zM5 11h14v3H5zM3 15h4v4l3 3H6.500L3 18.500zM17 15h4v3.500L17.500 22H14l3-3zM10.500 15h3v7h-3z',
  copy: 'M2 2h14v5h-3V5H5v8h2v3H2zM8 8h14v14H8zM11 11v8h8v-8z',
  sandbox: 'M2 2h20v20H2zM5 7.200V19h11.800zM7.200 5L19 16.800V5z',
  guns: 'M1 8h13V7h3v1h6v3h-6v2h-4l-1.500 5H8l1-5H7l-1.500 4H1l1-5H1z',
  settings: 'M2 5h9v3H2zM15 5h7v3h-7zM11.500 3h3v7h-3zM2 16h4v3H2zM10 16h12v3H10zM6.500 14h3v7h-3z',
  play: 'M6 3l15 9-15 9z', back: 'M10 3v6h12v6H10v6L1 12z', again: 'M12 3a9 9 0 1 1-8.500 6h3.300A6 6 0 1 0 12 6v4L5.500 5.500 12 0z', leave: 'M2 2h11v5h-3V5H5v14h5v-2h3v5H2zM12 10h5V6l6 6-6 6v-4h-5z', fresh: 'M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z',
  // Stores
  fuel: 'M3 7l4-4h6v2h4l1 1v2h3v14H3zM8.200 9.500L6.700 11l3.300 3.300-3.300 3.300 1.500 1.500 3.300-3.300 3.300 3.300 1.500-1.500-3.300-3.300 3.300-3.300-1.500-1.500-3.300 3.300z',
  scrap: `M12 1.500l9 5.250v10.500l-9 5.250-9-5.250V6.750z${DOT(12, 12, 4)}`,
  part: 'M1 9h4v6H1zM6 6h11v12H6zM18 9h2v6h-2zM21 10h2v4h-2zM8 9v2h7V9zM8 13v2h7v-2z',
  upgrade: 'M12 2l8 8h-4.500v5h-7v-5H4zM5 17h14v4H5z', chassis: 'M8 2h8v10H8zM3.500 3H7v10H3.500zM17 3h3.500v10H17zM8 13h3.500v9H8zM12.500 13H16v9h-3.500z',
  power: 'M14 1L4 13.500h6L8.500 23 20 9.500h-6.500z', heat: 'M12 1c1 5 7 6.500 7 13a7 7 0 0 1-14 0c0-3 2-4.500 2.500-7.500C9.300 7.300 10 8.500 10 10c1.700-2 2.300-5 2-9zM12 14c-1.500 1.500-2.500 2.300-2.500 4a2.500 2.500 0 0 0 5 0c0-1.700-1-2.500-2.500-4z',
  head: 'M5 3h14v14H5zM8 7v4h8V7zM8 18h8v3H8z', arm: 'M8 1h8v5H8zM9 7h6v7H9zM8 15h8v5H8zM8 21h3v2H8zM13 21h3v2h-3z', leg: 'M8 1h7v10H8zM9 12h5v7H9zM8 20h11v3H8z',
  shield: 'M3 2h18v10c0 5-4 8-9 10-5-2-9-5-9-10zM10.500 5v13h3V5z', optics: `M2 7h9v11H2zM13 7h9v11h-9zM11 9h2v4h-2zM4 3h5v3H4zM15 3h5v3h-5z${DOT(6.500, 13, 2.6)}${DOT(17.500, 13, 2.6)}`, actuators: 'M9 1h6v8H9zM11 9.500h2v5h-2zM7 15h10v3H7zM7 19h12v4H7z',
  repair: 'M15 1.500a6.500 6.500 0 0 0-5.700 8.700L1.500 18 6 22.500l7.800-7.800a6.500 6.500 0 0 0 8.300-8.300L18 10.500 13.500 6z', lost: 'M4 1l8 8 8-8 3 3-8 8 8 8-3 3-8-8-8 8-3-3 8-8-8-8z',
  // Being hunted
  eye: `M12 4c5.500 0 9.500 4.500 11 8-1.500 3.500-5.500 8-11 8S2.500 15.500 1 12c1.500-3.500 5.500-8 11-8z${DOT(12, 12, 4.6)}${DOT(12, 12, 2)}`,
  low: 'M3.500 1l19.500 19.500-2.500 2.500-4-4A12 12 0 0 1 12 20C6.500 20 2.500 15.500 1 12a16 16 0 0 1 4.200-5.300L1 2.500zM10 4.200q1-.2 2-.2c5.500 0 9.500 4.500 11 8a16 16 0 0 1-2.800 4.200z',
  drone: 'M1 4h8v2H1zM15 4h8v2h-8zM4 6.500h2V9h12V6.500h2V12h-3v3H7v-3H4zM10 16h4v4h-4z', camera: 'M2 5h14v3l6-2.500v9L16 12v3h-4v6H8v-6H2z', cell: 'M9 1h6v3h4v19H5V4h4zM8 8v4h8V8zM8 14v4h8v-4z', siren: 'M6 11a6 6 0 0 1 12 0v7H6zM3 19.500h18V23H3zM11 0h2v4h-2zM1 6l1.500-1.500L5 7 3.500 8.500zM21.500 4.500L23 6l-2.500 2.500L19 7z',
  foe: 'M4 12a8 8 0 0 1 16 0v1h3v3H1v-3h3zM7 17h10v5H7z', chief: 'M4 13a8 8 0 0 1 16 0v1h3v3H1v-3h3zM7 18h10v5H7zM12 0l1.500 2.500 3 .5-2 2 .3 3L12 6.800 9.200 8l.3-3-2-2 3-.5z', wave: 'M2 13l5-7 5 7 5-7 5 7v6l-5-7-5 7-5-7-5 7z', clock: `${DOT(12, 12, 11)}M10.500 5v8.500l6 3.500 1.500-2.500-4.500-2.700V5z`,
  swing: 'M1 12l7-7v4.500h8V5l7 7-7 7v-4.500H8V19z',
  exit: 'M2 2h11v5h-3V5H5v14h5v-2h3v5H2zM12 10h5V6l6 6-6 6v-4h-5z', uniform: 'M8 2l4 3 4-3 7 4-2 6-3-1v11H6V11l-3 1-2-6zM11 8v3h2V8zM11 13v3h2v-3z', computer: 'M2 2h20v14H2zM5 5v8h14V5zM9 17h6v2h3v3H6v-3h3z',
  // Places
  town: 'M1 22V11h7V4h9v6h6v12zM4 14v3h2v-3zM11 7v3h3V7zM11 13v3h3v-3zM18 13v3h2v-3z', wadi: 'M0 21L7 8l4 6 5-10 8 17zM16 9l-2.500 5h4.500z', depot: 'M7 2h10v9H7zM1 12h10.500v10H1zM12.500 12H23v10H12.500z', checkpoint: 'M2 3h4v19H2zM7 8h3l3 5H9.500L7 9zM12 8h4l3 5h-4zM18 8h5v5h-2zM18 14h3v8h-3z',
  radio: `M10.800 10h2.400L17 23h-3l-2-8-2 8H7z${DOT(12, 6, 2.6)}M3 1l2 1.500a7 7 0 0 0 0 7L3 11a10 10 0 0 1 0-10zM21 1l-2 1.500a7 7 0 0 1 0 7L21 11a10 10 0 0 0 0-10z`, ambush: `${DOT(12, 12, 8.500)}${DOT(12, 12, 5.500)}M10.500 0h3v7h-3zM10.500 17h3v7h-3zM0 10.500h7v3H0zM17 10.500h7v3h-7z`, finale: 'M12 1l12 10h-3v12h-6v-7H9v7H3V11H0z',
  // Orders
  move: 'M4 1h3v22H4zM8 2h14l-4 5 4 5H8z', cover: 'M1 13h22v9H1zM7 4h10v8H7z', suppress: 'M1 4h11v3H1zM13 4l5 1.500L13 7zM5 10.500h11v3H5zM17 10.500l5 1.500-5 1.500zM1 17h11v3H1zM13 17l5 1.500-5 1.500z', flank: 'M2 22V5h12V0l9 6.500-9 6.500V9H6v13z', breach: 'M18 1h5v22h-5zM1 9.500h7V4l9 8-9 8v-5.500H1z', recover: 'M10 1h4v9h5l-7 7-7-7h5zM2 16h3v4h14v-4h3v7H2z', hold: 'M7.500 1h9L23 7.500v9L16.500 23h-9L1 16.500v-9zM6 10v4h12v-4z', follow: 'M2 3h5l7 9-7 9H2l7-9zM11 3h5l7 9-7 9h-5l7-9z',
  // The body
  turret: 'M9 2h14v4H9zM2 1h7v7H2zM7 9h4l1 4h-6zM5.500 14h4L6 23H2zM10.500 14h3L18 23h-4z', light: 'M1 8h9l4-3v14l-4-3H1zM16 10.500h7v3h-7zM15.500 7L21 2.500l1.500 2-5 4zM15.500 17l2-1.500 5 4-1.500 2z',
  hand: 'M6 11V4h2.500v6h1V1.500H12V10h1V2.500h2.500V11h1V5H19v11l-4 7H8l-6-8 2-2z', five: 'M8 9V3h2v5h1V1h2v7h1V2h2v7h1V5h2v10l-3 6v2H9v-2l-6-7 2-2zM1 4l3 2-1 1.500-3-2zM23 1l1 1.500-3 2L20 3z', salute: 'M7 9h10v9H7zM5 19h14v4H5zM16 3l6-1-9 6H4V5h9z', shrug: 'M9 2h6v7H9zM7 11h10v12H7zM1 8h4v5l1 1v5l-5-4zM23 8h-4v5l-1 1v5l5-4z',
  ready: 'M1 12l4-4 5 5L20 3l3 4-13 14z', people: 'M8 2h8v7H8zM5 11h14v11H5z', drop: 'M10 1h4v10h5l-7 7-7-7h5zM3 20h18v3H3z', lock: 'M5 10V7a7 7 0 0 1 14 0v3h2v13H3V10zM8.500 10h7V7a3.500 3.500 0 0 0-7 0z', map: 'M1 4l7-3v19l-7 3zM9 1l6 3v19l-6-3zM16 4l7-3v19l-7 3z', ping: 'M12 0a8 8 0 0 1 8 8c0 5-8 16-8 16S4 13 4 8a8 8 0 0 1 8-8zM12 4.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7z',
  oil: 'M5 6h7v2H9.5v2H14l7-4 1.5 2-6 5.5V19H3V10h4.5V8H5zM21.5 13c1 2 1.5 3 1.5 4a1.5 1.5 0 0 1-3 0c0-1 .5-2 1.5-4z',
  tyre: `${DOT(12, 12, 10)}${DOT(12, 12, 4.5)}`,
  brake: `${DOT(12, 12, 7.5)}${DOT(12, 12, 5)}M10.8 8h2.4v5h-2.4zM10.8 14h2.4v2h-2.4zM3.5 5a11 11 0 0 0 0 14l2-1.5a8.5 8.5 0 0 1 0-11zM20.5 5l-2 1.5a8.5 8.5 0 0 1 0 11l2 1.5a11 11 0 0 0 0-14z`,
  // The twelve ultimates, a flat battery, and the truck's other parts
  orbital: 'M9 0h6v11h4l-7 8-7-8h4zM1 20h6v3H1zM9 20.500h6v3H9zM17 20h6v3h-6z',
  arc: `${DOT(5, 12, 4.500)}M10.500 9L23 3v18l-12.500-6zM12 12l6-4-1 3 5-.5-7 5.500 1-3.500z`,
  storm: 'M3 2h6v10a3 3 0 0 0 6 0V2h6v10a9 9 0 0 1-18 0zM3 5.500h6V7H3zM15 5.500h6V7h-6z',
  titan: 'M9 1h6v5H9zM1 7h22v5H1zM6 13h12v4H6zM1 13h4v7H1zM19 13h4v7h-4zM6 18h5v6H6zM13 18h5v6h-5z',
  hole: `${DOT(12, 12, 4.5)}M12 1a11 11 0 0 1 11 11l-3 3a8 8 0 0 0-8-11.500zM12 23A11 11 0 0 1 1 12l3-3a8 8 0 0 0 8 11.500z`,
  cryo: 'M10.9 8.6L10.9 0.4L13.1 0.4L13.1 8.6zM10.9 5.0L8.4 2.8L8.4 1.2L10.9 3.2zM13.1 5.0L15.6 2.8L15.6 1.2L13.1 3.2zM14.4 9.3L21.5 5.2L22.6 7.2L15.5 11.3zM17.5 7.5L18.2 4.3L19.6 3.5L19.1 6.6zM18.6 9.5L21.8 10.5L23.2 9.7L20.2 8.6zM15.5 12.7L22.6 16.8L21.5 18.8L14.4 14.7zM18.6 14.5L21.8 13.5L23.2 14.3L20.2 15.4zM17.5 16.5L18.2 19.7L19.6 20.5L19.1 17.4zM13.1 15.4L13.1 23.6L10.9 23.6L10.9 15.4zM13.1 19.0L15.6 21.2L15.6 22.8L13.1 20.8zM10.9 19.0L8.4 21.2L8.4 22.8L10.9 20.8zM9.6 14.7L2.5 18.8L1.4 16.8L8.5 12.7zM6.5 16.5L5.8 19.7L4.4 20.5L4.9 17.4zM5.4 14.5L2.2 13.5L0.8 14.3L3.8 15.4zM8.5 11.3L1.4 7.2L2.5 5.2L9.6 9.3zM5.4 9.5L2.2 10.5L0.8 9.7L3.8 8.6zM6.5 7.5L5.8 4.3L4.4 3.5L4.9 6.6z' + DOT(12, 12, 2.4),
  chain: `${DOT(4, 5, 3.2)}${DOT(20, 7, 3.2)}${DOT(10, 20, 3.2)}M7.500 4l5 2 .5-2 4 2.500-.5 2-4-1.500-.5 2-5-2.500zM18.500 10.500l-2 4.500 2 .5-5 5-1-1.500 2.500-3-2-.5 3.500-6z`,
  rail: 'M0 10.500h3v3H0zM4 7h3v10H4zM8.500 7h3v10h-3zM13 10.500h3V6l8 6-8 6v-4.500h-3z',
  fault: 'M1 10h9l-2.500 4 4 3-3 7H1zM14 10h9v14H11.500l3-7-4-3.500zM8 2h4v4H8zM14.500 4h3v3h-3zM4 5h2v2H4z',
  swarm: 'M2 2h7v5H2zM14 1l7 3.500-2.500 4.500-7-3.500zM9 10h6v6H9zM18 12h5v7h-5zM2 12l5 2-2.500 7-4-1.500zM10 18h6v5h-6z',
  rebirth: 'M10.500 0l7 5.500-7 5.500V7.500a6 6 0 1 0 7.500 5h3.500a9.500 9.500 0 1 1-11-9zM10.500 11h3v2.500H16v3h-2.500V19h-3v-2.500H8v-3h2.500z',
  stasis: 'M1 20a11 11 0 0 1 22 0h-3a8 8 0 0 0-16 0zM0 21.500h24V24H0zM6 14h5v2.500H6zM12.500 13l4 2.200-4 2.300zM10 18h4v2.500h-4z',
  battery: 'M1 6h19v4h3v4h-3v4H1zM3.500 8.500v7h14v-7zM5 10h3v4H5z',
  engine: 'M7 3h8v2.500h-2.500V7H17l2 3h2V8h2v10h-2v-2h-2v4H8l-3-3H3v2H1v-9h2v3h2V7h4.500V5.500H7z',
  radiator: 'M2 4h20v16H2zM5 7v10h2V7zM9 7v10h2V7zM13 7v10h2V7zM17 7v10h2V7zM4 1h5v2H4zM15 21h5v2h-5z',
  clutch: `${DOT(12, 12, 11)}${DOT(12, 12, 7)}${DOT(12, 12, 3)}M11 5.500h2v3h-2zM11 15.500h2v3h-2zM5.500 11h3v2h-3zM15.500 11h3v2h-3z`,
  // The truck's own troubles
  horn: 'M1 9h5l9-6v18l-9-6H1zM17 8.500l2-1.500a8 8 0 0 1 0 10l-2-1.500a5.500 5.500 0 0 0 0-7zM20.500 5l2-1.500a13 13 0 0 1 0 17l-2-1.500a10.500 10.500 0 0 0 0-14z',
  bonnet: 'M2 13L17 2l2 2.500L6 14h16v7H2zM5 16v2h4v-2zM15 16v2h4v-2z',
  gearbox: 'M4 2h3v8h3.500V2h3v8H17V2h3v11h-6.500v9h-3v-9H4zM16 16l1.500-1.500 2 2 2-2L23 16l-2 2 2 2-1.500 1.500-2-2-2 2L16 20l2-2z',
  bang: 'M12 0l2.500 6L20 2.500 18.500 9l5.500 1.500-5 3.500 3.500 5.500-6.500-1-1 5.500-4-4.500L6 23l.500-6L0 16l5-4L1 6.500 7.500 7 8 1.500l3 4z',
  pedal: 'M8 1h8l2 15H6zM9.500 4v2h5V4zM9.200 8v2h5.600V8zM9 12v2h6v-2zM3 18h18v4H3z',
  nut: `M12 1l9.500 5.500v11L12 23l-9.500-5.500v-11z${DOT(12, 12, 4.8)}`,
  shiftUp: 'M12 3l11 12h-6.500v6h-9v-6H1z', shiftDown: 'M12 21L1 9h6.500V3h9v6H23z',
  // Slice 17: flares, searchlight, shock cage, ram plough, headlight
  flare: 'M10 10h4v12h-4zM12 1l2 4 4-2-2 4 4 2-5 1-3 2-3-2-5-1 4-2-2-4 4 2z',
  searchlight: 'M2 7h7l5-4v18l-5-4H2zM16 5l7-3v4l-7 2zM16 11h7v2h-7zM16 16l7 2v4l-7-3z',
  shock: 'M2 4h20v16H2zM5 7v10h14V7zM13 6L8 13h4l-1 5 5-7h-4z',
  plough: 'M2 16l5-9h10l5 9v4H2zM6 12h12v3H6z',
  // Slice 18: the harpoon, and its line cut; a magnet with its two poles
  magnet: 'M2 2h6v10a4 4 0 0 0 8 0V2h6v10a10 10 0 0 1-20 0zM3.500 6.500v1.500h3V6.500zM17.500 6.500v1.500h3V6.500z',
  harpoon: 'M22 2l-3 9-2.200-2.200L6.500 19 8 20.500 6.500 22 2 17.500 3.500 16 5 17.500 15.200 7.200 13 5z',
  cut: 'M2 3l3-1 6 8 6-8 3 1-7 9.500 2 2.500a4 4 0 1 1-2.300 1.800L11 14.500 9.300 16.800A4 4 0 1 1 7 15l2-2.500zM5.500 17a1.700 1.700 0 1 0 .100 0zM16.500 17a1.700 1.700 0 1 0 .100 0z',
  // Slice 18: the Thumper's three beats (a shell, the rammer, the breech), and the man-sling
  shell: 'M12 1l3.500 6v10h-7V7zM7.500 18.500h9V23h-9z', ram: 'M10 1h4v9h-4zM6 11h12v3.500H6zM12 23l-6-6.500h12z', breech: 'M2 9h9v8H2zM12.500 7h4v12h-4zM15 1h7v3.500h-3.200L16 6h-2.500z',
  sling: 'M1 19h22v3H1zM4 18L19 7l1.800 2.400L9 18zM8 2h4v4H8zM5 7h6l3 3-2 2-3-2H5z',
  lamp: 'M3 8a6 6 0 0 1 6-6h4v20H9a6 6 0 0 1-6-6zM15 5h6v2h-6zM15 11h7v2h-7zM15 17h6v2h-6z',
} as const;
export type Icon = keyof typeof ICONS;
/** By ultimate id (`Ult`), from 1. */
export const ULT_ICONS: readonly Icon[] = ['cell', 'orbital', 'arc', 'storm', 'titan', 'hole', 'cryo', 'chain', 'rail', 'fault', 'swarm', 'rebirth', 'stasis'];
export const icon = (name: Icon, cls = ''): string => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${ICONS[name]}"/></svg>`;
export const safe = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The name, cut from blocks with a gap through each letter as if sprayed through a plate. Five wide, seven high. */
const LETTERS: Record<string, string> = {
  D: 'M0 0h3.500L5 1.500V3.200H3.500V1.500H1.500V3.200H0zM0 3.800h1.500v1.700h2V3.800H5v1.700L3.500 7H0z', E: 'M0 0h5v1.500H1.500v1.200H4v1.300H0zM0 4.600h1.500v.9H5V7H0z', A: 'M1.500 0h2L5 1.500V7H3.500V5H1.500v2H0V1.500zM1.500 1.500v2h.7V1.500zM2.800 1.500v2h.7V1.500z',
  W: 'M0 0h1.500v5h.6V1.500h.8V5h.6V0H5v7H2.800v-.8h-.6V7H0z', I: 'M0 0h1.700v3.200H0zM0 3.800h1.700V7H0z', G: 'M1.500 0H5v1.500H1.500v1.700H0V1.500zM0 3.800h1.500v1.700h2v-.8h-.9V3.300H5V7H1.500L0 5.500z', H: 'M0 0h1.500v2.700h2V0H5v7H3.500V4.200h-2V7H0z', T: 'M0 0h5v1.500H0zM1.700 2.100h1.600V7H1.700z',
};
export function logo(): string {
  let x = 0, d = '';
  for (const c of 'DEADWEIGHT') { d += `<path transform="translate(${x} 0)" fill-rule="evenodd" d="${LETTERS[c]}"/>`; x += c === 'I' ? 2.4 : 5.7; }
  return `<svg class="logo" viewBox="0 0 ${(x - 0.7).toFixed(1)} 7" role="img" aria-label="Deadweight" fill="currentColor">${d}</svg>`;
}
