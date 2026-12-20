// Turns saved progress into a short plain-text report the player can copy
// and send to whoever is tuning the app for them.

import { SKILLS, MAX_LEVEL, configFor, isUnlocked } from './curriculum.js';
import { TAGS } from './coach.js';

const pct = (x) => `${Math.round(x * 100)}%`;
const signed = (ms) => (ms > 0 ? `+${ms}` : String(ms));
const average = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

function drillLine(h) {
  return `${pct(h.acc)} at ${h.bpm} BPM, timing ${signed(h.mean)} ms ±${h.sd}`;
}

// Patterns whose average accuracy is low, worst first.
function troublePatterns(hist) {
  const byPattern = new Map();
  for (const h of hist) {
    if (!h.p) continue; // drills saved before patterns were recorded
    if (!byPattern.has(h.p)) byPattern.set(h.p, []);
    byPattern.get(h.p).push(h);
  }
  return [...byPattern]
    .map(([pattern, runs]) => ({
      pattern,
      runs: runs.length,
      acc: average(runs.map((r) => r.acc)),
      weak: [...new Set(runs.map((r) => r.weak).filter(Boolean))],
    }))
    .filter((t) => t.acc < 0.75)
    .sort((a, b) => a.acc - b.acc)
    .slice(0, 3);
}

function skillLines(skill, index, state) {
  const levelOf = (id) => state.skills[id]?.level ?? 1;
  if (!isUnlocked(index, levelOf)) return [`- ${skill.name}: locked`];
  const st = state.skills[skill.id];
  if (!st?.hist.length) return [`- ${skill.name}: unlocked, not played yet`];

  const cfg = configFor(skill, st.level, st.count);
  const lines = [`- ${skill.name}: level ${st.level} of ${MAX_LEVEL}, now ${cfg.bpm} BPM, ${st.count} drills`];
  lines.push(`  last drills (newest last): ${st.hist.slice(-5).map(drillLine).join(' | ')}`);

  const recent = st.hist.slice(-10);
  const sum = (key) => recent.reduce((a, h) => a + (h[key] ?? 0), 0);
  if (recent.some((h) => h.miss != null)) {
    lines.push(`  last ${recent.length} drills: ${sum('miss')} missed, ${sum('extras')} extra taps, ${sum('wrong')} wrong pad`);
  }
  for (const t of troublePatterns(st.hist)) {
    const where = t.weak.length ? `, weakest on ${t.weak.join(', ')}` : '';
    lines.push(`  struggling with "${t.pattern}": ${pct(t.acc)} over ${t.runs} drills${where}`);
  }
  return lines;
}

export function buildReport(state, streakDays, today = new Date()) {
  const tags = Object.entries(state.profile.tags ?? {}).sort((a, b) => b[1] - a[1]);
  return [
    'PAD COACH PROGRESS REPORT',
    `Date: ${today.toISOString().slice(0, 10)}${state.name ? ` · Player: ${state.name}` : ''}`,
    `Practice: ${state.drills} drills, ${Math.round(state.seconds / 60)} minutes, ${state.days.length} days played, streak ${streakDays}`,
    `Phone delay from sync check: ${state.calib == null ? 'not measured' : `${state.calib} ms`}`,
    '',
    'Weak spots (higher number = more often lately):',
    ...(tags.length ? tags.map(([tag, score]) => `- ${TAGS[tag].label}: ${score.toFixed(1)}`) : ['- none recorded']),
    '',
    'Skills ("timing" is the average tap: minus = early, plus = late, ± = wobble):',
    ...SKILLS.flatMap((skill, i) => skillLines(skill, i, state)),
  ].join('\n');
}
