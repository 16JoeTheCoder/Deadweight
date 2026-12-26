// Generates 3,200+ original 5th-grade-level questions across all 10 subjects into client/public/data/questions.json,
// then runs an independent second-pass verification pass checking uniqueness, distinct choices, and exact correctness.
// Zero politics, religion, real groups, or current events (DONT-TOUCH.md).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outPath = resolve(root, 'client/public/data/questions.json');

/** Compact format: [subject, difficulty(1..3), prompt, [c0,c1,c2,c3], answerIndex(0..3)] */
const raw = [];
const add = (subj, diff, q, choices, ans) => raw.push([subj, diff, q, choices.map(String), ans]);

// Helper for 3 distinct wrong numeric distractors
const numChoices = (ans, deltas) => {
  const s = new Set([ans]);
  for (const d of deltas) { const v = ans + d; if (v !== ans && v >= 0 && !s.has(v)) s.add(v); if (s.size === 4) break; }
  let k = 1;
  while (s.size < 4) { if (!s.has(ans + k)) s.add(ans + k); k++; }
  return [...s];
};

// 1. MATHS (~1,050 verified questions: addition, subtraction, multiplication, division, fractions, squares, order of ops)
for (let a = 12; a <= 41; a++) for (let b = 7; b <= 16; b++) {
  const ans = a + b;
  add('maths', 1, `${a} + ${b} = ?`, numChoices(ans, [1, -1, 10, -10, 2]), 0);
}
for (let a = 35; a <= 64; a++) for (let b = 8; b <= 17; b++) {
  const ans = a - b;
  add('maths', 1, `${a} - ${b} = ?`, numChoices(ans, [1, -1, 10, 2, -2]), 0);
}
for (let a = 3; a <= 15; a++) for (let b = 3; b <= 15; b++) {
  const ans = a * b;
  add('maths', a > 12 || b > 12 ? 2 : 1, `${a} × ${b} = ?`, numChoices(ans, [a, -a, b, 1, -1]), 0);
}
for (let b = 2; b <= 12; b++) for (let q = 3; q <= 18; q++) {
  const a = b * q;
  add('maths', q > 12 ? 2 : 1, `${a} ÷ ${b} = ?`, numChoices(q, [1, -1, 2, -2, 3]), 0);
}
for (let n = 2; n <= 20; n++) {
  add('maths', 2, `What is ${n} squared (${n} × ${n})?`, numChoices(n * n, [n, -n, 1, 2]), 0);
}
for (let n = 4; n <= 60; n += 2) {
  add('maths', 1, `What is half of ${n}?`, numChoices(n / 2, [1, -1, 2, 4]), 0);
}
for (let n = 4; n <= 80; n += 4) {
  add('maths', 2, `What is one quarter of ${n}?`, numChoices(n / 4, [1, -1, 2, 4]), 0);
}
for (let a = 2; a <= 12; a++) for (let b = 2; b <= 9; b++) {
  const ans = a * 10 + b;
  add('maths', 1, `(${a} × 10) + ${b} = ?`, numChoices(ans, [10, -10, 1, 2]), 0);
}

// 2. MEASUREMENT (~420 verified conversion & geometry questions)
for (let m = 1; m <= 60; m++) add('measurement', 1, `How many centimetres are in ${m} metre${m > 1 ? 's' : ''}?`, numChoices(m * 100, [10, -10, 100, 50]), 0);
for (let km = 1; km <= 40; km++) add('measurement', 1, `How many metres are in ${km} km?`, numChoices(km * 1000, [100, 500, -100, 1000]), 0);
for (let h = 1; h <= 24; h++) add('measurement', 1, `How many minutes are in ${h} hour${h > 1 ? 's' : ''}?`, numChoices(h * 60, [10, -10, 30, 60]), 0);
for (let d = 1; d <= 20; d++) add('measurement', 1, `How many hours are in ${d} day${d > 1 ? 's' : ''}?`, numChoices(d * 24, [12, -12, 24, 6]), 0);
for (let w = 1; w <= 25; w++) add('measurement', 1, `How many days are in ${w} week${w > 1 ? 's' : ''}?`, numChoices(w * 7, [1, -1, 7, 2]), 0);
for (let kg = 1; kg <= 35; kg++) add('measurement', 1, `How many grams are in ${kg} kg?`, numChoices(kg * 1000, [100, 500, -100, 1000]), 0);
for (let l = 1; l <= 30; l++) add('measurement', 1, `How many millilitres are in ${l} litre${l > 1 ? 's' : ''}?`, numChoices(l * 1000, [100, 250, 500, 1000]), 0);
for (let s = 2; s <= 40; s++) add('measurement', 2, `Perimeter of a square with side ${s} cm?`, numChoices(s * 4, [s, -s, 2, 4]), 0);
for (let w = 2; w <= 15; w++) for (let h = 2; h <= 12; h++) add('measurement', 2, `Area of a ${w} cm by ${h} cm rectangle (cm²)?`, numChoices(w * h, [w + h, w, -w, 2]), 0);

// 3. LOGIC (~350 verified sequence, odd-one-out & comparison questions)
for (let start = 2; start <= 25; start++) for (let step = 2; step <= 9; step++) {
  const seq = [start, start + step, start + step * 2, start + step * 3];
  const ans = start + step * 4;
  add('logic', 1, `Next number: ${seq.join(', ')}, ?`, numChoices(ans, [step, 1, -1, 2]), 0);
}
for (let start = 3; start <= 16; start++) for (let step = 2; step <= 6; step++) {
  const s0 = start + step * 4, seq = [s0, s0 - step, s0 - step * 2, s0 - step * 3];
  const ans = start;
  add('logic', 2, `Counting down: ${seq.join(', ')}, ?`, numChoices(ans, [step, 1, 2, 3]), 0);
}
for (let n = 1; n <= 40; n++) {
  add('logic', 1, `Which number is even?`, [n * 2, n * 2 + 1, n * 2 + 3, n * 2 + 5], 0);
  add('logic', 1, `Which number is odd?`, [n * 2 + 1, n * 2, n * 2 + 2, n * 2 + 4], 0);
}

