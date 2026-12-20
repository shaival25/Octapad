// Screens and touch handling. The lesson content lives in curriculum.js,
// the judging and adapting in coach.js, the sound in audio.js.

import * as audio from './audio.js';
import {
  PADS, SKILLS, SLOT_NAMES, UNLOCK_LEVEL, MAX_LEVEL,
  skillById, configFor, isUnlocked, describePattern,
} from './curriculum.js';
import {
  Judge, adjustLevel, findIssues, praiseFor, updateProfile, focusAreas, pickSkill,
} from './coach.js';
import { buildReport } from './report.js';

const app = document.getElementById('app');
const STORE_KEY = 'padcoach.v1';
const SESSION_LENGTH = 6;
const DIAL_RANGE_MS = 200;
const KEYS = 'fjdksla;'; // keyboard stand-ins for pads, for trying it on a computer

// ---------- saved progress ----------

const fresh = () => ({
  v: 1, name: '', onboarded: false, calib: null,
  skills: {}, profile: { tags: {} }, days: [], drills: 0, seconds: 0,
});

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    if (saved?.v === 1) return { ...fresh(), ...saved };
  } catch { /* storage blocked or corrupt: start fresh */ }
  return fresh();
}

function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch { /* keep playing unsaved */ }
}

let S = load();
let session = null; // { i, log: [], last: [] } while a guided practice is running
let run = null; // the drill on screen
let onPad = null; // what a pad press means on the current screen
let leave = null; // cleanup for the current screen

const skillState = (id) => (S.skills[id] ??= { level: 1, count: 0, hist: [] });
const levelOf = (id) => S.skills[id]?.level ?? 1;
const recentAcc = (id) => {
  const hist = S.skills[id]?.hist ?? [];
  if (!hist.length) return null;
  const last = hist.slice(-3);
  return last.reduce((a, h) => a + h.acc, 0) / last.length;
};
const unlockedSkills = () => SKILLS.filter((_, i) => isUnlocked(i, levelOf));

const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function streak() {
  const days = new Set(S.days);
  const d = new Date();
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

// ---------- small helpers ----------

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmtLevel = (l) => (Number.isInteger(l) ? String(l) : l.toFixed(1));
const pct = (x) => `${Math.round(x * 100)}%`;
const $ = (sel) => app.querySelector(sel);

function render(html) {
  leave?.();
  leave = null;
  onPad = null;
  app.innerHTML = html;
  app.scrollTop = 0;
}

const padButton = (id) =>
  `<button class="pad" data-pad="${id}" style="--pad:var(--${PADS[id].color})"><b>${PADS[id].short}</b><span>${PADS[id].name}</span></button>`;

const padGrid = (ids) => `<div class="pads" data-n="${ids.length}">${ids.map(padButton).join('')}</div>`;

function gradeFor(rate) {
  if (rate == null) return '';
  if (rate >= 0.85) return 'ok';
  if (rate >= 0.6) return 'mid';
  return 'bad';
}

function trendClass(from, to) {
  if (to > from) return 'up';
  if (to < from) return 'down';
  return '';
}

// The row of 8 boxes that shows one bar: "1 & 2 & 3 & 4 &".
const lane = (pattern, rates) =>
  `<div class="lane">${pattern.map((p, i) => {
    const rate = rates?.[i]?.rate;
    const grade = gradeFor(rate);
    return `<div class="cell ${p ? 'note' : ''} ${grade}" data-slot="${i}" ${p ? `style="--pad:var(--${PADS[p].color})"` : ''}>
      <i>${p ? PADS[p].short : ''}</i><small>${i % 2 ? '&' : i / 2 + 1}</small>${rate == null ? '' : `<em>${pct(rate)}</em>`}</div>`;
  }).join('')}</div>`;

const dial = (windowMs) => `
  <div class="dial">
    <div class="dial-track">
      <div class="dial-zone" style="width:${(windowMs / DIAL_RANGE_MS) * 100}%"></div>
      <div class="dial-mid"></div>
      <div class="dots"></div>
    </div>
    <div class="dial-ends"><span>early</span><span>on the click</span><span>late</span></div>
  </div>`;

function addDot(off, cls = '') {
  const dot = document.createElement('i');
  dot.className = `dot ${cls}`;
  dot.style.left = `${Math.min(100, Math.max(0, 50 + (off / DIAL_RANGE_MS) * 50))}%`;
  $('.dots').append(dot);
}

// Tap time on the audio clock, with this phone's measured delay removed.
function tapTime(e) {
  const ts = Math.abs(performance.now() - e.timeStamp) < 500 ? e.timeStamp : performance.now();
  return audio.heardAt(ts) - (S.calib || 0) / 1000;
}

function pressPad(el, e) {
  audio.ensure();
  audio.play(PADS[el.dataset.pad].sound);
  navigator.vibrate?.(8);
  el.classList.add('hit');
  setTimeout(() => el.classList.remove('hit'), 90);
  onPad?.(el.dataset.pad, tapTime(e));
}

app.addEventListener('pointerdown', (e) => {
  const el = e.target.closest('[data-pad]');
  if (!el) return;
  e.preventDefault();
  pressPad(el, e);
});

addEventListener('keydown', (e) => {
  if (e.repeat || e.target.matches('input')) return;
  const el = app.querySelectorAll('[data-pad]')[KEYS.indexOf(e.key.toLowerCase())];
  if (el) pressPad(el, e);
});

app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el) actions[el.dataset.act]?.(el);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && run?.live) { session = null; viewHome(); }
});

