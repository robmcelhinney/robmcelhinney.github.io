'use strict';

const $ = (id) => document.getElementById(id);
const canvas = $('court');
const ctx = canvas.getContext('2d');
const colors = ['#70f8ef', '#ffae76'];
const rgba = ['112,248,239', '255,174,118'];
const width = 960;
const portalRailInset = 301;
const cyanStartingPortalY = 174;
const height = 500;
const topWall = 54;
const bottomWall = 446;
const paddleHalf = 45;
const gateHalf = 36;
const ballRadius = 7;
const keyboardPaddleSpeed = 900;
const keyboardPortalSpeed = 850;
const maxPaddleSpin = 494 / 1600;
const keys = new Set();
const pointers = new Map();
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const mix = (a, b, t) => a + (b - a) * t;
const pilots = [0, 1].map((side) => ({
  side, paddleX: side ? 908 : 52, gateX: side ? width - portalRailInset : portalRailInset,
  paddle: 250, gate: side ? 326 : cyanStartingPortalY, velocity: 0, pulse: 0, hit: 0,
  targetPaddle: null, targetGate: null,
}));
const readPreference = (name) => {
  try { return localStorage.getItem(name) === 'on'; } catch { return false; }
};
const savePreference = (name, value) => {
  try { localStorage.setItem(name, value ? 'on' : 'off'); } catch {}
};

let mode = 'menu';
let duo = false;
let scores = [0, 0];
let rally = 0;
let warps = 0;
let ball;
let serveTimer = 0;
let serveSide = 0;
let announcementTimer = 0;
let clock = 0;
let canvasWidth = 0;
let canvasHeight = 0;
let pixelRatio = 1;
let sound = readPreference('riftSound');
let tilt = readPreference('riftTilt');
let viewBlend = tilt ? 1 : 0;
let audio;
let nextAiPlan = 0;
let aiPaddle = 250;
let aiGate = 326;
let effects = [];
let trail = [];
let bridge;
let warpLabel;
let impact = 0;

function updateSettings() {
  $('view').setAttribute('aria-pressed', String(tilt));
  $('view').setAttribute('aria-label', tilt ? 'Switch to 2D view' : 'Switch to 3D view');
  $('view-label').textContent = tilt ? '3D VIEW' : '2D VIEW';
  $('sound').setAttribute('aria-pressed', String(sound));
  $('sound').setAttribute('aria-label', sound ? 'Turn sound off' : 'Turn sound on');
  $('sound-label').textContent = sound ? 'SFX ON' : 'SFX OFF';
  $('sound-icon').textContent = sound ? '◖))' : '◖×';
}

function unlockAudio() {
  if (!sound) return;
  try {
    audio ||= new window.AudioContext();
    if (audio.state === 'suspended') audio.resume().catch(() => {});
  } catch {}
}

function playSound(kind, side = 0) {
  if (!sound || !audio || audio.state !== 'running') return;
  const presets = {
    serve: ['sine', 230, 410, .12, .10],
    bat: ['triangle', 260 + side * 84, 155, .13, .11],
    rail: ['sine', 460, 275, .075, .065],
    warp: ['triangle', side ? 780 : 440, side ? 220 : 1060, .27, .14],
    score: ['triangle', 294, 588, .3, .13],
    win: ['sine', 392, 784, .43, .16],
  };
  const [wave, low, high, len, volume] = presets[kind];
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  const now = audio.currentTime;
  osc.type = wave;
  osc.frequency.setValueAtTime(low, now);
  osc.frequency.exponentialRampToValueAtTime(high, now + len * .7);
  gain.gain.setValueAtTime(.001, now);
  gain.gain.linearRampToValueAtTime(volume, now + .015);
  gain.gain.exponentialRampToValueAtTime(.001, now + len);
  if (audio.createStereoPanner) {
    const pan = audio.createStereoPanner();
    pan.pan.value = side ? .37 : -.37;
    osc.connect(gain).connect(pan).connect(audio.destination);
  } else {
    osc.connect(gain).connect(audio.destination);
  }
  osc.start(now);
  osc.stop(now + len + .02);
}

function statUpdate() {
  $('score1').textContent = scores[0];
  $('score2').textContent = scores[1];
  $('rally').textContent = String(rally).padStart(2, '0');
  $('warps').textContent = String(warps).padStart(2, '0');
}