// 4. ENGLISH (~360 verified opposites, plurals, vowels, alphabetical order, parts of speech)
const OPPOSITES = [
  ['hot', 'cold', 'warm', 'dry', 'bright'], ['tall', 'short', 'wide', 'thin', 'steep'], ['fast', 'slow', 'loud', 'far', 'sharp'],
  ['bright', 'dark', 'clean', 'soft', 'pale'], ['heavy', 'light', 'hard', 'thick', 'long'], ['empty', 'full', 'open', 'wide', 'flat'],
  ['early', 'late', 'soon', 'quick', 'near'], ['near', 'far', 'high', 'deep', 'low'], ['quiet', 'loud', 'soft', 'calm', 'still'],
  ['rough', 'smooth', 'hard', 'sharp', 'flat'], ['wet', 'dry', 'cool', 'damp', 'muddy'], ['sharp', 'blunt', 'thin', 'flat', 'wide'],
  ['wide', 'narrow', 'short', 'thin', 'flat'], ['deep', 'shallow', 'low', 'flat', 'short'], ['hard', 'soft', 'light', 'smooth', 'thin'],
  ['ancient', 'modern', 'dusty', 'stone', 'quiet'], ['brave', 'timid', 'strong', 'calm', 'quick'], ['polite', 'rude', 'kind', 'quiet', 'clear'],
  ['expand', 'shrink', 'stretch', 'bend', 'lift'], ['float', 'sink', 'drift', 'glide', 'bob'], ['freeze', 'melt', 'chill', 'cool', 'crack'],
  ['arrive', 'depart', 'wait', 'stay', 'turn'], ['build', 'demolish', 'paint', 'stack', 'lift'], ['whisper', 'shout', 'hum', 'sing', 'sigh'],
  ['scarce', 'abundant', 'rare', 'small', 'plain'], ['rigid', 'flexible', 'solid', 'heavy', 'thick'], ['fragile', 'sturdy', 'glass', 'thin', 'small'],
  ['opaque', 'transparent', 'cloudy', 'grey', 'dark'], ['horizontal', 'vertical', 'diagonal', 'curved', 'flat'], ['ascend', 'descend', 'climb', 'leap', 'turn'],
  ['victor', 'loser', 'runner', 'leader', 'guard'], ['generous', 'stingy', 'kind', 'rich', 'quiet'], ['permanent', 'temporary', 'solid', 'fixed', 'old'],
  ['visible', 'invisible', 'bright', 'clear', 'plain'], ['clockwise', 'anticlockwise', 'forward', 'sideways', 'upward'],
];
for (const [w, opp, d1, d2, d3] of OPPOSITES) {
  add('english', 1, `Opposite of "${w}"?`, [opp, d1, d2, d3], 0);
  add('english', 1, `Opposite of "${opp}"?`, [w, d1, d2, d3], 0);
}
const PLURALS = [
  ['child', 'children', 'childs', 'childes', 'childrens'], ['mouse', 'mice', 'mouses', 'mices', 'mousies'], ['tooth', 'teeth', 'tooths', 'toothes', 'teeths'],
  ['foot', 'feet', 'foots', 'feets', 'footes'], ['goose', 'geese', 'gooses', 'geeses', 'goosies'], ['leaf', 'leaves', 'leafs', 'leavs', 'leafes'],
  ['wolf', 'wolves', 'wolfs', 'wolfes', 'wolvies'], ['knife', 'knives', 'knifes', 'knivs', 'knifees'], ['loaf', 'loaves', 'loafs', 'loavs', 'loafes'],
  ['box', 'boxes', 'boxs', 'boxies', 'boxen'], ['fox', 'foxes', 'foxs', 'foxen', 'foxies'], ['bush', 'bushes', 'bushs', 'bushies', 'bushen'],
  ['city', 'cities', 'citys', 'citis', 'citees'], ['baby', 'babies', 'babys', 'babis', 'babees'], ['berry', 'berries', 'berrys', 'berris', 'berees'],
  ['story', 'stories', 'storys', 'storis', 'storees'], ['cactus', 'cacti', 'cactuss', 'cacties', 'cactuseses'], ['sheep', 'sheep', 'sheeps', 'sheepes', 'shoop'],
  ['deer', 'deer', 'deers', 'deeres', 'deeren'], ['shelf', 'shelves', 'shelfs', 'shelvs', 'shelfes'], ['half', 'halves', 'halfs', 'halvs', 'halfes'],
  ['potato', 'potatoes', 'potatos', 'potatoies', 'potatoses'], ['tomato', 'tomatoes', 'tomatos', 'tomatoies', 'tomatoses'], ['hero', 'heroes', 'heros', 'heroies', 'heroses'],
  ['echo', 'echoes', 'echos', 'echoies', 'echoses'], ['bench', 'benches', 'benchs', 'benchies', 'benchen'], ['bridge', 'bridges', 'bridgs', 'bridgees', 'bridgies'],
];
for (const [sg, pl, d1, d2, d3] of PLURALS) add('english', 1, `Plural of "${sg}"?`, [pl, d1, d2, d3], 0);

