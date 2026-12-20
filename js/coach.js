// The coach: judges every tap, writes feedback, moves the level up or down,
// and decides what to practise next. No DOM or audio in here.

import { PADS, SLOT_NAMES, MAX_LEVEL } from './curriculum.js';

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const spread = (xs) => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// Matches taps to the notes of one drill. Times are in seconds.
export class Judge {
  constructor(notes, windowMs, slotSeconds) {
    this.notes = notes.map((n) => ({ ...n, state: null, off: null }));
    this.win = windowMs / 1000;
    // A tap further than this from every note is an extra tap, not a late one.
    this.reach = Math.max(this.win, Math.min(slotSeconds * 0.5, 0.2));
    this.extras = 0;
  }

  tap(pad, t) {
    let best = null;
    for (const n of this.notes) {
      if (n.state) continue;
      const d = Math.abs(t - n.t);
      if (d <= this.reach && (!best || d < Math.abs(t - best.t))) best = n;
    }
    if (!best) {
      this.extras++;
      return { kind: 'extra' };
    }
    best.off = (t - best.t) * 1000;
    const d = Math.abs(t - best.t);
    if (pad !== best.pad) best.state = 'wrong';
    else if (d <= this.win / 2) best.state = 'perfect';
    else if (d <= this.win) best.state = 'good';
    else best.state = t < best.t ? 'early' : 'late';
    return { kind: best.state, off: best.off, note: best };
  }

  // Notes whose moment has passed without a tap become misses.
  sweep(now) {
    const missed = [];
    for (const n of this.notes) {
      if (!n.state && now > n.t + this.reach) {
        n.state = 'miss';
        missed.push(n);
      }
    }
    return missed;
  }

  summary() {
    const count = (state) => this.notes.filter((n) => n.state === state).length;
    const isHit = (n) => n.state === 'perfect' || n.state === 'good';
    const rate = (ns) => (ns.length ? ns.filter(isHit).length / ns.length : null);
    const timed = this.notes.filter((n) => n.off !== null && n.state !== 'wrong');
    const offs = timed.map((n) => n.off);
    const half = Math.floor(timed.length / 2);

    const bySlot = SLOT_NAMES.map((_, i) => {
      const ns = this.notes.filter((n) => n.slot === i);
      return { n: ns.length, rate: rate(ns) };
    });
    const byPad = {};
    for (const pad of new Set(this.notes.map((n) => n.pad))) {
      const ns = this.notes.filter((n) => n.pad === pad);
      const padOffs = ns.filter((n) => timed.includes(n)).map((n) => n.off);
      byPad[pad] = { n: ns.length, rate: rate(ns), mean: mean(padOffs), timed: padOffs.length };
    }
    const on = this.notes.filter((n) => n.slot % 2 === 0);
    const off = this.notes.filter((n) => n.slot % 2 === 1);

    const total = this.notes.length;
    const hits = this.notes.filter(isHit).length;
    return {
      total,
      hits,
      acc: total ? hits / (total + this.extras) : 0,
      perfect: count('perfect'),
      good: count('good'),
      early: count('early'),
      late: count('late'),
      miss: count('miss'),
      wrong: count('wrong'),
      extras: this.extras,
      offs,
      mean: mean(offs),
      sd: spread(offs),
      // Later half minus earlier half: positive means slowing down.
      drift: half >= 4 ? mean(offs.slice(half)) - mean(offs.slice(0, half)) : null,
      bySlot,
      byPad,
      onBeat: { n: on.length, rate: rate(on) },
      offBeat: { n: off.length, rate: rate(off) },
    };
  }
}

// Good run: harder. Rough run: easier. In between: stay.
export function adjustLevel(level, s) {
  let step;
  if (s.acc >= 0.97 && s.sd <= 25) step = 1.5;
  else if (s.acc >= 0.9) step = 1;
  else if (s.acc >= 0.8) step = 0.5;
  else if (s.acc >= 0.65) step = 0;
  else if (s.acc >= 0.5) step = -0.5;
  else step = -1;
  return clamp(level + step, 1, MAX_LEVEL);
}

// What each weakness is called, and which skills train it.
export const TAGS = {
  rush: { label: 'Rushing (tapping too early)', skills: ['pulse', 'inner'] },
  drag: { label: 'Dragging (tapping too late)', skills: ['pulse', 'inner'] },
  uneven: { label: 'Uneven timing', skills: ['pulse', 'eighths'] },
  extras: { label: 'Tapping in the gaps', skills: ['rests'] },
  misses: { label: 'Missing notes', skills: ['rests', 'backbeat'] },
  wrong: { label: 'Hitting the wrong pad', skills: ['backbeat', 'groove'] },
  hand: { label: 'One hand weaker than the other', skills: ['hands'] },
  drift: { label: 'Speeding up or slowing down', skills: ['inner'] },
  offbeat: { label: 'The "&" notes in between', skills: ['eighths'] },
};

const pct = (x) => `${Math.round(x * 100)}%`;