function announce(message, duration = 0, color = '#eeeefe') {
  $('announcement').textContent = message;
  $('announcement').style.color = color;
  announcementTimer = duration;
}

function showMenu(panel, winner) {
  const compact = panel !== 'menu';
  $('overlay').hidden = false;
  $('title').classList.toggle('compact', compact);
  $('title').innerHTML = panel === 'menu' ? '<span>RIFT</span><em>VOLLEY</em>' :
    panel === 'paused' ? '<span>PAUSED</span>' :
      '<span>' + (winner ? 'AMBER' : 'CYAN') + '</span><em>WINS</em>';
  $('title').style.setProperty('--cyan', panel === 'over' ? colors[winner] : '');
  $('kicker').innerHTML = '<span></span>' + (panel === 'over' ? scores.join(' – ') + ' · FINAL SCORE' : 'PORTAL PONG') + '<span></span>';
  $('subtitle').textContent = panel === 'menu' ? 'Two paddles. Two portals. One ball.' :
    panel === 'paused' ? 'Ready when you are.' :
      warps + (warps === 1 ? ' warp' : ' warps') + ' this match.';
  $('start').innerHTML = (panel === 'menu' ? 'PLAY SOLO' : panel === 'paused' ? 'RESUME' : 'REMATCH') + ' <b aria-hidden="true">↗</b>';
  $('duo').textContent = panel === 'menu' ? '2 PLAYERS' : 'MAIN MENU';
  $('menu-hint').textContent = panel === 'menu' ? 'LOCAL MULTIPLAYER · SHARED SCREEN' : '';
  if (compact) $('start').focus({ preventScroll: true });
}

function courtFocus() {
  canvas.tabIndex = -1;
  canvas.focus({ preventScroll: true });
}

function startMatch(twoPlayers) {
  unlockAudio();
  duo = twoPlayers;
  document.body.dataset.duo = String(duo);
  $('opponent').textContent = duo ? 'PLAYER 2' : 'CPU';
  scores = [0, 0];
  warps = 0;
  serveSide = 0;
  nextAiPlan = 0;
  effects = [];
  bridge = null;
  warpLabel = null;
  impact = 0;
  pilots.forEach((p) => {
    p.paddle = 250;
    p.gate = p.side ? 326 : cyanStartingPortalY;
    p.velocity = p.pulse = p.hit = 0;
    p.targetPaddle = p.targetGate = null;
  });
  keys.clear();
  pointers.clear();
  mode = 'play';
  $('overlay').hidden = true;
  $('pause').disabled = false;
  $('pause').innerHTML = 'PAUSE <kbd>ESC</kbd>';
  courtFocus();
  prepareServe(1.04, 'GET READY');
}

function prepareServe(duration, message, tint) {
  ball = { x: width / 2, y: height / 2, vx: 0, vy: 0, lock: 0, glow: 0, tint: -1 };
  rally = 0;
  trail = [];
  serveTimer = duration;
  statUpdate();
  announce(message, duration, tint);
}

function togglePause() {
  if (mode === 'play') {
    mode = 'paused';
    keys.clear();
    pointers.clear();
    $('pause').innerHTML = 'RESUME <kbd>ESC</kbd>';
    showMenu('paused');
  } else if (mode === 'paused') {
    mode = 'play';
    $('overlay').hidden = true;
    $('pause').innerHTML = 'PAUSE <kbd>ESC</kbd>';
    courtFocus();
  }
}

function returnToMenu() {
  mode = 'menu';
  ball = null;
  trail = [];
  effects = [];
  bridge = null;
  warpLabel = null;
  impact = 0;
  keys.clear();
  pointers.clear();
  scores = [0, 0];
  rally = warps = 0;
  statUpdate();
  announce('');
  $('opponent').textContent = 'CPU';
  delete document.body.dataset.duo;
  $('pause').disabled = true;
  $('pause').innerHTML = 'PAUSE <kbd>ESC</kbd>';
  showMenu('menu');
  $('start').focus({ preventScroll: true });
}

function scorePoint(side) {
  scores[side] += 1;
  impact = .7;
  spray(clamp(ball.x, 9, width - 9), ball.y, side, 30);
  if (scores[side] === 7) {
    mode = 'over';
    statUpdate();
    announce('');
    $('pause').disabled = true;
    playSound('win', side);
    showMenu('over', side);
    return;
  }
  playSound('score', side);
  serveSide = 1 - side;
  prepareServe(1.14, (side === 0 ? 'CYAN' : 'AMBER') + ' SCORES', colors[side]);
}