// ---------- home ----------

function coachCard() {
  const focus = focusAreas(S.profile);
  if (!S.drills) {
    return `<p>We start with one skill: tapping together with a click. I measure every tap, then make the next drill easier or harder to fit you.</p>`;
  }
  if (!focus.length) {
    return `<p>No weak spot stands out right now. Today's practice pushes your newest skill.</p>`;
  }
  return `<p>Today's practice leans on what needs the most work:</p>
    <ul class="focus">${focus.map((f) => `<li>${esc(f.label)}</li>`).join('')}</ul>`;
}

function skillRow(skill, i) {
  const open = isUnlocked(i, levelOf);
  if (!open) {
    return `<li class="skill locked"><div><h3>${skill.name}</h3>
      <p>Opens when ${SKILLS[i - 1].name} reaches level ${UNLOCK_LEVEL}.</p></div><span class="lock">Locked</span></li>`;
  }
  const st = skillState(skill.id);
  const cfg = configFor(skill, st.level, st.count);
  const acc = recentAcc(skill.id);
  return `<li class="skill"><button data-act="practise" data-skill="${skill.id}">
    <div><h3>${skill.name}</h3>
      <div class="meter" aria-hidden="true"><span style="width:${(st.level / MAX_LEVEL) * 100}%"></span></div>
      <p>Level ${fmtLevel(st.level)} of ${MAX_LEVEL} · ${cfg.bpm} BPM${acc == null ? ' · new' : ` · lately ${pct(acc)}`}</p></div>
    <span class="go">Practise</span></button></li>`;
}

function viewHome() {
  const mins = Math.round(S.seconds / 60);
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  render(`
    <section class="home">
      <header class="top">
        <div><p class="eyebrow">Pad Coach</p><h1>${S.name ? `Hi ${esc(S.name)}` : 'Hi there'}</h1></div>
        <button class="ghost" data-act="settings">Settings</button>
      </header>
      <div class="stats">
        <div><b>${streak()}</b><span>day streak</span></div>
        <div><b>${S.drills}</b><span>drills done</span></div>
        <div><b>${mins}</b><span>minutes played</span></div>
      </div>
      <div class="card coach">
        <h2>${S.drills ? 'Your coach says' : 'How this works'}</h2>
        ${coachCard()}
        <button class="primary" data-act="session">Start practice</button>
        <p class="hint">${SESSION_LENGTH} short drills, about 4 minutes.</p>
      </div>
      ${S.calib == null ? `<div class="card note">
        <h2>Do the 20-second sync check</h2>
        <p>Every phone has a tiny delay between touch and sound. Measuring it once makes my feedback fair.</p>
        <button class="secondary" data-act="sync">Run sync check</button></div>` : ''}
      <h2 class="section">Skills</h2>
      <ul class="skills">${SKILLS.map(skillRow).join('')}</ul>
      <button class="secondary wide" data-act="free">Free play: all 8 pads</button>
      <button class="secondary wide" data-act="report">Progress report to share</button>
      ${installed ? '' : `<p class="hint install">To install: open your browser menu and choose "Add to Home screen".</p>`}
    </section>`);
}