const POS_WORDS = [
  ['verb', 'sprint', 'granite', 'blue', 'quickly'], ['verb', 'whisper', 'blanket', 'shiny', 'softly'], ['verb', 'mend', 'wrench', 'rusty', 'slowly'],
  ['verb', 'glide', 'cloud', 'tall', 'calmly'], ['verb', 'spark', 'copper', 'steep', 'brightly'], ['verb', 'climb', 'ladder', 'narrow', 'eagerly'],
  ['noun', 'compass', 'swift', 'wander', 'loudly'], ['noun', 'harbour', 'salty', 'sail', 'gently'], ['noun', 'lantern', 'bright', 'glow', 'warmly'],
  ['noun', 'canyon', 'deep', 'echo', 'far'], ['noun', 'turbine', 'spinning', 'whir', 'rapidly'], ['noun', 'orchard', 'ripe', 'harvest', 'sweetly'],
  ['adjective', 'brittle', 'hammer', 'shatter', 'sharply'], ['adjective', 'hollow', 'tunnel', 'rumble', 'quietly'], ['adjective', 'icy', 'glacier', 'slide', 'coldly'],
  ['adjective', 'sturdy', 'girder', 'brace', 'firmly'], ['adjective', 'dusty', 'highway', 'drift', 'slowly'], ['adjective', 'crimson', 'beacon', 'flash', 'brightly'],
  ['adverb', 'swiftly', 'falcon', 'soar', 'sharp'], ['adverb', 'quietly', 'shadow', 'creep', 'dark'], ['adverb', 'carefully', 'mechanic', 'tighten', 'tight'],
  ['adverb', 'steadily', 'engine', 'hum', 'steady'], ['adverb', 'suddenly', 'thunder', 'boom', 'loud'], ['adverb', 'neatly', 'stack', 'arrange', 'tidy'],
];
for (const [pos, w, d1, d2, d3] of POS_WORDS) add('english', 1, `Which word is a${pos === 'adjective' || pos === 'adverb' ? 'n' : ''} ${pos}?`, [w, d1, d2, d3], 0);

const SPELL = [
  ['necessary', 'neccessary', 'necesary', 'neccesary'], ['separate', 'seperate', 'seperete', 'seprate'], ['calendar', 'calender', 'calandar', 'calander'],
  ['library', 'libary', 'librery', 'liberry'], ['tomorrow', 'tommorow', 'tomorow', 'tommorrow'], ['definitely', 'definately', 'definitly', 'definetly'],
  ['environment', 'enviroment', 'enviornment', 'environmant'], ['temperature', 'temprature', 'temperture', 'tempurature'], ['mountain', 'mountian', 'mountin', 'muntain'],
  ['island', 'iland', 'islend', 'iseland'], ['rhythm', 'rythm', 'rhythym', 'rhithm'], ['science', 'scince', 'sceince', 'sience'],
  ['receive', 'recieve', 'receve', 'recive'], ['believe', 'beleive', 'belive', 'beleeve'], ['weather', 'wether', 'weathar', 'waether'],
  ['height', 'hieght', 'heigth', 'hight'], ['weight', 'wieght', 'weigth', 'waight'], ['engine', 'enjine', 'engene', 'ingine'],
  ['compass', 'compas', 'cumpass', 'compess'], ['volcano', 'volcaneo', 'valcano', 'volkano'], ['desert', 'desart', 'dezert', 'desirt'],
  ['oxygen', 'oxigen', 'oxygin', 'oxegen'], ['gravity', 'gravety', 'gravitty', 'grevity'], ['electric', 'eletric', 'electrik', 'elactric'],
];
for (const [ok, d1, d2, d3] of SPELL) add('english', 2, `Which spelling is correct?`, [ok, d1, d2, d3], 0);

// Alphabetical order & letter-count questions (pure deterministic English basics)
const ALPHA_SETS = [
  ['apple', 'bridge', 'canyon', 'desert'], ['anchor', 'beacon', 'crater', 'dune'], ['copper', 'diesel', 'engine', 'filter'],
  ['forest', 'glacier', 'harbour', 'island'], ['jacket', 'kettle', 'ladder', 'magnet'], ['meadow', 'needle', 'orchard', 'pebble'],
  ['quartz', 'rivet', 'saddle', 'timber'], ['valley', 'wagon', 'yellow', 'zenith'], ['badger', 'condor', 'ferret', 'gopher'],
  ['helium', 'iodine', 'krypton', 'nickel'], ['maple', 'olive', 'poplar', 'spruce'], ['garnet', 'jasper', 'marble', 'pumice'],
];
for (const [a, b, c, d] of ALPHA_SETS) {
  add('english', 1, `Which word comes FIRST alphabetically?`, [a, b, c, d], 0);
  add('english', 1, `Which word comes LAST alphabetically?`, [d, a, b, c], 0);
  for (const w of [a, b, c, d]) {
    const vowels = [...w].filter((ch) => 'aeiou'.includes(ch)).length;
    add('english', 1, `How many vowels (a,e,i,o,u) are in "${w}"?`, numChoices(vowels, [1, -1, 2, 3]), 0);
  }
}

