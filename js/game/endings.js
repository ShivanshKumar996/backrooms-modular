// Game over and victory screens.
import { chaseEl, musicEl } from '../audio/audio-config.js';
import { suspendAudioLater } from '../audio/engine.js';
import { GAME_STATE } from '../core/constants.js';
import { difficulty } from '../core/difficulty.js';
import { uiGameOver, uiGoFace, uiHud, uiVictory } from '../core/dom.js';
import { audioState, enemyState, gfxState, runState } from '../core/state.js';
import { formatTime, setText } from '../core/utils.js';
import { exitGamePointerLock, resetInputStates } from '../player/input-state.js';
import { updateContinueButton } from '../ui/screens.js';

function setGameOverFace() {
    if (!uiGoFace) return;
    if (enemyState.enemyPhotoData && enemyState.enemyPhotoData.canvas !== runState.goFaceCanvas) {
        try {
            uiGoFace.style.backgroundImage = 'url(' + enemyState.enemyPhotoData.canvas.toDataURL('image/jpeg', 0.85) + ')';
            runState.goFaceCanvas = enemyState.enemyPhotoData.canvas;
        } catch (err) { uiGoFace.style.backgroundImage = ''; }
    }
}

export function gameOver() {
    runState.currentState = GAME_STATE.GAME_OVER;
    runState.sessionActive = false;
    updateContinueButton();
    resetInputStates();
    exitGamePointerLock();
    if (!chaseEl.paused) chaseEl.pause();
    if (!musicEl.paused) musicEl.pause();     // music is already faded out; the scream keeps playing on its own channel
    setGameOverFace();
    uiHud.classList.add('hidden');
    uiGameOver.classList.remove('hidden');
    document.getElementById('go-time').innerText = formatTime(Math.floor(runState.elapsedTime));
    setText('go-diff', difficulty().name);
    if (gfxState.renderer) gfxState.renderer.domElement.classList.remove('catch-zoom', 'glitch');
    suspendAudioLater(6000);                  // let the scream / sting ring out, then release the audio context
}

export function winGame() {
    runState.currentState = GAME_STATE.VICTORY;
    runState.sessionActive = false;
    updateContinueButton();
    resetInputStates();
    exitGamePointerLock();
    uiHud.classList.add('hidden');
    uiVictory.classList.remove('hidden');
    document.getElementById('vic-time').innerText = formatTime(Math.floor(runState.elapsedTime));
    setText('vic-diff', difficulty().name);
    if (!musicEl.paused) musicEl.pause();
    if (!chaseEl.paused) chaseEl.pause();
    if (audioState.audioCtx && audioState.worldGain) audioState.worldGain.gain.setTargetAtTime(0, audioState.audioCtx.currentTime, 0.25);
    suspendAudioLater(1500);
}