// ---------- first run ----------

function viewWelcome() {
  render(`
    <section class="welcome">
      <p class="eyebrow">Pad Coach</p>
      <h1>Learn rhythm on your phone, at your pace.</h1>
      <p>You tap. I measure how close each tap is to the beat, tell you what to fix, and set the next drill to match you.</p>
      <ol class="tips">
        <li><b>Use the phone speaker or wired earphones.</b> Bluetooth plays sound late.</li>
        <li><b>Lay the phone flat on a table.</b></li>
        <li><b>Tap with your two index fingers,</b> like two drumsticks.</li>
        <li><b>On iPhone, switch off silent mode</b> or you will hear nothing.</li>
      </ol>
      <label for="name">Your first name (optional)</label>
      <input id="name" type="text" maxlength="24" autocomplete="given-name" placeholder="Name">
      <button class="primary" data-act="onboard">Let's start</button>
    </section>`);
}

// ---------- a drill ----------

function viewDrill(skillId) {
  const skill = skillById(skillId);
  const st = skillState(skillId);
  const cfg = configFor(skill, st.level, st.count);
  run = { skill, st, cfg, live: false };
  render(`
    <section class="drill">
      <header class="top">
        <button class="ghost" data-act="quit">Stop</button>
        <div class="title"><h2>${skill.name}</h2><p>Level ${fmtLevel(st.level)} · ${cfg.bpm} BPM${session ? ` · drill ${session.i + 1} of ${SESSION_LENGTH}` : ''}</p></div>
      </header>
      <div class="stage">
        <div class="ready card">
          <p class="goal">${skill.goal}</p>
          <p>${describePattern(cfg.pattern)}</p>
          ${cfg.silentBars.some(Boolean) ? '<p>Partway through, the click stops. Keep tapping at the same speed until it returns.</p>' : ''}
          <p class="hint">First bar: only listen. Then you play ${cfg.bars} bars.</p>
          <button class="primary" data-act="begin">Start</button>
        </div>
        <div class="live" hidden>
          <p class="phase" id="phase">Get ready</p>
          <p class="count" id="count">&nbsp;</p>
          <p class="verdict" id="verdict">&nbsp;</p>
        </div>
        ${lane(cfg.pattern)}
        ${dial(cfg.window)}
      </div>
      ${padGrid(skill.pads)}
    </section>`);
  leave = stopRun;
}

function beginDrill() {
  const { cfg } = run;
  const ac = audio.ensure();
  const beat = 60 / cfg.bpm;
  const slot = beat / 2;
  const bar = beat * 4;
  const t0 = ac.currentTime + 0.6;
  const events = [];
  const notes = [];
  // Bar 0 is the demo; bars 1..n are the player's.
  for (let b = 0; b <= cfg.bars; b++) {
    const silent = b > 0 && cfg.silentBars[b - 1];
    for (let q = 0; q < 4 && !silent; q++) events.push({ t: t0 + b * bar + q * beat, s: q ? 'click' : 'clickHi' });
    cfg.pattern.forEach((pad, i) => {
      if (!pad) return;
      const t = t0 + b * bar + i * slot;
      if (b === 0) events.push({ t, s: PADS[pad].sound, v: 0.8 });
      else notes.push({ t, pad, slot: i });
    });
  }
  Object.assign(run, {
    live: true, t0, bar, slot,
    tEnd: t0 + (cfg.bars + 1) * bar + 0.3,
    judge: new Judge(notes, cfg.window, slot),
    stopAudio: audio.schedule(events),
    startedAt: Date.now(),
    lastStep: -1,
  });
  $('.ready').hidden = true;
  $('.live').hidden = false;
  navigator.wakeLock?.request('screen').then((lock) => {
    if (run?.live) run.wake = lock; else lock.release();
  }).catch(() => {});

  onPad = (pad, t) => {
    if (t < run.t0 + run.bar - run.judge.reach) return; // still the demo bar
    const v = run.judge.tap(pad, t);
    showVerdict(v.kind);
    if (v.off != null && v.kind !== 'wrong') addDot(v.off, v.kind);
  };
  run.raf = requestAnimationFrame(frame);
}

