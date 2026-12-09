// Cross-cutting constants: player tuning, stamina tuning, map size, game-state enum, battery tuning.

// Player Collider & Movement Constants
export const WALL_HEIGHT = 16;
export const EYE_HEIGHT = WALL_HEIGHT / 2; // 8.0
export const PLAYER_RADIUS = 3.2;
export const WALK_SPEED = 28.0;
export const SPRINT_SPEED = 48.0;
export const ACCELERATION = 14.0;
export const FRICTION = 10.0;
export const GRAVITY = 85.0;
export const JUMP_FORCE = 34.0;
export const MOUSE_SENSITIVITY = 0.0022;
export const MAX_PITCH = Math.PI / 2 - 0.08; // Clamped vertical look (~85 deg)

// Footstep strides (world units travelled per step) - sprint = longer stride but much higher speed => faster cadence
export const WALK_STRIDE = 15.0;
export const SPRINT_STRIDE = 19.0;

// Flashlight
export const FLASH_INTENSITY = 3.4;
export const DEFAULT_DIFFICULTY = 'level1';
export const DIFFICULTY_KEY = 'backrooms.difficulty.v1';
// Seconds in a full battery. Unlimited levels never read it for gameplay, it is only an inert placeholder.
export const BATTERY_IDLE = 60;

// Flashlight battery (limited-battery levels only): shared tuning that is the same for every level
export const BATTERY_LOW = 10;               // below this the light flickers and the bar turns red
export const BATTERY_PICKUP_RADIUS = 7;

// Game State
export const GAME_STATE = {
    MENU: 0,
    PLAYING: 1,
    PAUSED: 2,
    GAME_OVER: 3,
    VICTORY: 4,
    CUTSCENE: 5      // opening cutscene: no gameplay input, no gameplay timers
};

// Stamina (rebalanced: +75% capacity, -35% drain, +40% regen, 1s regen delay after sprinting)
export const MAX_STAMINA = 175;            // was 100
export const STAMINA_DRAIN = 14.3;         // per second while sprinting (was 22)
export const STAMINA_REGEN = 21.0;         // per second while walking / standing (was 15)
export const STAMINA_REGEN_DELAY = 1.0;    // seconds after sprinting before regen starts
export const SPRINT_RESTART_FRACTION = 0.15; // after fully exhausting, sprint is locked until 15% is recovered
export const EXHAUSTED_WALK_MULT = 0.85;   // while sprint-locked (out of breath) walking is 15% slower; set to 1.0 to disable

// Map Settings
export const TILE_SIZE = 15;

// MAP_WIDTH / MAP_HEIGHT are ES-module LIVE BINDINGS: every module that does `import { MAP_WIDTH }` sees the new value the moment
// setMapSize() runs, so no importer had to change. Only generateMap() (world/maze.js) calls setMapSize(), once per new maze,
// before anything reads the grid. Read them inside functions, never cache them in a top-level const.
export let MAP_WIDTH = 35;
export let MAP_HEIGHT = 35;

// Maze size (cells per side) for each difficulty.
export const MAZE_SIZE_BY_DIFFICULTY = {
    level1: 35,     // Level 1 - Easy
    level2: 40,     // Level 2 - Medium
    level3: 45,     // Level 3 - Hard
    hardcore: 50    // Hardcore - Extreme
};
export const DEFAULT_MAZE_SIZE = 35;
const MAZE_SIZES_IN_ORDER = [35, 40, 45, 50];   // difficulty order: Level 1, Level 2, Level 3, Hardcore

// `index` (optional) is the difficulty's position in the DIFFICULTIES list, used when the key names are not the ones above.
export function mazeSizeForDifficulty(key, index = -1) {
    if (Object.prototype.hasOwnProperty.call(MAZE_SIZE_BY_DIFFICULTY, key)) return MAZE_SIZE_BY_DIFFICULTY[key];
    if (index >= 0 && index < MAZE_SIZES_IN_ORDER.length) return MAZE_SIZES_IN_ORDER[index];
    const k = String(key || '').toLowerCase();
    if (/hardcore|extreme/.test(k)) return MAZE_SIZE_BY_DIFFICULTY.hardcore;
    if (/3|hard/.test(k)) return MAZE_SIZE_BY_DIFFICULTY.level3;
    if (/2|medium/.test(k)) return MAZE_SIZE_BY_DIFFICULTY.level2;
    return DEFAULT_MAZE_SIZE;
}

export function setMapSize(width, height = width) {
    MAP_WIDTH = width;
    MAP_HEIGHT = height;
}
