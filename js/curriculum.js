// The lessons: which pads exist, which skills there are, and how hard each level is.

export const PADS = {
  A: { name: 'Tap', short: '●', sound: 'block', color: 'gold' },
  L: { name: 'Left', short: 'L', sound: 'tomLo', color: 'violet' },
  R: { name: 'Right', short: 'R', sound: 'tomHi', color: 'teal' },
  K: { name: 'Kick', short: 'K', sound: 'kick', color: 'coral' },
  S: { name: 'Snare', short: 'S', sound: 'snare', color: 'teal' },
  H: { name: 'Hi-hat', short: 'H', sound: 'hat', color: 'gold' },
  T1: { name: 'Tom 1', short: 'T1', sound: 'tomHi', color: 'violet' },
  T2: { name: 'Tom 2', short: 'T2', sound: 'tomMid', color: 'violet' },
  T3: { name: 'Tom 3', short: 'T3', sound: 'tomLo', color: 'violet' },
  C: { name: 'Crash', short: 'C', sound: 'crash', color: 'blue' },
  P: { name: 'Clap', short: 'P', sound: 'clap', color: 'pink' },
};

// One bar is 8 half-beats, counted "1 & 2 & 3 & 4 &".
export const SLOT_NAMES = ['1', '1&', '2', '2&', '3', '3&', '4', '4&'];

export const MAX_LEVEL = 10;
export const UNLOCK_LEVEL = 3;

// A pattern is 8 tokens, one per half-beat. "." means stay silent.
// tiers: levels 1-3 use tiers[0], 4-6 tiers[1], 7-9 tiers[2], 10 tiers[3].
// bpm: [start speed, extra per tier, extra per level inside a tier].
export const SKILLS = [
  {
    id: 'pulse',
    name: 'Steady beat',
    goal: 'Tap exactly together with the click.',
    why: 'Every beat you will ever play sits on top of this.',
    pads: ['A'],
    bpm: [60, 8, 8],
    tiers: [['A . A . A . A .']],
  },
  {
    id: 'hands',
    name: 'Two hands',
    goal: 'Take turns: left finger, right finger.',
    why: 'An Octapad is played with two hands that share the work.',
    pads: ['L', 'R'],
    bpm: [60, 4, 8],
    tiers: [
      ['L . R . L . R .'],
      ['L . L . R . R .', 'R . L . R . L .'],
      ['L R L R L R L R'],
      ['L R L L R L R R'],
    ],
  },
  {
    id: 'rests',
    name: 'Leave space',
    goal: 'Tap only where the pattern has a note. Stay still on the gaps.',
    why: 'The silences are part of the beat. Good drummers play them too.',
    pads: ['A'],
    bpm: [60, 6, 8],
    tiers: [
      ['A . . . A . . .', 'A . A . A . . .'],
      ['A . A . . . A .', '. . A . . . A .'],
      ['A . . A . . A .', 'A A . . A . . .'],
      ['. A . . A . . A', 'A . . A . A . .'],
    ],
  },
  {
    id: 'backbeat',
    name: 'First drum beat',
    goal: 'Kick is the deep "dhum". Snare is the sharp "tak".',
    why: 'Kick and snare are the skeleton of almost every song.',
    pads: ['K', 'S'],
    bpm: [60, 6, 8],
    tiers: [
      ['K . S . K . S .'],
      ['K . S . K K S .', 'K K S . K . S .'],
      ['K . S K K . S .', 'K . S . . K S .'],
      ['K . S K . K S .', 'K K S . . K S K'],
    ],
  },
  {
    id: 'eighths',
    name: 'Half-beats',
    goal: 'Tap twice per click: on the number and on the "&" in between.',
    why: 'Fast, flowing beats are built from these in-between notes.',
    pads: ['H'],
    bpm: [56, 6, 6],
    tiers: [
      ['H H H H H H H H'],
      ['H H H . H H H .', 'H . H H H . H H'],
      ['. H . H . H . H'],
      ['H . . H . H H .', '. H H . . H . H'],
    ],
  },
  {
    id: 'groove',
    name: 'Full groove',
    goal: 'Kick, snare and hi-hat together in one flowing beat.',
    why: 'This is what a real song beat feels like.',
    pads: ['K', 'S', 'H'],
    bpm: [56, 6, 6],
    tiers: [
      ['K H S H K H S H'],
      ['K H S H K K S H', 'K K S H K H S H'],
      ['K H S K H K S H', 'K H S H H K S H'],
      ['K H S K K H S S', 'K K S H H K S K'],
    ],
  },
  {
    id: 'inner',
    name: 'Inner clock',
    goal: 'The click goes silent for a while. Keep the beat going yourself.',
    why: 'On stage nobody ticks for you. The clock has to be inside you.',
    pads: ['K', 'S'],
    bpm: [64, 6, 6],
    tiers: [['K . S . K . S .']],
    // Which bars lose the click, by tier.
    silent: [(b) => b % 4 === 3, (b) => b % 4 >= 2, (b) => b % 4 >= 1, (b) => b >= 1],
  },
  {
    id: 'fills',
    name: 'Around the pads',
    goal: 'Move across all eight pads without losing the beat.',
    why: 'Fills are the exciting moves between sections of a song.',
    pads: ['C', 'T1', 'T2', 'T3', 'K', 'S', 'H', 'P'],
    bpm: [56, 5, 6],
    tiers: [
      ['K . S . T1 . T2 .', 'K . S . T1 T1 T2 T2'],
      ['K . S . T1 T2 T3 C', 'K . S . T3 T2 T1 P'],
      ['S S T1 T1 T2 T2 T3 T3', 'K H S H T1 T2 T3 P'],
      ['K K S T1 T1 T2 T3 C', 'S T1 S T2 S T3 K P'],
    ],
  },
];