function reflectY(y) {
  const low = topWall + ballRadius;
  const high = bottomWall - ballRadius;
  const span = high - low;
  const offset = ((y - low) % (2 * span) + 2 * span) % (2 * span);
  return low + (offset <= span ? offset : 2 * span - offset);
}

function forecast(destX) {
  return reflectY(ball.y + (destX - ball.x) / ball.vx * ball.vy);
}

function planOpponent() {
  const p = pilots[1];
  if (clock < nextAiPlan) return;
  nextAiPlan = clock + .12 + Math.random() * .08;
  aiPaddle = 250 + Math.sin(clock * 2.1) * 30;
  aiGate = 250 + Math.sin(clock * 1.6 + 1.1) * 113;

  if (ball.vx > 1) {
    const predicted = forecast(p.paddleX);
    aiPaddle = predicted + Math.sin(clock * 13 + rally * 2) * (27 + Math.min(rally, 6) * 2);
    const gateArrival = (p.gateX - ball.x) / ball.vx;
    // The CPU sometimes goes for an interception, leaving equally readable openings.
    if (gateArrival > 0 && gateArrival < .62 && (rally + scores[0] + scores[1]) % 3 !== 0) {
      aiGate = forecast(p.gateX) + Math.sin(clock * 18) * 24;
    }
  } else if (ball.vx < -1 && ball.x > pilots[0].gateX) {
    const other = pilots[0];
    const arrival = (other.gateX - ball.x) / ball.vx;
    if (arrival < .36 && Math.abs(forecast(other.gateX) - other.gate) < gateHalf + 14) {
      aiPaddle = p.gate + Math.sin(clock * 13) * 27;
      aiGate = p.paddle + Math.sin(clock * 5) * 11;
    }
  }
}

const cyanPaddleKeys = [['KeyW'], ['KeyS']];
const cyanPortalKeys = [['KeyQ'], ['KeyE']];
const amberPaddleKeys = [['ArrowUp'], ['ArrowDown']];
const amberPortalKeys = [['ArrowLeft'], ['ArrowRight']];
const soloPortalKeys = [
  ['ArrowUp', 'KeyQ', 'ArrowLeft'],
  ['ArrowDown', 'KeyE', 'ArrowRight'],
];

function axis([up, down]) {
  return Number(down.some((key) => keys.has(key))) - Number(up.some((key) => keys.has(key)));
}

function changePlayers(dt) {
  if (!duo) planOpponent();
  for (const p of pilots) {
    const cpu = p.side === 1 && !duo;
    const prev = p.paddle;
    const padDirection = axis(p.side ? amberPaddleKeys : cyanPaddleKeys);
    const cyanGateKeys = duo ? cyanPortalKeys : soloPortalKeys;
    const gateDirection = axis(p.side ? amberPortalKeys : cyanGateKeys);
    if (padDirection) p.targetPaddle = null;
    if (gateDirection) p.targetGate = null;
    if (cpu) {
      p.paddle += clamp(aiPaddle - p.paddle, -318 * dt, 318 * dt);
      p.gate += clamp(aiGate - p.gate, -241 * dt, 241 * dt);
    } else {
      p.paddle = p.targetPaddle ?? (p.paddle + padDirection * keyboardPaddleSpeed * dt);
      p.gate = p.targetGate ?? (p.gate + gateDirection * keyboardPortalSpeed * dt);
    }
    p.paddle = clamp(p.paddle, topWall + paddleHalf, bottomWall - paddleHalf);
    p.gate = clamp(p.gate, topWall + gateHalf + 5, bottomWall - gateHalf - 5);
    p.velocity = (p.paddle - prev) / dt;
  }
}

function spray(x, y, side, count) {
  if (motion.matches) count = Math.min(count, 8);
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 22 + Math.random() * 162;
    const life = .22 + Math.random() * .39;
    effects.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life, maxLife: life, side, size: 1 + Math.random() * 3 });
  }
}

