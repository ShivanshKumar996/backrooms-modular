// DIFFICULTY — the single source of truth for every difficulty-dependent number, plus the helpers that read it.
import { BATTERY_IDLE, BATTERY_LOW } from './constants.js';
import { playerState, runState } from './state.js';

// ============================================================================
// DIFFICULTY — the single source of truth.
// Every difficulty-dependent number in the game is read from this table through the helpers below
// (difficulty(), enemySpeedMult(), batteryEnabled(), fullBattery() ...). Nothing else in the code
// compares against a level name, so a new level (or a re-tune) is a change to this table only.
//
//   enemySpeedMult : multiplier on all of Kanye's speeds (base, ramp, lunge and caps). 1.0 = the game's original pace.
//   battery        : { enabled:false } -> unlimited flashlight, no pickups, no battery HUD.
//                    { enabled:true, max, pickupSeconds, count } -> drains while the light is on,
//                    `count` pickups spawn in the maze and each restores `pickupSeconds` (capped at `max`).
//   threat         : 1-4, only used by the selection screen's danger meter.
// ============================================================================
export const DIFFICULTIES = {
    level1: {
        id: 'level1', name: 'Level 1', tier: 'Easy', threat: 1,
        blurb: 'He walks. The light never fails. Take your time.',
        enemySpeedMult: 1.0,
        battery: { enabled: false }
    },
    level2: {
        id: 'level2', name: 'Level 2', tier: 'Medium', threat: 2,
        blurb: 'He walks a little faster. The light still holds, but you have less time to spare.',
        enemySpeedMult: 1.12,
        battery: { enabled: false }
    },
    level3: {
        id: 'level3', name: 'Level 3', tier: 'Hard', threat: 3,
        blurb: 'The light is running out. Find batteries in the dark, or find your way without one.',
        enemySpeedMult: 1.0,
        battery: { enabled: true, max: 60, pickupSeconds: 30, count: 10 }
    },
    hardcore: {
        id: 'hardcore', name: 'HARDCORE', tier: 'Extreme', threat: 4,
        blurb: 'He is fast. The battery is short and the maze is stingy. Every wrong turn counts.',
        enemySpeedMult: 1.3,
        battery: { enabled: true, max: 45, pickupSeconds: 20, count: 7 }
    }
};

export function difficulty() { return DIFFICULTIES[runState.activeDifficultyKey]; }
export function enemySpeedMult() { return difficulty().enemySpeedMult; }
export function batteryEnabled() { return !!difficulty().battery.enabled; }
export function fullBattery() { return batteryEnabled() ? difficulty().battery.max : BATTERY_IDLE; }
// These are always false on unlimited levels, so the battery can never dim, kill or flicker the light there.
export function batteryLow()  { return batteryEnabled() && playerState.battery < BATTERY_LOW; }
export function batteryDead() { return batteryEnabled() && playerState.battery <= 0; }
