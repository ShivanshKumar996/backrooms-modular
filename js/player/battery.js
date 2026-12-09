// Flashlight battery drain, HUD and collectible battery pickups.
import { playBatteryPickup, playEmptyClick } from '../audio/effects.js';
import { BATTERY_LOW, BATTERY_PICKUP_RADIUS, MAP_HEIGHT, MAP_WIDTH } from '../core/constants.js';
import { batteryEnabled, batteryLow, difficulty, fullBattery } from '../core/difficulty.js';
import { uiBattery, uiBatteryPct } from '../core/dom.js';
import { ai, gfxState, lightState, playerState, runState, worldState } from '../core/state.js';
import { clamp01 } from '../core/utils.js';
import { bfsDistances } from '../enemy/enemy.js';
import { setFlashlightState } from './flashlight.js';
import { gridToWorldX, gridToWorldZ, isWallCell, worldToGridX, worldToGridZ } from '../world/grid.js';

let batteryAssets = null;

export function renderBatteryHud() {
    if (!uiBattery) return;
    const pct = batteryEnabled() ? clamp01(playerState.battery / fullBattery()) * 100 : 100;
    uiBattery.style.width = pct.toFixed(1) + '%';
    const cls = batteryLow() ? 'bar-fill stamina-low' : 'bar-fill stamina-high';
    if (uiBattery.className !== cls) uiBattery.className = cls;
    if (uiBatteryPct) {
        // never show 0% while the light is still on, never show 100% once any charge has been used
        const shown = playerState.battery <= 0 ? 0 : Math.max(1, Math.round(pct));
        const txt = shown + '%';
        if (uiBatteryPct.textContent !== txt) uiBatteryPct.textContent = txt;
        uiBatteryPct.classList.toggle('low', batteryLow());
    }
}

export function updateBattery(delta) {
    if (!batteryEnabled()) return;           // unlimited levels: the battery is never consumed
    if (playerState.flashlightOn && !ai.caught) {
        playerState.battery = Math.max(0, playerState.battery - delta);
        if (playerState.battery <= 0) {
            playerState.batteryDepleted = true;
            setFlashlightState(false);
            playEmptyClick();
        }
    }
    const low = batteryLow();
    if (low !== playerState.batteryLowShown) { playerState.batteryLowShown = low; setFlashlightState(playerState.flashlightOn); }
    renderBatteryHud();
}

// The beam stutters more and more as the last seconds run out
export function batteryFlickerMult() {
    const k = 1 - playerState.battery / BATTERY_LOW;   // 0 .. 1 as it dies
    const n = Math.sin(lightState.lightClock * 41.0) * Math.sin(lightState.lightClock * 13.7 + 1.3);
    return n > 0.7 - 0.55 * k ? 0.18 + 0.2 * Math.random() : 1;
}

function getBatteryAssets() {
    if (batteryAssets) return batteryAssets;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    gr.addColorStop(0, 'rgba(120,255,160,0.9)');
    gr.addColorStop(0.4, 'rgba(60,220,120,0.25)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    batteryAssets = {
        bodyGeo: new THREE.CylinderGeometry(0.95, 0.95, 3.0, 14),
        bandGeo: new THREE.CylinderGeometry(0.98, 0.98, 0.8, 14),
        capGeo: new THREE.CylinderGeometry(0.4, 0.4, 0.5, 10),
        bodyMat: new THREE.MeshBasicMaterial({ color: 0xc58a3a }),
        bandMat: new THREE.MeshBasicMaterial({ color: 0x3cff7a }),
        capMat: new THREE.MeshBasicMaterial({ color: 0xdddddd }),
        glowMat: new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending })
    };
    return batteryAssets;
}