function warp(entry, enterY) {
  const exit = pilots[1 - entry.side];
  const offset = clamp((enterY - entry.gate) / gateHalf, -1, 1);
  const speed = Math.min(1040, Math.hypot(ball.vx, ball.vy) * 1.12);
  const angle = clamp(Math.atan2(ball.vy, Math.abs(ball.vx)) * .72 - offset * .39, -.92, .92);
  const horizontal = exit.side ? 1 : -1;
  ball.x = exit.gateX + horizontal * 18;
  ball.y = clamp(exit.gate - offset * 22, topWall + ballRadius, bottomWall - ballRadius);
  ball.vx = horizontal * Math.cos(angle) * speed;
  ball.vy = Math.sin(angle) * speed;
  ball.lock = .135;
  ball.glow = .57;
  ball.tint = exit.side;
  entry.pulse = exit.pulse = 1;
  warps += 1;
  rally += 1;
  statUpdate();
  trail = [];
  bridge = { fromX: entry.gateX, fromY: enterY, toX: exit.gateX, toY: ball.y, side: exit.side, life: .34 };
  warpLabel = { x: exit.gateX, y: ball.y - 37, side: exit.side, life: .73 };
  spray(entry.gateX, enterY, entry.side, 16);
  spray(exit.gateX, ball.y, exit.side, 22);
  playSound('warp', exit.side);
}

function simulate(dt) {
  changePlayers(dt);
  if (announcementTimer > 0) {
    announcementTimer -= dt;
    if (announcementTimer <= 0) announce('');
  }
  if (serveTimer > 0) {
    serveTimer -= dt;
    if (serveTimer <= 0) {
      // The opening serve lines up a cyan warp if the player leaves the portal in place.
      const openingAngle = Math.atan2(cyanStartingPortalY - ball.y, ball.x - pilots[0].gateX);
      const angle = scores[0] + scores[1] === 0 ? openingAngle :
        (Math.random() < .5 ? -1 : 1) * (.3 + Math.random() * .46);
      ball.vx = (serveSide ? 1 : -1) * Math.cos(angle) * 470;
      ball.vy = Math.sin(angle) * 470;
      playSound('serve', serveSide);
    }
    return;
  }

  const prevX = ball.x;
  const prevY = ball.y;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.lock = Math.max(0, ball.lock - dt);
  ball.glow = Math.max(0, ball.glow - dt);

  if (ball.y < topWall + ballRadius || ball.y > bottomWall - ballRadius) {
    ball.y = reflectY(ball.y);
    ball.vy *= -1;
    playSound('rail', Number(ball.x > width / 2));
  }
  for (const p of pilots) {
    const gateLeft = Math.min(prevX, ball.x) - ballRadius;
    const gateRight = Math.max(prevX, ball.x) + ballRadius;
    if (!ball.lock && p.gateX >= gateLeft && p.gateX <= gateRight) {
      const t = clamp((p.gateX - prevX) / (ball.x - prevX), 0, 1);
      const atGate = mix(prevY, ball.y, t);
      if (Math.abs(atGate - p.gate) <= gateHalf + 2) {
        warp(p, atGate);
        return;
      }
    }

    const dir = p.side === 0 ? 1 : -1;
    const face = p.paddleX + dir * (ballRadius + 7);
    if (dir * ball.vx < 0 && dir * (prevX - face) >= 0 && dir * (ball.x - face) <= 0) {
      const y = mix(prevY, ball.y, (face - prevX) / (ball.x - prevX));
      if (Math.abs(y - p.paddle) <= paddleHalf + ballRadius) {
        const hit = clamp((y - p.paddle) / paddleHalf, -1, 1);
        const spin = clamp(p.velocity / 1600, -maxPaddleSpin, maxPaddleSpin);
        const angle = clamp(hit * .93 + spin, -1.12, 1.12);
        const speed = Math.min(995, Math.hypot(ball.vx, ball.vy) * 1.072 + 10);
        ball.x = face + dir;
        ball.vx = dir * Math.cos(angle) * speed;
        ball.vy = Math.sin(angle) * speed;
        p.hit = .38;
        rally += 1;
        statUpdate();
        spray(p.paddleX + dir * 8, y, p.side, 9);
        playSound('bat', p.side);
      }
    }
  }
  if (ball.x < -11 || ball.x > width + 11) {
    scorePoint(ball.x < 0 ? 1 : 0);
    return;
  }
  trail.push([ball.x, ball.y]);
  if (trail.length > 22) trail.shift();
}

