'use strict';

const byId = id => document.getElementById(id);
const app = byId('app');
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);
const pilots = ['Team Volt', 'Team Flare'];
const icons = ['ϟ', '✦'];
const mapNames = ['Read the Signals', 'The Brain Makes a Guess', 'Rewrite the Brain', 'Decision Missions', 'Decision Designer'];
const total = levels.reduce((sum, level) => sum + level.draw, 0);
const bankSize = levels.reduce((sum, level) => sum + level.qs.length, 0);
const storageKey = 'decision-lab-duel-v1';
const soundKey = 'decision-lab-sound';
let soundEnabled = true;
let audioContext;
try { soundEnabled = localStorage.getItem(soundKey) !== 'off'; } catch {}

function syncSoundButton() {
  const control = byId('soundBtn');
  control.textContent = soundEnabled ? 'Sound on' : 'Sound off';
  control.setAttribute('aria-pressed', soundEnabled);
}

async function playClick() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!soundEnabled || !AudioContext) return;
  try {
    audioContext ??= new AudioContext();
    if (audioContext.state !== 'running') await audioContext.resume();
    if (!soundEnabled) return;

    const now = audioContext.currentTime;
    const tone = audioContext.createOscillator();
    const volume = audioContext.createGain();
    tone.frequency.setValueAtTime(670, now);
    tone.frequency.exponentialRampToValueAtTime(390, now + 0.045);
    volume.gain.setValueAtTime(0.001, now);
    volume.gain.exponentialRampToValueAtTime(0.09, now + 0.005);
    volume.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    tone.connect(volume);
    volume.connect(audioContext.destination);
    tone.onended = () => {
      tone.disconnect();
      volume.disconnect();
    };
    tone.start(now);
    tone.stop(now + 0.06);
  } catch {
    // If audio is unavailable, keep gameplay available.
  }
}

