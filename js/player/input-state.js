// Held-key state, player velocity, pointer-lock helpers.
import { gfxState } from '../core/state.js';

// Input State (Separated cleanly from camera rotation)
export const keys = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    sprint: false,
    jump: false
};
export const velocity = new THREE.Vector3();

// Clear all held movement keys and velocities
export function resetInputStates() {
    keys.forward = false;
    keys.backward = false;
    keys.left = false;
    keys.right = false;
    keys.sprint = false;
    keys.jump = false;
    velocity.set(0, 0, 0);
}

// Request Pointer Lock on the renderer canvas
export function requestGamePointerLock() {
    if (!gfxState.renderer || !gfxState.renderer.domElement) return;
    try {
        const promise = gfxState.renderer.domElement.requestPointerLock();
        if (promise && typeof promise.catch === 'function') {
            promise.catch(() => {});
        }
    } catch (err) {
        // Fallback for older browsers
    }
}

export function exitGamePointerLock() {
    if (document.pointerLockElement) {
        document.exitPointerLock();
    }
}

export function isPointerLocked() {
    return document.pointerLockElement === (gfxState.renderer && gfxState.renderer.domElement) ||
           document.pointerLockElement === document.body;
}