function tickEffects(dt) {
  if (bridge) {
    bridge.life -= dt;
    if (bridge.life <= 0) bridge = null;
  }
  if (warpLabel) {
    warpLabel.life -= dt;
    if (warpLabel.life <= 0) warpLabel = null;
  }
  impact = Math.max(0, impact - dt);
  for (const p of pilots) {
    p.pulse = Math.max(0, p.pulse - dt * 2.1);
    p.hit = Math.max(0, p.hit - dt);
  }
  effects = effects.filter((particle) => {
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.life -= dt;
    return particle.life > 0;
  });
}

function setPointer(event) {
  const rect = canvas.getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width;
  const screenY = (event.clientY - rect.top) / rect.height;
  const projectedTop = project(0, topWall)[1] / canvasHeight;
  const projectedBottom = project(0, bottomWall)[1] / canvasHeight;
  const y = clamp(mix(topWall, bottomWall, (screenY - projectedTop) / (projectedBottom - projectedTop)), 0, height);
  const held = pointers.get(event.pointerId);
  const side = held?.side ?? Number(duo && x >= .5);
  const outside = x < .25 || x >= .75;
  const target = held?.target ?? ((duo ? outside : x < .5) ? 'targetPaddle' : 'targetGate');
  pointers.set(event.pointerId, { side, target });
  pilots[side][target] = y;
}

$('start').addEventListener('click', () => {
  if (mode === 'paused') togglePause();
  else startMatch(mode === 'over' && duo);
});
$('duo').addEventListener('click', () => {
  if (mode === 'menu') startMatch(true);
  else returnToMenu();
});
$('pause').addEventListener('click', togglePause);
$('view').addEventListener('click', () => {
  tilt = !tilt;
  savePreference('riftTilt', tilt);
  updateSettings();
});
$('sound').addEventListener('click', () => {
  sound = !sound;
  savePreference('riftSound', sound);
  updateSettings();
  unlockAudio();
});
$('help').addEventListener('click', () => {
  if (mode === 'play') togglePause();
  $('instructions').showModal();
});
$('close-help').addEventListener('click', () => $('instructions').close());
$('instructions').addEventListener('click', (event) => {
  if (event.target !== $('instructions')) return;
  const box = event.currentTarget.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) event.currentTarget.close();
});

const gameKeys = new Set(['KeyW', 'KeyS', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
addEventListener('keydown', (event) => {
  if ($('instructions').open || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.code === 'Escape' && (mode === 'play' || mode === 'paused')) {
    event.preventDefault();
    if (!event.repeat) togglePause();
  }
  if (mode === 'play' && gameKeys.has(event.code)) {
    event.preventDefault();
    keys.add(event.code);
  }
});
addEventListener('keyup', (event) => keys.delete(event.code));
addEventListener('blur', () => { keys.clear(); pointers.clear(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && mode === 'play') togglePause();
});
canvas.addEventListener('pointerdown', (event) => {
  if (mode !== 'play' || event.button !== 0) return;
  event.preventDefault();
  canvas.setPointerCapture(event.pointerId);
  setPointer(event);
});
canvas.addEventListener('pointermove', (event) => {
  if (mode === 'play' && pointers.has(event.pointerId)) setPointer(event);
});
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(event, (e) => pointers.delete(e.pointerId));
}

function resize() {
  const rect = canvas.getBoundingClientRect();
  canvasWidth = rect.width;
  canvasHeight = rect.height;
  pixelRatio = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(canvasWidth * pixelRatio));
  canvas.height = Math.max(1, Math.round(canvasHeight * pixelRatio));
}

function project(x, y, z = 0) {
  const u = x / width;
  const v = y / height;
  const perspective = .69 + .25 * v;
  const flatX = .017 + .966 * u;
  const flatY = .015 + .969 * v;
  const angleX = .5 + (u - .5) * perspective;
  const angleY = .10 + .82 * v;
  return [mix(flatX, angleX, viewBlend) * canvasWidth, mix(flatY, angleY, viewBlend) * canvasHeight - z * viewBlend];
}

function line(a, b, color, thickness = 1) {
  ctx.strokeStyle = color;
  ctx.lineWidth = thickness;
  ctx.beginPath();
  ctx.moveTo(...a);
  ctx.lineTo(...b);
  ctx.stroke();
}

function worldLine(x1, y1, x2, y2, color, thickness) {
  line(project(x1, y1), project(x2, y2), color, thickness);
}

