// Flashlight on/off state and HUD text.
import { playEmptyClick, playFlashlightClick } from '../audio/effects.js';
import { FLASH_INTENSITY } from '../core/constants.js';
import { batteryDead, batteryLow } from '../core/difficulty.js';
import { uiFlashlightStatus } from '../core/dom.js';
import { playerState } from '../core/state.js';

// Flashlight state. The battery drains (60 s) only while the light is ON; pickups recharge it.
export function setFlashlightState(on) {
    playerState.flashlightOn = on;
    if (playerState.flashlight) {
        playerState.flashlight.intensity = playerState.flashlightOn ? FLASH_INTENSITY : 0.0;
    }
    if (uiFlashlightStatus) {
        const dead = batteryDead();
        uiFlashlightStatus.innerText = playerState.flashlightOn ? 'ON' : (dead ? 'DEAD' : 'OFF');
        uiFlashlightStatus.style.color = playerState.flashlightOn
            ? (batteryLow() ? '#d9a06a' : '#e0d8b0')
            : (dead ? '#a8462f' : '#777');
    }
}

export function toggleFlashlight() {
    if (!playerState.flashlightOn && batteryDead()) {   // dead battery: nothing to switch on
        playEmptyClick();
        return;
    }
    setFlashlightState(!playerState.flashlightOn);
    playFlashlightClick(playerState.flashlightOn);
}