function shuffled(items) {
  const order = [...items];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

function drawQuestions(history) {
  return levels.map((level, i) => {
    const seen = new Set(history[i]);
    const unseen = shuffled(level.qs.map((_, index) => index).filter(index => !seen.has(index)));
    const repeats = history[i].slice(0, Math.max(0, level.draw - unseen.length));
    return shuffled([...unseen.slice(0, level.draw), ...repeats]);
  });
}

function freshMatch(history = levels.map(() => [])) {
  return {
    screen: 'home', level: 0, question: 0, turn: 0, selected: null, boost: false,
    deck: drawQuestions(history), history, locks: [], rounds: [], story: 0, paths: [], notes: {}, rewrite: '',
    designer: Array(9).fill(''), checks: Array(5).fill(false), designChecked: false,
    exitPlayer: 0, tickets: pilots.map(() => ({choice: null, text: '', checked: false}))
  };
}

let state;
try {
  const saved = sessionStorage.getItem(storageKey);
  if (saved) state = JSON.parse(saved);
  if (state.screen === 'restart') state.screen = 'missions';
  if (state.exitBack === 'restart') state.exitBack = 'missions';
} catch {
  // Private browsing can limit session storage. The game still works in this tab.
}
if (!state || (!state.deck && state.screen === 'home')) state = freshMatch();
if (!state.deck) {
  // Older matches used the first questions in bank order. Keep those exact slots.
  state.deck = levels.map(level => Array.from({length: level.draw}, (_, i) => i));
  const screen = state.screen === 'exit' ? state.exitBack : state.screen;
  const questionOpen = screen === 'quiz' || (screen === 'handoff' && state.turn === 1);
  state.history = state.deck.map((deck, i) => {
    const finished = state.rounds.filter(round => round.level === i).length;
    return deck.slice(0, finished + Number(questionOpen && state.level === i));
  });
}

function save() {
  try { sessionStorage.setItem(storageKey, JSON.stringify(state)); } catch {}
}

const player = i => `<span class="pilot p${i}"><span aria-hidden="true">${icons[i]}</span> ${pilots[i]}</span>`;
const button = (text, action, cls = '') => `<button type="button" class="${cls}" data-act="${action}">${escape(text)}</button>`;
const kicker = text => `<div class="eyebrow">${escape(text)}</div>`;
const heading = (title, label) => `${kicker(label)}<h1 tabindex="-1">${escape(title)}</h1>`;
const tools = content => `<div class="toolbar">${content}</div>`;
const storyImage = i => `<img src="assets/mission-${i + 1}.webp" alt="" width="416" height="416" decoding="async">`;
const questionAt = (level, slot) => levels[level].qs[state.deck[level][slot]];
const isCorrect = (round, i) => round.locks[i].choice === questionAt(round.level, round.question)[2];
const score = (i, rounds = state.rounds) => rounds.reduce((sum, round) => sum + (isCorrect(round, i) ? (round.locks[i].boost ? 2 : 1) : 0), 0);
const boostUsed = i => state.rounds.some(round => round.level === state.level && round.locks[i].boost);
const activePilot = () => (state.rounds.length + state.turn) % 2;
const levelRounds = i => state.rounds.filter(round => round.level === i);
const explored = () => Object.entries(state.notes).filter(([, note]) => note.routes.length);
const forked = () => explored().some(([, note]) => new Set(note.routes.map(route => route.path)).size > 1);
const storyNote = () => state.notes[state.story];

function streak(i) {
  let current = 0;
  let best = 0;
  for (const round of state.rounds) {
    current = isCorrect(round, i) ? current + 1 : 0;
    best = Math.max(best, current);
  }
  return {current, best};
}

function choices(items, action, selected = null) {
  return `<div class="choices">${items.map((item, i) => `
    <button type="button" class="choice" data-act="${action}:${i}" aria-pressed="${selected === i}">
      <span class="letter">${'ABCD'[i]}</span><span>${escape(item)}</span>
    </button>`).join('')}</div>`;
}

function scores() {
  return pilots.map((_, i) => `<div class="score p${i}">${player(i)}<strong>${score(i)}</strong></div>`).join('');
}

function renderHud() {
  const started = state.screen !== 'home';
  const hud = byId('hud');
  hud.hidden = byId('map').hidden = byId('journalBtn').hidden = byId('exitBtn').hidden = !started;
  if (!started) return;
  hud.innerHTML = `${scores()}<div class="round-progress"><span>${state.rounds.length} / ${total} challenges</span><progress aria-label="Duel progress" value="${state.rounds.length}" max="${total}"></progress></div>`;
  const current = {rewrite: 2, finish: 2, missions: 3, story: 3, routes: 3, designer: 4}[state.screen] ?? state.level;
  byId('map').innerHTML = mapNames.map((name, i) => {
    const done = i < 3 ? levelRounds(i).length === levels[i].draw
      : i === 3 ? explored().length >= 3 && forked() : designReady();
    return `<div class="map-stop ${current === i ? 'current' : ''}" ${current === i ? 'aria-current="step"' : ''}>
      <span class="map-number" aria-hidden="true">${done ? '✓' : i + 1}</span><span>${escape(name)}${done ? '<span class="sr"> complete</span>' : ''}</span></div>`;
  }).join('');
}

function home() {
  return `<div class="hero">
    <div class="hero-copy">
      ${heading('The Decision Lab', '2-player challenge')}
      <p>Same dilemma. Two brains. Face off over tricky choices about feelings, snap judgments and what to do next.</p>
      ${button('Start the duel →', 'start', 'primary')}
      <div class="hero-rules"><span>2 players · 1 screen</span><span>${total} of ${bankSize} challenges per match</span><span>No timer</span></div>
    </div>
    <img class="hero-art" src="assets/duel.webp" alt="A mint robot and an orange robot face off across a glowing orb in a futuristic lab" width="1440" height="960">
  </div>
  <section class="launch-guide" aria-label="How to play">
    <article><span class="guide-icon">◈</span><div><h2>Lock in</h2><p>Take turns on the same device. Keep your pick hidden until both players have answered.</p></div></article>
    <article><span class="guide-icon">ϟ</span><div><h2>Play a boost</h2><p>A good call earns 1 point. Once per level, use a boost to earn 2 on that challenge.</p></div></article>
    <article><span class="guide-icon">⑂</span><div><h2>Split the path</h2><p>After the duel, see where different decisions can take the same story.</p></div></article>
  </section>`;
}

function intro() {
  const level = levels[state.level];
  return `<div class="intro-banner stage-${state.level}"><span class="stage-icon" aria-hidden="true">${level.icon}</span>
    <div>${heading(level.title, `Level ${state.level + 1} · ${level.draw} challenges`)}<p>${escape(level.intro)}</p></div></div>
    <div class="note"><strong>Try this example together</strong><p>${escape(level.example.replace(/^Example: /, ''))}</p></div>
    <p class="muted">Both teams get a fresh boost for this level.</p>
    ${button('Get ready →', 'brief', 'primary')}`;
}

function handoff() {
  const i = activePilot();
  return `<div class="handoff p${i}"><span class="medallion" aria-hidden="true">${icons[i]}</span>
    ${heading(`${pilots[i]}, you’re up`, `Challenge ${state.question + 1} of ${levels[state.level].draw}`)}
    <p>${pilots[1 - i]}, look away until it’s your turn.${state.turn ? ' The first answer is locked.' : ''}</p>
    ${button('I’m ready →', 'play', 'primary')}</div>`;
}

function quiz() {
  const i = activePilot();
  const q = questionAt(state.level, state.question);
  const boostControl = boostUsed(i)
    ? '<span class="muted">Boost spent this level</span>'
    : `<button type="button" class="boost" data-act="boost" aria-pressed="${state.boost}">ϟ ${state.boost ? 'Boost on · 2 points if correct' : 'Use boost'}</button>`;
  return `<div class="question-meta">${player(i)}${kicker(`Challenge ${state.question + 1} / ${levels[state.level].draw}`)}</div>
    <h1 class="question" tabindex="-1">${escape(q[0])}</h1>
    ${choices(q[1], 'pick', state.selected)}
    ${tools(`<button type="button" class="primary" data-act="lock" ${state.selected === null ? 'disabled' : ''}>Lock answer →</button>${boostControl}`)}`;
}

function reveal() {
  const round = state.rounds.at(-1);
  const q = questionAt(round.level, round.question);
  const cards = round.locks.map((lock, i) => {
    const correct = isCorrect(round, i);
    const pts = correct ? (lock.boost ? 2 : 1) : 0;
    const run = streak(i).current;
    return `<article class="result-card answer-result ${correct ? 'correct' : 'incorrect'} p${i}">
      <div class="result-top">${player(i)}<span class="points">${pts ? '+' : ''}${pts} ${pts === 1 ? 'point' : 'points'}</span></div>
      <div class="verdict"><span aria-hidden="true">${correct ? '✓' : '✕'}</span> ${correct ? 'Correct' : 'Incorrect'}</div>
      <p><span class="muted">Picked ${'ABCD'[lock.choice]} ·</span> ${escape(q[1][lock.choice])}</p>
      ${lock.boost ? '<small>Boost used</small>' : ''}
      ${run >= 3 ? `<div class="streak">✦ ${run} best-fit picks in a row</div>` : ''}
      </article>`;
  }).join('');
  const last = state.question + 1 === levels[state.level].draw;
  return `${heading('The reveal', `Challenge ${state.question + 1} / ${levels[state.level].draw}`)}
    <div class="versus">${cards}</div>
    <p class="muted">${escape(q[0])}</p>
    <div class="note"><strong>Correct answer ${'ABCD'[q[2]]} · ${escape(q[1][q[2]])}</strong><p>${escape(q[3])}</p></div>
    ${button(last ? 'See level results →' : 'Next challenge →', 'next', 'primary')}`;
}

function checkpoint() {
  const rounds = levelRounds(state.level);
  const points = pilots.map((_, i) => score(i, rounds));
  const leader = points[0] === points[1] ? 'Level tied' : `${pilots[Number(points[1] > points[0])]} takes the level`;
  return `${heading(leader, `Level ${state.level + 1} complete`)}
    <div class="versus">${points.map((p,i) => `<div class="result-card p${i}">${player(i)}<strong class="large-points">${p} <small>points</small></strong></div>`).join('')}</div>
    ${button(state.level === 2 ? 'Try a thought rewrite →' : 'Unlock next level →', 'continue', 'primary')}`;
}

function rewrite() {
  return `${heading('Rewrite one thought', 'Level 3 · Think together')}
    <div class="note">A student makes a mistake in a group project and thinks, “I ruin everything. Nobody will want me in their group again.”</div>
    <label class="field" for="rewrite">Write a thought that sticks to the evidence and gives the character a next step.</label>
    <textarea id="rewrite" data-write="rewrite" maxlength="500" placeholder="One or two sentences…">${escape(state.rewrite)}</textarea>
    <details><summary>Compare with an example</summary><p>I made one mistake. I don’t know what everyone thinks. I can explain what happened and help fix the problem.</p></details>
    ${button('See final duel scores →', 'finish', 'primary')}`;
}

function finish() {
  const scoresTied = score(0) === score(1);
  const title = scoresTied ? 'It’s a tie!' : `${pilots[Number(score(1) > score(0))]} wins the duel!`;
  return `<div class="final-banner">${heading(title, 'Duel complete')}<div class="versus">${scores()}</div></div>
    <p>Next, choose a mission and see how two different decisions change the story. Both players can take any route.</p>
    ${tools(button('Open the mission board →', 'missions', 'primary') + button('Exit ticket', 'exit'))}`;
}

function missionBoard() {
  return `${heading('Decision Missions', 'Level 4 · Branching stories')}
    <p>Pick a case. Each team chooses a route and sees one possible outcome. Try three different cases and take different first choices in one of them.</p>
    <div class="mission-goals"><span>${explored().length >= 3 ? '✓ Three-case goal reached' : `${explored().length} / 3 cases toward your goal`}</span><span>${forked() ? '✓ Different first choices explored' : '↳ Try different first choices in one case'}</span></div>
    <div class="story-grid">${stories.map((story, i) => {
      const count = state.notes[i]?.routes.length ?? 0;
      return `<button type="button" class="story-card" data-act="story:${i}">${storyImage(i)}
        <span class="story-label"><small>${escape(story.tag)}</small><strong>${escape(story.title)}</strong><span>${count} / 6 paths discovered</span></span>
      </button>`;
    }).join('')}</div>
    ${tools(button('Decision Designer →', 'designer', 'primary') + button('Exit ticket', 'exit') + button('Start a new match', 'restart'))}`;
}

function storyPlay() {
  const story = stories[state.story];
  const current = state.paths[state.turn];
  const i = (state.story + state.turn) % 2;
  const path = current ? story.paths[current.path] : null;
  return `<div class="story-banner">${storyImage(state.story)}<div>${heading(story.title, story.tag)}<p>${escape(story.start)}</p></div></div>
    <div class="question-meta">${player(i)}${kicker(path ? 'Decision 2 of 2' : 'Decision 1 of 2')}</div>
    ${path ? `<div class="note"><strong>What might happen next</strong><p>${escape(path[1])}</p></div>` : ''}
    <h2 tabindex="-1" data-focus>${path ? 'What should they do now?' : 'What should they do first?'}</h2>
    ${choices(path ? path[2].map(end => end[0]) : story.paths.map(route => route[0]), path ? 'end' : 'path')}
    ${tools((path ? button('Change first choice', 'undo-path', 'small') : '') + button('Mission board', 'missions', 'small'))}`;
}

function routeCard(story, route) {
  const path = story.paths[route.path];
  const end = path[2][route.end];
  return `<article class="result-card p${route.player}">${player(route.player)}
    <p><strong>First choice</strong> ${escape(path[0])}</p>
    <p><strong>Then</strong> ${escape(path[1])}</p>
    <p><strong>Next choice</strong> ${escape(end[0])}</p>
    <p><strong>Possible outcome</strong> ${escape(end[1])}</p><small>${escape(path[3])}</small></article>`;
}

function routeResults() {
  const story = stories[state.story];
  const note = storyNote();
  const earlier = note.routes.filter(route => !state.paths.some(current => current.path === route.path && current.end === route.end));
  return `${heading('Compare the paths', story.title)}
    <div class="versus">${state.paths.map(route => routeCard(story, route)).join('')}</div>
    <div class="note"><strong>Wellbeing connection</strong><p>${escape(story.link)}</p></div>
    ${earlier.length ? `<details><summary>Review earlier paths</summary><div class="versus">${earlier.map(route => routeCard(story, route)).join('')}</div></details>` : ''}
    <label class="field" for="comparison">Which choice could help now or later? What was outside the character’s control?</label>
    <textarea id="comparison" data-write="comparison" maxlength="450" placeholder="Compare your ideas…">${escape(note.text)}</textarea>
    ${tools(button('Replay this mission →', `story:${state.story}`, 'primary') + button('Mission board', 'missions') + button('Exit ticket', 'exit', 'small'))}`;
}

const designFields = ['What happens to your character?', 'Choice A', 'Possible outcome of A', 'Choice B', 'Possible outcome of B', 'Choice C', 'Possible outcome of C', 'What unexpected challenge comes next?', 'What could the character do now, or who could help?'];
const designChecks = ['All three choices are believable.', 'The outcomes could happen.', 'A new challenge follows the first choice.', 'At least one response respects safety and boundaries.', 'The character can ask for help.'];
const designReady = () => state.designChecked && state.designer.every(text => text.trim()) && state.checks.every(Boolean);

function designer() {
  return `${heading('Decision Designer', 'Level 5 · Build a case')}
    <p>Invent a fictional dilemma together. Start with three plausible choices, then add a twist. Trade roles and have the other player pick a route.</p>
    <details><summary>See an example</summary><p>A character loses a team game. They could blame a teammate (an argument), take a break (calmer, but the game is still lost), or ask the coach for advice (a practice plan). Twist: the coach is busy. Ask when they can talk.</p></details>
    ${designFields.map((prompt, i) => `<label class="field" for="design${i}">${escape(prompt)}</label><textarea id="design${i}" data-write="design:${i}" maxlength="450">${escape(state.designer[i])}</textarea>`).join('')}
    <h2 class="field">Check your case</h2>
    ${designChecks.map((text, i) => `<label class="checkrow"><input type="checkbox" data-check="${i}" ${state.checks[i] ? 'checked' : ''}>${escape(text)}</label>`).join('')}
    <p id="designStatus" role="status">${state.designChecked ? (designReady() ? 'Case complete. Read your choices to your partner and see which route they take.' : 'Add a short idea to each box and review all five checks.') : ''}</p>
    ${tools(button('Check case', 'checkdesign', 'primary') + button('Mission board', 'missions'))}`;
}

function exitTicket() {
  const ticket = state.tickets[state.exitPlayer];
  return `${heading('Show what you know', 'Individual exit ticket')}
    ${tools(pilots.map((name, i) => `<button type="button" data-act="ticket:${i}" aria-pressed="${state.exitPlayer === i}">${escape(name)}</button>`).join(''))}
    <div class="note">A friend walks past Imani without saying hello. Imani thinks, “They must be angry with me.” Imani feels hurt.</div>
    <h2>Which statement is supported by the evidence?</h2>
    ${choices(['The friend noticed Imani but decided to keep walking.', 'The friend walked past. The reason is unknown.', 'The friend was too distracted to notice Imani.'], 'exit-choice', ticket.choice)}
    <label class="field" for="exitText">Give Imani a constructive thought, a possible action and one result that could follow.</label>
    <textarea id="exitText" data-write="exit" maxlength="600" placeholder="Imani could think… This might help Imani feel… Then Imani could…">${escape(ticket.text)}</textarea>
    <div id="exitStatus" role="status">${ticket.checked ? ticketFeedback(ticket) : ''}</div>
    ${tools(button('Check exit ticket', 'checkexit', 'primary') + button('Back to game', 'return'))}`;
}

function ticketFeedback(ticket) {
  if (ticket.choice === null || !ticket.text.trim()) return '<p class="note">Pick a statement and write your explanation first.</p>';
  return `<div class="note"><strong>${ticket.choice === 1 ? '✓ Evidence check passed' : 'Evidence check · try again'}</strong>
    <p>The only known fact is that the friend walked past. Imani could think, “Maybe they did not notice me.” Imani might feel less upset, ask calmly later and learn more. Check that your answer connects a thought, feeling, action and possible result.</p></div>`;
}

function showJournal() {
  const journal = byId('journal');
  journal.innerHTML = `<div class="dialog-head"><h2 id="journalHeading">Field journal</h2><button type="button" id="closeJournal" class="small">Close</button></div>
    <div class="versus">${scores()}</div>
    <p>Best streaks · ${pilots.map((name, i) => `${name} ${streak(i).best}`).join(' · ')}</p>
    ${levels.map((level, i) => {
      const rounds = levelRounds(i);
      return `<details><summary>${escape(level.title)} · ${rounds.length}/${level.draw}</summary>
        <p>${pilots.map((name, k) => `${name} ${score(k, rounds)} points`).join(' · ')}</p>
        ${rounds.length ? `<ol>${rounds.map(round => {
          const q = questionAt(round.level, round.question);
          return `<li><strong>${escape(q[1][q[2]])}</strong><p>${escape(q[3])}</p></li>`;
        }).join('')}</ol>` : ''}</details>`;
    }).join('')}
    <h3>Mission trail</h3><p>${explored().length} of 8 cases · ${forked() ? 'Different first choices explored' : 'Different first choices still to explore'}</p>
    ${explored().map(([i, note]) => `<details><summary>${escape(stories[i].title)} · ${note.routes.length}/6 paths</summary>
      <ul>${note.routes.map(route => {
        const path = stories[i].paths[route.path];
        return `<li>${escape(path[0])} → ${escape(path[2][route.end][0])}</li>`;
      }).join('')}</ul></details>`).join('')}`;
  byId('closeJournal').onclick = () => journal.close();
  journal.showModal();
}

const screens = {
  home, intro, handoff, quiz, reveal, checkpoint, rewrite, finish,
  missions: missionBoard, story: storyPlay, routes: routeResults, designer, exit: exitTicket
};

function render(focus = true, focusSelector = 'h1') {
  renderHud();
  app.className = state.screen === 'home' ? 'home' : 'panel';
  app.innerHTML = screens[state.screen]();
  if (focus) {
    window.scrollTo(0, 0);
    app.querySelector(focusSelector).focus({preventScroll: focusSelector === 'h1'});
  }
}

function lockAnswer() {
  if (state.selected === null) return;
  state.locks[activePilot()] = {choice: state.selected, boost: state.boost};
  state.selected = null;
  state.boost = false;
  if (state.turn === 0) {
    state.turn = 1;
    state.screen = 'handoff';
  } else {
    state.rounds.push({level: state.level, question: state.question, locks: state.locks});
    state.locks = [];
    state.turn = 0;
    state.screen = 'reveal';
  }
}

function finishRoute(end) {
  const route = state.paths[state.turn];
  route.end = end;
  const note = state.notes[state.story] ??= {routes: [], text: ''};
  if (!note.routes.some(entry => entry.path === route.path && entry.end === route.end)) note.routes.push({...route});
  if (state.turn === 0) state.turn = 1;
  else state.screen = 'routes';
}

function openExit() {
  if (state.screen === 'exit') return;
  state.exitBack = state.screen;
  state.screen = 'exit';
  save();
  render();
}

function confirmLeaveMatch() {
  if (state.screen !== 'home') byId('leaveMatch').showModal();
}

function act(action, control) {
  const [name, value] = action.split(':');
  const i = Number(value);
  switch (name) {
    case 'start': state.screen = 'intro'; break;
    case 'brief': state.screen = 'handoff'; break;
    case 'play': {
      const questionIndex = state.deck[state.level][state.question];
      const history = state.history[state.level];
      state.history[state.level] = [...history.filter(index => index !== questionIndex), questionIndex];
      state.screen = 'quiz';
      break;
    }
    case 'pick':
      state.selected = i;
      app.querySelectorAll('[data-act^="pick:"]').forEach(option => option.setAttribute('aria-pressed', option === control));
      app.querySelector('[data-act="lock"]').disabled = false;
      save();
      return;
    case 'boost':
      state.boost = !state.boost;
      control.setAttribute('aria-pressed', state.boost);
      control.textContent = state.boost ? 'ϟ Boost on · 2 points if correct' : 'ϟ Use boost';
      save();
      return;
    case 'lock': lockAnswer(); break;
    case 'next':
      if (state.question + 1 === levels[state.level].draw) state.screen = 'checkpoint';
      else {
        state.question++;
        state.screen = 'handoff';
      }
      break;
    case 'continue':
      if (state.level === 2) state.screen = 'rewrite';
      else {
        state.level++;
        state.question = 0;
        state.screen = 'intro';
      }
      break;
    case 'story':
      state.story = i;
      state.paths = [];
      state.turn = 0;
      state.screen = 'story';
      break;
    case 'path':
      state.paths[state.turn] = {player: (state.story + state.turn) % 2, path: i};
      break;
    case 'undo-path':
      state.paths.pop();
      break;
    case 'end': finishRoute(i); break;
    case 'checkdesign':
      state.designChecked = true;
      save();
      renderHud();
      byId('designStatus').textContent = designReady() ? 'Case complete. Read your choices to your partner and see which route they take.' : 'Add a short idea to each box and review all five checks.';
      return;
    case 'exit': openExit(); return;
    case 'ticket': state.exitPlayer = i; break;
    case 'exit-choice':
      state.tickets[state.exitPlayer].choice = i;
      state.tickets[state.exitPlayer].checked = false;
      byId('exitStatus').replaceChildren();
      app.querySelectorAll('[data-act^="exit-choice:"]').forEach(option => option.setAttribute('aria-pressed', option === control));
      save();
      return;
    case 'checkexit':
      state.tickets[state.exitPlayer].checked = true;
      byId('exitStatus').innerHTML = ticketFeedback(state.tickets[state.exitPlayer]);
      save();
      return;
    case 'return': state.screen = state.exitBack; break;
    case 'restart': confirmLeaveMatch(); return;
    case 'designer':
    case 'finish':
    case 'missions': state.screen = name; break;
    default: return;
  }
  save();
  render(true, state.screen === 'story' && ['path', 'undo-path'].includes(name) ? '[data-focus]' : 'h1');
}

app.addEventListener('click', event => {
  const button = event.target.closest('[data-act]');
  if (button) act(button.dataset.act, button);
});

app.addEventListener('input', event => {
  const input = event.target;
  if (!input.dataset.write) return;
  const [field, index] = input.dataset.write.split(':');
  switch (field) {
    case 'rewrite': state.rewrite = input.value; break;
    case 'comparison': storyNote().text = input.value; break;
    case 'design':
      state.designer[Number(index)] = input.value;
      clearDesignCheck();
      break;
    case 'exit':
      state.tickets[state.exitPlayer].text = input.value;
      state.tickets[state.exitPlayer].checked = false;
      byId('exitStatus').replaceChildren();
      break;
  }
  save();
});

function clearDesignCheck() {
  if (!state.designChecked) return;
  state.designChecked = false;
  byId('designStatus').replaceChildren();
  renderHud();
}

app.addEventListener('change', event => {
  const input = event.target;
  if (input.dataset.check === undefined) return;
  state.checks[Number(input.dataset.check)] = input.checked;
  clearDesignCheck();
  save();
});

byId('helpBtn').onclick = () => byId('help').showModal();
byId('closeHelp').onclick = () => byId('help').close();
byId('journalBtn').onclick = showJournal;
byId('exitBtn').onclick = openExit;
byId('homeBtn').onclick = confirmLeaveMatch;
byId('keepPlaying').onclick = () => byId('leaveMatch').close();
byId('confirmHome').onclick = () => {
  byId('leaveMatch').close();
  state = freshMatch(state.history);
  save();
  render();
};
byId('soundBtn').onclick = () => {
  soundEnabled = !soundEnabled;
  try { localStorage.setItem(soundKey, soundEnabled ? 'on' : 'off'); } catch {}
  syncSoundButton();
  playClick();
};
document.addEventListener('click', event => {
  if (event.target.closest('button:not(:disabled):not(#soundBtn), summary, input[type="checkbox"]')) playClick();
}, {capture: true});
syncSoundButton();
render(false);