function shape(points, fill, stroke, thickness = 1) {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.lineWidth = thickness;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function ellipse(x, y, rx, ry, stroke, thickness = 1, fill) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(.1, rx), Math.max(.1, ry), 0, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.lineWidth = thickness;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function scaledSize(n) {
  return n * clamp(canvasWidth / 870, .68, 1.19);
}

function courtBackground() {
  const backdrop = ctx.createLinearGradient(0, 0, canvasWidth, canvasHeight);
  backdrop.addColorStop(0, '#201a38');
  backdrop.addColorStop(.51, '#161229');
  backdrop.addColorStop(1, '#301a32');
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  const floor = [project(12, topWall), project(948, topWall), project(948, bottomWall), project(12, bottomWall)];
  if (viewBlend > .001) {
    const base = [floor[3], floor[2], [floor[2][0], floor[2][1] + 22 * viewBlend], [floor[3][0], floor[3][1] + 22 * viewBlend]];
    shape(base, '#0d0c20', '#644267');
    line(base[3], base[2], '#bd72ba70', 2);
  }
  const gradient = ctx.createLinearGradient(0, 0, canvasWidth, 0);
  gradient.addColorStop(0, '#172638');
  gradient.addColorStop(.43, '#201833');
  gradient.addColorStop(.57, '#201833');
  gradient.addColorStop(1, '#382032');
  shape(floor, gradient, '#7a5b8590');

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(...floor[0]);
  for (const point of floor.slice(1)) ctx.lineTo(...point);
  ctx.closePath();
  ctx.clip();
  for (let x = 30; x < 955; x += 30) {
    worldLine(x, topWall, x, bottomWall, x % 120 === 0 ? '#b78fdc2c' : '#b48ccb14');
  }
  for (let y = 68; y < 446; y += 26) {
    worldLine(12, y, 948, y, (y - 68) % 104 === 0 ? '#b78fdc2b' : '#b48ccb15');
  }
  for (let i = 0; i < 90; i += 1) {
    const x = 16 + (i * 313.31) % 927;
    const y = topWall + 1 + (i * 41.73) % 390;
    const point = project(x, y);
    const alpha = i % 5 === 0 ? .27 : .10;
    ctx.fillStyle = 'rgba(228,192,255,' + alpha + ')';
    ctx.fillRect(point[0], point[1], i % 6 ? 1 : 2, 1);
  }
  ctx.restore();

  ctx.setLineDash([4, 7]);
  worldLine(480, topWall + 1, 480, bottomWall - 1, '#d2b5eb4b');
  ctx.setLineDash([]);
  const center = project(480, 250);
  const rad = scaledSize(54);
  ellipse(...center, rad, rad * (.95 - viewBlend * .27), '#cc9de842');
  ellipse(...center, rad * .78, rad * (.74 - viewBlend * .23), '#cb98e322');
  for (const p of pilots) {
    const left = p.side === 0;
    const inner = left ? 72 : 888;
    const outer = left ? 12 : 948;
    shape([project(outer, topWall), project(inner, topWall), project(inner, bottomWall), project(outer, bottomWall)],
      'rgba(' + rgba[p.side] + ',.065)');
    worldLine(outer, topWall, outer, bottomWall, 'rgba(' + rgba[p.side] + ',.54)', 1.5);
    for (let y = topWall + 13; y < bottomWall; y += 17) {
      worldLine(outer, y, outer + (left ? 9 : -9), y + 6, 'rgba(' + rgba[p.side] + ',.21)');
    }
    ctx.setLineDash([2, 6]);
    worldLine(p.gateX, topWall + 8, p.gateX, bottomWall - 8, 'rgba(' + rgba[p.side] + ',.42)');
    ctx.setLineDash([]);
    for (const y of [topWall + 8, bottomWall - 8]) {
      worldLine(p.gateX - 6, y, p.gateX + 6, y, 'rgba(' + rgba[p.side] + ',.5)');
    }
  }
  if (impact && !motion.matches) {
    ctx.fillStyle = 'rgba(236,218,255,' + impact * .08 + ')';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  }
}

function drawBackdropPortals() {
  for (const p of pilots) {
    const side = p.side;
    const origin = project(side ? 771 : 189, side ? 260 : 244, 5);
    const h = Math.min(canvasHeight * .30, canvasWidth * .27);
    const w = Math.max(19, h * .40);
    const rgb = rgba[side];
    ctx.save();
    ctx.translate(...origin);
    ctx.rotate(side ? .30 : -.30);
    const ambient = ctx.createRadialGradient(0, 0, w * .4, 0, 0, h * 1.55);
    ambient.addColorStop(0, 'rgba(' + rgb + ',.27)');
    ambient.addColorStop(.51, 'rgba(' + rgb + ',.12)');
    ambient.addColorStop(1, 'rgba(' + rgb + ',0)');
    ctx.fillStyle = ambient;
    ctx.fillRect(-h * 1.55, -h * 1.55, h * 3.1, h * 3.1);
    ellipse(0, 0, w * 1.53, h * 1.06, 'rgba(' + rgb + ',.20)');
    ellipse(0, 0, w * 1.27, h * .93, 'rgba(' + rgb + ',.48)');
    ctx.shadowColor = colors[side];
    ctx.shadowBlur = 24;
    ellipse(0, 0, w, h * .84, colors[side], scaledSize(3), '#101023c8');
    ctx.shadowBlur = 0;
    ellipse(0, 0, w * .87, h * .76, 'rgba(' + rgb + ',.73)', 1);
    for (let i = 0; i < 76; i += 1) {
      const theta = i * 2.39996 + (motion.matches ? 0 : clock * (i % 2 ? .07 : -.09));
      const dist = 1.05 + (i * .271) % 1.15;
      const x = Math.cos(theta) * w * dist;
      const y = Math.sin(theta) * h * dist * .75;
      ctx.fillStyle = 'rgba(' + rgb + ',' + (.15 + (i % 9) * .07) + ')';
      ctx.fillRect(x, y, i % 11 ? 1 : 3, i % 11 ? 1 : 2);
    }
    for (let j = 0; j < 4; j += 1) {
      const theta = j * Math.PI / 2 + (motion.matches ? .3 : clock * .65);
      const x = Math.cos(theta) * w * 1.24;
      const y = Math.sin(theta) * h * .93;
      ellipse(x, y, 2, 2, null, 1, colors[side]);
    }
    ctx.restore();
  }
}

function drawPaddle(p) {
  const { side, paddleX: x, paddle: y } = p;
  const a = project(x, y - paddleHalf, 8);
  const b = project(x, y + paddleHalf, 8);
  const w = scaledSize(11);
  const offset = 9 * viewBlend;
  ctx.lineCap = 'round';
  if (viewBlend > .001) {
    line([a[0] + 3 * viewBlend, a[1] + offset], [b[0] + 3 * viewBlend, b[1] + offset], side ? '#a86156' : '#438d9e', w + 4 * viewBlend);
  }
  ctx.shadowColor = colors[side];
  ctx.shadowBlur = 13 + p.hit * 38;
  line(a, b, colors[side], w);
  ctx.shadowBlur = 0;
  line(a, b, 'rgba(255,255,255,.78)', w * .32);
  ctx.lineCap = 'butt';
}

function drawPortal(p) {
  const { side, gateX: x, gate: y } = p;
  const point = project(x, y, 7);
  const top = project(x, y - gateHalf, 7);
  const bottom = project(x, y + gateHalf, 7);
  const h = (bottom[1] - top[1]) * .5;
  const w = scaledSize(13) + 4 * viewBlend;
  const glow = p.pulse;
  const rgb = rgba[side];
  const color = colors[side];
  ctx.shadowColor = color;
  ctx.shadowBlur = 16 + 18 * glow;
  ellipse(...point, w, h, color, scaledSize(2.6), 'rgba(' + rgb + ',.18)');
  ctx.shadowBlur = 0;
  ellipse(...point, w + 4 + glow * 13, h + 4 + glow * 14, 'rgba(' + rgb + ',' + (.28 + glow * .34) + ')');
  ellipse(...point, w * .67, h * .87, 'rgba(' + rgb + ',.48)', 1, '#0b1025cc');

  const direction = side ? 1 : -1;
  const arrowX = point[0] + direction * (w + scaledSize(12));
  const arrowY = point[1];
  const arrowW = scaledSize(5);
  line([arrowX - direction * arrowW, arrowY - arrowW], [arrowX, arrowY], color, 1.5);
  line([arrowX, arrowY], [arrowX - direction * arrowW, arrowY + arrowW], color, 1.5);
  if (!motion.matches) {
    for (let i = 0; i < 5; i += 1) {
      const angle = clock * 2.6 * direction + i * Math.PI * .4;
      ellipse(point[0] + Math.cos(angle) * (w + 3), point[1] + Math.sin(angle) * (h + 3),
        i % 2 ? 1 : 1.6, 1.6, null, 1, color);
    }
  }
}

function drawWarp() {
  if (!bridge) return;
  const a = project(bridge.fromX, bridge.fromY, 7);
  const b = project(bridge.toX, bridge.toY, 7);
  const gradient = ctx.createLinearGradient(...a, ...b);
  const fade = bridge.life / .34;
  gradient.addColorStop(0, 'rgba(' + rgba[1 - bridge.side] + ',' + fade * .62 + ')');
  gradient.addColorStop(.50, 'rgba(231,210,255,' + fade * .45 + ')');
  gradient.addColorStop(1, 'rgba(' + rgba[bridge.side] + ',' + fade * .62 + ')');
  ctx.strokeStyle = gradient;
  ctx.lineWidth = 1.5 + fade * 2;
  ctx.beginPath();
  ctx.moveTo(...a);
  const bend = 46 * fade;
  ctx.bezierCurveTo(mix(a[0], b[0], .34), a[1] - bend, mix(a[0], b[0], .65), b[1] + bend, ...b);
  ctx.stroke();
}

function drawBall() {
  if (!ball) return;
  const center = project(ball.x, ball.y, 9);
  const r = scaledSize(7);
  const rgb = ball.glow > 0 && ball.tint >= 0 ? rgba[ball.tint] : '224,212,255';
  if (viewBlend > .01) {
    ellipse(...project(ball.x, ball.y), r * 1.15, r * .48, null, 1, 'rgba(0,0,0,' + (.45 * viewBlend) + ')');
  }
  if (trail.length > 2 && !motion.matches) {
    for (let i = 1; i < trail.length; i += 1) {
      const scale = i / trail.length;
      line(project(...trail[i - 1], 9), project(...trail[i], 9),
        'rgba(' + rgb + ',' + scale * scale * .48 + ')', scale * r * 1.15);
    }
  }
  ctx.shadowColor = 'rgb(' + rgb + ')';
  ctx.shadowBlur = 15;
  ellipse(...center, r, r, null, 1, '#faf2ff');
  ctx.shadowBlur = 0;
  ellipse(center[0] - r * .21, center[1] - r * .21, r * .42, r * .42, null, 1, '#ffffff');
  if (serveTimer > 0) {
    const pulse = 1 + (1.14 - serveTimer) * .88;
    ellipse(...center, r * (1 + pulse), r * (1 + pulse), 'rgba(239,225,255,.35)');
  }
}

function render() {
  if (canvasWidth < 1 || canvasHeight < 1) return;
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  courtBackground();
  if (mode === 'menu') {
    drawBackdropPortals();
    return;
  }
  drawWarp();
  for (const p of pilots) {
    drawPortal(p);
    drawPaddle(p);
  }
  for (const particle of effects) {
    const point = project(particle.x, particle.y, 5);
    const r = scaledSize(particle.size);
    ctx.fillStyle = 'rgba(' + rgba[particle.side] + ',' + particle.life / particle.maxLife * .88 + ')';
    ctx.fillRect(point[0], point[1], r, r);
  }
  drawBall();
  if (warpLabel) {
    const point = project(warpLabel.x, warpLabel.y - (1 - warpLabel.life) * 19, 8);
    ctx.font = 'bold ' + scaledSize(12) + 'px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(' + rgba[warpLabel.side] + ',' + Math.min(1, warpLabel.life * 3) + ')';
    ctx.fillText('WARP ↯', ...point);
  }
}

let previousTime;
let accumulator = 0;
const step = 1 / 120;

function frame(timestamp) {
  const dt = previousTime === undefined ? 0 : clamp((timestamp - previousTime) / 1000, 0, .07);
  previousTime = timestamp;
  clock += dt;
  viewBlend = motion.matches ? Number(tilt) : mix(viewBlend, Number(tilt), 1 - Math.exp(-dt * 9));
  if (mode === 'play') {
    accumulator += dt;
    while (accumulator >= step && mode === 'play') {
      simulate(step);
      tickEffects(step);
      accumulator -= step;
    }
  } else {
    accumulator = 0;
    if (mode === 'over') tickEffects(dt);
  }
  render();
  requestAnimationFrame(frame);
}

updateSettings();
new ResizeObserver(resize).observe(canvas);
resize();
requestAnimationFrame(frame);