export const skillById = (id) => SKILLS.find((s) => s.id === id);

export const parsePattern = (text) => text.split(' ').map((t) => (t === '.' ? null : t));

const pick = (list, i) => list[Math.min(i, list.length - 1)];

// Turn a skill + level into the exact drill to play.
export function configFor(skill, level, drillCount = 0) {
  const tier = Math.min(3, Math.floor((level - 1) / 3));
  const [start, perTier, perLevel] = skill.bpm;
  const pool = pick(skill.tiers, tier);
  let bars = 8;
  if (level < 4) bars = 4;
  else if (level < 7) bars = 6;
  const isSilent = skill.silent ? pick(skill.silent, tier) : () => false;
  // A new, harder pattern arrives a little slower, then speeds up again.
  // Skills with a single pattern simply get faster level by level.
  const bpm = skill.tiers.length === 1
    ? start + (level - 1) * 6
    : start + tier * perTier + (level - (tier * 3 + 1)) * perLevel;
  return {
    level,
    tier,
    bpm: Math.round(bpm),
    // How close to the click a tap must land to count, in milliseconds.
    window: Math.round(120 - ((level - 1) / (MAX_LEVEL - 1)) * 65),
    bars,
    // At low levels the pad lights up when it is time to hit it.
    guide: level < 4,
    patternText: pool[drillCount % pool.length],
    pattern: parsePattern(pool[drillCount % pool.length]),
    silentBars: Array.from({ length: bars }, (_, b) => isSilent(b)),
  };
}

// A skill opens once the one before it reaches UNLOCK_LEVEL.
export function isUnlocked(index, levelOf) {
  return index === 0 || levelOf(SKILLS[index - 1].id) >= UNLOCK_LEVEL;
}

// "Kick on 1 and 3. Snare on 2 and 4."
export function describePattern(pattern) {
  const byPad = new Map();
  pattern.forEach((pad, i) => {
    if (!pad) return;
    if (!byPad.has(pad)) byPad.set(pad, []);
    byPad.get(pad).push(SLOT_NAMES[i]);
  });
  const join = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
  return [...byPad].map(([pad, slots]) => `${PADS[pad].name} on ${join(slots)}.`).join(' ');
}
