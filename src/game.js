import {
  GAME_ID,
  GAME_TITLE,
  CANVAS,
  LOOP,
  STATES,
  PALETTE,
  VENTS,
  ROTOR_CONFIG,
  INITIAL_STATE,
} from "./config.js";

/**
 * G1099 "Nautilus Commutator" - Phase 01 Core Loop & Abyssal Canvas
 *
 * Exposes `window.gameState` as a stable contract so subsequent phases can
 * safely attach level definitions, gameplay entities, and interrupt handlers.
 */

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const dom = {
  hudState: document.getElementById("hudState"),
  hudLevel: document.getElementById("hudLevel"),
  hudSync: document.getElementById("hudSync"),
  hudHull: document.getElementById("hudHull"),
  hudTime: document.getElementById("hudTime"),
  hudBottom: document.getElementById("hudBottom"),
  overlay: document.getElementById("overlay"),
  overlayEyebrow: document.getElementById("overlayEyebrow"),
  overlayTitle: document.getElementById("overlayTitle"),
  overlaySubtitle: document.getElementById("overlaySubtitle"),
  btnPlay: document.getElementById("btnPlay"),
  btnRestart: document.getElementById("btnRestart"),
};

// Keep logical resolution locked at 1280x720 while honoring devicePixelRatio.
function configureCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(CANVAS.WIDTH * dpr);
  canvas.height = Math.round(CANVAS.HEIGHT * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// ---------- Extensible Global State (window.gameState) ----------
const gameState = {
  id: GAME_ID,
  title: GAME_TITLE,
  width: CANVAS.WIDTH,
  height: CANVAS.HEIGHT,
  mode: STATES.MENU,
  paused: false,
  level: INITIAL_STATE.level,
  maxLevels: INITIAL_STATE.maxLevels,
  sync: INITIAL_STATE.sync,
  hull: INITIAL_STATE.hull,
  score: INITIAL_STATE.score,
  elapsed: INITIAL_STATE.elapsed,
  ambientTime: 0,
  lastDt: 0,
  frameCount: 0,
  runId: 0,

  // Phase 02+ extension slots
  levels: [],
  interrupts: [],
  activeInterrupt: null,
  hooks: {
    onUpdate: null,
    onRender: null,
    onStateChange: null,
    onRestart: null,
  },

  // Safe state helpers for later phases & automated checks
  setState(nextMode) {
    if (!Object.values(STATES).includes(nextMode)) return false;
    const prev = this.mode;
    this.mode = nextMode;
    this.paused = false;
    syncOverlayUI();
    if (typeof this.hooks.onStateChange === "function") {
      this.hooks.onStateChange(nextMode, prev, this);
    }
    return true;
  },

  restart(autoPlay = true) {
    this.runId += 1;
    this.level = INITIAL_STATE.level;
    this.sync = INITIAL_STATE.sync;
    this.hull = INITIAL_STATE.hull;
    this.score = INITIAL_STATE.score;
    this.elapsed = INITIAL_STATE.elapsed;
    this.paused = false;
    this.activeInterrupt = null;
    resetParticles();
    if (typeof this.hooks.onRestart === "function") {
      this.hooks.onRestart(this);
    }
    this.setState(autoPlay ? STATES.PLAY : STATES.MENU);
  },

  registerInterrupt(interrupt) {
    if (!interrupt || !interrupt.id) return false;
    this.interrupts.push(interrupt);
    return true;
  },

  triggerInterrupt(id) {
    const found = this.interrupts.find((item) => item.id === id) || null;
    this.activeInterrupt = found;
    return found;
  },
};

window.gameState = gameState;

// ---------- Ambient Particles (Vent Bubbles & Deep Snow) ----------
const bubbles = [];
const marineSnow = [];

function createBubble(vent) {
  return {
    x: vent.x + (Math.random() - 0.5) * (vent.width * 0.65),
    y: vent.y - Math.random() * 140,
    r: 1.5 + Math.random() * 4.5,
    vy: 28 + Math.random() * 58 * vent.strength,
    driftAmp: 8 + Math.random() * 18,
    driftFreq: 1.2 + Math.random() * 1.8,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.25 + Math.random() * 0.55,
    ventIndex: VENTS.indexOf(vent),
  };
}

function resetParticles() {
  bubbles.length = 0;
  for (const vent of VENTS) {
    for (let i = 0; i < 14; i++) {
      const b = createBubble(vent);
      b.y = Math.random() * CANVAS.HEIGHT;
      bubbles.push(b);
    }
  }

  marineSnow.length = 0;
  for (let i = 0; i < 65; i++) {
    marineSnow.push({
      x: Math.random() * CANVAS.WIDTH,
      y: Math.random() * CANVAS.HEIGHT,
      r: 0.8 + Math.random() * 1.8,
      vx: -6 + Math.random() * 12,
      vy: 6 + Math.random() * 14,
      alpha: 0.08 + Math.random() * 0.24,
    });
  }
}

// ---------- UI Synchronization ----------
function syncOverlayUI() {
  const mode = gameState.mode;
  dom.hudState.textContent = gameState.paused ? "PAUSE" : mode;
  dom.hudState.dataset.state = mode;
  dom.overlay.dataset.state = mode;

  if (mode === STATES.PLAY) {
    dom.overlay.classList.add("is-hidden");
    dom.hudBottom.hidden = false;
  } else {
    dom.overlay.classList.remove("is-hidden");
    dom.hudBottom.hidden = true;
  }

  if (mode === STATES.MENU) {
    dom.overlayEyebrow.textContent = `${GAME_ID} · TRENCH RIG`;
    dom.overlayTitle.innerHTML = "NAUTILUS<br />COMMUTATOR";
    dom.overlaySubtitle.textContent = "1280×720 · CORE ONLINE";
    dom.btnPlay.textContent = "PLAY";
  } else if (mode === STATES.WIN) {
    dom.overlayEyebrow.textContent = `${GAME_ID} · SYNC LOCKED`;
    dom.overlayTitle.innerHTML = "COMMUTATION<br />COMPLETE";
    dom.overlaySubtitle.textContent = `TIME ${gameState.elapsed.toFixed(1)}s · HULL ${Math.round(gameState.hull)}%`;
    dom.btnPlay.textContent = "PLAY AGAIN";
  } else if (mode === STATES.LOSE) {
    dom.overlayEyebrow.textContent = `${GAME_ID} · BREACH`;
    dom.overlayTitle.innerHTML = "PRESSURE<br />FAILURE";
    dom.overlaySubtitle.textContent = `SYNC ${Math.round(gameState.sync)}% · R TO RETRY`;
    dom.btnPlay.textContent = "RETRY";
  }
}

function updateHUD() {
  dom.hudLevel.textContent = `L${String(gameState.level).padStart(2, "0")}`;
  dom.hudSync.textContent = `${Math.round(gameState.sync)}%`;
  dom.hudHull.textContent = `${Math.round(gameState.hull)}%`;
  dom.hudTime.textContent = `${gameState.elapsed.toFixed(1).padStart(4, "0")}s`;
  dom.hudState.textContent = gameState.paused ? "PAUSE" : gameState.mode;
}

// ---------- Simulation Update (clamped dt <= 0.05s) ----------
function update(dt) {
  gameState.ambientTime += dt;
  gameState.lastDt = dt;
  gameState.frameCount += 1;

  // Update rising bioluminescent vent bubbles
  for (let i = 0; i < bubbles.length; i++) {
    const b = bubbles[i];
    b.y -= b.vy * dt;
    b.phase += b.driftFreq * dt;
    if (b.y < -20) {
      const vent = VENTS[b.ventIndex];
      b.x = vent.x + (Math.random() - 0.5) * (vent.width * 0.65);
      b.y = vent.y - 8;
      b.vy = 28 + Math.random() * 58 * vent.strength;
      b.alpha = 0.25 + Math.random() * 0.55;
    }
  }

  // Update drifting marine snow
  for (let i = 0; i < marineSnow.length; i++) {
    const s = marineSnow[i];
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    if (s.y > CANVAS.HEIGHT + 6) {
      s.y = -6;
      s.x = Math.random() * CANVAS.WIDTH;
    }
    if (s.x < -6) s.x = CANVAS.WIDTH + 6;
    if (s.x > CANVAS.WIDTH + 6) s.x = -6;
  }

  if (gameState.mode === STATES.PLAY && !gameState.paused) {
    gameState.elapsed += dt;
    if (typeof gameState.hooks.onUpdate === "function") {
      gameState.hooks.onUpdate(dt, gameState);
    }
  }
}

// ---------- Rendering ----------
function drawAbyssalBackdrop(t) {
  const bg = ctx.createLinearGradient(0, 0, 0, CANVAS.HEIGHT);
  bg.addColorStop(0, PALETTE.abyssTop);
  bg.addColorStop(0.52, PALETTE.abyssMid);
  bg.addColorStop(1, PALETTE.abyssBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CANVAS.WIDTH, CANVAS.HEIGHT);

  // Subtle volumetric light shafts from above
  ctx.save();
  for (let i = 0; i < 4; i++) {
    const sway = Math.sin(t * 0.22 + i * 1.6) * 28;
    const x = 180 + i * 310 + sway;
    const shaft = ctx.createLinearGradient(x, 0, x + 90, CANVAS.HEIGHT * 0.8);
    shaft.addColorStop(0, "rgba(46, 242, 255, 0.045)");
    shaft.addColorStop(0.55, "rgba(22, 120, 148, 0.02)");
    shaft.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = shaft;
    ctx.beginPath();
    ctx.moveTo(x - 40, 0);
    ctx.lineTo(x + 80, 0);
    ctx.lineTo(x + 220, CANVAS.HEIGHT * 0.85);
    ctx.lineTo(x - 10, CANVAS.HEIGHT * 0.85);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Far trench canyon silhouette walls
  ctx.fillStyle = PALETTE.ridgeFar;
  ctx.beginPath();
  ctx.moveTo(0, 180);
  ctx.lineTo(130, 290);
  ctx.lineTo(195, 455);
  ctx.lineTo(310, 560);
  ctx.lineTo(490, 625);
  ctx.lineTo(790, 625);
  ctx.lineTo(980, 550);
  ctx.lineTo(1090, 445);
  ctx.lineTo(1165, 280);
  ctx.lineTo(1280, 165);
  ctx.lineTo(1280, CANVAS.HEIGHT);
  ctx.lineTo(0, CANVAS.HEIGHT);
  ctx.closePath();
  ctx.fill();

  // Near jagged trench floor
  ctx.fillStyle = PALETTE.ridgeNear;
  ctx.beginPath();
  ctx.moveTo(0, 585);
  ctx.lineTo(120, 620);
  ctx.lineTo(255, 650);
  ctx.lineTo(380, 635);
  ctx.lineTo(540, 678);
  ctx.lineTo(740, 678);
  ctx.lineTo(900, 632);
  ctx.lineTo(1025, 654);
  ctx.lineTo(1170, 616);
  ctx.lineTo(1280, 580);
  ctx.lineTo(1280, CANVAS.HEIGHT);
  ctx.lineTo(0, CANVAS.HEIGHT);
  ctx.closePath();
  ctx.fill();
}

function drawBioluminescentVents(t) {
  ctx.save();
  for (const vent of VENTS) {
    const pulse = 0.86 + Math.sin(t * 2.1 + vent.phase) * 0.14;
    const plumeH = vent.height * pulse;

    // Rising cyan thermal plume
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const plume = ctx.createRadialGradient(
      vent.x,
      vent.y - 10,
      6,
      vent.x,
      vent.y - plumeH * 0.36,
      plumeH * 0.62
    );
    plume.addColorStop(0, "rgba(106, 255, 255, 0.42)");
    plume.addColorStop(0.28, "rgba(46, 242, 255, 0.18)");
    plume.addColorStop(0.7, "rgba(10, 140, 166, 0.05)");
    plume.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = plume;
    ctx.beginPath();
    ctx.ellipse(vent.x, vent.y - plumeH * 0.25, vent.width * 1.15, plumeH * 0.58, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Basalt vent chimney
    ctx.fillStyle = "#081520";
    ctx.beginPath();
    ctx.moveTo(vent.x - vent.width * 0.72, CANVAS.HEIGHT);
    ctx.lineTo(vent.x - vent.width * 0.42, vent.y - 26);
    ctx.lineTo(vent.x - vent.width * 0.24, vent.y - 34);
    ctx.lineTo(vent.x + vent.width * 0.24, vent.y - 34);
    ctx.lineTo(vent.x + vent.width * 0.44, vent.y - 24);
    ctx.lineTo(vent.x + vent.width * 0.74, CANVAS.HEIGHT);
    ctx.closePath();
    ctx.fill();

    // Glowing cyan vent lip
    ctx.save();
    ctx.shadowColor = PALETTE.cyan;
    ctx.shadowBlur = 18;
    ctx.fillStyle = PALETTE.cyanCore;
    ctx.beginPath();
    ctx.ellipse(vent.x, vent.y - 33, vent.width * 0.24, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Rising vent bubbles
  for (const b of bubbles) {
    const x = b.x + Math.sin(b.phase) * b.driftAmp;
    ctx.beginPath();
    ctx.arc(x, b.y, b.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(110, 250, 255, ${b.alpha * 0.3})`;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = `rgba(180, 255, 255, ${b.alpha * 0.65})`;
    ctx.stroke();
  }
  ctx.restore();
}

function drawMarineSnow() {
  ctx.save();
  for (const s of marineSnow) {
    ctx.fillStyle = `rgba(195, 240, 250, ${s.alpha})`;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawCopperRotorRing(cx, cy, ring, angle, speedBoost) {
  const { radius, teeth, thickness } = ring;
  const toothOuter = radius + thickness * 0.78;
  const toothInner = radius - thickness * 0.5;
  const step = (Math.PI * 2) / teeth;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  // Subtle warm copper aura
  ctx.shadowColor = speedBoost > 1 ? "rgba(255, 184, 108, 0.55)" : "rgba(232, 141, 72, 0.38)";
  ctx.shadowBlur = speedBoost > 1 ? 24 : 16;

  // Metallic ring gradient
  const grad = ctx.createLinearGradient(-radius, -radius, radius, radius);
  grad.addColorStop(0, PALETTE.copperBright);
  grad.addColorStop(0.35, PALETTE.copper);
  grad.addColorStop(0.7, PALETTE.copperMid);
  grad.addColorStop(1, PALETTE.copperDark);

  ctx.fillStyle = grad;
  ctx.beginPath();
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.22;
    const a2 = a0 + step * 0.48;
    const a3 = a0 + step * 0.7;
    if (i === 0) ctx.moveTo(Math.cos(a0) * radius, Math.sin(a0) * radius);
    ctx.lineTo(Math.cos(a1) * toothOuter, Math.sin(a1) * toothOuter);
    ctx.lineTo(Math.cos(a2) * toothOuter, Math.sin(a2) * toothOuter);
    ctx.lineTo(Math.cos(a3) * radius, Math.sin(a3) * radius);
    ctx.arc(0, 0, radius, a3, (i + 1) * step);
  }
  ctx.closePath();

  // Inner cutout via even-odd rule
  ctx.moveTo(toothInner, 0);
  ctx.arc(0, 0, toothInner, 0, Math.PI * 2, true);
  ctx.fill("evenodd");

  // Crisp inner highlight bezel
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = "rgba(255, 224, 178, 0.5)";
  ctx.beginPath();
  ctx.arc(0, 0, radius - 1, 0, Math.PI * 2);
  ctx.stroke();

  // Glowing cyan commutator slots
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = "rgba(46, 242, 255, 0.78)";
  ctx.shadowColor = PALETTE.cyan;
  ctx.shadowBlur = 10;
  for (let i = 0; i < teeth; i++) {
    const a = i * step + step * 0.35;
    const r0 = toothInner + 4;
    const r1 = radius - 3;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    ctx.stroke();
  }

  ctx.restore();
}

function drawNautilusCommutator(t) {
  const { centerX: cx, centerY: cy, rings, satelliteCount, satelliteOrbit } = ROTOR_CONFIG;
  const speedBoost = gameState.mode === STATES.PLAY && !gameState.paused ? 1.55 : 0.75;

  // Ambient halo behind core assembly
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  const halo = ctx.createRadialGradient(cx, cy, 24, cx, cy, 320);
  halo.addColorStop(0, "rgba(232, 141, 72, 0.24)");
  halo.addColorStop(0.45, "rgba(46, 242, 255, 0.14)");
  halo.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, 320, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Outer brass orbital guide ring
  ctx.save();
  ctx.strokeStyle = "rgba(217, 176, 102, 0.2)";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([10, 14]);
  ctx.beginPath();
  ctx.arc(cx, cy, satelliteOrbit, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Satellite copper brush nodes
  for (let i = 0; i < satelliteCount; i++) {
    const a = t * 0.16 * speedBoost + (i * Math.PI * 2) / satelliteCount;
    const sx = cx + Math.cos(a) * satelliteOrbit;
    const sy = cy + Math.sin(a) * satelliteOrbit;

    // Conduit beam to rotor
    ctx.strokeStyle = "rgba(46, 242, 255, 0.22)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 215, cy + Math.sin(a) * 215);
    ctx.lineTo(sx, sy);
    ctx.stroke();

    ctx.fillStyle = PALETTE.copperMid;
    ctx.strokeStyle = PALETTE.copperBright;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = PALETTE.cyanCore;
    ctx.shadowColor = PALETTE.cyan;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  ctx.restore();

  // Concentric rotating copper commutator rings
  for (const ring of rings) {
    drawCopperRotorRing(cx, cy, ring, t * ring.speed * speedBoost, speedBoost);
  }

  // Central Nautilus spiral core
  ctx.save();
  ctx.translate(cx, cy);
  const coreGlow = ctx.createRadialGradient(0, 0, 4, 0, 0, 62);
  coreGlow.addColorStop(0, PALETTE.cyanCore);
  coreGlow.addColorStop(0.45, "rgba(46, 242, 255, 0.52)");
  coreGlow.addColorStop(1, "rgba(10, 140, 166, 0)");
  ctx.fillStyle = coreGlow;
  ctx.beginPath();
  ctx.arc(0, 0, 62, 0, Math.PI * 2);
  ctx.fill();

  // Inner copper housing
  ctx.strokeStyle = PALETTE.copperBright;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 50, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle logarithmic Nautilus spiral arc
  ctx.rotate(t * 0.35 * speedBoost);
  ctx.strokeStyle = "rgba(255, 245, 228, 0.9)";
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (let i = 0; i <= 54; i++) {
    const theta = i * 0.22;
    const r = 3 + i * 0.78;
    const x = Math.cos(theta) * r;
    const y = Math.sin(theta) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

function drawVignette() {
  const vig = ctx.createRadialGradient(
    CANVAS.WIDTH * 0.5,
    CANVAS.HEIGHT * 0.5,
    CANVAS.HEIGHT * 0.35,
    CANVAS.WIDTH * 0.5,
    CANVAS.HEIGHT * 0.5,
    CANVAS.WIDTH * 0.65
  );
  vig.addColorStop(0, "rgba(0, 0, 0, 0)");
  vig.addColorStop(1, "rgba(0, 4, 10, 0.56)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, CANVAS.WIDTH, CANVAS.HEIGHT);
}

function render() {
  const t = gameState.ambientTime;
  drawAbyssalBackdrop(t);
  drawBioluminescentVents(t);
  drawNautilusCommutator(t);
  drawMarineSnow();

  if (typeof gameState.hooks.onRender === "function") {
    gameState.hooks.onRender(ctx, gameState);
  }

  drawVignette();
}

// ---------- Main Loop (clamped dt <= 0.05s) ----------
let lastTimestamp = 0;

function frame(timestamp) {
  if (lastTimestamp === 0) lastTimestamp = timestamp;
  const rawDt = (timestamp - lastTimestamp) / 1000;
  lastTimestamp = timestamp;
  const dt = Math.min(Math.max(rawDt, 0), LOOP.MAX_DT);

  update(dt);
  render();
  updateHUD();

  requestAnimationFrame(frame);
}

// ---------- Input Wiring ----------
dom.btnPlay.addEventListener("click", () => {
  if (gameState.mode === STATES.MENU) {
    gameState.setState(STATES.PLAY);
  } else {
    gameState.restart(true);
  }
});

dom.btnRestart.addEventListener("click", () => {
  gameState.restart(true);
});

window.addEventListener("keydown", (event) => {
  if (event.repeat) return;
  const key = event.key.toLowerCase();

  if (key === "r") {
    gameState.restart(true);
  } else if (key === "p" && gameState.mode === STATES.PLAY) {
    gameState.paused = !gameState.paused;
    syncOverlayUI();
  } else if ((key === "enter" || key === " ") && gameState.mode !== STATES.PLAY) {
    event.preventDefault();
    if (gameState.mode === STATES.MENU) {
      gameState.setState(STATES.PLAY);
    } else {
      gameState.restart(true);
    }
  }
});

window.addEventListener("resize", configureCanvas);

// ---------- Boot ----------
configureCanvas();
resetParticles();
syncOverlayUI();
updateHUD();
requestAnimationFrame(frame);