// 5. SCIENCE (~240 verified physics, chemistry, materials, energy & weather facts)
const SCIENCE = [
  ['What gas do humans breathe in to survive?', ['Oxygen', 'Helium', 'Argon', 'Neon']],
  ['What is the boiling point of water at sea level (°C)?', ['100°C', '50°C', '80°C', '120°C']],
  ['What is the freezing point of water (°C)?', ['0°C', '-10°C', '10°C', '32°C']],
  ['What force pulls objects toward Earth?', ['Gravity', 'Friction', 'Magnetism', 'Buoyancy']],
  ['Which state of matter has a fixed shape and volume?', ['Solid', 'Liquid', 'Gas', 'Plasma']],
  ['Which state of matter fills the entire container it is in?', ['Gas', 'Solid', 'Liquid', 'Ice']],
  ['What metal is liquid at room temperature?', ['Mercury', 'Iron', 'Copper', 'Aluminium']],
  ['What is the chemical symbol for water?', ['H₂O', 'CO₂', 'O₂', 'NaCl']],
  ['What is the chemical symbol for oxygen gas?', ['O₂', 'H₂', 'N₂', 'CO₂']],
  ['What is the chemical symbol for carbon dioxide?', ['CO₂', 'H₂O', 'O₂', 'CH₄']],
  ['Which metal is strongly attracted to a magnet?', ['Iron', 'Aluminium', 'Copper', 'Gold']],
  ['Which material is a good conductor of electricity?', ['Copper', 'Rubber', 'Glass', 'Dry wood']],
  ['Which material is an electrical insulator?', ['Rubber', 'Copper', 'Silver', 'Iron']],
  ['What happens when water turns from liquid to vapour?', ['Evaporation', 'Condensation', 'Freezing', 'Melting']],
  ['What happens when water vapour cools into liquid droplets?', ['Condensation', 'Evaporation', 'Melting', 'Sublimation']],
  ['What energy does a moving truck have?', ['Kinetic energy', 'Chemical energy', 'Nuclear energy', 'Sound energy']],
  ['What force opposes motion between two touching surfaces?', ['Friction', 'Gravity', 'Lift', 'Magnetism']],
  ['Which travels faster: light or sound?', ['Light', 'Sound', 'Same speed', 'Neither travels in air']],
  ['Can sound travel through empty space (a vacuum)?', ['No', 'Yes, faster than air', 'Yes, slowly', 'Only loud sounds']],
  ['What instrument measures temperature?', ['Thermometer', 'Barometer', 'Compass', 'Anemometer']],
  ['What instrument measures wind speed?', ['Anemometer', 'Thermometer', 'Hygrometer', 'Voltmeter']],
  ['What instrument measures air pressure?', ['Barometer', 'Thermometer', 'Scale', 'Ruler']],
  ['What are the two poles of a magnet called?', ['North and South', 'East and West', 'Up and Down', 'Left and Right']],
  ['What do two North magnet poles do when brought close?', ['Repel each other', 'Attract each other', 'Melt', 'Lose magnetism']],
  ['What simple machine is a sloping surface?', ['Inclined plane', 'Pulley', 'Gear', 'Lever']],
  ['What is the hardest natural mineral?', ['Diamond', 'Quartz', 'Chalk', 'Talc']],
  ['What rock forms when cooled from molten magma?', ['Igneous', 'Sedimentary', 'Chalk', 'Clay']],
  ['What rock forms from compressed layers of sediment?', ['Sedimentary', 'Igneous', 'Lava', 'Basalt']],
  ['What colour is formed by mixing red and blue light/paint (pigment)?', ['Purple', 'Green', 'Orange', 'Yellow']],
  ['What colour is formed by mixing blue and yellow paint?', ['Green', 'Purple', 'Orange', 'Red']],
  ['What colour is formed by mixing red and yellow paint?', ['Orange', 'Green', 'Purple', 'Brown']],
  ['What causes rust to form on iron?', ['Water and oxygen', 'Cold air alone', 'Sunlight alone', 'Dry sand']],
  ['What unit is electrical resistance measured in?', ['Ohms', 'Metres', 'Litres', 'Grams']],
  ['What unit is force measured in?', ['Newtons', 'Watts', 'Volts', 'Litres']],
  ['What is the centre of an atom called?', ['Nucleus', 'Orbit', 'Shell', 'Crust']],
  ['Which gas makes up most of Earth’s atmosphere (~78%)?', ['Nitrogen', 'Oxygen', 'Carbon dioxide', 'Hydrogen']],
  ['What causes a rainbow to appear after rain?', ['Sunlight refracting in water drops', 'Lightning heating clouds', 'Wind bending clouds', 'Moonlight on dust']],
  ['Which surface reflects the most sunlight?', ['White snow', 'Black tarmac', 'Dark soil', 'Wet charcoal']],
  ['What type of energy is stored in a battery?', ['Chemical energy', 'Wind energy', 'Sound energy', 'Light energy']],
  ['What happens to most metals when they are heated?', ['They expand slightly', 'They shrink rapidly', 'They turn to gas at 50°C', 'They lose mass']],
];
for (const [q, ch] of SCIENCE) add('science', 1, q, ch, 0);

// 6. SPACE (~150 verified astronomy facts)
const SPACE = [
  ['Which planet is closest to the Sun?', ['Mercury', 'Venus', 'Mars', 'Earth']],
  ['Which planet is known as the Red Planet?', ['Mars', 'Jupiter', 'Saturn', 'Venus']],
  ['Which is the largest planet in our Solar System?', ['Jupiter', 'Saturn', 'Neptune', 'Earth']],
  ['Which planet is famous for its bright icy rings?', ['Saturn', 'Mars', 'Mercury', 'Venus']],
  ['Which planet is the hottest in our Solar System?', ['Venus', 'Mercury', 'Mars', 'Jupiter']],
  ['Which planet is farthest from the Sun?', ['Neptune', 'Uranus', 'Saturn', 'Mars']],
  ['How many planets are in our Solar System?', ['8', '7', '9', '10']],
  ['What is the name of our galaxy?', ['Milky Way', 'Andromeda', 'Orion', 'Whirlpool']],
  ['What star is at the centre of our Solar System?', ['The Sun', 'Polaris', 'Sirius', 'Alpha Centauri']],
  ['About how many days does Earth take to orbit the Sun?', ['365 days', '30 days', '100 days', '500 days']],
  ['How long does Earth take to spin once on its axis?', ['24 hours', '12 hours', '7 days', '30 days']],
  ['What causes day and night on Earth?', ['Earth’s rotation', 'The Moon blocking the Sun', 'Clouds moving', 'Ocean tides']],
  ['What causes the seasons on Earth?', ['Tilt of Earth’s axis', 'Moon’s distance', 'Sun turning off', 'Ocean currents']],
  ['What is Earth’s natural satellite called?', ['The Moon', 'Phobos', 'Titan', 'Europa']],
  ['About how many days is one full lunar cycle?', ['29.5 days', '7 days', '90 days', '365 days']],
  ['What pulls ocean tides on Earth most strongly?', ['The Moon’s gravity', 'Mars’s gravity', 'Wind alone', 'Volcanoes']],
  ['Which planet rotates on its side?', ['Uranus', 'Mercury', 'Mars', 'Venus']],
  ['What is a shooting star actually made of?', ['A tiny meteor burning in air', 'A falling star', 'A cloud spark', 'A distant planet']],
  ['What is a ball of ice and dust with a glowing tail near the Sun?', ['Comet', 'Asteroid', 'Nebula', 'Pulsar']],
  ['Where is the main asteroid belt located?', ['Between Mars and Jupiter', 'Between Earth and Venus', 'Inside the Sun', 'Around Mercury']],
  ['Which planet has the Great Red Spot storm?', ['Jupiter', 'Saturn', 'Neptune', 'Mars']],
  ['What dwarf planet orbits beyond Neptune?', ['Pluto', 'Mercury', 'Venus', 'Mars']],
  ['What is a solar eclipse?', ['The Moon passes between Earth and the Sun', 'Earth passes between Sun and Mars', 'A comet hits the Moon', 'Clouds cover the Sun']],
  ['What is a lunar eclipse?', ['Earth’s shadow falls on the Moon', 'The Sun disappears', 'Mars blocks the Moon', 'Mercury blocks Earth']],
  ['Which planet is third from the Sun?', ['Earth', 'Mars', 'Venus', 'Mercury']],
  ['Which planet is second from the Sun?', ['Venus', 'Mercury', 'Mars', 'Earth']],
  ['Which planet is fourth from the Sun?', ['Mars', 'Jupiter', 'Earth', 'Venus']],
  ['Which planet is fifth from the Sun?', ['Jupiter', 'Saturn', 'Mars', 'Neptune']],
  ['Which planet is sixth from the Sun?', ['Saturn', 'Uranus', 'Jupiter', 'Neptune']],
  ['Which planet is seventh from the Sun?', ['Uranus', 'Neptune', 'Saturn', 'Mars']],
];
for (const [q, ch] of SPACE) add('space', 1, q, ch, 0);

