// Keyboard / mouse / pointer-lock / blur event handlers.
import { playJumpSound } from '../audio/effects.js';
import { resumeAudio } from '../audio/engine.js';
import { GAME_STATE, JUMP_FORCE, MAX_PITCH, MOUSE_SENSITIVITY } from '../core/constants.js';
import { uiDebug } from '../core/dom.js';
import { ai, gfxState, playerState, runState } from '../core/state.js';
import { pauseGame } from '../game/pause.js';
import { toggleFlashlight } from './flashlight.js';
import { isPointerLocked, keys, requestGamePointerLock, resetInputStates, velocity } from './input-state.js';
import { createListeners } from '../core/listeners.js';

function onMouseMove(event) {
    if (runState.currentState !== GAME_STATE.PLAYING || !isPointerLocked() || (typeof ai !== 'undefined' && ai.caught)) return;

    const movementX = event.movementX || 0;
    const movementY = event.movementY || 0;

    // Guard against occasional browser spikes on lock acquisition
    if (Math.abs(movementX) > 600 || Math.abs(movementY) > 600) return;

    // Horizontal rotation (Yaw) rotates the player horizontally
    gfxState.playerYawObject.rotation.y -= movementX * MOUSE_SENSITIVITY;

    // Vertical rotation (Pitch) rotates camera pitch and is strictly clamped
    gfxState.playerPitchObject.rotation.x -= movementY * MOUSE_SENSITIVITY;
    gfxState.playerPitchObject.rotation.x = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, gfxState.playerPitchObject.rotation.x));
}

function onPointerLockChange() {
    if (!isPointerLocked()) {
        // Pointer lock was released (e.g., player pressed ESC or switched window)
        if (runState.currentState === GAME_STATE.PLAYING) {
            pauseGame();
        }
    }
}

function onPointerLockError() {
    // If pointer lock fails, ensure keys don't stick
    resetInputStates();
}

function onWindowBlur() {
    resetInputStates();
    if (runState.currentState === GAME_STATE.PLAYING) {
        pauseGame();
    }
}

function isTypingInInput(event) {
    const tag = event.target && event.target.tagName ? event.target.tagName.toUpperCase() : '';
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (event.target && event.target.isContentEditable);
}

function onKeyDown(event) {
    if (isTypingInInput(event)) return;

    // Any key press counts as a user gesture: make sure audio is allowed to run
    if (runState.currentState === GAME_STATE.PLAYING) resumeAudio();

    // Prevent default browser scrolling/actions for game keys
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyF'].includes(event.code)) {
        event.preventDefault();
    }

    // Handle ESC pause/resume toggle if pointer lock wasn't active
    if (event.code === 'Escape') {
        if (runState.currentState === GAME_STATE.PLAYING) {
            pauseGame();
        }
        return;
    }

    // Debug overlay (enemy state / distance)
    if (event.code === 'Backquote') {
        runState.debugVisible = !runState.debugVisible;
        if (uiDebug) uiDebug.classList.toggle('hidden', !runState.debugVisible);
        return;
    }

    if (runState.currentState !== GAME_STATE.PLAYING) return;
    if (typeof ai !== 'undefined' && ai.caught) return;

    switch (event.code) {
        case 'KeyW':
        case 'ArrowUp':
            keys.forward = true;
            break;
        case 'KeyS':
        case 'ArrowDown':
            keys.backward = true;
            break;
        case 'KeyA':
        case 'ArrowLeft':
            keys.left = true;
            break;
        case 'KeyD':
        case 'ArrowRight':
            keys.right = true;
            break;
        case 'ShiftLeft':
        case 'ShiftRight':
            keys.sprint = true;
            break;
        case 'Space':
            keys.jump = true;
            if (playerState.isGrounded && playerState.canJump && !event.repeat) {
                velocity.y = JUMP_FORCE;
                playerState.isGrounded = false;
                playerState.canJump = false;
                playJumpSound();
            }
            break;
        case 'KeyF':
            if (!event.repeat) {
                toggleFlashlight();
            }
            break;
    }
}

function onKeyUp(event) {
    switch (event.code) {
        case 'KeyW':
        case 'ArrowUp':
            keys.forward = false;
            break;
        case 'KeyS':
        case 'ArrowDown':
            keys.backward = false;
            break;
        case 'KeyA':
        case 'ArrowLeft':
            keys.left = false;
            break;
        case 'KeyD':
        case 'ArrowRight':
            keys.right = false;
            break;
        case 'ShiftLeft':
        case 'ShiftRight':
            keys.sprint = false;
            break;
        case 'Space':
            keys.jump = false;
            break;
    }
}

// ---- listeners that the single-file version registered inside init() (same events, same handlers, same options) ----
const L = createListeners();
export function bindGameInput() {
    // Clicking the canvas while in PLAYING state re-locks pointer if unlocked
    L.on(gfxState.renderer.domElement, 'click', () => {
        if (runState.currentState === GAME_STATE.PLAYING && !isPointerLocked()) {
            requestGamePointerLock();
        }
    });

    // Mouse Look Handler (independent of WASD movement)
    L.on(document, 'mousemove', onMouseMove, false);

    // Pointer Lock Change Handler
    L.on(document, 'pointerlockchange', onPointerLockChange, false);
    L.on(document, 'pointerlockerror', onPointerLockError, false);

    // Keyboard Input Handlers
    L.on(window, 'keydown', onKeyDown, { passive: false });
    L.on(window, 'keyup', onKeyUp, { passive: false });

    // Handle Browser Focus Loss & Tab Switching cleanly
    L.on(window, 'blur', onWindowBlur);
    L.on(document, 'visibilitychange', () => {
        if (document.hidden) onWindowBlur();
    });
}

export function unbindGameInput() { L.removeAll(); }
