// THE BACKROOMS — entry point (ES module).
//
// UPGRADE NOTES (carried over from the single-file version): adapted to the new HTML/CSS. Added: flashlight battery + pickups,
// Settings (master / music / scream), separate custom music + caught-scream audio systems, Continue button, catch / game-over effects.
// THE BACKROOMS — Atmosphere, Audio & Hunting AI update
// Original systems preserved: maze map, first-person controls, flashlight, menus, timer, exit, game over.
//
// This file only wires the systems together. The order below is EXACTLY the order in which the old script.js executed its
// top-level statements (listener registration, photo preload, saved-settings load, UI build), so start-up behaviour is unchanged.
import { bindMenuButtons } from './ui/menus.js';
import { bindEnemyUpload, preloadEnemyPhoto, unbindPhoto } from './enemy/photo.js';
import { bindAudioUnlock, unbindEngine } from './audio/engine.js';
import { bindDifficultyScreen, loadSavedDifficulty, buildDifficultyUI, unbindDifficultyUi } from './ui/difficulty-ui.js';
import { bindCutsceneLockHint, unbindCutscene } from './cutscene/cutscene.js';
import { bindCustomAudioErrors, bindUnloadCleanup, unbindCustomAudio } from './audio/custom-audio.js';
import { loadSettings } from './audio/audio-config.js';
import { applyDifficultyHud } from './ui/hud.js';
import { buildSettingsUI } from './ui/settings.js';
import { autoLoadChaseSong, bindChasePriming, unbindMusic } from './audio/music.js';
import { unbindMenus } from './ui/menus.js';
import { unbindGameInput } from './player/input.js';
import { unbindScene } from './world/scene.js';
import { stopLoop } from './game/loop.js';

function start() {
    bindMenuButtons();            // main menu / pause / game over / victory buttons
    bindEnemyUpload();            // optional manual enemy photo picker
    preloadEnemyPhoto();          // start looking for the enemy photo as soon as the page loads
    bindAudioUnlock();            // autoplay policy: the first real interaction unlocks audio
    bindDifficultyScreen();       // difficulty screen buttons + arrow-key navigation
    bindCutsceneLockHint();       // hide the "click to look around" hint once the pointer is locked
    bindCustomAudioErrors();      // fall back to generated audio when a custom file fails

    // INIT of the UI systems
    loadSettings();
    loadSavedDifficulty();
    buildDifficultyUI();
    applyDifficultyHud();
    buildSettingsUI();
    autoLoadChaseSong();
    bindChasePriming();
    bindUnloadCleanup();
}

// Removes every listener / animation frame this game registered (the game itself never calls this; it is for hosts and tests).
export function shutdown() {
    stopLoop();
    unbindGameInput();
    unbindScene();
    unbindMenus();
    unbindPhoto();
    unbindEngine();
    unbindDifficultyUi();
    unbindCutscene();
    unbindCustomAudio();
    unbindMusic();
}

start();