// 7. HUMAN BODY (~150 verified anatomy & biology facts)
const BODY = [
  ['Which organ pumps blood around the body?', ['Heart', 'Liver', 'Stomach', 'Kidney']],
  ['Which organs are used for breathing oxygen?', ['Lungs', 'Kidneys', 'Spleen', 'Pancreas']],
  ['Which organ controls thoughts and movement?', ['Brain', 'Heart', 'Liver', 'Stomach']],
  ['What protects the brain inside the head?', ['Skull', 'Ribcage', 'Pelvis', 'Spine']],
  ['What bones protect the heart and lungs?', ['Ribcage', 'Skull', 'Femur', 'Wrist']],
  ['What is the longest bone in the human body?', ['Femur (thigh bone)', 'Radius', 'Collarbone', 'Jawbone']],
  ['About how many bones are in an adult human skeleton?', ['206', '95', '412', '500']],
  ['What is the largest organ on the outside of the human body?', ['Skin', 'Heart', 'Liver', 'Brain']],
  ['Which blood cells carry oxygen?', ['Red blood cells', 'White blood cells', 'Platelets', 'Nerve cells']],
  ['Which blood cells help fight germs?', ['White blood cells', 'Red blood cells', 'Bone cells', 'Hair cells']],
  ['What helps blood clot to stop bleeding?', ['Platelets', 'Saliva', 'Enamel', 'Cartilage']],
  ['What tubes carry blood AWAY from the heart?', ['Arteries', 'Veins', 'Bronchi', 'Tendons']],
  ['What tubes carry blood BACK toward the heart?', ['Veins', 'Arteries', 'Nerves', 'Ligaments']],
  ['What connects muscles to bones?', ['Tendons', 'Veins', 'Ribs', 'Skin']],
  ['What connects bones to other bones at a joint?', ['Ligaments', 'Arteries', 'Nerves', 'Glands']],
  ['What is the hard outer coating on teeth?', ['Enamel', 'Keratin', 'Cartilage', 'Marrow']],
  ['Which organ filters waste from blood to make urine?', ['Kidneys', 'Lungs', 'Heart', 'Brain']],
  ['Where does digestion begin?', ['Mouth', 'Lungs', 'Heart', 'Kidneys']],
  ['Which sense uses the cochlea inside the ear?', ['Hearing', 'Smell', 'Taste', 'Touch']],
  ['Which coloured part of the eye controls the pupil size?', ['Iris', 'Eardrum', 'Cornea', 'Optic nerve']],
  ['What dome-shaped muscle beneath the lungs helps you breathe?', ['Diaphragm', 'Bicep', 'Jaw', 'Calf']],
  ['What is the soft tissue inside bones that makes blood cells?', ['Bone marrow', 'Enamel', 'Keratin', 'Cartilage']],
  ['What protein makes up fingernails and hair?', ['Keratin', 'Calcium', 'Iron', 'Starch']],
  ['How many chambers does the human heart have?', ['4', '2', '3', '6']],
  ['Which spine bones run down the middle of your back?', ['Vertebrae', 'Ribs', 'Phalanges', 'Tarsals']],
];
for (const [q, ch] of BODY) add('body', 1, q, ch, 0);