const VERDICTS = {
  perfect: 'Perfect', good: 'Good', early: 'Early', late: 'Late',
  miss: 'Missed', wrong: 'Wrong pad', extra: 'Extra tap',
};

function showVerdict(kind) {
  const el = $('#verdict');
  el.textContent = VERDICTS[kind];
  el.className = `verdict ${kind}`;
}

function frame() {
  if (!run?.live) return;
  const t = audio.heardAt(performance.now());
  const rel = t - run.t0;
  if (rel >= 0) {
    const barIndex = Math.floor(rel / run.bar);
    const slotIndex = Math.floor((rel % run.bar) / run.slot);
    const step = barIndex * 8 + slotIndex;
    if (step !== run.lastStep && barIndex <= run.cfg.bars) {
      run.lastStep = step;
      drawStep(barIndex, slotIndex);
    }
  }
  if (run.judge.sweep(t - (S.calib || 0) / 1000).length) showVerdict('miss');
  if (t > run.tEnd) return finishDrill();
  run.raf = requestAnimationFrame(frame);
}

function drawStep(barIndex, slotIndex) {
  const { cfg } = run;
  const demo = barIndex === 0;
  const silent = !demo && cfg.silentBars[barIndex - 1];
  let phase = `Your turn · bar ${barIndex} of ${cfg.bars}`;
  if (demo) phase = 'Listen';
  else if (silent) phase = 'Click is silent. Keep going.';
  $('#phase').textContent = phase;
  $('#count').textContent = silent ? '·' : Math.floor(slotIndex / 2) + 1;
  for (const cell of app.querySelectorAll('.cell')) {
    cell.classList.toggle('now', !silent && Number(cell.dataset.slot) === slotIndex);
  }
  const pad = cfg.pattern[slotIndex];
  if (pad && (demo || (cfg.guide && !silent))) {
    const el = $(`[data-pad="${pad}"]`);
    el.classList.add('cue');
    setTimeout(() => el.classList.remove('cue'), 140);
  }
}

function stopRun() {
  if (!run) return;
  run.live = false;
  run.stopAudio?.();
  cancelAnimationFrame(run.raf);
  run.wake?.release().catch(() => {});
}

function finishDrill() {
  stopRun();
  const { skill, st, cfg, judge } = run;
  const s = judge.summary();
  const issues = findIssues(s, cfg);
  const before = { level: st.level, cfg, open: unlockedSkills().map((x) => x.id) };

  st.level = adjustLevel(st.level, s);
  st.count++;
  const weakest = s.bySlot.reduce((w, x, i) => (x.n && (w < 0 || x.rate < s.bySlot[w].rate) ? i : w), -1);
  st.hist = [...st.hist, {
    d: Date.now(), acc: s.acc, mean: Math.round(s.mean), sd: Math.round(s.sd), bpm: cfg.bpm, level: before.level,
    // Extra detail for the progress report. Older saved drills do not have these.
    p: cfg.patternText, miss: s.miss, extras: s.extras, wrong: s.wrong,
    weak: weakest >= 0 && s.bySlot[weakest].rate < 0.6 ? SLOT_NAMES[weakest] : null,
  }].slice(-30);
  S.profile = updateProfile(S.profile, issues);
  S.drills++;
  S.seconds += Math.round((Date.now() - run.startedAt) / 1000);
  if (!S.days.includes(dayKey())) S.days = [...S.days, dayKey()].slice(-400);
  save();

  const unlocked = unlockedSkills().find((x) => !before.open.includes(x.id));
  if (session) {
    session.i++;
    session.last.push(skill.id);
    session.log.push({ name: skill.name, acc: s.acc, from: before.level, to: st.level });
  }
  viewResults({ skill, s, issues, before, after: configFor(skill, st.level, st.count), unlocked });
}

// ---------- results ----------

