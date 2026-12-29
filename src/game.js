import {
  GAME_ID,
  GAME_TITLE,
  CANVAS,
  LOOP,
  STATES,
  PALETTE,
  VENTS,
  ROTOR_CONFIG,
  FLOW_CONFIG,
  BATTERY_CONFIG,
  DASH_CONFIG,
  LEVELS,
  INITIAL_STATE,
} from "./config.js";

/**
 * G1099 "Nautilus Commutator" - Phase 02 Clean Visuals & Two-Node Rig
 *
 * Layered abyssal trench, hydrothermal vent chimneys, and 1 centered two-node
 * commutator rig with spinning rotor, glowing copper brush contacts, cyan (+)
 * vs. amber (−) polarity arcs, A/D or Click flip controls, and spark arcs.
 */

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const dom = {
  hudState: document.getElementById("hudState"),
  hudLevel: document.getElementById("hudLevel"),
  hudDcFlow: document.getElementById("hudDcFlow"),
  hudDcFill: document.getElementById("hudDcFill"),
  hudFlowPill: document.querySelector(".pill-flow"),
  hudTime: document.getElementById("hudTime"),
  hudSurge: document.getElementById("hudSurge"),
  hudBottom: document.getElementById("hudBottom"),
  overlay: document.getElementById("overlay"),
  overlayEyebrow: document.getElementById("overlayEyebrow"),
  overlayTitle: document.getElementById("overlayTitle"),
  overlaySubtitle: document.getElementById("overlaySubtitle"),
  btnPlay: document.getElementById("btnPlay"),
  btnNextLevel: document.getElementById("btnNextLevel"),
  levelSelect: document.getElementById("levelSelect"),
  btnMute: document.getElementById("btnMute"),
  btnRestart: document.getElementById("btnRestart"),
  batARow: document.getElementById("batARow"),
  batAFill: document.getElementById("batAFill"),
  batAVal: document.getElementById("batAVal"),
  batBRow: document.getElementById("batBRow"),
  batBFill: document.getElementById("batBFill"),
  batBVal: document.getElementById("batBVal"),
};

// Keep logical resolution locked at 1280x720 while honoring devicePixelRatio.
function configureCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(CANVAS.WIDTH * dpr);
  canvas.height = Math.round(CANVAS.HEIGHT * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// ---------- Phase 16: localStorage Progress & Level Select ----------
const STORAGE_KEY = "g1099_nautilus_progress";
const progress = loadProgress();

function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { unlockedMax: 5, levels: {} }; // free-play supported across L1-L5
}

function saveLevelWin(levelId, timeSec, dcFlow, avgBat) {
  const stars = dcFlow >= 75 && avgBat >= 60 ? 3 : dcFlow >= 45 || avgBat >= 35 ? 2 : 1;
  const prev = progress.levels[levelId] || { bestTime: null, stars: 0 };
  progress.levels[levelId] = {
    bestTime: prev.bestTime === null ? timeSec : Math.min(prev.bestTime, timeSec),
    stars: Math.max(prev.stars, stars),
  };
  progress.unlockedMax = Math.max(progress.unlockedMax || 1, Math.min(5, levelId + 1));
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {}
  return stars;
}

