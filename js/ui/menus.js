// Main-menu / pause / game-over / victory button wiring.
import { chaseEl, musicEl } from '../audio/audio-config.js';
import { stopScream } from '../audio/scream.js';
import { GAME_STATE } from '../core/constants.js';
import { uiControls, uiMenu, uiSettings } from '../core/dom.js';
import { runState } from '../core/state.js';
import { continueGame, resetGame, resumeGame, returnToMainMenu } from '../game/flow.js';
import { openDifficultyScreen } from './difficulty-ui.js';
import { createListeners } from '../core/listeners.js';

const L = createListeners();

export function bindMenuButtons() {
    // Button Listeners
    L.on(document.getElementById('btn-play'), 'click', (e) => {
        e.currentTarget.blur();
        openDifficultyScreen();
    });
    L.on(document.getElementById('btn-controls'), 'click', (e) => {
        e.target.blur();
        uiMenu.classList.add('hidden');
        uiControls.classList.remove('hidden');
    });
    L.on(document.getElementById('btn-back'), 'click', (e) => {
        e.target.blur();
        uiControls.classList.add('hidden');
        uiMenu.classList.remove('hidden');
    });
    L.on(document.getElementById('btn-resume'), 'click', (e) => {
        e.target.blur();
        resumeGame();
    });
    L.on(document.getElementById('btn-restart-pause'), 'click', (e) => {
        e.target.blur();
        resetGame();
    });
    L.on(document.getElementById('btn-main-menu'), 'click', (e) => {
        e.target.blur();
        returnToMainMenu();
    });
    L.on(document.getElementById('btn-restart-go'), 'click', (e) => {
        e.target.blur();
        resetGame();
    });
    L.on(document.getElementById('btn-menu-go'), 'click', (e) => {
        e.target.blur();
        returnToMainMenu();
    });
    L.on(document.getElementById('btn-restart-vic'), 'click', (e) => {
        e.target.blur();
        resetGame();
    });
    L.on(document.getElementById('btn-menu-vic'), 'click', (e) => {
        e.target.blur();
        returnToMainMenu();
    });
    L.on(document.getElementById('btn-settings'), 'click', (e) => {
        e.currentTarget.blur();
        uiMenu.classList.add('hidden');
        uiSettings.classList.remove('hidden');
    });
    L.on(document.getElementById('btn-settings-back'), 'click', (e) => {
        e.currentTarget.blur();
        stopScream();                                    // end any "Test" playback
        if (runState.currentState !== GAME_STATE.PLAYING) { musicEl.pause(); chaseEl.pause(); }   // end any "Preview" playback
        uiSettings.classList.add('hidden');
        uiMenu.classList.remove('hidden');
    });
    L.on(document.getElementById('btn-continue'), 'click', (e) => {
        e.currentTarget.blur();
        continueGame();
    });
}

export function unbindMenus() { L.removeAll(); }