function whatChanges({ skill, before, after }) {
  const from = fmtLevel(before.level);
  const to = fmtLevel(after.level);
  if (after.level > before.level) {
    const newPattern = after.tier !== before.cfg.tier ? ' and a new pattern' : '';
    return ['up', `Level up: ${from} → ${to}`, `Next ${skill.name} drill: ${after.bpm} BPM${newPattern}, with a tighter target.`];
  }
  if (after.level < before.level) {
    return ['down', `Easing off: level ${from} → ${to}`, `Next time is ${after.bpm} BPM with a wider target, so you can land it cleanly. Then we build back up.`];
  }
  if (before.level === MAX_LEVEL) return ['same', 'Top level', 'You are at the hardest setting for this skill.'];
  return ['same', `Staying at level ${from}`, 'Land 80% or more of the notes to move up.'];
}

function timingLine(s) {
  if (s.offs.length < 3) return 'Not enough taps landed near the notes to measure your timing.';
  const m = Math.round(s.mean);
  if (Math.abs(m) <= 10) return 'On average you were right on the click.';
  return `On average you were ${Math.abs(m)} ms ${m < 0 ? 'early' : 'late'}. (1000 ms is one second.)`;
}

function viewResults(r) {
  const { skill, s, issues, before, unlocked } = r;
  const [dir, headline, detail] = whatChanges(r);
  const fixes = issues.slice(0, 2);
  let nextLabel = 'Another drill';
  if (session) {
    nextLabel = session.i < SESSION_LENGTH ? `Next drill (${session.i + 1} of ${SESSION_LENGTH})` : 'See practice summary';
  }
  render(`
    <section class="results">
      <header class="top"><div class="title"><h2>${skill.name}</h2><p>Level ${fmtLevel(before.level)} · ${before.cfg.bpm} BPM</p></div></header>
      <div class="score">
        <b>${pct(s.acc)}</b>
        <div><span>of notes landed</span><p>${praiseFor(s)}</p></div>
      </div>
      <div class="card">
        <h3>Your timing</h3>
        ${dial(before.cfg.window)}
        <p>${timingLine(s)} Each dot is one tap. The bright band is the target.</p>
        <p class="tally">Perfect ${s.perfect} · Good ${s.good} · Early ${s.early} · Late ${s.late} · Missed ${s.miss}${s.wrong ? ` · Wrong pad ${s.wrong}` : ''}${s.extras ? ` · Extra ${s.extras}` : ''}</p>
      </div>
      <div class="card">
        <h3>Where in the bar</h3>
        ${lane(before.cfg.pattern, s.bySlot)}
        <p class="hint">How often you landed each note of the pattern.</p>
      </div>
      <div class="card">
        <h3>${fixes.length ? 'Work on this' : 'Nothing to fix'}</h3>
        ${fixes.length ? fixes.map((f) => `<div class="fix"><h4>${esc(f.title)}</h4><p>${esc(f.text)}</p></div>`).join('')
          : '<p>No clear weakness in this run. Keep this feeling as the speed goes up.</p>'}
      </div>
      <div class="card change ${dir}">
        <h3>${headline}</h3><p>${detail}</p>
        ${unlocked ? `<p class="unlock">New skill unlocked: ${unlocked.name}</p>` : ''}
      </div>
      <div class="actions">
        <button class="primary" data-act="next">${nextLabel}</button>
        <button class="secondary" data-act="again" data-skill="${skill.id}">Try this again</button>
        <button class="ghost" data-act="home">Home</button>
      </div>
    </section>`);
  for (const off of s.offs) addDot(off);
}

function viewSummary() {
  const log = session.log;
  const avg = log.reduce((a, x) => a + x.acc, 0) / log.length;
  const focus = focusAreas(S.profile);
  session = null;
  render(`
    <section class="results">
      <header class="top"><div class="title"><h2>Practice done</h2><p>${log.length} drills</p></div></header>
      <div class="score"><b>${pct(avg)}</b><div><span>average accuracy</span><p>Streak: ${streak()} ${streak() === 1 ? 'day' : 'days'}. A little every day beats one long session.</p></div></div>
      <div class="card"><h3>What you played</h3>
        <ul class="log">${log.map((x) => `<li><span>${x.name}</span><span>${pct(x.acc)}</span><span class="${trendClass(x.from, x.to)}">${fmtLevel(x.from)} → ${fmtLevel(x.to)}</span></li>`).join('')}</ul>
      </div>
      <div class="card"><h3>Next time</h3>
        ${focus.length ? `<p>I will give you more drills for:</p><ul class="focus">${focus.map((f) => `<li>${esc(f.label)}</li>`).join('')}</ul>`
          : '<p>No weak spot stands out. I will keep raising the speed.</p>'}
      </div>
      <div class="actions">
        <button class="primary" data-act="session">Practise again</button>
        <button class="ghost" data-act="home">Home</button>
      </div>
    </section>`);
}