// Unlit meshes + a soft glow sprite (no extra point lights, so the lighting shaders are untouched)
function createBatteryMesh() {
    const A_ = getBatteryAssets();
    const g = new THREE.Group();
    const body = new THREE.Mesh(A_.bodyGeo, A_.bodyMat);
    const band = new THREE.Mesh(A_.bandGeo, A_.bandMat);
    band.position.y = 0.3;
    const cap = new THREE.Mesh(A_.capGeo, A_.capMat);
    cap.position.y = 1.75;
    const glow = new THREE.Sprite(A_.glowMat);
    glow.scale.set(9, 9, 1);
    g.add(body, band, cap, glow);
    return g;
}

export function spawnBatteries() {
    playerState.batteries.forEach(b => gfxState.scene.remove(b.mesh));
    playerState.batteries = [];
    playerState.batteriesBuiltFor = runState.activeDifficultyKey;
    if (!batteryEnabled()) return;           // unlimited levels: nothing to collect, nothing is spawned
    const batteryCount = difficulty().battery.count;
    const pcx = worldToGridX(gfxState.playerYawObject.position.x);
    const pcz = worldToGridZ(gfxState.playerYawObject.position.z);
    const dist = bfsDistances(pcx, pcz);
    const ex = worldState.exitDoor && worldState.exitDoor.userData.cell ? worldState.exitDoor.userData.cell : [-99, -99];
    const cands = [];
    for (let x = 1; x < MAP_WIDTH - 1; x++) {
        for (let z = 1; z < MAP_HEIGHT - 1; z++) {
            if (isWallCell(x, z)) continue;
            if (dist[x + z * MAP_WIDTH] < 6) continue;                          // reachable, and not right at the start
            if (Math.max(Math.abs(x - ex[0]), Math.abs(z - ex[1])) <= 2) continue;   // not parked at the exit
            cands.push([x, z]);
        }
    }
    for (let i = cands.length - 1; i > 0; i--) {   // shuffle
        const j = Math.floor(Math.random() * (i + 1));
        [cands[i], cands[j]] = [cands[j], cands[i]];
    }
    const chosen = [];
    for (const c of cands) {
        if (chosen.length >= batteryCount) break;
        if (chosen.every(o => Math.max(Math.abs(o[0] - c[0]), Math.abs(o[1] - c[1])) >= 5)) chosen.push(c);   // spread out
    }
    chosen.forEach(c => {
        const mesh = createBatteryMesh();
        mesh.position.set(gridToWorldX(c[0]), 2.0, gridToWorldZ(c[1]));
        gfxState.scene.add(mesh);
        playerState.batteries.push({ mesh, taken: false, phase: Math.random() * Math.PI * 2 });
    });
}

export function resetBatteries() {
    playerState.batteries.forEach(b => { b.taken = false; b.mesh.visible = true; });
}

function collectBattery(b) {
    if (!batteryEnabled()) return;
    b.taken = true;
    b.mesh.visible = false;
    playerState.battery = Math.min(fullBattery(), playerState.battery + difficulty().battery.pickupSeconds);
    if (playerState.batteryDepleted && playerState.battery > 0) {        // the light died on its own: bring it back automatically
        playerState.batteryDepleted = false;
        setFlashlightState(true);
    } else {
        setFlashlightState(playerState.flashlightOn);        // refresh the status colour
    }
    playBatteryPickup();
    renderBatteryHud();
}

export function updateBatteries(delta) {
    if (!batteryEnabled() || playerState.batteries.length === 0) return;
    const pp = gfxState.playerYawObject.position;
    const r2 = BATTERY_PICKUP_RADIUS * BATTERY_PICKUP_RADIUS;
    for (const b of playerState.batteries) {
        if (b.taken) continue;
        b.mesh.rotation.y += delta * 1.6;
        b.mesh.position.y = 2.0 + Math.sin(lightState.lightClock * 2.2 + b.phase) * 0.35;
        if (ai.caught) continue;
        const dx = pp.x - b.mesh.position.x, dz = pp.z - b.mesh.position.z;
        if (dx * dx + dz * dz < r2) collectBattery(b);
    }
}