// Every problem found in one drill, worst first.
export function findIssues(s, cfg) {
  const issues = [];
  const add = (tag, sev, title, text) => issues.push({ tag, sev, title, text });
  const biasLimit = Math.max(20, cfg.window * 0.3);

  if (s.offs.length >= 4) {
    if (s.mean < -biasLimit) {
      add('rush', -s.mean / biasLimit, `You are rushing by about ${Math.round(-s.mean)} ms`,
        'Your taps land just before the click. Let the click come to you: count "1, 2, 3, 4" out loud and tap as you say each number.');
    } else if (s.mean > biasLimit) {
      add('drag', s.mean / biasLimit, `You are late by about ${Math.round(s.mean)} ms`,
        'You are waiting to hear the click, then tapping. Instead, feel when the next click is coming and start your finger a little sooner so both land together.');
    }
    const wobbleLimit = Math.max(35, cfg.window * 0.45);
    if (s.sd > wobbleLimit) {
      add('uneven', s.sd / wobbleLimit, `Your timing wobbles (about ±${Math.round(s.sd)} ms)`,
        'Some taps are early and some are late. Keep your hand swinging up and down like a pendulum instead of stopping between taps.');
    }
  }
  if (s.extras / s.total > 0.12) {
    add('extras', (s.extras / s.total) * 6, `${s.extras} extra taps in the gaps`,
      'You tapped where the pattern is silent. Say the count out loud and keep your finger still on the empty counts.');
  }
  if (s.miss / s.total > 0.12) {
    const worst = s.bySlot.reduce((w, x, i) => (x.n && (w < 0 || x.rate < s.bySlot[w].rate) ? i : w), -1);
    add('misses', (s.miss / s.total) * 6, `You missed ${s.miss} notes, mostly on "${SLOT_NAMES[worst]}"`,
      'Before you start, read the row of boxes and say out loud where the notes fall. That count is the one to listen for.');
  }
  if (s.wrong / s.total > 0.08) {
    add('wrong', (s.wrong / s.total) * 8, `Wrong pad ${s.wrong} times`,
      'Right moment, wrong pad. Say the pad names out loud as you play ("kick, snare") so your hands follow your voice.');
  }
  const pads = Object.entries(s.byPad).filter(([, p]) => p.n >= 4);
  if (pads.length === 2) {
    const [weak, strong] = pads.sort((a, b) => a[1].rate - b[1].rate);
    const gap = strong[1].rate - weak[1].rate;
    if (gap >= 0.2) {
      add('hand', gap * 6, `${PADS[weak[0]].name} is your weaker side`,
        `${PADS[weak[0]].name} landed ${pct(weak[1].rate)} of the time, ${PADS[strong[0]].name} ${pct(strong[1].rate)}. Give the weaker finger extra turns: try a round leading with it.`);
    }
  }
  if (s.drift !== null && Math.abs(s.drift) > 30) {
    add('drift', Math.abs(s.drift) / 30, s.drift > 0 ? 'You slowed down toward the end' : 'You sped up toward the end',
      s.drift > 0
        ? 'Your later taps fell behind the click. That is usually tiredness or tension. Relax your hand and keep listening all the way through.'
        : 'Your later taps crept ahead of the click. That is excitement. Stay calm and keep the same easy swing you started with.');
  }
  if (s.onBeat.n >= 4 && s.offBeat.n >= 4 && s.onBeat.rate - s.offBeat.rate >= 0.2) {
    add('offbeat', (s.onBeat.rate - s.offBeat.rate) * 6, 'The "&" notes are your weak spot',
      `Notes on the numbers landed ${pct(s.onBeat.rate)}, the ones in between only ${pct(s.offBeat.rate)}. Count "1 and 2 and" out loud so every "and" gets its own word.`);
  }
  return issues.sort((a, b) => b.sev - a.sev);
}

export function praiseFor(s) {
  if (s.acc >= 0.95) return 'Almost every note landed. That is real control.';
  if (s.acc >= 0.85) return 'Strong run. Most notes landed inside the target.';
  if (s.acc >= 0.65) return 'Solid base. The beat is there, now tighten it.';
  if (s.acc >= 0.4) return 'You kept going, and that is the right habit. Slower will make it click.';
  return 'This one was hard. That is useful: it shows exactly what to practise.';
}

// Long-term memory of weaknesses. Recent drills count more than old ones.
export function updateProfile(profile, issues) {
  const tags = {};
  const found = new Set(issues.map((i) => i.tag));
  for (const tag of Object.keys(TAGS)) {
    const next = (profile.tags?.[tag] || 0) * 0.7 + (found.has(tag) ? 1 : 0);
    if (next >= 0.05) tags[tag] = next;
  }
  return { ...profile, tags };
}

// The one or two things to work on most.
export function focusAreas(profile) {
  return Object.entries(profile.tags || {})
    .filter(([, score]) => score >= 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([tag]) => ({ tag, ...TAGS[tag] }));
}

// Choose the next drill: weak skills and focus areas come up more often.
// candidates: [{ id, recent (0..1 or null), frontier (bool) }]
export function pickSkill(candidates, focusSkillIds, lastIds, random = Math.random) {
  const weights = candidates.map((c) => {
    let w = 1 + 3 * (1 - (c.recent ?? 0.6));
    if (c.frontier) w += 1.5;
    if (focusSkillIds.includes(c.id)) w += 2;
    if (lastIds.at(-1) === c.id) w *= lastIds.at(-2) === c.id ? 0 : 0.35;
    return w;
  });
  const total = weights.reduce((a, b) => a + b, 0);
  if (!total) return candidates[0].id;
  let r = random() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i].id;
  }
  return candidates.at(-1).id;
}
