/**
 * G1099 "Nautilus Commutator" - Core Configuration
 * Shared constants, palette, physics clamp, and layout geometry.
 *
 * Balance Notes:
 * - Level 1 (40s): Gentle 2-node starter, no depth gradient, generous climb (+18/s vs -11/s).
 * - Level 2 (50s): Introduces rising depth gradient (+3.4/s) and ballast vent (hold S).
 * - Level 3 (60s): 3-node rig + Arc Flash Interrupt every 14s (2.0s lock, -12 DC penalty).
 * - Level 4 (70s): 4-node array + Vent Surge every 15s + rotor reversals every 10s.
 * - Level 5 (75s): Oscillating speed + staggered surges/locks + Final Surge climax (last 20s).
 * - Global loop clamp: MAX_DT = 0.05s prevents physics jumps on tab switch.
 */

export const GAME_ID = "G1099";
export const GAME_TITLE = "Nautilus Commutator";

export const CANVAS = Object.freeze({
  WIDTH: 1280,
  HEIGHT: 720,
});

export const LOOP = Object.freeze({
  MAX_DT: 0.05, // Clamped delta time in seconds (<= 0.05s)
});

export const STATES = Object.freeze({
  MENU: "MENU",
  PLAY: "PLAY",
  WIN: "WIN",
  LOSE: "LOSE",
});

export const PALETTE = Object.freeze({
  abyssTop: "#030c16",
  abyssMid: "#041624",
  abyssBottom: "#01050a",
  ridgeFar: "#05121d",
  ridgeNear: "#071825",
  trenchFloor: "#030b13",
  cyanCore: "#6affff",
  cyan: "#2ef2ff",
  cyanDeep: "#0a8ca6",
  amberCore: "#ffe099",
  amber: "#ffaa33",
  amberDeep: "#c45f0a",
  neutralCore: "#d8ecf5",
  neutral: "#7c9db0",
  copperBright: "#ffd099",
  copper: "#e88d48",
  copperMid: "#b55d25",
  copperDark: "#5e2a10",
  brass: "#d9b066",
  win: "#48ffbe",
  lose: "#ff5b6e",
  hudText: "#eaf8fc",
});

/**
 * Hydrothermal vent chimneys anchoring the abyssal trench backdrop.
 * Positioned wide to leave generous open space around the central rig.
 */
export const VENTS = Object.freeze([
  { x: 145, y: 690, width: 78, height: 420, strength: 1.0, phase: 0.0 },
  { x: 315, y: 706, width: 54, height: 310, strength: 0.8, phase: 1.4 },
  { x: 965, y: 704, width: 58, height: 325, strength: 0.85, phase: 2.8 },
  { x: 1135, y: 688, width: 82, height: 435, strength: 1.05, phase: 4.1 },
]);

/**
 * Centered two-node commutator rig geometry.
 */
export const ROTOR_CONFIG = Object.freeze({
  centerX: 640,
  centerY: 372,
  rotorRadius: 116,
  brushRadius: 184,
  outerGuideRadius: 238,
  baseSpinSpeed: 0.65, // calm rad/s in Level 1
});

export const FLOW_CONFIG = Object.freeze({
  climbRate: 16, // % per second when aligned
  drainRate: 14, // % per second when misaligned
  smoothThreshold: 35, // dcFlow % above which ballast cable pulses travel smoothly
});

export const BATTERY_CONFIG = Object.freeze({
  initial: 100,
  lowThreshold: 25,
  trickleRate: 4.5, // % per second passive recharge when idle and not overheating
  idleDelay: 0.65, // seconds after last flip before trickle recharge resumes
  interpSpeed: 6.5, // smoothing factor for displayed battery values
});

export const DASH_CONFIG = Object.freeze({
  cost: 28, // drains Battery A first, then Battery B
  duration: 0.24, // brief invulnerability frames (s)
  trailDuration: 0.34, // afterimage trail fade time (s)
  lowPowerFlash: 1.1, // LOW POWER badge display duration (s)
});

/**
 * Level definitions - Level 1 is a 40s guided easy starter.
 * Level 2 is a 50s stage with a gentle rising depth gradient & ballast vent (hold S).
 */
