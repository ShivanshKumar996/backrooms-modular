// Game flow: start / pause / resume / continue / restart / return to menu.
import { resetAudioState, stopAudio } from '../audio/audio.js';
import { resumeAudio } from '../audio/engine.js';
import { stopScream } from '../audio/scream.js';
import { GAME_STATE, MAX_STAMINA } from '../core/constants.js';
import { fullBattery } from '../core/difficulty.js';
import { uiHud, uiMenu, uiPause, uiTime } from '../core/dom.js';
import { enemyState, gfxState, playerState, runState } from '../core/state.js';
import { placeEnemyAtSpawn } from '../enemy/enemy.js';
import { animate } from './loop.js';
import { resetBatteries, spawnBatteries } from '../player/battery.js';
import { setFlashlightState } from '../player/flashlight.js';
import { exitGamePointerLock, requestGamePointerLock, resetInputStates } from '../player/input-state.js';
import { bindGameInput } from '../player/input.js';
import { resetPlayerTransform } from '../player/movement.js';
import { applyDifficultyHud, clearCatchEffects } from '../ui/hud.js';
import { hideAllScreens, updateContinueButton } from '../ui/screens.js';
import { lightingFxReset } from '../world/lighting.js';
import { generateMap } from '../world/maze.js';
import { init } from '../world/scene.js';

// Builds the 3D world once. Split out of startGame() so the opening cutscene can do this heavy work behind its
// first (black) shot instead of stalling the moment gameplay begins. Idempotent; starts no loop and no timers.
let loopStarted = false;

// Maze bookkeeping. A maze belongs to exactly one run: once a run has started on it ("used") it is never reused. The next new run
// or restart builds a fresh one. Resume / Continue never touch it, so a paused game keeps its layout.
let mazeUsed = false;       // true once a run has started on the current maze
let mazeBuiltFor = null;    // difficulty key the current maze was generated for (it decides the maze size)

function buildMaze() {
    generateMap();          // reads the selected difficulty -> sets the size -> carves a new random layout
    mazeUsed = false;
    mazeBuiltFor = runState.activeDifficultyKey;
}

// Idempotent per run: the opening cutscene calls it behind its first (black) shot, startGame() calls it again and finds the maze
// already built, so a new run never generates twice.
export function ensureWorld() {
    if (!gfxState.scene) {
        init();
        bindGameInput();      // input listeners (registered inside init() in the single-file version, same moment)
        buildMaze();
    } else if (mazeUsed || mazeBuiltFor !== runState.activeDifficultyKey) {
        buildMaze();          // new run (or another difficulty): fresh layout, size from the selected difficulty
    }
}

export function startGame() {
    ensureWorld();
    const freshMaze = !mazeUsed;   // built just for this run (spawn, batteries and enemy are already placed by generateMap)
    mazeUsed = true;
    if (!loopStarted) {
        loopStarted = true;
        runState.prevTime = performance.now();
        animate();
    } else {
        resetGameStates(freshMaze);
    }

    runState.sessionActive = false;
    updateContinueButton();
    resumeAudio();
    resetAudioState();

    applyDifficultyHud();
    resetInputStates();
    hideAllScreens();
    uiHud.classList.remove('hidden');

    runState.currentState = GAME_STATE.PLAYING;
    runState.prevTime = performance.now();
    requestGamePointerLock();
}

export function resumeGame() {
    if (runState.currentState !== GAME_STATE.PAUSED) return;
    resetInputStates();
    uiPause.classList.add('hidden');
    runState.currentState = GAME_STATE.PLAYING;
    runState.prevTime = performance.now();
    resumeAudio();
    requestGamePointerLock();
}

// Resume a run that was paused and then sent to the main menu
export function continueGame() {
    if (!runState.sessionActive || !gfxState.scene) return;
    runState.sessionActive = false;
    updateContinueButton();
    resetInputStates();
    hideAllScreens();
    uiHud.classList.remove('hidden');
    runState.currentState = GAME_STATE.PLAYING;
    runState.prevTime = performance.now();
    resumeAudio();
    requestGamePointerLock();
}

export function returnToMainMenu() {
    const canContinue = runState.currentState === GAME_STATE.PAUSED;
    resetInputStates();
    stopScream();
    stopAudio();            // music paused, audio context suspended
    exitGamePointerLock();
    clearCatchEffects();
    runState.currentState = GAME_STATE.MENU;
    runState.sessionActive = canContinue;
    hideAllScreens();
    uiHud.classList.add('hidden');
    uiMenu.classList.remove('hidden');
    updateContinueButton();
}

function resetGameStates(freshMaze = false) {
    resetInputStates();
    resetPlayerTransform();
    playerState.stamina = MAX_STAMINA;
    playerState.staminaDisplay = MAX_STAMINA;
    playerState.staminaRegenDelay = 0;
    playerState.sprintExhausted = false;
    runState.elapsedTime = 0;
    playerState.bobTimer = 0;
    uiTime.innerText = '00:00';
    // The difficulty is NOT touched here: restart keeps whatever was chosen. Only the run state is reset.
    playerState.battery = fullBattery();
    playerState.batteryDepleted = false;
    playerState.batteryLowShown = false;
    if (!freshMaze) {   // a brand-new maze already has its own pickups and enemy spawn (generateMap), so don't redo them
        if (playerState.batteriesBuiltFor !== runState.activeDifficultyKey) spawnBatteries();   // a different level was picked: rebuild (or remove) the pickups
        else resetBatteries();                                              // same level: every pickup is available again
    }
    setFlashlightState(true);
    applyDifficultyHud();
    clearCatchEffects();
    lightingFxReset();                // every ceiling light works again on a restart
    if (!freshMaze && enemyState.enemy) placeEnemyAtSpawn();   // fresh valid spawn far from the player, hunting resumes immediately
    resetAudioState();
}

export function resetGame() {
    runState.sessionActive = false;
    updateContinueButton();
    hideAllScreens();
    uiHud.classList.remove('hidden');
    buildMaze();                      // a restart is a new run: new random layout (same difficulty -> same size)
    mazeUsed = true;
    resetGameStates(true);
    resumeAudio();
    runState.currentState = GAME_STATE.PLAYING;
    runState.prevTime = performance.now();
    requestGamePointerLock();
}