// Warm up on the strongest skill, then let the coach weigh the weak ones.
function nextSkillId() {
  const open = unlockedSkills();
  const candidates = open.map((s, i) => ({ id: s.id, recent: recentAcc(s.id), frontier: i === open.length - 1 }));
  if (session.i === 0) {
    const seen = candidates.filter((c) => c.recent !== null).sort((a, b) => b.recent - a.recent);
    return (seen[0] ?? candidates[0]).id;
  }
  return pickSkill(candidates, focusAreas(S.profile).flatMap((f) => f.skills), session.last);
}

// ---------- sync check ----------

function viewSync() {
  render(`
    <section class="drill">
      <header class="top"><button class="ghost" data-act="home">Back</button>
        <div class="title"><h2>Sync check</h2><p>Measures your phone, not your skill</p></div></header>
      <div class="stage">
        <div class="ready card">
          <p class="goal">You will hear 16 clicks. Tap the pad on every click.</p>
          <p>I use this to learn the delay between your touch and the sound on this phone, then remove it from every score.</p>
          <p class="hint">Do it again if you switch between speaker and earphones.</p>
          <button class="primary" data-act="sync-begin">Start</button>
        </div>
        <div class="live" hidden><p class="phase" id="phase">Tap on every click</p><p class="count" id="count">&nbsp;</p></div>
      </div>
      ${padGrid(['A'])}
    </section>`);
}

function beginSync() {
  const ac = audio.ensure();
  const beat = 60 / 80;
  const t0 = ac.currentTime + 0.6;
  const clicks = Array.from({ length: 16 }, (_, i) => t0 + i * beat);
  const taps = [];
  const stopAudio = audio.schedule(clicks.map((t, i) => ({ t, s: i % 4 ? 'click' : 'clickHi' })));
  $('.ready').hidden = true;
  $('.live').hidden = false;
  onPad = (_, t) => taps.push(t + (S.calib || 0) / 1000); // raw, without the old correction
  const timer = setInterval(() => {
    const left = Math.ceil((clicks.at(-1) - ac.currentTime) / beat);
    $('#count').textContent = Math.max(0, left);
    if (ac.currentTime > clicks.at(-1) + 0.5) done();
  }, 100);
  leave = () => { stopAudio(); clearInterval(timer); };

  function done() {
    const offs = taps
      .map((t) => t - clicks.reduce((best, c) => (Math.abs(t - c) < Math.abs(t - best) ? c : best)))
      .filter((d) => Math.abs(d) < 0.3)
      .sort((a, b) => a - b);
    if (offs.length < 8) {
      return viewMessage('Not enough taps', `I caught ${offs.length} taps near the clicks and need at least 8. Try again and tap on every click.`, 'sync', 'Try again');
    }
    S.calib = Math.round(offs[Math.floor(offs.length / 2)] * 1000);
    save();
    viewMessage('Sync saved', `This phone adds about ${S.calib} ms between your touch and the sound. I now remove that from every score.`, 'home', 'Done');
  }
}

// ---------- progress report ----------

function viewReport() {
  render(`
    <section class="report">
      <header class="top"><button class="ghost" data-act="home">Back</button>
        <div class="title"><h2>Progress report</h2><p>Copy it and paste it to your coach</p></div></header>
      <p>This is a summary of your practice so far. It contains practice numbers${S.name ? ' and your first name' : ''}, nothing else.</p>
      <button class="primary" data-act="copy-report">Copy report</button>
      <p class="hint" id="copied" role="status">&nbsp;</p>
      <label for="report">Report text</label>
      <textarea id="report" readonly rows="16"></textarea>
    </section>`);
  $('#report').value = buildReport(S, streak());
}