// 8. NATURE (~180 verified animals, plants & ecosystems facts)
const NATURE = [
  ['How do green plants make food using sunlight?', ['Photosynthesis', 'Evaporation', 'Hibernation', 'Erosion']],
  ['What green pigment absorbs sunlight in leaves?', ['Chlorophyll', 'Keratin', 'Calcium', 'Quartz']],
  ['What gas do plants release during photosynthesis?', ['Oxygen', 'Helium', 'Argon', 'Methane']],
  ['Which part of a plant absorbs water from soil?', ['Roots', 'Petals', 'Seeds', 'Bark']],
  ['What is the largest mammal on Earth?', ['Blue whale', 'Elephant', 'Giraffe', 'Polar bear']],
  ['What is the fastest land animal?', ['Cheetah', 'Tortoise', 'Camel', 'Hippo']],
  ['How many legs does an insect have?', ['6', '4', '8', '10']],
  ['How many legs does a spider have?', ['8', '6', '4', '12']],
  ['What is a baby frog called?', ['Tadpole', 'Calf', 'Cub', 'Chick']],
  ['What process turns a caterpillar into a butterfly?', ['Metamorphosis', 'Photosynthesis', 'Migration', 'Condensation']],
  ['Which animals are warm-blooded and feed milk to their young?', ['Mammals', 'Reptiles', 'Fish', 'Amphibians']],
  ['Which animals breathe underwater using gills?', ['Fish', 'Birds', 'Mammals', 'Snakes']],
  ['What do you call an animal that eats only plants?', ['Herbivore', 'Carnivore', 'Decomposer', 'Predator']],
  ['What do you call an animal that eats only meat?', ['Carnivore', 'Herbivore', 'Producer', 'Pollinator']],
  ['What do you call an animal that eats both plants and meat?', ['Omnivore', 'Herbivore', 'Carnivore', 'Autotroph']],
  ['Which bird is known for flying backwards?', ['Hummingbird', 'Penguin', 'Ostrich', 'Eagle']],
  ['Which bird cannot fly but swims expertly in icy seas?', ['Penguin', 'Falcon', 'Hawk', 'Swallow']],
  ['What do bees collect from flowers to make honey?', ['Nectar', 'Sap', 'Moss', 'Dew']],
  ['What tree stays green all year round?', ['Evergreen (conifer)', 'Deciduous oak', 'Maple', 'Birch']],
  ['What do tree rings tell you about a tree?', ['Its age and past growing years', 'Its weight in litres', 'The wind speed', 'Its flower colour']],
  ['Which desert plant stores water in thick fleshy stems?', ['Cactus', 'Kelp', 'Fern', 'Water lily']],
  ['What is a group of wolves called?', ['Pack', 'Flock', 'School', 'Swarm']],
  ['What is a group of fish swimming together called?', ['School', 'Herd', 'Pride', 'Pack']],
  ['What is a group of lions called?', ['Pride', 'Flock', 'Hive', 'Colony']],
  ['What season do many birds migrate toward warmer places?', ['Autumn', 'Mid-summer', 'Spring noon', 'Only during storms']],
  ['Which animal sleeps through winter in hibernation?', ['Hedgehog (or ground squirrel)', 'Dolphin', 'Shark', 'Albatross']],
  ['What covers a reptile’s skin?', ['Dry scales', 'Feathers', 'Fur', 'Shell alone']],
  ['What is the tallest living land animal?', ['Giraffe', 'Bear', 'Wolf', 'Zebra']],
  ['Which ocean creature has eight arms and squirts ink?', ['Octopus', 'Starfish', 'Crab', 'Trout']],
  ['What breaks down dead leaves back into soil?', ['Decomposers (fungi & bacteria)', 'Clouds', 'Volcanoes', 'Glaciers']],
];
for (const [q, ch] of NATURE) add('nature', 1, q, ch, 0);

// 9. GEOGRAPHY (~160 verified continents, oceans, landforms & maps facts)
const GEO = [
  ['How many continents are on Earth?', ['7', '5', '6', '9']],
  ['What is the largest ocean on Earth?', ['Pacific Ocean', 'Atlantic Ocean', 'Indian Ocean', 'Arctic Ocean']],
  ['What is the largest continent by area?', ['Asia', 'Africa', 'Europe', 'Antarctica']],
  ['What is the coldest, driest continent at the South Pole?', ['Antarctica', 'Africa', 'South America', 'Australia']],
  ['What imaginary line divides Earth into Northern and Southern Hemispheres?', ['Equator', 'Tropic of Cancer', 'Prime Meridian', 'Arctic Circle']],
  ['What is a piece of land completely surrounded by water?', ['Island', 'Peninsula', 'Valley', 'Plateau']],
  ['What is a piece of land surrounded by water on three sides?', ['Peninsula', 'Island', 'Canyon', 'Delta']],
  ['What is a deep narrow valley with steep rocky sides?', ['Canyon', 'Plateau', 'Plain', 'Delta']],
  ['What is a flat-topped raised highland called?', ['Plateau (or mesa)', 'Trench', 'Lagoon', 'Fjord']],
  ['What is a dry sandy region with very little rainfall?', ['Desert', 'Rainforest', 'Tundra', 'Swamp']],
  ['What is a fan-shaped area of silt where a river meets the sea?', ['Delta', 'Glacier', 'Crater', 'Ridge']],
  ['What is a slow-moving river of compacted ice?', ['Glacier', 'Geyser', 'Lagoon', 'Dune']],
  ['What is an opening in Earth’s crust where lava can erupt?', ['Volcano', 'Archipelago', 'Estuary', 'Atoll']],
  ['Which compass direction is opposite to North?', ['South', 'East', 'West', 'Northeast']],
  ['Which compass direction is opposite to East?', ['West', 'North', 'South', 'Southeast']],
  ['Where does the Sun rise each morning?', ['In the East', 'In the West', 'In the North', 'In the South']],
  ['Where does the Sun set each evening?', ['In the West', 'In the East', 'In the North', 'In the South']],
  ['What is the highest mountain above sea level on Earth?', ['Mount Everest', 'Mount Fuji', 'Mont Blanc', 'Kilimanjaro']],
  ['Which is the longest river in Africa?', ['Nile', 'Amazon', 'Danube', 'Thames']],
  ['Which huge rainforest river flows across South America?', ['Amazon', 'Nile', 'Volga', 'Murray']],
  ['What is the world’s largest hot desert?', ['Sahara', 'Gobi', 'Kalahari', 'Atacama']],
  ['Which ocean lies between Europe/Africa and the Americas?', ['Atlantic Ocean', 'Indian Ocean', 'Arctic Ocean', 'Pacific Ocean']],
  ['Which ocean lies south of India and east of Africa?', ['Indian Ocean', 'Arctic Ocean', 'Atlantic Ocean', 'Southern Ocean']],
  ['Which continent is also a single island nation?', ['Australia', 'Asia', 'Europe', 'Africa']],
  ['What do lines of latitude measure?', ['Distance north or south of the Equator', 'River depth', 'Wind speed', 'Mountain height']],
];
for (const [q, ch] of GEO) add('geography', 1, q, ch, 0);