export const LEVELS = Object.freeze([
  Object.freeze({
    id: 1,
    name: "Guided Starter",
    targetTime: 40, // seconds to survive for WIN
    commutators: 1,
    nodes: 2,
    rotorSpeed: 0.58, // gentle spin speed (rad/s)
    depthGradient: false, // zero crushing depth gradients
    dashPenalties: false, // disabled so players focus solely on DC flow
    climbRate: 18,
    drainRate: 11,
    depthRiseRate: 0,
    ventPushRate: 0,
    ventFlowCost: 0,
    chevronThreshold: 65,
  }),
  Object.freeze({
    id: 2,
    name: "Abyssal Gradient",
    targetTime: 50, // 50s stage with active dual-battery dashes & gentle depth gradient
    commutators: 1,
    nodes: 2,
    rotorSpeed: 0.72,
    depthGradient: true,
    dashPenalties: true,
    climbRate: 17,
    drainRate: 13,
    depthRiseRate: 3.4, // % pressure per second rising from the abyssal floor
    ventPushRate: 16, // % pressure pushed down per second while holding S
    ventFlowCost: 9, // % DC Flow traded per second while holding S
    chevronThreshold: 65, // amber chevrons telegraph past 65%
    arcInterruptInterval: 0,
    arcLockDuration: 0,
    arcPenaltyFlow: 0,
    arcStunDuration: 0,
  }),
  Object.freeze({
    id: 3,
    name: "Arc Flash Interrupt",
    targetTime: 60, // 60s stage with 3 nodes & Arc Flash Interrupt every 14s
    commutators: 1,
    nodes: 3,
    rotorSpeed: 0.86,
    depthGradient: true,
    dashPenalties: true,
    climbRate: 17,
    drainRate: 14,
    depthRiseRate: 3.6, // steady, fair pace
    ventPushRate: 16,
    ventFlowCost: 9,
    chevronThreshold: 65,
    arcInterruptInterval: 14, // locks a random node every 14s
    arcLockDuration: 2.0, // amber overload for 2.0s
    arcPenaltyFlow: 12, // DC Flow hit when flipping onto locked node
    arcStunDuration: 0.3, // 0.3s input stun
    ventSurgeInterval: 18, // gentle early Vent Surge preview
    ventSurgeWarn: 1.2,
    ventSurgeBatDrain: 8,
    ventSurgeDepthNudge: 6,
    reversalInterval: 15, // early rotor reversal every 15s
    reversalWarn: 1.0,
  }),
  Object.freeze({
    id: 4,
    name: "Four-Node Array",
    targetTime: 70, // 70s stage with 4-node rig & diagonal conduits
    commutators: 1,
    nodes: 4,
    rotorSpeed: 1.02,
    depthGradient: true,
    dashPenalties: true,
    climbRate: 17,
    drainRate: 14,
    depthRiseRate: 4.5, // tighter crushing depth gradient
    ventPushRate: 16,
    ventFlowCost: 9,
    chevronThreshold: 65,
    arcInterruptInterval: 14,
    arcLockDuration: 2.0,
    arcPenaltyFlow: 12,
    arcStunDuration: 0.3,
    ventSurgeInterval: 15, // thermal wave every 15s
    ventSurgeWarn: 1.2, // dashed warning band 1.2s before impact
    ventSurgeBatDrain: 10, // drains -10 Battery on impact
    ventSurgeDepthNudge: 8, // nudges depth line up
    reversalInterval: 10, // rotor reversal every 10s
    reversalWarn: 1.0, // radial warning tick 1.0s before flip
    oscillateSpeed: false,
  }),
  Object.freeze({
    id: 5,
    name: "Abyssal Core Overdrive",
    targetTime: 75, // 75s finale
    commutators: 1,
    nodes: 4,
    rotorSpeed: 1.08,
    oscillateSpeed: true, // oscillating rotor speeds
    depthGradient: true,
    dashPenalties: true,
    climbRate: 18,
    drainRate: 14,
    depthRiseRate: 4.2,
    ventPushRate: 17,
    ventFlowCost: 8,
    chevronThreshold: 65,
    arcInterruptInterval: 12, // staggered with vent surges
    arcLockDuration: 1.8,
    arcPenaltyFlow: 12,
    arcStunDuration: 0.3,
    ventSurgeInterval: 13,
    ventSurgeWarn: 1.2,
    ventSurgeBatDrain: 10,
    ventSurgeDepthNudge: 7,
    reversalInterval: 9,
    reversalWarn: 1.0,
  }),
]);

export const INITIAL_STATE = Object.freeze({
  level: 1,
  maxLevels: 5,
  sync: 50,
  dcFlow: 50,
  hull: 100,
  elapsed: 0,
  score: 0,
});