async function copyReport() {
  const box = $('#report');
  try {
    await navigator.clipboard.writeText(box.value);
    $('#copied').textContent = 'Copied. Now paste it in your chat.';
  } catch {
    // Clipboard blocked: select the text so it can be copied by hand.
    box.focus();
    box.select();
    $('#copied').textContent = 'Could not copy automatically. The text is selected: press and hold it, then choose Copy.';
  }
}

function viewMessage(title, text, act, label) {
  render(`<section class="welcome"><h1>${title}</h1><p>${text}</p><button class="primary" data-act="${act}">${label}</button></section>`);
}

// ---------- free play ----------

function viewFree() {
  let bpm = 80;
  let timer = null;
  render(`
    <section class="drill">
      <header class="top"><button class="ghost" data-act="home">Back</button>
        <div class="title"><h2>Free play</h2><p>No scoring. Explore the sounds.</p></div></header>
      <div class="stage">
        <div class="metro card">
          <button class="secondary" id="metro">Start click</button>
          <div class="bpm"><button class="ghost" id="slower" aria-label="Slower">−</button><b id="bpm">80 BPM</b><button class="ghost" id="faster" aria-label="Faster">+</button></div>
        </div>
      </div>
      ${padGrid(skillById('fills').pads)}
    </section>`);
  const stop = () => { clearInterval(timer); timer = null; $('#metro').textContent = 'Start click'; };
  const start = () => {
    const ac = audio.ensure();
    let next = ac.currentTime + 0.1;
    let n = 0;
    timer = setInterval(() => {
      while (next < ac.currentTime + 0.15) {
        audio.play(n++ % 4 ? 'click' : 'clickHi', next);
        next += 60 / bpm;
      }
    }, 25);
    $('#metro').textContent = 'Stop click';
  };
  const setBpm = (d) => { bpm = Math.min(160, Math.max(50, bpm + d)); $('#bpm').textContent = `${bpm} BPM`; };
  $('#metro').onclick = () => (timer ? stop() : start());
  $('#slower').onclick = () => setBpm(-5);
  $('#faster').onclick = () => setBpm(5);
  leave = () => clearInterval(timer);
}

// ---------- settings ----------

function viewSettings() {
  render(`
    <section class="welcome">
      <header class="top"><button class="ghost" data-act="home">Back</button><div class="title"><h2>Settings</h2></div></header>
      <label for="name">Your first name</label>
      <input id="name" type="text" maxlength="24" autocomplete="given-name" value="${esc(S.name)}">
      <button class="secondary" data-act="save-name">Save name</button>
      <div class="card">
        <h3>Sync check</h3>
        <p>${S.calib == null ? 'Not done yet.' : `Saved delay for this phone: ${S.calib} ms.`}</p>
        <button class="secondary" data-act="sync">Run sync check</button>
      </div>
      <div class="card">
        <h3>Start over</h3>
        <p>Erases your levels, history and streak on this phone.</p>
        <button class="danger" data-act="reset">Erase my progress</button>
      </div>
    </section>`);
}

// ---------- buttons ----------

const actions = {
  home: viewHome,
  settings: viewSettings,
  report: viewReport,
  'copy-report': copyReport,
  free: viewFree,
  sync: viewSync,
  'sync-begin': beginSync,
  begin: beginDrill,
  quit: () => { session = null; viewHome(); },
  onboard: () => {
    S.name = $('#name').value.trim();
    S.onboarded = true;
    save();
    viewHome();
  },
  'save-name': () => { S.name = $('#name').value.trim(); save(); viewHome(); },
  session: () => {
    session = { i: 0, log: [], last: [] };
    viewDrill(nextSkillId());
  },
  practise: (el) => { session = null; viewDrill(el.dataset.skill); },
  again: (el) => viewDrill(el.dataset.skill),
  next: () => {
    if (!session) return viewHome();
    if (session.i >= SESSION_LENGTH) return viewSummary();
    viewDrill(nextSkillId());
  },
  reset: (el) => {
    if (el.dataset.armed) { S = fresh(); save(); return viewWelcome(); }
    el.dataset.armed = '1';
    el.textContent = 'Tap again to erase everything';
  },
};

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

if (S.onboarded) viewHome(); else viewWelcome();
