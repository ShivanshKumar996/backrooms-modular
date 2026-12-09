// Pause (kept separate so the input handlers can pause without importing the whole game flow).
import { stopAudio } from '../audio/audio.js';
import { GAME_STATE } from '../core/constants.js';
import { uiPause } from '../core/dom.js';
import { ai, runState } from '../core/state.js';
import { exitGamePointerLock, resetInputStates } from '../player/input-state.js';

export function pauseGame() {
    if (runState.currentState !== GAME_STATE.PLAYING || ai.caught) return;   // never interrupt the capture sequence
    runState.currentState = GAME_STATE.PAUSED;
    resetInputStates();
    uiPause.classList.remove('hidden');
    stopAudio();
    exitGamePointerLock();
}
