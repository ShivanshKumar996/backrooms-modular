// HUD helpers: catch effects, debug line, difficulty HUD.
import { batteryEnabled, difficulty, enemySpeedMult } from '../core/difficulty.js';
import { uiBatteryBox, uiCatchFx, uiDebug, uiDifficultyHud } from '../core/dom.js';
import { ai, audioState, enemyState, gfxState, playerState, runState } from '../core/state.js';
import { renderBatteryHud } from '../player/battery.js';

export function clearCatchEffects() {
    if (uiCatchFx) { uiCatchFx.classList.remove('run'); uiCatchFx.classList.add('hidden'); }
    if (gfxState.renderer) gfxState.renderer.domElement.classList.remove('catch-zoom', 'glitch');
}

export function updateDebug() {
    if (!runState.debugVisible || !uiDebug || !enemyState.enemy) return;
    uiDebug.innerText = `state ${ai.state}  dist ${ai.dist.toFixed(0)}  speed ${ai.speed.toFixed(1)}  path ${ai.path.length}  LOS ${ai.hasLOS ? 'Y' : 'N'}  tension ${audioState.tensionSmooth.toFixed(2)}  ${difficulty().name} x${enemySpeedMult().toFixed(2)}  battery ${batteryEnabled() ? playerState.battery.toFixed(0) + 's' : 'unlimited'}`;
}

// HUD: battery bar + percentage only exist on limited-battery levels; the level name is always shown
export function applyDifficultyHud() {
    const d = difficulty();
    if (uiBatteryBox) uiBatteryBox.classList.toggle('hidden', !batteryEnabled());
    if (uiDifficultyHud) {
        uiDifficultyHud.textContent = d.name;
        uiDifficultyHud.dataset.diff = d.id;
    }
    renderBatteryHud();
}
