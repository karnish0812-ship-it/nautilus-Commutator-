/**
 * G1099 "Nautilus Commutator" - Core Configuration
 * Shared constants, palette, physics clamp, and layout geometry.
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
 * Thermal vent emitters anchoring the abyssal trench backdrop.
 */
export const VENTS = Object.freeze([
  { x: 185, y: 690, width: 82, height: 420, strength: 1.0, phase: 0.0 },
  { x: 430, y: 705, width: 64, height: 340, strength: 0.85, phase: 1.4 },
  { x: 850, y: 702, width: 70, height: 365, strength: 0.9, phase: 2.8 },
  { x: 1095, y: 688, width: 88, height: 440, strength: 1.05, phase: 4.1 },
]);

/**
 * Core copper commutator rotor rings rendered at stage center.
 */
export const ROTOR_CONFIG = Object.freeze({
  centerX: 640,
  centerY: 382,
  rings: [
    { radius: 215, teeth: 18, speed: 0.12, thickness: 18, dir: 1 },
    { radius: 158, teeth: 12, speed: -0.24, thickness: 22, dir: -1 },
    { radius: 104, teeth: 8, speed: 0.42, thickness: 16, dir: 1 },
  ],
  satelliteCount: 4,
  satelliteOrbit: 268,
});

export const INITIAL_STATE = Object.freeze({
  level: 1,
  maxLevels: 5,
  sync: 0,
  hull: 100,
  elapsed: 0,
  score: 0,
});
