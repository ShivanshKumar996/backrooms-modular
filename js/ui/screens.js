// Show / hide whole screens, Continue button.
import {
    uiContinue,
    uiControls,
    uiDifficultyScreen,
    uiGameOver,
    uiMenu,
    uiPause,
    uiSettings,
    uiVictory
} from '../core/dom.js';
import { runState } from '../core/state.js';

// ============================================================================
// GAME FLOW
// ============================================================================
export function updateContinueButton() {
    if (uiContinue) uiContinue.classList.toggle('hidden', !runState.sessionActive);
}

export function hideAllScreens() {
    uiMenu.classList.add('hidden');
    uiControls.classList.add('hidden');
    if (uiSettings) uiSettings.classList.add('hidden');
    if (uiDifficultyScreen) uiDifficultyScreen.classList.add('hidden');
    uiPause.classList.add('hidden');
    uiGameOver.classList.add('hidden');
    uiVictory.classList.add('hidden');
}
