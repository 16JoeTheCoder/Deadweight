// What the streamed models are made of, by name: colour, surface of the shared scenery material, what shows through it. Read by the model tool as well, so nothing here may import.
export interface Mat { c: [number, number, number]; on: string; kind?: string; under?: string; blend?: number }
/** The order is the number a model stores: only ever add at the end. */
export const MATS: Record<string, Mat> = {
  concrete: { c: [0.6, 0.58, 0.54], on: 'concrete', under: 'cracked', blend: 0.35 }, darkcon: { c: [0.42, 0.41, 0.39], on: 'stained' }, asphalt: { c: [0.3, 0.3, 0.3], on: 'asphalt' },
  steel: { c: [0.42, 0.43, 0.44], on: 'sheet', under: 'rusty', blend: 0.35 }, dark: { c: [0.14, 0.14, 0.14], on: 'stained', kind: 'plain' }, rust: { c: [0.46, 0.29, 0.19], on: 'rusty' },
  white: { c: [0.8, 0.79, 0.74], on: 'paint', under: 'rusty', blend: 0.22 }, red: { c: [0.58, 0.19, 0.14], on: 'paint', under: 'rusty', blend: 0.35 }, blue: { c: [0.23, 0.36, 0.46], on: 'paint', under: 'rusty', blend: 0.35 },
  yellow: { c: [0.78, 0.56, 0.17], on: 'paint', under: 'rusty', blend: 0.35 }, green: { c: [0.31, 0.4, 0.31], on: 'paint', under: 'rusty', blend: 0.3 }, wood: { c: [0.45, 0.35, 0.25], on: 'planks' },
  tyre: { c: [0.12, 0.12, 0.12], on: 'asphalt', kind: 'plain' }, glass: { c: [0.12, 0.15, 0.17], on: 'concrete', kind: 'glass' }, lamp: { c: [1, 0.86, 0.6], on: 'concrete', kind: 'glow' }, neon: { c: [1, 0.32, 0.24], on: 'concrete', kind: 'glow' },
  cyan: { c: [0.35, 0.95, 0.85], on: 'concrete', kind: 'glow' }, brick: { c: [0.55, 0.36, 0.28], on: 'brick' }, stone: { c: [0.5, 0.49, 0.45], on: 'rock', kind: 'rock' }, sheet: { c: [0.55, 0.56, 0.55], on: 'sheet', under: 'rusty', blend: 0.55 },
  poster: { c: [0.72, 0.66, 0.54], on: 'paint', under: 'planks', blend: 0.5 }, ceramic: { c: [0.42, 0.25, 0.17], on: 'concrete', kind: 'gloss' }, cloth: { c: [0.5, 0.46, 0.38], on: 'cloth', kind: 'plain' },
  render: { c: [0.74, 0.64, 0.5], on: 'plaster', under: 'bricky', blend: 0.3 }, ochre: { c: [0.69, 0.49, 0.32], on: 'plaster', under: 'mud', blend: 0.35 }, chalk: { c: [0.78, 0.76, 0.7], on: 'plaster', under: 'brick', blend: 0.25 },
  tile: { c: [0.52, 0.28, 0.2], on: 'brick', kind: 'plain' }, slate: { c: [0.27, 0.28, 0.3], on: 'stained', kind: 'plain' }, timber: { c: [0.29, 0.22, 0.17], on: 'planks' }, teal: { c: [0.26, 0.43, 0.42], on: 'paint', under: 'planks', blend: 0.4 },
  straw: { c: [0.66, 0.55, 0.31], on: 'cloth', kind: 'plain' }, mint: { c: [0.56, 0.66, 0.58], on: 'plaster', under: 'bricky', blend: 0.3 }, clay: { c: [0.63, 0.47, 0.33], on: 'mud' }, honey: { c: [0.5, 0.35, 0.21], on: 'planks' },
};