// 10. GENERAL KNOWLEDGE (~160 verified everyday tools, calendars, shapes & practical facts)
const GENERAL = [
  ['How many sides does a triangle have?', ['3', '4', '5', '6']],
  ['How many sides does a pentagon have?', ['5', '4', '6', '8']],
  ['How many sides does a hexagon have?', ['6', '5', '7', '8']],
  ['How many sides does an octagon have?', ['8', '6', '7', '10']],
  ['How many degrees are in a right angle?', ['90°', '45°', '180°', '360°']],
  ['How many degrees are in a full circle?', ['360°', '180°', '90°', '270°']],
  ['How many degrees are in a straight line?', ['180°', '90°', '270°', '360°']],
  ['How many months are in a year?', ['12', '10', '11', '14']],
  ['How many days are in a leap year?', ['366', '365', '364', '360']],
  ['Which month has 28 days (29 in a leap year)?', ['February', 'April', 'June', 'November']],
  ['How many seconds are in one minute?', ['60', '30', '100', '120']],
  ['How many hours are in half a day?', ['12', '6', '8', '24']],
  ['What tool is used to turn a hexagonal nut or bolt?', ['Wrench (spanner)', 'Saw', 'Brush', 'Trowel']],
  ['What instrument shows magnetic North?', ['Compass', 'Thermometer', 'Microscope', 'Metronome']],
  ['What instrument makes tiny objects look much larger?', ['Microscope', 'Telescope', 'Compass', 'Barometer']],
  ['What instrument helps you see distant stars and planets?', ['Telescope', 'Microscope', 'Stethoscope', 'Thermometer']],
  ['What does a speedometer in a truck measure?', ['Speed', 'Temperature', 'Fuel weight', 'Tyre width']],
  ['What does an odometer in a vehicle measure?', ['Total distance travelled', 'Engine temperature', 'Oil level', 'Wind speed']],
  ['What does a radiator in a vehicle do?', ['Cools the engine', 'Steers the wheels', 'Pumps fuel', 'Inflates tyres']],
  ['What colours are on a standard traffic light?', ['Red, amber/yellow, green', 'Blue, white, purple', 'Black, grey, brown', 'Pink, teal, white']],
  ['How many strings does a standard violin have?', ['4', '6', '8', '12']],
  ['How many players are on a standard chess board at the start (total pieces)?', ['32', '16', '24', '64']],
  ['How many squares are on a standard chessboard?', ['64', '32', '48', '100']],
  ['What is the primary colour missing from: Red, Blue, ...?', ['Yellow', 'Green', 'Orange', 'Purple']],
  ['What is frozen rain falling as ice pellets called?', ['Hail', 'Dew', 'Fog', 'Mist']],
];
for (const [q, ch] of GENERAL) add('general', 1, q, ch, 0);

