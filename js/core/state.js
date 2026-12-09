// SHARED MUTABLE STATE. Every variable that several systems read/write lives in exactly one named object here.
// Rule: a variable lives in a namespace here only if it is reassigned AND used by more than one module.
// Variables used by a single module stay private to that module.
import { BATTERY_IDLE, DEFAULT_DIFFICULTY, GAME_STATE, MAX_STAMINA, WALK_STRIDE } from './constants.js';

// Three.js scene graph handles (created once by init()).
export const gfxState = {
    // UPGRADE NOTES: adapted to the new HTML/CSS. Added: flashlight battery + pickups, Settings (master / music / scream),
    // separate custom music + caught-scream audio systems, Continue button, catch / game-over effects.
    // THE BACKROOMS — Atmosphere, Audio & Hunting AI update
    // Original systems preserved: maze map, first-person controls, flashlight, menus, timer, exit, game over.
    camera: undefined,
    scene: undefined,
    renderer: undefined,
    playerYawObject: undefined,
    playerPitchObject: undefined,
    ambientLight: null,
};

// World data built by the maze generator / environment.
export const worldState = {
    objects: [],
    exitDoor: undefined,
    mapGrid: [],
    // ENVIRONMENT: procedural materials, textures and detail geometry
    //
    // Everything is generated at runtime with canvas (no downloads). Design rules:
    //  * Walls are ONE merged mesh. Each wall face picks one of 8 wallpaper tiles from an atlas (random mirroring + tint),
    //    so no two neighbouring walls look the same, at one draw call instead of one per wall cell.
    //  * The repeating floor/ceiling textures only carry fine detail (fibres, pits, seams). Everything large and unique
    //    (stains, dirt along walls, discoloured tiles) lives in an overlay map that covers the whole floor / ceiling ONCE and
    //    is painted from the real maze layout, so the pattern never visibly repeats.
    //  * Footprints, peeling paper, outlets, vents, broken ceiling tiles are one small decal mesh.
    //  * Only stable Three.js r128 features are used: MeshStandardMaterial map / normalMap / roughnessMap / vertexColors,
    //    BufferGeometry, InstancedMesh. No shader patching.
    // Collision is untouched (it reads mapGrid). Added geometry never protrudes more than 0.8 units; PLAYER_RADIUS is 3.2.
    envDisposables: [],   // textures / geometries / materials of the current environment (freed on regeneration)
};

// Lighting + atmosphere runtime.
export const lightState = {
    fixtures: [],   // {x, z} world positions of ceiling fluorescents
    poolTimer: 0,
    lightClock: 0,
    flick: 1,   // global light flicker multiplier
    fixtureGlowMat: null,   // additive halo around working fixtures; dimmed together with the lights in updateAtmosphere
    deadFixtures: [],   // {x, z} ceiling fixtures that exist but are switched off
};

// Game-run state: state machine, timers, current difficulty.
export const runState = {
    prevTime: performance.now(),
    activeDifficultyKey: DEFAULT_DIFFICULTY,   // chosen on the selection screen, kept for the whole session (restart / pause / continue never touch it)
    currentState: GAME_STATE.MENU,
    elapsedTime: 0,   // Accumulated in seconds via delta time
    sessionActive: false,   // a paused run exists that "Continue" can resume
    debugVisible: false,
    goFaceCanvas: null,
};

// Player runtime: movement flags, stamina, flashlight, battery.
export const playerState = {
    canJump: false,
    isGrounded: true,
    flashlightOn: true,
    battery: BATTERY_IDLE,
    batteryDepleted: false,   // true only when the battery ran dry on its own
    batteries: [],   // { mesh, taken, phase }
    batteriesBuiltFor: null,   // difficulty key the current pickups were spawned for
    // Mechanics
    stamina: MAX_STAMINA,
    staminaDisplay: MAX_STAMINA,   // eased value used only for the HUD bar
    staminaRegenDelay: 0,
    sprintExhausted: false,
    flashlight: undefined,
    bobTimer: 0,
    stepSide: 0,
    stepDist: WALK_STRIDE * 0.6,
    // FLASHLIGHT BATTERY: HUD + collectible pickups
    batteryLowShown: false,
};

// Opening cutscene runtime (shared by cutscene + cutscene audio).
export const cutsceneState = {
    cut: null,   // the live cutscene (null when none is playing)
};

// Enemy object + its photo.
export const enemyState = {
    enemy: null,
    enemyPhotoData: null,   // { canvas, source }
};

// Web Audio handles + music / chase / scream runtime flags.
export const audioState = {
    chaseFade: 0,   // 0..1, follows the enemy's proximity
    chaseRetryTimer: 0,
    screamPlayed: false,   // guarantees the scream fires exactly once per catch
    musicFade: 1,   // 0..1, fades the custom track out the moment the player is caught
    musicRetryTimer: 0,
    // AUDIO ENGINE (100% procedural Web Audio — no copyrighted assets)
    audioCtx: null,
    masterGain: null,
    worldGain: null,
    reverbSend: null,
    noiseBuffer: null,
    tensionSmooth: 0,
    distantWalk: null,
    chaseAuto: null,   // { src, name } of the auto-detected file
    chasePrimed: false,
    chaseActive: false,   // inside the proximity radius (with a small exit margin so the edge can't make it chatter)
};

export const ai = {
    state: 'HUNTING',
    path: [],
    repathTimer: 0,
    losTimer: 0,
    hasLOS: false,
    fallback: false,
    dist: 999,
    speed: 0,
    stuckTimer: 0,
    stuckMoved: 0,
    stuckCount: 0,
    stepAccum: 0,
    caught: false,
    caughtTimer: 0,
    lastValidPlayerCell: [1, 1],
    relocations: 0
};