function renderLevelSelect() {
  if (!dom.levelSelect) return;
  dom.levelSelect.innerHTML = "";
  for (const lvl of LEVELS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lvl-btn" + (gameState.level === lvl.id ? " is-active" : "");
    const rec = progress.levels[lvl.id];
    const stars = rec ? "★".repeat(rec.stars) + "☆".repeat(3 - rec.stars) : "☆☆☆";
    btn.innerHTML = `<span>L${lvl.id}</span><span class="lvl-stars">${stars}</span>`;
    btn.title = rec && rec.bestTime !== null ? `${lvl.name} · Best ${rec.bestTime.toFixed(1)}s` : lvl.name;
    btn.addEventListener("click", () => {
      gameState.restart(true, lvl.id);
    });
    dom.levelSelect.appendChild(btn);
  }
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
  dcFlow: INITIAL_STATE.dcFlow,
  hull: INITIAL_STATE.hull,
  score: INITIAL_STATE.score,
  elapsed: INITIAL_STATE.elapsed,
  ambientTime: 0,
  lastDt: 0,
  frameCount: 0,
  runId: 0,

  // Phase 02/03 two-node commutator & DC Flow state
  rotorAngle: 0,
  brushPolarity: 1, // +1 => Left Cyan (+), Right Amber (−); -1 => flipped
  aligned: true,
  flipCount: 0,
  flipFlash: 0,
  amberFlash: 0,
  pulsePhase: 0,
  muted: false,

  // Phase 04 dual battery gauge state (clamped 0-100, smoothly interpolated)
  batteryA: BATTERY_CONFIG.initial,
  batteryB: BATTERY_CONFIG.initial,
  batteryATarget: BATTERY_CONFIG.initial,
  batteryBTarget: BATTERY_CONFIG.initial,
  idleTime: 0,
  overheating: false,

  // Phase 06 high-speed ballast dash state
  dashTimer: 0,
  dashCooldown: 0,
  invulnerable: false,
  lowPowerFlash: 0,

  // Phase 08 multi-node rig state (2-node or 3-node at 120-degree intervals)
  nodeShift: 0, // integer offset for Q/E cycling through Pos / Neg / Neutral windows

  setNodes(count) {
    const lvl = getActiveLevel();
    lvl.nodes; // read active
    this.customNodes = count === 3 ? 3 : 2;
    this.nodeShift = 0;
  },

  rotateBrushShift(step) {
    this.nodeShift = (this.nodeShift + step + 3) % 3;
    this.brushPolarity = -this.brushPolarity;
    this.flipCount += 1;
    this.flipFlash = 1;
    this.idleTime = 0;
    spawnFlipSparks();
  },

  // Phase 07 gentle depth gradient & ballast vent (hold S)
  depthPressure: 0, // 0-100% rising from abyssal floor
  venting: false,

  // Phase 09 Arc Flash Interrupt (Level 3)
  arcInterruptTimer: 14,
  lockedNodeIndex: -1,
  lockedNodeTimer: 0,
  inputStunTimer: 0,
  shakeTimer: 0,

  // Phase 11 Vent Surge Pressure Wave Interrupt (Level 4+)
  ventSurgeTimer: 15,
  ventSurgeWarning: 0,
  ventSurgeWaveY: -1,

  // Phase 12 Rotor Reversal (Level 4 Four-Node Array)
  rotorDir: 1,
  reversalTimer: 10,
  reversalWarning: 0,

  // Phase 14 Hydraulic Trench Pistons & explicit lose reason
  pistonOffset: 0,
  loseReason: "",

  // Phase 18 Final Surge Climax (last 20s of Levels 3-5)
  finalSurge: false,
  sonarTickTimer: 0,

  // Extension slots
  levels: LEVELS,
  interrupts: [],
  activeInterrupt: null,
  hooks: {
    onUpdate: null,
    onRender: null,
    onStateChange: null,
    onRestart: null,
  },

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

  restart(autoPlay = true, targetLevel = this.level) {
    this.runId += 1;
    this.level = Math.max(1, Math.min(LEVELS.length, targetLevel));
    this.sync = INITIAL_STATE.sync;
    this.dcFlow = INITIAL_STATE.dcFlow;
    this.hull = INITIAL_STATE.hull;
    this.score = INITIAL_STATE.score;
    this.elapsed = INITIAL_STATE.elapsed;
    this.rotorAngle = 0;
    this.brushPolarity = 1;
    this.aligned = true;
    this.flipCount = 0;
    this.flipFlash = 0;
    this.amberFlash = 0;
    this.pulsePhase = 0;
    this.batteryA = BATTERY_CONFIG.initial;
    this.batteryB = BATTERY_CONFIG.initial;
    this.batteryATarget = BATTERY_CONFIG.initial;
    this.batteryBTarget = BATTERY_CONFIG.initial;
    this.idleTime = 0;
    this.overheating = false;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.invulnerable = false;
    this.lowPowerFlash = 0;
    this.depthPressure = 0;
    this.venting = false;
    this.arcInterruptTimer = 14;
    this.lockedNodeIndex = -1;
    this.lockedNodeTimer = 0;
    this.inputStunTimer = 0;
    this.shakeTimer = 0;
    this.ventSurgeTimer = 15;
    this.ventSurgeWarning = 0;
    this.ventSurgeWaveY = -1;
    this.rotorDir = 1;
    this.reversalTimer = 10;
    this.reversalWarning = 0;
    this.pistonOffset = 0;
    this.loseReason = "";
    this.finalSurge = false;
    this.sonarTickTimer = 0;
    dashTrail.length = 0;
    capacitorOrbs.length = 0;
    orbSpawnTimer = 4.0;
    this.paused = false;
    this.activeInterrupt = null;
    sparkArcs.length = 0;
    resetParticles();
    if (typeof this.hooks.onRestart === "function") {
      this.hooks.onRestart(this);
    }
    this.setState(autoPlay ? STATES.PLAY : STATES.MENU);
  },

  flipPolarity() {
    this.brushPolarity = -this.brushPolarity;
    this.flipCount += 1;
    this.flipFlash = 1;
    this.idleTime = 0;
    audio.unlock();
    audio.playClick();
    spawnFlipSparks();
    spawnSparkBurst(ROTOR_CONFIG.centerX - ROTOR_CONFIG.brushRadius, ROTOR_CONFIG.centerY, this.brushPolarity > 0);
    spawnSparkBurst(ROTOR_CONFIG.centerX + ROTOR_CONFIG.brushRadius, ROTOR_CONFIG.centerY, this.brushPolarity <= 0);
  },

  triggerDash() {
    if (this.mode !== STATES.PLAY || this.paused) return false;
    const totalBattery = this.batteryATarget + this.batteryBTarget;
    if (totalBattery <= 0) {
      this.lowPowerFlash = DASH_CONFIG.lowPowerFlash;
      audio.unlock();
      audio.playAlarm();
      return false;
    }

    // Drain Battery A first, then Battery B
    let remaining = DASH_CONFIG.cost;
    const takeA = Math.min(this.batteryATarget, remaining);
    this.batteryATarget = Math.max(0, this.batteryATarget - takeA);
    remaining -= takeA;
    if (remaining > 0) {
      this.batteryBTarget = Math.max(0, this.batteryBTarget - remaining);
    }
    audio.unlock();
    audio.playDash();
    spawnFloatingPopup(`-${DASH_CONFIG.cost}% BAT`, ROTOR_CONFIG.centerX, ROTOR_CONFIG.centerY - 72, PALETTE.amberCore);

    // Snap brush contacts across nodes with afterimage trail + brief invulnerability
    const { centerX: cx, centerY: cy, brushRadius } = ROTOR_CONFIG;
    const steps = 4;
    for (let i = 0; i < steps; i++) {
      const u = i / (steps - 1);
      const offset = (u - 0.5) * brushRadius * 2;
      dashTrail.push({
        x: cx + offset,
        y: cy,
        life: DASH_CONFIG.trailDuration * (0.55 + 0.45 * (1 - Math.abs(u - 0.5) * 2)),
        maxLife: DASH_CONFIG.trailDuration,
        isCyan: this.brushPolarity > 0,
      });
    }

    this.dashTimer = DASH_CONFIG.duration;
    this.invulnerable = true;
    this.flipPolarity();
    return true;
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

// ---------- Ambient Particles, Flip Sparks, Popups & Dash Trail ----------
const bubbles = [];
const marineSnow = [];
const sparkArcs = [];
const sparkParticles = [];
const floatingPopups = [];
const dashTrail = [];
const capacitorOrbs = [];
const MAX_ORBS = 3;
let orbSpawnTimer = 4.0;

// ---------- Phase 10: Safe Web Audio Synthesizer ----------
const audio = {
  ctx: null,
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) this.ctx = new AudioCtx();
  },
  playClick() {
    if (gameState.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.055);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  },
  playDash() {
    if (gameState.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.14);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  },
  playAlarm() {
    if (gameState.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(220, now);
    gain.gain.setValueAtTime(0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.23);
  },
  playChime() {
    if (gameState.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(780, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.14);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.23);
  },
  playSonarTick() {
    if (gameState.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(1040, now);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  },
};

function spawnFloatingPopup(text, x, y, color) {
  floatingPopups.push({
    text,
    x,
    y,
    vy: -38,
    life: 0.85,
    maxLife: 0.85,
    color,
  });
}

function spawnSparkBurst(x, y, isCyan) {
  for (let i = 0; i < 8; i++) {
    const a = Math.random() * Math.PI * 2;
    const speed = 45 + Math.random() * 110;
    sparkParticles.push({
      x,
      y,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      life: 0.28 + Math.random() * 0.2,
      maxLife: 0.48,
      color: isCyan ? PALETTE.cyanCore : PALETTE.amberCore,
    });
  }
}

function createBubble(vent) {
  return {
    x: vent.x + (Math.random() - 0.5) * (vent.width * 0.6),
    y: vent.y - Math.random() * 140,
    r: 1.5 + Math.random() * 4.0,
    vy: 26 + Math.random() * 52 * vent.strength,
    driftAmp: 7 + Math.random() * 15,
    driftFreq: 1.1 + Math.random() * 1.6,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.22 + Math.random() * 0.48,
    ventIndex: VENTS.indexOf(vent),
  };
}

function resetParticles() {
  bubbles.length = 0;
  for (const vent of VENTS) {
    for (let i = 0; i < 12; i++) {
      const b = createBubble(vent);
      b.y = Math.random() * CANVAS.HEIGHT;
      bubbles.push(b);
    }
  }

  marineSnow.length = 0;
  for (let i = 0; i < 58; i++) {
    marineSnow.push({
      x: Math.random() * CANVAS.WIDTH,
      y: Math.random() * CANVAS.HEIGHT,
      r: 0.8 + Math.random() * 1.6,
      vx: -5 + Math.random() * 10,
      vy: 6 + Math.random() * 12,
      alpha: 0.08 + Math.random() * 0.22,
    });
  }
}

function spawnFlipSparks() {
  const { centerX: cx, centerY: cy, rotorRadius, brushRadius } = ROTOR_CONFIG;
  const sides = [-1, 1];
  for (const side of sides) {
    const polarity = side === -1 ? gameState.brushPolarity : -gameState.brushPolarity;
    const isCyan = polarity > 0;
    sparkArcs.push({
      side,
      x0: cx + side * (brushRadius - 22),
      y0: cy + (Math.random() - 0.5) * 14,
      x1: cx + side * (rotorRadius + 6),
      y1: cy + (Math.random() - 0.5) * 26,
      life: 0.34,
      maxLife: 0.34,
      color: isCyan ? PALETTE.cyanCore : PALETTE.amberCore,
      glow: isCyan ? PALETTE.cyan : PALETTE.amber,
      seed: Math.random() * 100,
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
    dom.overlayEyebrow.textContent = `${GAME_ID} · TWO-NODE RIG`;
    dom.overlayTitle.innerHTML = "NAUTILUS<br />COMMUTATOR";
    dom.overlaySubtitle.textContent = "A / D OR CLICK TO FLIP POLARITY";
    dom.btnPlay.textContent = "PLAY";
    if (dom.btnNextLevel) dom.btnNextLevel.hidden = true;
    if (dom.levelSelect) {
      dom.levelSelect.hidden = false;
      renderLevelSelect();
    }
  } else if (mode === STATES.WIN) {
    const avgBat = (gameState.batteryA + gameState.batteryB) * 0.5;
    const stars = saveLevelWin(gameState.level, gameState.elapsed, gameState.dcFlow, avgBat);
    dom.overlayEyebrow.textContent = `${GAME_ID} · ${"★".repeat(stars)}${"☆".repeat(3 - stars)}`;
    dom.overlayTitle.innerHTML = "COMMUTATION<br />COMPLETE";
    dom.overlaySubtitle.textContent = `TIME ${gameState.elapsed.toFixed(1)}s · DC FLOW ${Math.round(gameState.dcFlow)}%`;
    dom.btnPlay.textContent = "REPLAY";
    if (dom.btnNextLevel) dom.btnNextLevel.hidden = gameState.level >= LEVELS.length;
    if (dom.levelSelect) {
      dom.levelSelect.hidden = false;
      renderLevelSelect();
    }
  } else if (mode === STATES.LOSE) {
    const reason = gameState.loseReason || "FLOW LOST";
    dom.overlayEyebrow.textContent = `${GAME_ID} · ${reason}`;
    dom.overlayTitle.innerHTML = "PRESSURE<br />FAILURE";
    dom.overlaySubtitle.textContent = `${reason} · R TO RETRY`;
    dom.btnPlay.textContent = "RETRY LEVEL";
    if (dom.btnNextLevel) dom.btnNextLevel.hidden = true;
    if (dom.levelSelect) dom.levelSelect.hidden = true;
  }
}

function getActiveLevel() {
  return LEVELS[Math.max(0, Math.min(LEVELS.length - 1, gameState.level - 1))];
}

function updateHUD() {
  const pct = Math.round(Math.max(0, Math.min(100, gameState.dcFlow)));
  dom.hudLevel.textContent = `L${String(gameState.level).padStart(2, "0")}`;
  dom.hudDcFlow.textContent = `${pct}%`;
  if (dom.hudDcFill) {
    dom.hudDcFill.style.width = `${pct}%`;
  }
  dom.hudTime.textContent = `${gameState.elapsed.toFixed(1).padStart(4, "0")}s`;
  if (dom.hudSurge) {
    dom.hudSurge.hidden = !(gameState.mode === STATES.PLAY && gameState.finalSurge);
  }
  dom.hudState.textContent = gameState.paused ? "PAUSE" : gameState.mode;
  if (dom.hudFlowPill) {
    dom.hudFlowPill.dataset.aligned = String(gameState.aligned);
  }
  if (dom.hudBottom && gameState.mode === STATES.PLAY) {
    // 3-second guided hint strip at start of play
    dom.hudBottom.hidden = gameState.elapsed >= 3.0;
  }
  if (dom.btnMute) {
    dom.btnMute.classList.toggle("is-muted", gameState.muted);
    dom.btnMute.setAttribute("aria-pressed", String(gameState.muted));
  }

  // Dual battery gauge HUD (clamped 0-100, warning when < 25%)
  const batA = Math.round(Math.max(0, Math.min(100, gameState.batteryA)));
  const batB = Math.round(Math.max(0, Math.min(100, gameState.batteryB)));
  if (dom.batAFill) dom.batAFill.style.width = `${batA}%`;
  if (dom.batAVal) dom.batAVal.textContent = `${batA}%`;
  if (dom.batARow) dom.batARow.dataset.low = String(batA < BATTERY_CONFIG.lowThreshold);
  if (dom.batBFill) dom.batBFill.style.width = `${batB}%`;
  if (dom.batBVal) dom.batBVal.textContent = `${batB}%`;
  if (dom.batBRow) dom.batBRow.dataset.low = String(batB < BATTERY_CONFIG.lowThreshold);
}

// ---------- Simulation Update (clamped dt <= 0.05s) ----------
function computeAlignment() {
  // Rotor's positive (cyan) half occupies local angle [pi/2, 3pi/2] (left side at angle=0).
  // cos(rotorAngle) > 0 means positive half faces LEFT, negative half faces RIGHT.
  const rotorLeftPolarity = Math.cos(gameState.rotorAngle) >= 0 ? 1 : -1;
  return rotorLeftPolarity === gameState.brushPolarity;
}

function update(dt) {
  gameState.ambientTime += dt;
  gameState.lastDt = dt;
  gameState.frameCount += 1;

  // Decay flip flash, amber arc flash, dash i-frames & LOW POWER badge
  if (gameState.flipFlash > 0) {
    gameState.flipFlash = Math.max(0, gameState.flipFlash - dt * 3.8);
  }
  if (gameState.amberFlash > 0) {
    gameState.amberFlash = Math.max(0, gameState.amberFlash - dt * 1.4);
  }
  if (gameState.dashTimer > 0) {
    gameState.dashTimer = Math.max(0, gameState.dashTimer - dt);
    gameState.invulnerable = gameState.dashTimer > 0;
  } else {
    gameState.invulnerable = false;
  }
  if (gameState.lowPowerFlash > 0) {
    gameState.lowPowerFlash = Math.max(0, gameState.lowPowerFlash - dt);
  }
  for (let i = dashTrail.length - 1; i >= 0; i--) {
    dashTrail[i].life -= dt;
    if (dashTrail[i].life <= 0) dashTrail.splice(i, 1);
  }
  for (let i = sparkParticles.length - 1; i >= 0; i--) {
    const p = sparkParticles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    if (p.life <= 0) sparkParticles.splice(i, 1);
  }
  for (let i = floatingPopups.length - 1; i >= 0; i--) {
    const f = floatingPopups[i];
    f.y += f.vy * dt;
    f.life -= dt;
    if (f.life <= 0) floatingPopups.splice(i, 1);
  }

  // Update spark arcs
  for (let i = sparkArcs.length - 1; i >= 0; i--) {
    sparkArcs[i].life -= dt;
    if (sparkArcs[i].life <= 0) sparkArcs.splice(i, 1);
  }

  // Update rising hydrothermal vent bubbles
  for (let i = 0; i < bubbles.length; i++) {
    const b = bubbles[i];
    b.y -= b.vy * dt;
    b.phase += b.driftFreq * dt;
    if (b.y < -20) {
      const vent = VENTS[b.ventIndex];
      b.x = vent.x + (Math.random() - 0.5) * (vent.width * 0.6);
      b.y = vent.y - 8;
      b.vy = 26 + Math.random() * 52 * vent.strength;
      b.alpha = 0.22 + Math.random() * 0.48;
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

  // Spin rotor gently in menu, guided Level 1 config in play
  if (gameState.mode === STATES.PLAY && !gameState.paused) {
    const lvl = getActiveLevel();
    gameState.elapsed += dt;
    gameState.idleTime += dt;
    // Phase 18: Final Surge Climax (last 20s of Levels 3-5)
    gameState.finalSurge = lvl.id >= 3 && lvl.targetTime - gameState.elapsed <= 20;
    const surgeMult = gameState.finalSurge ? 1.2 : 1.0;
    const speedMult = lvl.oscillateSpeed ? 1 + Math.sin(gameState.elapsed * 0.9) * 0.24 : 1;
    gameState.rotorAngle += lvl.rotorSpeed * speedMult * surgeMult * gameState.rotorDir * dt;

    // Tense sonar-style tick only when DC Flow < 30 or depth > 80
    if (gameState.finalSurge && (gameState.dcFlow < 30 || gameState.depthPressure > 80)) {
      gameState.sonarTickTimer -= dt;
      if (gameState.sonarTickTimer <= 0) {
        gameState.sonarTickTimer = 0.85;
        audio.playSonarTick();
      }
    } else {
      gameState.sonarTickTimer = 0.2;
    }
    // Phase 12: Rotor reversals with 1.0s radial warning tick
    if (lvl.reversalInterval > 0) {
      if (gameState.reversalWarning > 0) {
        gameState.reversalWarning -= dt;
        if (gameState.reversalWarning <= 0) {
          gameState.reversalWarning = 0;
          gameState.rotorDir = -gameState.rotorDir;
          gameState.reversalTimer = lvl.reversalInterval;
          audio.playClick();
          spawnFloatingPopup("REVERSE", ROTOR_CONFIG.centerX, ROTOR_CONFIG.centerY - 88, PALETTE.cyanCore);
        }
      } else {
        gameState.reversalTimer -= dt;
        if (gameState.reversalTimer <= lvl.reversalWarn) {
          gameState.reversalWarning = lvl.reversalWarn;
        }
      }
    }
    gameState.aligned = computeAlignment();

    // Slow passive trickle recharge when idle and not overheating
    if (gameState.idleTime >= BATTERY_CONFIG.idleDelay && !gameState.overheating) {
      gameState.batteryATarget = Math.min(
        100,
        gameState.batteryATarget + BATTERY_CONFIG.trickleRate * dt
      );
      gameState.batteryBTarget = Math.min(
        100,
        gameState.batteryBTarget + BATTERY_CONFIG.trickleRate * dt
      );
    }

    // Clamp targets and smoothly interpolate displayed values
    gameState.batteryATarget = Math.max(0, Math.min(100, gameState.batteryATarget));
    gameState.batteryBTarget = Math.max(0, Math.min(100, gameState.batteryBTarget));
    const lerp = Math.min(1, dt * BATTERY_CONFIG.interpSpeed);
    gameState.batteryA = Math.max(
      0,
      Math.min(100, gameState.batteryA + (gameState.batteryATarget - gameState.batteryA) * lerp)
    );
    gameState.batteryB = Math.max(
      0,
      Math.min(100, gameState.batteryB + (gameState.batteryBTarget - gameState.batteryB) * lerp)
    );

    // DC Flow gauge (0-100): steady climb when aligned, slow drain when misaligned (paused during dash i-frames)
    if (gameState.aligned) {
      gameState.dcFlow = Math.min(100, gameState.dcFlow + lvl.climbRate * dt);
      if (gameState.dcFlow >= FLOW_CONFIG.smoothThreshold) {
        gameState.pulsePhase = (gameState.pulsePhase + dt * 0.65) % 1;
      }
    } else if (!gameState.invulnerable) {
      gameState.dcFlow = Math.max(0, gameState.dcFlow - lvl.drainRate * dt);
    }

    // Phase 07: Level 2 gentle rising depth gradient & ballast vent (hold S)
    if (lvl.depthGradient) {
      gameState.depthPressure = Math.min(
        100,
        gameState.depthPressure + lvl.depthRiseRate * dt
      );
      if (gameState.venting && gameState.dcFlow > 5) {
        gameState.dcFlow = Math.max(0, gameState.dcFlow - lvl.ventFlowCost * dt);
        gameState.depthPressure = Math.max(
          0,
          gameState.depthPressure - lvl.ventPushRate * dt
        );
      }
    }
    gameState.sync = gameState.dcFlow;

    // Phase 09: Arc Flash Interrupt every 14s (Level 3)
    if (gameState.inputStunTimer > 0) {
      gameState.inputStunTimer = Math.max(0, gameState.inputStunTimer - dt);
    }
    if (gameState.shakeTimer > 0) {
      gameState.shakeTimer = Math.max(0, gameState.shakeTimer - dt);
    }
    if (lvl.arcInterruptInterval > 0) {
      if (gameState.lockedNodeTimer > 0) {
        gameState.lockedNodeTimer = Math.max(0, gameState.lockedNodeTimer - dt);
        if (gameState.lockedNodeTimer <= 0) {
          gameState.lockedNodeIndex = -1;
        }
      } else {
        gameState.arcInterruptTimer -= dt;
        if (gameState.arcInterruptTimer <= 0) {
          gameState.arcInterruptTimer = lvl.arcInterruptInterval;
          gameState.lockedNodeIndex = Math.floor(Math.random() * lvl.nodes);
          gameState.lockedNodeTimer = lvl.arcLockDuration;
          spawnFlipSparks();
        }
      }
    }

    // Phase 11: Vent Surge Pressure Wave Interrupt (Level 4+, paused cleanly on WIN/LOSE)
    if (lvl.ventSurgeInterval > 0) {
      if (gameState.ventSurgeWaveY >= 0) {
        gameState.ventSurgeWaveY -= 560 * dt;
        if (gameState.ventSurgeWaveY < -40) gameState.ventSurgeWaveY = -1;
      }
      if (gameState.ventSurgeWarning > 0) {
        gameState.ventSurgeWarning -= dt;
        if (gameState.ventSurgeWarning <= 0) {
          gameState.ventSurgeWarning = 0;
          gameState.ventSurgeWaveY = CANVAS.HEIGHT;
          gameState.ventSurgeTimer = lvl.ventSurgeInterval;
          // Drain -10 Battery (A then B) and nudge depth line up
          let drain = lvl.ventSurgeBatDrain;
          const takeA = Math.min(gameState.batteryATarget, drain);
          gameState.batteryATarget = Math.max(0, gameState.batteryATarget - takeA);
          drain -= takeA;
          if (drain > 0) {
            gameState.batteryBTarget = Math.max(0, gameState.batteryBTarget - drain);
          }
          gameState.depthPressure = Math.min(100, gameState.depthPressure + lvl.ventSurgeDepthNudge);
          spawnFloatingPopup(`-${lvl.ventSurgeBatDrain}% BAT`, ROTOR_CONFIG.centerX, CANVAS.HEIGHT - 120, PALETTE.amberCore);
          audio.playAlarm();
        }
      } else {
        gameState.ventSurgeTimer -= dt;
        if (gameState.ventSurgeTimer <= lvl.ventSurgeWarn) {
          gameState.ventSurgeWarning = lvl.ventSurgeWarn;
        }
      }
    }

    // Phase 13: Collectible capacitor orbs (capped at MAX_ORBS)
    orbSpawnTimer -= dt;
    if (orbSpawnTimer <= 0 && capacitorOrbs.length < MAX_ORBS) {
      orbSpawnTimer = 5.5;
      const fromLeft = Math.random() < 0.5;
      capacitorOrbs.push({
        x: fromLeft ? -24 : CANVAS.WIDTH + 24,
        y: ROTOR_CONFIG.centerY + (Math.random() - 0.5) * 190,
        vx: fromLeft ? 58 + Math.random() * 24 : -(58 + Math.random() * 24),
        phase: Math.random() * Math.PI * 2,
      });
    }
    const { centerX: rcx, centerY: rcy } = ROTOR_CONFIG;
    for (let i = capacitorOrbs.length - 1; i >= 0; i--) {
      const orb = capacitorOrbs[i];
      orb.phase += dt * 3;
      orb.x += orb.vx * dt;
      const dx = rcx - orb.x;
      const dy = rcy - orb.y;
      const dist = Math.hypot(dx, dy);
      // Gentle magnetic pull toward the rig when player dashes nearby
      if (gameState.dashTimer > 0 && dist < 340 && dist > 1) {
        orb.x += (dx / dist) * 280 * dt;
        orb.y += (dy / dist) * 280 * dt;
      }
      const collectDist = gameState.dashTimer > 0 ? 150 : 112;
      if (dist < collectDist) {
        // Restore +25 to whichever battery cell is lower
        if (gameState.batteryATarget <= gameState.batteryBTarget) {
          gameState.batteryATarget = Math.min(100, gameState.batteryATarget + 25);
        } else {
          gameState.batteryBTarget = Math.min(100, gameState.batteryBTarget + 25);
        }
        audio.playChime();
        spawnSparkBurst(orb.x, orb.y, true);
        spawnFloatingPopup("+25 BAT", orb.x, orb.y - 14, PALETTE.cyanCore);
        capacitorOrbs.splice(i, 1);
      } else if (orb.x < -60 || orb.x > CANVAS.WIDTH + 60) {
        capacitorOrbs.splice(i, 1);
      }
    }

    // Phase 14: Hydraulic trench pistons pressing inward during high-depth surges
    const targetPiston =
      lvl.depthGradient && gameState.depthPressure > lvl.chevronThreshold
        ? ((gameState.depthPressure - lvl.chevronThreshold) / (100 - lvl.chevronThreshold)) * 220
        : 0;
    gameState.pistonOffset += (targetPiston - gameState.pistonOffset) * Math.min(1, dt * 3.5);

    // Lose transition with explicit reason (blocked during dash i-frames)
    if (gameState.dcFlow <= 0 && !gameState.invulnerable) {
      gameState.loseReason = "FLOW LOST";
      gameState.amberFlash = 1;
      spawnFlipSparks();
      gameState.setState(STATES.LOSE);
    } else if (
      lvl.depthGradient &&
      gameState.depthPressure >= 98 &&
      gameState.pistonOffset >= 210 &&
      !gameState.invulnerable
    ) {
      gameState.loseReason = "CRUSHED";
      gameState.amberFlash = 1;
      spawnFlipSparks();
      gameState.setState(STATES.LOSE);
    } else if (gameState.elapsed >= lvl.targetTime) {
      // Reward reaching the target timer with a clean WIN screen
      gameState.setState(STATES.WIN);
    }

    if (typeof gameState.hooks.onUpdate === "function") {
      gameState.hooks.onUpdate(dt, gameState);
    }
  } else if (gameState.mode === STATES.MENU) {
    gameState.rotorAngle += ROTOR_CONFIG.baseSpinSpeed * 0.48 * dt;
    gameState.aligned = computeAlignment();
    gameState.dcFlow = 62;
    gameState.pulsePhase = (gameState.pulsePhase + dt * 0.35) % 1;
  }
}

// ---------- Rendering: Layered Trench & Hydrothermal Chimneys ----------
function drawAbyssalBackdrop(t) {
  const bg = ctx.createLinearGradient(0, 0, 0, CANVAS.HEIGHT);
  bg.addColorStop(0, PALETTE.abyssTop);
  bg.addColorStop(0.5, PALETTE.abyssMid);
  bg.addColorStop(1, PALETTE.abyssBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CANVAS.WIDTH, CANVAS.HEIGHT);

  // Subtle volumetric light shafts from above
  ctx.save();
  for (let i = 0; i < 4; i++) {
    const sway = Math.sin(t * 0.2 + i * 1.7) * 24;
    const x = 160 + i * 320 + sway;
    const shaft = ctx.createLinearGradient(x, 0, x + 80, CANVAS.HEIGHT * 0.82);
    shaft.addColorStop(0, "rgba(46, 242, 255, 0.04)");
    shaft.addColorStop(0.55, "rgba(22, 120, 148, 0.018)");
    shaft.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = shaft;
    ctx.beginPath();
    ctx.moveTo(x - 38, 0);
    ctx.lineTo(x + 74, 0);
    ctx.lineTo(x + 210, CANVAS.HEIGHT * 0.86);
    ctx.lineTo(x - 16, CANVAS.HEIGHT * 0.86);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Depth Layer 1: Distant hazy trench wall
  ctx.fillStyle = "#04111c";
  ctx.beginPath();
  ctx.moveTo(0, 130);
  ctx.lineTo(150, 210);
  ctx.lineTo(270, 340);
  ctx.lineTo(410, 465);
  ctx.lineTo(540, 520);
  ctx.lineTo(740, 520);
  ctx.lineTo(870, 460);
  ctx.lineTo(1010, 330);
  ctx.lineTo(1140, 205);
  ctx.lineTo(1280, 125);
  ctx.lineTo(1280, CANVAS.HEIGHT);
  ctx.lineTo(0, CANVAS.HEIGHT);
  ctx.closePath();
  ctx.fill();

  // Depth Layer 2: Mid canyon ridge with faint cyan rim line
  ctx.fillStyle = PALETTE.ridgeFar;
  ctx.beginPath();
  ctx.moveTo(0, 260);
  ctx.lineTo(115, 340);
  ctx.lineTo(195, 480);
  ctx.lineTo(340, 565);
  ctx.lineTo(510, 615);
  ctx.lineTo(770, 615);
  ctx.lineTo(950, 560);
  ctx.lineTo(1085, 472);
  ctx.lineTo(1170, 332);
  ctx.lineTo(1280, 250);
  ctx.lineTo(1280, CANVAS.HEIGHT);
  ctx.lineTo(0, CANVAS.HEIGHT);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = "rgba(46, 242, 255, 0.08)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, 260);
  ctx.lineTo(115, 340);
  ctx.lineTo(195, 480);
  ctx.lineTo(340, 565);
  ctx.lineTo(510, 615);
  ctx.lineTo(770, 615);
  ctx.lineTo(950, 560);
  ctx.lineTo(1085, 472);
  ctx.lineTo(1170, 332);
  ctx.lineTo(1280, 250);
  ctx.stroke();

  // Depth Layer 3: Foreground jagged trench floor
  ctx.fillStyle = PALETTE.ridgeNear;
  ctx.beginPath();
  ctx.moveTo(0, 575);
  ctx.lineTo(110, 615);
  ctx.lineTo(240, 648);
  ctx.lineTo(370, 634);
  ctx.lineTo(540, 678);
  ctx.lineTo(740, 678);
  ctx.lineTo(910, 632);
  ctx.lineTo(1040, 650);
  ctx.lineTo(1180, 612);
  ctx.lineTo(1280, 572);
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

    // Rising cyan hydrothermal plume
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const plume = ctx.createRadialGradient(
      vent.x,
      vent.y - 10,
      6,
      vent.x,
      vent.y - plumeH * 0.36,
      plumeH * 0.6
    );
    plume.addColorStop(0, "rgba(106, 255, 255, 0.36)");
    plume.addColorStop(0.28, "rgba(46, 242, 255, 0.15)");
    plume.addColorStop(0.7, "rgba(10, 140, 166, 0.04)");
    plume.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = plume;
    ctx.beginPath();
    ctx.ellipse(vent.x, vent.y - plumeH * 0.25, vent.width * 1.1, plumeH * 0.56, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Basalt hydrothermal vent chimney
    ctx.fillStyle = "#081622";
    ctx.beginPath();
    ctx.moveTo(vent.x - vent.width * 0.72, CANVAS.HEIGHT);
    ctx.lineTo(vent.x - vent.width * 0.52, vent.y + 8);
    ctx.lineTo(vent.x - vent.width * 0.38, vent.y - 32);
    ctx.lineTo(vent.x - vent.width * 0.22, vent.y - 42);
    ctx.lineTo(vent.x + vent.width * 0.22, vent.y - 42);
    ctx.lineTo(vent.x + vent.width * 0.4, vent.y - 30);
    ctx.lineTo(vent.x + vent.width * 0.54, vent.y + 10);
    ctx.lineTo(vent.x + vent.width * 0.74, CANVAS.HEIGHT);
    ctx.closePath();
    ctx.fill();

    // Chimney mineral rim highlight
    ctx.strokeStyle = "rgba(110, 210, 230, 0.14)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(vent.x - vent.width * 0.22, vent.y - 42);
    ctx.lineTo(vent.x - vent.width * 0.38, vent.y - 32);
    ctx.lineTo(vent.x - vent.width * 0.52, vent.y + 8);
    ctx.stroke();

    // Glowing cyan vent lip
    ctx.save();
    ctx.shadowColor = PALETTE.cyan;
    ctx.shadowBlur = 16;
    ctx.fillStyle = PALETTE.cyanCore;
    ctx.beginPath();
    ctx.ellipse(vent.x, vent.y - 41, vent.width * 0.23, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Rising vent bubbles
  for (const b of bubbles) {
    const x = b.x + Math.sin(b.phase) * b.driftAmp;
    ctx.beginPath();
    ctx.arc(x, b.y, b.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(110, 250, 255, ${b.alpha * 0.28})`;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = `rgba(180, 255, 255, ${b.alpha * 0.58})`;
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

// ---------- Rendering: Centered Two-Node Commutator Rig ----------
function drawEnergyArc(x0, y0, x1, y1, color, glow, aligned, time, phase) {
  ctx.save();
  const segs = 9;
  const jitter = aligned ? 3.5 : 10.5;
  ctx.strokeStyle = color;
  ctx.shadowColor = glow;
  ctx.shadowBlur = aligned ? 18 : 6;
  ctx.lineWidth = aligned ? 3.6 : 1.8;
  if (!aligned) {
    ctx.setLineDash([7, 7]);
    ctx.globalAlpha = 0.55;
  }

  ctx.beginPath();
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const x = x0 + (x1 - x0) * u;
    const env = Math.sin(u * Math.PI);
    const wave =
      Math.sin(time * (aligned ? 14 : 26) + i * 1.9 + phase) * jitter * env;
    const y = y0 + (y1 - y0) * u + wave;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

function drawCopperBrushNode(x, y, side, isCyan, aligned, labelKey) {
  const accentCore = isCyan ? PALETTE.cyanCore : PALETTE.amberCore;
  const accent = isCyan ? PALETTE.cyan : PALETTE.amber;
  const dir = side; // -1 left, +1 right

  ctx.save();
  ctx.translate(x, y);

  // Outer copper brush housing
  const bodyW = 46;
  const bodyH = 74;
  const bodyGrad = ctx.createLinearGradient(-bodyW / 2, -bodyH / 2, bodyW / 2, bodyH / 2);
  bodyGrad.addColorStop(0, PALETTE.copperBright);
  bodyGrad.addColorStop(0.45, PALETTE.copper);
  bodyGrad.addColorStop(1, PALETTE.copperDark);

  ctx.shadowColor = aligned ? accent : "rgba(232, 141, 72, 0.35)";
  ctx.shadowBlur = aligned ? 20 : 12;
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.roundRect(-bodyW / 2, -bodyH / 2, bodyW, bodyH, 12);
  ctx.fill();

  // Dark inner plate
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#08141f";
  ctx.beginPath();
  ctx.roundRect(-bodyW / 2 + 5, -bodyH / 2 + 5, bodyW - 10, bodyH - 10, 8);
  ctx.fill();

  // Polarity glyph (+ for cyan, − for amber)
  ctx.fillStyle = accentCore;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 12;
  ctx.font = "800 28px ui-monospace, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(isCyan ? "+" : "−", 0, 1);

  // Contact tip pointing inward toward the spinning rotor
  ctx.shadowColor = PALETTE.copperBright;
  ctx.shadowBlur = 12;
  ctx.fillStyle = PALETTE.copperBright;
  ctx.beginPath();
  ctx.roundRect(-dir * (bodyW / 2) - (dir > 0 ? 12 : 0), -11, 12, 22, 4);
  ctx.fill();

  // Subtle key badge outside the node (A / D)
  ctx.shadowBlur = 0;
  const badgeX = dir * 52;
  ctx.fillStyle = "rgba(5, 16, 26, 0.72)";
  ctx.strokeStyle = isCyan ? "rgba(46, 242, 255, 0.45)" : "rgba(255, 170, 51, 0.45)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(badgeX - 15, -14, 30, 28, 7);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = PALETTE.hudText;
  ctx.font = "700 13px ui-monospace, Menlo, monospace";
  ctx.fillText(labelKey, badgeX, 1);

  ctx.restore();
}

function drawSpinningRotor(cx, cy, r, angle, aligned) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  // Positive (Cyan) Half-Ring: angles [pi/2, 3pi/2]
  ctx.save();
  ctx.shadowColor = PALETTE.cyan;
  ctx.shadowBlur = aligned ? 22 : 12;
  ctx.strokeStyle = PALETTE.cyan;
  ctx.lineWidth = 22;
  ctx.lineCap = "butt";
  ctx.beginPath();
  ctx.arc(0, 0, r, Math.PI * 0.5 + 0.08, Math.PI * 1.5 - 0.08);
  ctx.stroke();

  ctx.strokeStyle = PALETTE.cyanCore;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 0, r, Math.PI * 0.5 + 0.14, Math.PI * 1.5 - 0.14);
  ctx.stroke();
  ctx.restore();

  // Negative (Amber) Half-Ring: angles [-pi/2, pi/2]
  ctx.save();
  ctx.shadowColor = PALETTE.amber;
  ctx.shadowBlur = aligned ? 22 : 12;
  ctx.strokeStyle = PALETTE.amber;
  ctx.lineWidth = 22;
  ctx.lineCap = "butt";
  ctx.beginPath();
  ctx.arc(0, 0, r, -Math.PI * 0.5 + 0.08, Math.PI * 0.5 - 0.08);
  ctx.stroke();

  ctx.strokeStyle = PALETTE.amberCore;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 0, r, -Math.PI * 0.5 + 0.14, Math.PI * 0.5 - 0.14);
  ctx.stroke();
  ctx.restore();

  // Inner copper structural collar
  ctx.strokeStyle = PALETTE.copper;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, r - 18, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle Nautilus polarity markers inside the rotor
  ctx.font = "800 22px ui-monospace, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = PALETTE.cyanCore;
  ctx.fillText("+", -r + 42, 1);
  ctx.fillStyle = PALETTE.amberCore;
  ctx.fillText("−", r - 42, 1);

  ctx.restore();
}

function drawSparkArcs() {
  for (const s of sparkArcs) {
    const alpha = Math.max(0, s.life / s.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = s.color;
    ctx.shadowColor = s.glow;
    ctx.shadowBlur = 20;
    ctx.lineWidth = 2.6 * alpha + 0.8;
    ctx.beginPath();
    const segs = 7;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const x = s.x0 + (s.x1 - s.x0) * u;
      const env = Math.sin(u * Math.PI);
      const y = s.y0 + (s.y1 - s.y0) * u + Math.sin(s.seed + i * 2.7 + alpha * 16) * 20 * env;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }
}

function drawTwoNodeRig(t) {
  const { centerX: cx, centerY: cy, rotorRadius, brushRadius, outerGuideRadius } = ROTOR_CONFIG;
  const aligned = gameState.aligned;
  const leftIsCyan = gameState.brushPolarity > 0;
  const rightIsCyan = !leftIsCyan;

  // Ambient aura behind rig
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  const aura = ctx.createRadialGradient(cx, cy, 30, cx, cy, 310);
  aura.addColorStop(0, aligned ? "rgba(46, 242, 255, 0.2)" : "rgba(255, 170, 51, 0.16)");
  aura.addColorStop(0.5, "rgba(232, 141, 72, 0.08)");
  aura.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(cx, cy, 310, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Outer brass guide ring (generous spacing)
  ctx.save();
  ctx.strokeStyle = aligned ? "rgba(46, 242, 255, 0.28)" : "rgba(255, 170, 51, 0.28)";
  ctx.lineWidth = 1.6;
  ctx.setLineDash([12, 16]);
  ctx.beginPath();
  ctx.arc(cx, cy, outerGuideRadius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Polarity arcs connecting each brush contact tip to the rotor rim
  const leftBrushX = cx - brushRadius;
  const rightBrushX = cx + brushRadius;
  drawEnergyArc(
    leftBrushX + 26,
    cy,
    cx - rotorRadius - 10,
    cy,
    leftIsCyan ? PALETTE.cyanCore : PALETTE.amberCore,
    leftIsCyan ? PALETTE.cyan : PALETTE.amber,
    aligned,
    t,
    0
  );
  drawEnergyArc(
    rightBrushX - 26,
    cy,
    cx + rotorRadius + 10,
    cy,
    rightIsCyan ? PALETTE.cyanCore : PALETTE.amberCore,
    rightIsCyan ? PALETTE.cyan : PALETTE.amber,
    aligned,
    t,
    2.4
  );

  // Spinning split-ring commutator rotor
  drawSpinningRotor(cx, cy, rotorRadius, gameState.rotorAngle, aligned);

  // Central hub core
  ctx.save();
  ctx.translate(cx, cy);
  const hubGlow = ctx.createRadialGradient(0, 0, 4, 0, 0, 46);
  hubGlow.addColorStop(0, aligned ? PALETTE.cyanCore : PALETTE.amberCore);
  hubGlow.addColorStop(0.55, aligned ? "rgba(46, 242, 255, 0.45)" : "rgba(255, 170, 51, 0.4)");
  hubGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = hubGlow;
  ctx.beginPath();
  ctx.arc(0, 0, 46, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = PALETTE.copperBright;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(0, 0, 28, 0, Math.PI * 2);
  ctx.stroke();

  // Flip pulse ring
  if (gameState.flipFlash > 0) {
    ctx.strokeStyle = `rgba(255, 245, 220, ${gameState.flipFlash * 0.7})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 28 + (1 - gameState.flipFlash) * 70, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // Two opposing glowing copper brush nodes
  drawCopperBrushNode(leftBrushX, cy, -1, leftIsCyan, aligned, "A");
  drawCopperBrushNode(rightBrushX, cy, 1, rightIsCyan, aligned, "D");

  // Soft spark arcs on flip
  drawSparkArcs();
}

function drawParticlesAndPopups() {
  for (const p of sparkParticles) {
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.2 * alpha + 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  for (const f of floatingPopups) {
    const alpha = Math.max(0, f.life / f.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = "800 13px ui-monospace, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.fillStyle = f.color;
    ctx.shadowColor = f.color;
    ctx.shadowBlur = 10;
    ctx.fillText(f.text, f.x, f.y);
    ctx.restore();
  }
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

  // Pulsing cyan vignette when DC Flow hits 90%+
  if (gameState.mode === STATES.PLAY && gameState.dcFlow >= 90) {
    const pulse = 0.08 + Math.sin(gameState.ambientTime * 5) * 0.05;
    ctx.save();
    ctx.strokeStyle = `rgba(46, 242, 255, ${pulse * 3.5})`;
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, CANVAS.WIDTH - 10, CANVAS.HEIGHT - 10);
    ctx.restore();
  }

  // Red border warning below 20% DC Flow
  if (gameState.mode === STATES.PLAY && gameState.dcFlow < 20) {
    const pulse = 0.35 + Math.sin(gameState.ambientTime * 9) * 0.25;
    ctx.save();
    ctx.strokeStyle = `rgba(255, 91, 110, ${pulse})`;
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, CANVAS.WIDTH - 8, CANVAS.HEIGHT - 8);
    ctx.restore();
  }
}

function drawBallastCable() {
  const { centerX: cx, centerY: cy, brushRadius } = ROTOR_CONFIG;
  const cableY = cy + 252;
  const leftX = cx - brushRadius;
  const rightX = cx + brushRadius;
  const flowingSmoothly =
    gameState.aligned && gameState.dcFlow >= FLOW_CONFIG.smoothThreshold;

  ctx.save();
  // Heavy copper ballast conduit path from left brush down across trench floor to right brush
  ctx.strokeStyle = "rgba(94, 42, 16, 0.9)";
  ctx.lineWidth = 10;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(leftX, cy + 37);
  ctx.quadraticCurveTo(leftX - 18, cableY, cx - 140, cableY);
  ctx.lineTo(cx + 140, cableY);
  ctx.quadraticCurveTo(rightX + 18, cableY, rightX, cy + 37);
  ctx.stroke();

  // Inner copper sheath highlight
  ctx.strokeStyle = flowingSmoothly
    ? "rgba(46, 242, 255, 0.42)"
    : "rgba(232, 141, 72, 0.35)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(leftX, cy + 37);
  ctx.quadraticCurveTo(leftX - 18, cableY, cx - 140, cableY);
  ctx.lineTo(cx + 140, cableY);
  ctx.quadraticCurveTo(rightX + 18, cableY, rightX, cy + 37);
  ctx.stroke();

  // Traveling electric pulse dots along the straight ballast cable run
  if (flowingSmoothly) {
    const dotCount = 6;
    const spanStart = cx - 165;
    const spanEnd = cx + 165;
    ctx.shadowColor = PALETTE.cyan;
    ctx.shadowBlur = 14;
    for (let i = 0; i < dotCount; i++) {
      const u = (gameState.pulsePhase + i / dotCount) % 1;
      const x = spanStart + (spanEnd - spanStart) * u;
      ctx.fillStyle = PALETTE.cyanCore;
      ctx.beginPath();
      ctx.arc(x, cableY, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawAmberFlash() {
  if (gameState.amberFlash <= 0) return;
  ctx.save();
  const alpha = gameState.amberFlash * 0.55;
  const flash = ctx.createRadialGradient(
    ROTOR_CONFIG.centerX,
    ROTOR_CONFIG.centerY,
    40,
    ROTOR_CONFIG.centerX,
    ROTOR_CONFIG.centerY,
    CANVAS.WIDTH * 0.7
  );
  flash.addColorStop(0, `rgba(255, 224, 153, ${alpha})`);
  flash.addColorStop(0.5, `rgba(255, 170, 51, ${alpha * 0.65})`);
  flash.addColorStop(1, `rgba(196, 95, 10, ${alpha * 0.2})`);
  ctx.fillStyle = flash;
  ctx.fillRect(0, 0, CANVAS.WIDTH, CANVAS.HEIGHT);
  ctx.restore();
}

function drawDashTrailAndBadge() {
  // Afterimage trail ghosts during high-speed ballast dash
  for (const ghost of dashTrail) {
    const alpha = Math.max(0, ghost.life / ghost.maxLife) * 0.48;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = ghost.isCyan ? PALETTE.cyanCore : PALETTE.amberCore;
    ctx.shadowColor = ghost.isCyan ? PALETTE.cyan : PALETTE.amber;
    ctx.shadowBlur = 16;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(ghost.x - 20, ghost.y - 34, 40, 68, 10);
    ctx.stroke();
    ctx.restore();
  }

  // LOW POWER badge flashed near the rig when dash is blocked
  if (gameState.lowPowerFlash > 0) {
    const alpha = Math.min(1, gameState.lowPowerFlash * 2.2);
    const { centerX: cx, centerY: cy, outerGuideRadius } = ROTOR_CONFIG;
    const badgeY = cy - outerGuideRadius + 24;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "rgba(38, 10, 14, 0.86)";
    ctx.strokeStyle = PALETTE.lose;
    ctx.shadowColor = PALETTE.lose;
    ctx.shadowBlur = 16;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(cx - 66, badgeY - 15, 132, 30, 999);
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = "#ffccd2";
    ctx.font = "800 11px ui-monospace, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("LOW POWER", cx, badgeY + 1);
    ctx.restore();
  }
}

function drawDepthGradient(t) {
  const lvl = getActiveLevel();
  if (!lvl.depthGradient || gameState.depthPressure <= 0) return;

  const pressure = Math.max(0, Math.min(100, gameState.depthPressure));
  const y = CANVAS.HEIGHT - (pressure / 100) * (CANVAS.HEIGHT * 0.62);
  const danger = pressure > lvl.chevronThreshold;

  ctx.save();
  // Translucent abyssal pressure band rising from the trench floor
  const band = ctx.createLinearGradient(0, y, 0, CANVAS.HEIGHT);
  if (danger) {
    band.addColorStop(0, "rgba(255, 170, 51, 0.22)");
    band.addColorStop(0.25, "rgba(196, 95, 10, 0.16)");
    band.addColorStop(1, "rgba(2, 6, 11, 0.35)");
  } else {
    band.addColorStop(0, "rgba(46, 242, 255, 0.16)");
    band.addColorStop(0.3, "rgba(10, 140, 166, 0.1)");
    band.addColorStop(1, "rgba(2, 6, 11, 0.28)");
  }
  ctx.fillStyle = band;
  ctx.fillRect(0, y, CANVAS.WIDTH, CANVAS.HEIGHT - y);

  // Crisp glowing threshold horizon line
  ctx.strokeStyle = danger ? PALETTE.amber : PALETTE.cyan;
  ctx.shadowColor = danger ? PALETTE.amber : PALETTE.cyan;
  ctx.shadowBlur = danger ? 16 : 10;
  ctx.lineWidth = danger ? 2.4 : 1.6;
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(CANVAS.WIDTH, y);
  ctx.stroke();

  // Telegraph with amber chevrons when pressure climbs past 65%
  if (danger) {
    const pulse = 0.6 + Math.sin(t * 7) * 0.35;
    ctx.strokeStyle = `rgba(255, 224, 153, ${pulse})`;
    ctx.lineWidth = 2.4;
    const spacing = 140;
    for (let x = 80; x < CANVAS.WIDTH; x += spacing) {
      ctx.beginPath();
      ctx.moveTo(x - 10, y - 8);
      ctx.lineTo(x, y - 18);
      ctx.lineTo(x + 10, y - 8);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawArcLockRing() {
  const lvl = getActiveLevel();
  if (gameState.lockedNodeIndex < 0 || gameState.lockedNodeTimer <= 0) return;

  const { centerX: cx, centerY: cy, brushRadius } = ROTOR_CONFIG;
  const total = lvl.arcLockDuration || 2.0;
  const frac = Math.max(0, Math.min(1, gameState.lockedNodeTimer / total));
  const angle = Math.PI + (gameState.lockedNodeIndex * Math.PI * 2) / lvl.nodes;
  const nx = cx + Math.cos(angle) * brushRadius;
  const ny = cy + Math.sin(angle) * brushRadius;

  ctx.save();
  // Shrinking amber overload countdown ring around the locked node
  ctx.strokeStyle = PALETTE.amber;
  ctx.shadowColor = PALETTE.amber;
  ctx.shadowBlur = 18;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(nx, ny, 44 + frac * 14, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
  ctx.stroke();

  ctx.fillStyle = "rgba(255, 170, 51, 0.2)";
  ctx.beginPath();
  ctx.arc(nx, ny, 42, 0, Math.PI * 2);
  ctx.fill();

  // Clear LOCKED / WAIT badge on overloaded node
  ctx.shadowBlur = 0;
  ctx.fillStyle = "rgba(28, 12, 6, 0.9)";
  ctx.strokeStyle = PALETTE.amberCore;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(nx - 46, ny - 64, 92, 22, 999);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = PALETTE.amberCore;
  ctx.font = "800 10px ui-monospace, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("LOCKED / WAIT", nx, ny - 53);
  ctx.restore();
}

function drawAccessibilityMarkers() {
  const lvl = getActiveLevel();
  const { centerX: cx, centerY: cy, brushRadius } = ROTOR_CONFIG;
  const shapes = ["circle", "triangle", "diamond", "square"];
  ctx.save();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2.2;
  for (let i = 0; i < lvl.nodes; i++) {
    const angle = Math.PI + (i * Math.PI * 2) / lvl.nodes;
    const nx = cx + Math.cos(angle) * brushRadius;
    const ny = cy + Math.sin(angle) * brushRadius + 50;
    const s = 6;
    ctx.beginPath();
    if (shapes[i] === "circle") {
      ctx.arc(nx, ny, s, 0, Math.PI * 2);
    } else if (shapes[i] === "triangle") {
      ctx.moveTo(nx, ny - s);
      ctx.lineTo(nx + s, ny + s);
      ctx.lineTo(nx - s, ny + s);
      ctx.closePath();
    } else if (shapes[i] === "diamond") {
      ctx.moveTo(nx, ny - s - 1);
      ctx.lineTo(nx + s + 1, ny);
      ctx.lineTo(nx, ny + s + 1);
      ctx.lineTo(nx - s - 1, ny);
      ctx.closePath();
    } else {
      ctx.rect(nx - s, ny - s, s * 2, s * 2);
    }
    ctx.fillStyle = "rgba(5, 16, 26, 0.85)";
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawVentSurge() {
  if (gameState.ventSurgeWarning > 0) {
    const warnY = CANVAS.HEIGHT - 110;
    ctx.save();
    ctx.setLineDash([16, 12]);
    ctx.strokeStyle = PALETTE.amber;
    ctx.shadowColor = PALETTE.amber;
    ctx.shadowBlur = 14;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, warnY);
    ctx.lineTo(CANVAS.WIDTH, warnY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = PALETTE.amberCore;
    ctx.font = "800 11px ui-monospace, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.fillText("VENT SURGE INCOMING", CANVAS.WIDTH * 0.5, warnY - 10);
    ctx.restore();
  }
  if (gameState.ventSurgeWaveY >= 0) {
    ctx.save();
    const grad = ctx.createLinearGradient(0, gameState.ventSurgeWaveY, 0, gameState.ventSurgeWaveY + 56);
    grad.addColorStop(0, "rgba(255, 224, 153, 0.55)");
    grad.addColorStop(1, "rgba(46, 242, 255, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, gameState.ventSurgeWaveY, CANVAS.WIDTH, 56);
    ctx.restore();
  }
}

function drawDiagonalConduitsAndTick() {
  const lvl = getActiveLevel();
  const { centerX: cx, centerY: cy, brushRadius, outerGuideRadius } = ROTOR_CONFIG;
  if (lvl.nodes === 4) {
    // Diagonal ballast conduit cables linking opposite nodes
    const d = brushRadius * 0.707;
    ctx.save();
    ctx.strokeStyle = gameState.aligned
      ? "rgba(46, 242, 255, 0.28)"
      : "rgba(255, 170, 51, 0.26)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - d, cy - d);
    ctx.lineTo(cx + d, cy + d);
    ctx.moveTo(cx + d, cy - d);
    ctx.lineTo(cx - d, cy + d);
    ctx.stroke();
    ctx.restore();
  }

  // Tiny radial warning tick 1.0s before rotor direction flips
  if (gameState.reversalWarning > 0) {
    const frac = Math.max(0, Math.min(1, gameState.reversalWarning / (lvl.reversalWarn || 1)));
    ctx.save();
    ctx.strokeStyle = PALETTE.amberCore;
    ctx.shadowColor = PALETTE.amber;
    ctx.shadowBlur = 14;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, outerGuideRadius + 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
    ctx.stroke();
    ctx.restore();
  }
}

function drawCapacitorOrbs() {
  for (const orb of capacitorOrbs) {
    const bob = Math.sin(orb.phase) * 5;
    const ox = orb.x;
    const oy = orb.y + bob;
    ctx.save();
    ctx.shadowColor = PALETTE.cyan;
    ctx.shadowBlur = 16;
    ctx.fillStyle = "rgba(106, 255, 255, 0.25)";
    ctx.beginPath();
    ctx.arc(ox, oy, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.cyanCore;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ox, oy, 9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(ox, oy, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawHydraulicPistons() {
  if (gameState.pistonOffset <= 2) return;
  const w = gameState.pistonOffset;
  ctx.save();
  // Left basalt piston
  ctx.fillStyle = "#0a1620";
  ctx.fillRect(0, 120, w, CANVAS.HEIGHT - 200);
  ctx.fillStyle = PALETTE.amber;
  ctx.fillRect(w - 5, 120, 5, CANVAS.HEIGHT - 200);
  // Right basalt piston
  ctx.fillStyle = "#0a1620";
  ctx.fillRect(CANVAS.WIDTH - w, 120, w, CANVAS.HEIGHT - 200);
  ctx.fillStyle = PALETTE.amber;
  ctx.fillRect(CANVAS.WIDTH - w, 120, 5, CANVAS.HEIGHT - 200);
  ctx.restore();
}

function drawLevelBanner() {
  const lvl = getActiveLevel();
  if (gameState.mode !== STATES.PLAY || lvl.id !== 5 || gameState.elapsed >= 2.0) return;
  const alpha = Math.min(1, (2.0 - gameState.elapsed) * 1.4);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = "rgba(6, 18, 28, 0.84)";
  ctx.strokeStyle = PALETTE.amber;
  ctx.shadowColor = PALETTE.amber;
  ctx.shadowBlur = 18;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(CANVAS.WIDTH * 0.5 - 220, 82, 440, 42, 999);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = PALETTE.amberCore;
  ctx.font = "800 15px ui-monospace, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("LEVEL 5: ABYSSAL OVERDRIVE", CANVAS.WIDTH * 0.5, 103);
  ctx.restore();
}

function render() {
  const t = gameState.ambientTime;
  const shaking = gameState.shakeTimer > 0;
  ctx.save();
  if (shaking) {
    const mag = 6 * (gameState.shakeTimer / 0.22);
    ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
  }
  drawAbyssalBackdrop(t);
  drawBioluminescentVents(t);
  drawDepthGradient(t);
  drawHydraulicPistons();
  drawVentSurge();
  drawBallastCable();
  drawDiagonalConduitsAndTick();
  drawTwoNodeRig(t);
  drawAccessibilityMarkers();
  drawArcLockRing();
  drawDashTrailAndBadge();
  drawCapacitorOrbs();
  drawParticlesAndPopups();
  drawMarineSnow();

  if (typeof gameState.hooks.onRender === "function") {
    gameState.hooks.onRender(ctx, gameState);
  }

  drawAmberFlash();
  drawLevelBanner();
  drawVignette();
  ctx.restore();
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
  gameState.restart(true, gameState.level);
});

if (dom.btnNextLevel) {
  dom.btnNextLevel.addEventListener("click", () => {
    gameState.restart(true, Math.min(LEVELS.length, gameState.level + 1));
  });
}

if (dom.btnMute) {
  dom.btnMute.addEventListener("click", () => {
    gameState.muted = !gameState.muted;
    updateHUD();
  });
}

canvas.addEventListener("click", () => {
  if (gameState.mode === STATES.PLAY && !gameState.paused) {
    gameState.flipPolarity();
  }
});

canvas.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  if (gameState.mode === STATES.PLAY && !gameState.paused) {
    gameState.triggerDash();
  }
});

window.addEventListener("keydown", (event) => {
  if (event.repeat) return;
  const key = event.key.toLowerCase();

  if (key === "r") {
    gameState.restart(true);
  } else if (key === "m") {
    gameState.muted = !gameState.muted;
    updateHUD();
  } else if (key === "p" && gameState.mode === STATES.PLAY) {
    gameState.paused = !gameState.paused;
    syncOverlayUI();
  // Bind Q / E for snappy multi-node polarity shift cycling
  } else if (key === "q" && gameState.mode === STATES.PLAY && !gameState.paused) {
    gameState.rotateBrushShift(-1);
  } else if (key === "e" && gameState.mode === STATES.PLAY && !gameState.paused) {
    gameState.rotateBrushShift(1);
  } else if (key === "s" && gameState.mode === STATES.PLAY) {
    gameState.venting = true;
  } else if (key === " " && gameState.mode === STATES.PLAY && !gameState.paused) {
    event.preventDefault();
    gameState.triggerDash();
  } else if (
    (key === "a" || key === "d" || key === "arrowleft" || key === "arrowright") &&
    gameState.mode === STATES.PLAY &&
    !gameState.paused
  ) {
    gameState.flipPolarity();
  } else if ((key === "enter" || key === " ") && gameState.mode !== STATES.PLAY) {
    event.preventDefault();
    if (gameState.mode === STATES.MENU) {
      gameState.setState(STATES.PLAY);
    } else {
      gameState.restart(true);
    }
  }
});

window.addEventListener("keyup", (event) => {
  if (event.key.toLowerCase() === "s") {
    gameState.venting = false;
  }
});

window.addEventListener("resize", configureCanvas);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) lastTimestamp = 0;
});

// ---------- Boot ----------
configureCanvas();
resetParticles();
syncOverlayUI();
updateHUD();
requestAnimationFrame(frame);