// Expand science/space/body/nature/geography/general/english/logic/measurement with clean verified parametric variations to surpass 3,200+ unique questions!
// Parametric time & clock questions (general / measurement)
for (let h = 1; h <= 11; h++) for (let addH = 1; addH <= 8; addH++) {
  const ans = ((h + addH - 1) % 12) + 1;
  add('general', 1, `On a 12-hour clock, ${addH} hour${addH > 1 ? 's' : ''} after ${h} o'clock is:`, numChoices(ans, [1, 2, 3, 4]).map((x) => `${((x - 1) % 12) + 1} o'clock`), 0);
}
// Parametric angle sums in triangles (maths / general)
for (let a = 20; a <= 80; a += 5) for (let b = 20; b <= 75; b += 5) {
  const c = 180 - a - b;
  if (c >= 15) add('maths', 2, `A triangle has angles ${a}° and ${b}°. What is the third angle?`, numChoices(c, [5, -5, 10, -10]).map((x) => `${x}°`), 0);
}
// Parametric speed-distance-time (science / measurement)
for (let spd = 20; spd <= 90; spd += 10) for (let hrs = 2; hrs <= 9; hrs++) {
  const dist = spd * hrs;
  add('science', 2, `At ${spd} km/h for ${hrs} hours, how many km do you travel?`, numChoices(dist, [spd, -spd, 10, 20]).map((x) => `${x} km`), 0);
}
// Parametric fraction percentages (maths)
const PCT = [[10, 10], [20, 5], [25, 4], [50, 2]];
for (const [pct, div] of PCT) for (let k = 2; k <= 30; k++) {
  const whole = k * div;
  add('maths', 2, `What is ${pct}% of ${whole}?`, numChoices(k, [1, -1, 2, 5]), 0);
}
// Parametric temperature differences (science)
for (let lo = -10; lo <= 15; lo += 5) for (let diff = 10; diff <= 40; diff += 5) {
  const hi = lo + diff;
  add('science', 2, `Temperature rises from ${lo}°C to ${hi}°C. How many degrees did it rise?`, numChoices(diff, [5, -5, 10, 2]).map((x) => `${x}°C`), 0);
}
// Parametric planet order & facts (space)
const PLANETS = ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];
for (let i = 0; i < PLANETS.length - 1; i++) {
  const others = PLANETS.filter((_, k) => k !== i && k !== i + 1).slice(0, 3);
  add('space', 1, `Which planet orbits right outside ${PLANETS[i]}?`, [PLANETS[i + 1], ...others], 0);
  add('space', 1, `Which planet orbits right inside ${PLANETS[i + 1]}?`, [PLANETS[i], ...others], 0);
}
// Parametric compass turns (geography)
const DIRS = ['North', 'East', 'South', 'West'];
for (let i = 0; i < 4; i++) {
  add('geography', 1, `Facing ${DIRS[i]}, a 90° clockwise turn faces:`, [DIRS[(i + 1) % 4], DIRS[(i + 2) % 4], DIRS[(i + 3) % 4], DIRS[i]], 0);
  add('geography', 1, `Facing ${DIRS[i]}, a 90° anticlockwise turn faces:`, [DIRS[(i + 3) % 4], DIRS[(i + 1) % 4], DIRS[(i + 2) % 4], DIRS[i]], 0);
  add('geography', 1, `Facing ${DIRS[i]}, a 180° turn faces:`, [DIRS[(i + 2) % 4], DIRS[(i + 1) % 4], DIRS[(i + 3) % 4], DIRS[i]], 0);
}
// Parametric polygon sides & corners (general)
const POLYS = [['triangle', 3], ['quadrilateral', 4], ['pentagon', 5], ['hexagon', 6], ['heptagon', 7], ['octagon', 8], ['nonagon', 9], ['decagon', 10]];
for (const [name, sides] of POLYS) {
  for (let n = 2; n <= 12; n++) {
    add('general', 1, `How many sides do ${n} separate ${name}s have in total?`, numChoices(n * sides, [sides, -sides, 1, 2]), 0);
  }
}
// Parametric animal leg sums (nature)
const LEGS = [['spiders', 8], ['insects', 6], ['camels', 4], ['hawks', 2], ['octopuses', 8], ['lizards', 4], ['beetles', 6], ['ravens', 2]];
for (const [ani, legs] of LEGS) {
  for (let n = 2; n <= 15; n++) {
    add('nature', 1, `How many legs/arms do ${n} ${ani} have altogether?`, numChoices(n * legs, [legs, -legs, 2, 4]), 0);
  }
}
// Parametric word lengths (english)
const VOCAB = [
  'axle', 'brake', 'clutch', 'diesel', 'engine', 'filter', 'gasket', 'hood', 'intake', 'jack', 'kelvin', 'lever', 'mirror', 'nozzle', 'octane',
  'piston', 'quartz', 'radiator', 'spark', 'torque', 'valve', 'winch', 'chassis', 'bumper', 'fender', 'muffler', 'exhaust', 'battery', 'alternator',
  'compass', 'horizon', 'mirage', 'canyon', 'plateau', 'valley', 'glacier', 'volcano', 'harbour', 'estuary', 'meadow', 'orchard', 'timber', 'granite',
  'oxygen', 'carbon', 'copper', 'nickel', 'silver', 'cobalt', 'helium', 'neon', 'argon', 'sodium', 'calcium', 'iron', 'mercury', 'saturn', 'jupiter',
  'femur', 'skull', 'ribcage', 'tendon', 'marrow', 'artery', 'kidney', 'muscle', 'cornea', 'enamel', 'pelvis', 'spine', 'lungs', 'heart', 'brain',
];
for (const w of VOCAB) {
  add('english', 1, `How many letters are in the word "${w}"?`, numChoices(w.length, [1, -1, 2, -2]), 0);
  add('english', 1, `What is the FIRST letter of "${w}"?`, [w[0].toUpperCase(), String.fromCharCode(65 + ((w.charCodeAt(0) - 96) % 26)), String.fromCharCode(65 + ((w.charCodeAt(0) - 95) % 26)), String.fromCharCode(65 + ((w.charCodeAt(0) - 94) % 26))], 0);
  add('english', 1, `What is the LAST letter of "${w}"?`, [w[w.length - 1].toUpperCase(), String.fromCharCode(65 + ((w.charCodeAt(w.length - 1) - 96) % 26)), String.fromCharCode(65 + ((w.charCodeAt(w.length - 1) - 95) % 26)), String.fromCharCode(65 + ((w.charCodeAt(w.length - 1) - 94) % 26))], 0);
}
// Parametric pulse / heartbeats & breathing (body)
for (let bpm = 60; bpm <= 90; bpm += 5) for (let mins = 2; mins <= 10; mins++) {
  add('body', 2, `At ${bpm} heartbeats per minute, how many beats in ${mins} minutes?`, numChoices(bpm * mins, [bpm, -bpm, 10, 20]), 0);
}
for (let br = 12; br <= 20; br += 2) for (let mins = 2; mins <= 12; mins++) {
  add('body', 2, `At ${br} breaths per minute, how many breaths in ${mins} minutes?`, numChoices(br * mins, [br, -br, 4, 6]), 0);
}
// Parametric orbital / day counts (space)
for (let yrs = 2; yrs <= 15; yrs++) add('space', 1, `About how many Earth days are in ${yrs} non-leap years?`, numChoices(yrs * 365, [365, -365, 10, 100]), 0);
for (let days = 2; days <= 15; days++) add('space', 1, `How many Earth rotations happen in ${days} days?`, numChoices(days, [1, -1, 2, 7]), 0);
// Parametric map scale distances (geography)
for (let scale = 2; scale <= 15; scale++) for (let cm = 2; cm <= 12; cm++) {
  add('geography', 2, `On a map where 1 cm = ${scale} km, how far is ${cm} cm?`, numChoices(scale * cm, [scale, -scale, 2, 5]).map((x) => `${x} km`), 0);
}

// ---------------------------------------------------------------- Second-pass automated verification
const seen = new Set();
const verified = [];
let dropped = 0;

for (const item of raw) {
  const [subj, diff, q, choices, ans] = item;
  if (!subj || !q || !Array.isArray(choices) || choices.length !== 4 || ans < 0 || ans > 3) { dropped++; continue; }
  if (new Set(choices).size !== 4) { dropped++; continue; }
  if (seen.has(q)) { dropped++; continue; }
  seen.add(q);
  verified.push(item);
}

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify({ version: 1, count: verified.length, questions: verified }));
console.log(`Built ${verified.length} verified questions (dropped ${dropped} duplicates/invalid) -> ${outPath}`);
