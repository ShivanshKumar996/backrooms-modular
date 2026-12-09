// Lighting: fluorescent behaviour, horror light events, fog coupling, flashlight rig, atmosphere update.
import { playLightPop } from '../audio/effects.js';
import { FLASH_INTENSITY, WALL_HEIGHT } from '../core/constants.js';
import { batteryLow } from '../core/difficulty.js';
import { uiDanger } from '../core/dom.js';
import { ai, audioState, gfxState, lightState, playerState, worldState } from '../core/state.js';
import { clamp01, rand } from '../core/utils.js';
import { batteryFlickerMult } from '../player/battery.js';
import { envBuildGlowCanvas, envTexture } from './environment-textures.js';
import { isWallCell, worldToGridX, worldToGridZ } from './grid.js';

// Atmosphere objects
let fixtureMesh = null;
let fixtureMat = null;
export let poolLights = [];        // small set of point lights that follow the nearest fixtures
const dipState = { timer: 7, dur: 0, amt: 1 };

// ============================================================================
// LIGHTING: fluorescent behaviour, horror light events, falloff, fog coupling, flashlight rig
//
// Fixtures are individual: each ceiling light has its own state machine (steady / flicker / blink-off / re-ignite /
// dying / dead / buzzing), so nothing is synchronised. A fixture's brightness decides which of 4 brightness "buckets"
// (instanced meshes) draws it, or the dead-lens mesh when it is off. Only the existing 3-PointLight pool lights the
// world, and each pool light follows the brightness of the fixture it is attached to, so a failing light really does
// darken the space around it.
// ============================================================================
export const LIGHT = {
    ambient: 0.024,
    poolIntensity: 1.1, poolDistance: 38, poolDecay: 2.4,        // steeper falloff: bright pools, dark between them
    fogDensity: 0.031, fogRGB: [11 / 255, 9 / 255, 4 / 255],
    flash: { angle: Math.PI / 4.8, penumbra: 0.85, distance: 72, decay: 1.9 },   // soft-edged beam that does not reach down the whole corridor
    spill: { angle: Math.PI / 2.6, penumbra: 1.0, distance: 26, decay: 2.0, intensity: 0.9 },   // broad weak halo for nearby walls
    levels: [0.3, 0.55, 0.8, 1.0],                               // brightness buckets for fixture meshes
    levelRef: 0.42,                                              // summed pool light reaching the player that counts as "well lit"
    dust: 90
};
const FXM = { ON: 0, FLICKER: 1, BLINK: 2, IGNITE: 3, DYING: 4, DEAD: 5, BUZZ: 6 };
const FX = {
    n: 0, clock: 0, dirty: true, failed: 0, maxFailed: 0,
    mode: null, t: null, dur: null, gate: null, lvl: null, aux: null, depth: null, ph: null, warm: null,
    dimCur: null, dimAmt: null, dimFrom: null, dimUntil: null, faulty: null, nextFault: null, bucket: null, bri: null,
    matD: [], matG: [], deadMats: [], lit: [], glow: [], off: null,
    nextAmbient: 8, nextBehind: 60, nextDistant: 25, nextDark: 80, nextBuzz: 45, rareReady: 30, popCool: 0,
    darkFog: { until: 0, amt: 0 }, fogS: 1, fogD: 1, dust: null
};
const _lcPos = new THREE.Vector3(), _lcDir = new THREE.Vector3();
let flashlightSpill = null;

function fxHash(x) { const v = Math.sin(x * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }

// Straight-line test over the maze grid (read-only): is there open floor all the way between two points?
function lightingLineClear(ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az, steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 2.5));
    for (let i = 1; i < steps; i++) if (isWallCell(worldToGridX(ax + dx * i / steps), worldToGridZ(az + dz * i / steps))) return false;
    return true;
}

// ---------- per-fixture behaviours ----------
function fxToggle(i) {                       // advance the on/off gate of a flickering tube (irregular on/off times)
    if (FX.lvl[i] >= 1) { FX.lvl[i] = 1 - FX.depth[i] * (0.4 + 0.6 * Math.random()); FX.gate[i] = rand(0.015, 0.09); }
    else { FX.lvl[i] = 1; FX.gate[i] = rand(0.03, 0.22); }
}
function fxStartFlicker(i, dur) { FX.mode[i] = FXM.FLICKER; FX.t[i] = 0; FX.dur[i] = dur; FX.gate[i] = 0; FX.lvl[i] = 1; }
function fxStartBlink(i, offTime, preStutter) { FX.mode[i] = FXM.BLINK; FX.t[i] = 0; FX.dur[i] = offTime; FX.aux[i] = preStutter; FX.gate[i] = 0; FX.lvl[i] = 1; }
function fxStartBuzz(i, dur) { FX.mode[i] = FXM.BUZZ; FX.t[i] = 0; FX.dur[i] = dur; FX.gate[i] = 0; FX.lvl[i] = 1; }
function fxStartDying(i) { FX.mode[i] = FXM.DYING; FX.t[i] = 0; FX.dur[i] = rand(2.5, 6); FX.gate[i] = 0; FX.lvl[i] = 1; FX.failed++; }

function lightingRebuildBuckets() {
    const counts = [0, 0, 0, 0];
    let off = FX.deadMats.length;
    for (let i = 0; i < FX.n; i++) {
        const b = FX.bucket[i];
        if (b < 0) { FX.off.setMatrixAt(off++, FX.matD[i]); }
        else { FX.lit[b].mesh.setMatrixAt(counts[b], FX.matD[i]); FX.glow[b].mesh.setMatrixAt(counts[b], FX.matG[i]); counts[b]++; }
    }
    for (let b = 0; b < 4; b++) {
        FX.lit[b].mesh.count = counts[b]; FX.glow[b].mesh.count = counts[b];
        FX.lit[b].mesh.visible = FX.glow[b].mesh.visible = counts[b] > 0;
        FX.lit[b].mesh.instanceMatrix.needsUpdate = true; FX.glow[b].mesh.instanceMatrix.needsUpdate = true;
    }
    FX.off.count = off;
    FX.off.visible = off > 0;
    FX.off.instanceMatrix.needsUpdate = true;
    FX.dirty = false;
}

// Everything works again, timers fresh (new run / restart). The set of "faulty" fixtures is part of the map and persists.
export function lightingFxReset() {
    FX.clock = 0; FX.failed = 0;
    for (let i = 0; i < FX.n; i++) {
        FX.mode[i] = FXM.ON; FX.t[i] = 0; FX.dur[i] = 0; FX.gate[i] = 0; FX.lvl[i] = 1; FX.aux[i] = 0; FX.depth[i] = 1; FX.warm[i] = 0;
        FX.dimCur[i] = 1; FX.dimAmt[i] = 1; FX.dimFrom[i] = 0; FX.dimUntil[i] = 0; FX.bri[i] = 1; FX.bucket[i] = 3;
        FX.nextFault[i] = FX.faulty[i] ? rand(6, 30) : 1e9;
    }
    FX.nextAmbient = rand(8, 16); FX.nextBehind = rand(70, 150); FX.nextDistant = rand(25, 50); FX.nextDark = rand(100, 200); FX.nextBuzz = rand(60, 130);
    FX.rareReady = 30; FX.popCool = 0; FX.darkFog.until = 0; FX.darkFog.amt = 0; FX.fogS = 1; FX.fogD = LIGHT.fogDensity;
    dipState.dur = 0; dipState.timer = 7;
    lightState.flick = 1;
    if (FX.off) lightingRebuildBuckets();
}

// Per-frame brightness of every fixture
function lightingUpdateFixtures(delta) {
    const n = FX.n;
    if (!n) return;
    const clk = FX.clock, dipOn = dipState.dur > 0, qd = Math.floor(lightState.lightClock * 25);
    let changed = false;
    for (let i = 0; i < n; i++) {
        let b;
        switch (FX.mode[i]) {
            case FXM.FLICKER:
                FX.t[i] += delta; FX.gate[i] -= delta;
                if (FX.gate[i] <= 0) fxToggle(i);
                b = FX.lvl[i];
                if (FX.t[i] >= FX.dur[i]) { FX.mode[i] = FXM.ON; FX.lvl[i] = 1; }
                break;
            case FXM.BLINK:
                FX.t[i] += delta;
                if (FX.t[i] < FX.aux[i]) { FX.gate[i] -= delta; if (FX.gate[i] <= 0) fxToggle(i); b = FX.lvl[i]; }
                else {
                    const o = FX.t[i] - FX.aux[i];
                    b = o < 0.08 ? 0.18 * (1 - o / 0.08) : 0;           // brief afterglow, then dark
                    if (FX.t[i] >= FX.dur[i]) { FX.mode[i] = FXM.IGNITE; FX.t[i] = 0; FX.dur[i] = rand(0.4, 0.9); FX.gate[i] = rand(0.05, 0.15); FX.lvl[i] = 0.1; }
                }
                break;
            case FXM.IGNITE:                                            // starter flashes before the tube catches
                FX.t[i] += delta; FX.gate[i] -= delta;
                if (FX.gate[i] <= 0) {
                    if (FX.lvl[i] >= 1) { FX.lvl[i] = rand(0.05, 0.3); FX.gate[i] = rand(0.05, 0.2); }
                    else { FX.lvl[i] = 1; FX.gate[i] = rand(0.03, 0.1); }
                }
                b = FX.lvl[i];
                if (FX.t[i] >= FX.dur[i]) { FX.mode[i] = FXM.ON; FX.lvl[i] = 1; FX.warm[i] = clk; }
                break;
            case FXM.DYING: {                                           // stutters more and more, then is gone for good
                FX.t[i] += delta; FX.gate[i] -= delta;
                const p = clamp01(FX.t[i] / FX.dur[i]);
                if (FX.gate[i] <= 0) {
                    if (FX.lvl[i] > 0.5) { FX.lvl[i] = rand(0, 0.25); FX.gate[i] = rand(0.05, 0.3) + p * 0.6; }
                    else { FX.lvl[i] = 0.9 - 0.35 * p; FX.gate[i] = rand(0.03, 0.22) * (1 - 0.7 * p) + 0.02; }
                }
                b = FX.lvl[i];
                if (FX.t[i] >= FX.dur[i]) { FX.mode[i] = FXM.DEAD; FX.t[i] = 0; FX.gate[i] = rand(50, 200); b = 0; }
                break;
            }
            case FXM.DEAD:                                              // dead for good; very rarely a ghost flash
                b = 0;
                if (FX.t[i] > 0) { FX.t[i] -= delta; b = 0.32; }
                else { FX.gate[i] -= delta; if (FX.gate[i] <= 0) { FX.t[i] = 0.06 + Math.random() * 0.05; FX.gate[i] = rand(60, 240); } }
                break;
            case FXM.BUZZ:                                              // failing ballast: fast irregular chatter, odd dropouts
                FX.t[i] += delta; FX.gate[i] -= delta;
                if (FX.gate[i] <= 0) {
                    if (Math.random() < 0.1) { FX.lvl[i] = 0.06; FX.gate[i] = rand(0.04, 0.12); }
                    else { FX.lvl[i] = rand(0.55, 1); FX.gate[i] = rand(0.012, 0.07); }
                }
                b = FX.lvl[i];
                if (FX.t[i] >= FX.dur[i]) { FX.mode[i] = FXM.ON; FX.lvl[i] = 1; }
                break;
            default: {                                                  // steady, with a faint individual mains hum
                b = 1 + 0.012 * Math.sin(lightState.lightClock * (6.3 + FX.ph[i] * 0.4) + FX.ph[i] * 17);
                if (FX.warm[i] > 0) {                                   // a freshly lit tube takes a moment to reach full output
                    const w = (clk - FX.warm[i]) / 1.2;
                    if (w >= 1) FX.warm[i] = 0; else b *= 0.72 + 0.28 * w;
                }
                if (clk >= FX.nextFault[i]) {                           // a few fixtures are simply faulty: short, shallow stutters now and then
                    FX.depth[i] = rand(0.2, 0.45); fxStartFlicker(i, rand(0.15, 0.5));
                    FX.nextFault[i] = clk + rand(10, 38);
                }
            }
        }
        // corridor darkening events (eased) and the tension-driven stutter (independent per fixture, never in lockstep)
        const tgt = (clk >= FX.dimFrom[i] && clk < FX.dimUntil[i]) ? FX.dimAmt[i] : 1;
        let dc = FX.dimCur[i];
        if (dc !== tgt) {
            dc += (tgt - dc) * Math.min(1, delta * (tgt < dc ? 16 : 3));
            if (Math.abs(dc - tgt) < 0.003) dc = tgt;
            FX.dimCur[i] = dc;
        }
        b *= dc;
        if (dipOn) b *= fxHash(i * 7.13 + qd) < 0.5 ? dipState.amt : 0.75 + 0.25 * dipState.amt;
        FX.bri[i] = b;
        const k = b < 0.12 ? -1 : b < 0.42 ? 0 : b < 0.68 ? 1 : b < 0.9 ? 2 : 3;
        if (k !== FX.bucket[i]) { FX.bucket[i] = k; changed = true; }
    }
    if (changed || FX.dirty) lightingRebuildBuckets();
}

// Rare, unpredictable events. Each has its own timer; a shared cooldown stops two of them landing together.
function lightingEvents(delta, tens) {
    const n = FX.n;
    if (!n) return;
    const clk = FX.clock;
    gfxState.camera.getWorldPosition(_lcPos); gfxState.camera.getWorldDirection(_lcDir);
    const px = _lcPos.x, pz = _lcPos.z, fl = Math.hypot(_lcDir.x, _lcDir.z) || 1, fx = _lcDir.x / fl, fz = _lcDir.z / fl;
    FX.popCool -= delta;
    const pop = () => { if (FX.popCool <= 0) { playLightPop(); FX.popCool = 0.8; } };
    const pick = (test) => {                                    // random working fixture passing test(i, distance, cosine to view direction)
        const start = (Math.random() * n) | 0;
        for (let k = 0; k < n; k++) {
            const i = (start + k) % n;
            if (FX.mode[i] !== FXM.ON) continue;
            const dx = lightState.fixtures[i].x - px, dz = lightState.fixtures[i].z - pz, d = Math.hypot(dx, dz);
            if (test(i, d, (dx * fx + dz * fz) / (d || 1))) return i;
        }
        return -1;
    };

    // background: one fixture somewhere in the area misbehaves now and then (subtle, usually far from the player)
    FX.nextAmbient -= delta;
    if (FX.nextAmbient <= 0) {
        FX.nextAmbient = rand(8, 20) / (1 + tens * 1.5);
        let dist = 0;
        const i = pick((j, d) => { dist = d; return d > 16 && d < 115; });
        if (i >= 0) {
            const r = Math.random();
            FX.depth[i] = rand(0.6, 1);
            if (r < 0.55) fxStartFlicker(i, rand(0.3, 1.4));
            else if (r < 0.85) fxStartBlink(i, rand(0.8, 3.5), rand(0.1, 0.4));
            else if (r < 0.95 || FX.failed >= FX.maxFailed || dist < 30) fxStartBuzz(i, rand(1.5, 3.5));
            else fxStartDying(i);                                // occasionally a light fails completely
            if (dist < 40) pop();
        }
    }

    // rare events (not in the first half minute; never two at once)
    const ready = clk > 30 && clk >= FX.rareReady;
    FX.nextBehind -= delta; FX.nextDistant -= delta; FX.nextDark -= delta; FX.nextBuzz -= delta;
    if (!ready) return;
    const done = (cool) => { FX.rareReady = clk + cool; };
    if (FX.nextBehind <= 0) {                                   // a light BEHIND the player cuts out
        const i = pick((j, d, c) => d > 9 && d < 55 && c < -0.3);
        if (i >= 0) { FX.depth[i] = 1; fxStartBlink(i, rand(7, 18), 0); pop(); FX.nextBehind = rand(110, 240) / (1 + tens * 1.2); done(14); return; }
        FX.nextBehind = 5;
    }
    if (FX.nextDistant <= 0) {                                  // a far-off light stutters briefly
        const i = pick((j, d, c) => d > 55 && d < 118 && c > 0.4 && lightingLineClear(px, pz, lightState.fixtures[j].x, lightState.fixtures[j].z));
        if (i >= 0) { FX.depth[i] = rand(0.85, 1); fxStartFlicker(i, rand(0.35, 0.9)); FX.nextDistant = rand(35, 80); done(10); return; }
        FX.nextDistant = 6;
    }
    if (FX.nextDark <= 0) {                                     // the lights around you sag for a moment, rippling outwards
        const dur = rand(0.6, 1.6), amt = rand(0.12, 0.32);
        let any = 0;
        for (let i = 0; i < n; i++) {
            if (FX.mode[i] === FXM.DEAD) continue;
            const d = Math.hypot(lightState.fixtures[i].x - px, lightState.fixtures[i].z - pz);
            if (d > 62) continue;
            FX.dimFrom[i] = clk + d * 0.006; FX.dimUntil[i] = FX.dimFrom[i] + dur; FX.dimAmt[i] = Math.min(0.9, amt * rand(0.8, 1.3));
            any++;
        }
        if (any) { FX.darkFog.until = clk + dur + 0.4; FX.darkFog.amt = 1; pop(); }
        FX.nextDark = rand(150, 320) / (1 + tens * 1.2); done(14); return;
    }
    if (FX.nextBuzz <= 0) {                                     // a light close to you starts to chatter electrically
        const i = pick((j, d) => d > 6 && d < 32);
        if (i >= 0) { fxStartBuzz(i, rand(2.5, 5)); pop(); FX.nextBuzz = rand(100, 210) / (1 + tens * 0.8); done(14); return; }
        FX.nextBuzz = 6;
    }
}

// Which 3 fixtures the pool lights should serve: nearest, but a fixture behind a wall counts as far away
// (otherwise its light would show up on the wrong side of the wall). Dead fixtures are never chosen.
function lightingPoolOrder() {
    const px = gfxState.playerYawObject.position.x, pz = gfxState.playerYawObject.position.z, cand = [];
    for (let i = 0; i < lightState.fixtures.length; i++) {
        if (FX.mode[i] === FXM.DEAD) continue;
        cand.push([(lightState.fixtures[i].x - px) * (lightState.fixtures[i].x - px) + (lightState.fixtures[i].z - pz) * (lightState.fixtures[i].z - pz), i]);
    }
    cand.sort((a, b) => a[0] - b[0]);
    return cand.slice(0, 8)
        .map((c) => [Math.sqrt(c[0]) + (lightingLineClear(px, pz, lightState.fixtures[c[1]].x, lightState.fixtures[c[1]].z) ? 0 : 24), c[1]])
        .sort((a, b) => a[0] - b[0]).slice(0, poolLights.length).map((c) => c[1]);
}

// Fixture material colours follow the slow shimmer; dimmer buckets are a touch warmer, as ageing tubes are
function lightingApplyMaterials(shimmer) {
    for (let b = 0; b < 4; b++) {
        const lv = LIGHT.levels[b];
        FX.lit[b].mat.color.setRGB(1, 0.95 - (1 - lv) * 0.18, 0.68 - (1 - lv) * 0.28).multiplyScalar(0.5 * lv * shimmer);
        FX.glow[b].mat.opacity = Math.min(1, 0.32 * lv * shimmer);
    }
}

// Fog is not a fixed backdrop: it brightens a little where the lights are healthy and the flashlight is on,
// and sinks into black (and thickens) when the lights around the player fail.
function lightingUpdateFog(delta, fr) {
    if (!gfxState.scene || !gfxState.scene.fog) return;
    const lit = Math.max(0, Math.min(1, lightState.flick));
    const dark = FX.clock < FX.darkFog.until ? FX.darkFog.amt : 0;
    const s = (0.62 + 0.5 * lit + 0.14 * fr) * (1 - 0.55 * dark);
    const d = LIGHT.fogDensity * (1 + 0.28 * (1 - lit) + 0.3 * dark);
    const k = Math.min(1, delta * 5);
    FX.fogS += (s - FX.fogS) * k; FX.fogD += (d - FX.fogD) * k;
    gfxState.scene.fog.color.setRGB(LIGHT.fogRGB[0] * FX.fogS, LIGHT.fogRGB[1] * FX.fogS, LIGHT.fogRGB[2] * FX.fogS);
    if (gfxState.scene.background && gfxState.scene.background.copy) gfxState.scene.background.copy(gfxState.scene.fog.color);
    gfxState.scene.fog.density = FX.fogD;
}

// ---------- flashlight: broad spill light + dust motes hanging in the beam ----------
export function lightingInitFlashlightRig() {
    flashlightSpill = new THREE.SpotLight(0xffe8b0, 0, LIGHT.spill.distance, LIGHT.spill.angle, LIGHT.spill.penumbra, LIGHT.spill.decay);
    flashlightSpill.position.set(0, 0, 0);
    flashlightSpill.target.position.set(0, 0, -1);
    flashlightSpill.castShadow = false;                         // co-located with the camera: nothing it lights can be in shadow from the camera's view
    gfxState.camera.add(flashlightSpill);
    gfxState.camera.add(flashlightSpill.target);

    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
    const N = LIGHT.dust, pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.PointsMaterial({ size: 0.16, map: new THREE.CanvasTexture(c), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false; points.visible = false;
    gfxState.scene.add(points);
    FX.dust = { points, geo, mat, pos, col, vel: new Float32Array(N * 3), life: new Float32Array(N), seed: new Float32Array(N).map(() => Math.random() * 100) };
}

function lightingUpdateDust(delta, fr) {
    const D = FX.dust;
    if (!D) return;
    D.points.visible = fr > 0.02;
    if (fr <= 0.02) return;
    gfxState.camera.getWorldPosition(_lcPos); gfxState.camera.getWorldDirection(_lcDir);
    const cx = _lcPos.x, cy = _lcPos.y, cz = _lcPos.z, dx = _lcDir.x, dy = _lcDir.y, dz = _lcDir.z;
    const hl = Math.hypot(dx, dz) || 1, rx = dz / hl, rz = -dx / hl;                          // horizontal "right"
    const ux = dy * rz, uy = dz * rx - dx * rz, uz = -dy * rx;                                  // up = right x forward
    const cosOuter = Math.cos(LIGHT.flash.angle * 0.95), cosInner = Math.cos(LIGHT.flash.angle * 0.22);
    const N = LIGHT.dust, pos = D.pos, col = D.col, vel = D.vel;
    for (let i = 0; i < N; i++) {
        const o = i * 3;
        vel[o] += (Math.random() - 0.5) * 0.9 * delta; vel[o + 1] += (Math.random() - 0.5) * 0.5 * delta - 0.01 * delta; vel[o + 2] += (Math.random() - 0.5) * 0.9 * delta;
        vel[o] *= 0.97; vel[o + 1] *= 0.97; vel[o + 2] *= 0.97;
        pos[o] += vel[o] * delta; pos[o + 1] += vel[o + 1] * delta; pos[o + 2] += vel[o + 2] * delta;
        let ex = pos[o] - cx, ey = pos[o + 1] - cy, ez = pos[o + 2] - cz, d = Math.hypot(ex, ey, ez), cosA = d > 0.001 ? (ex * dx + ey * dy + ez * dz) / d : 1;
        if (d > 32 || d < 1.4 || cosA < 0.55 || pos[o + 1] < 0.5 || pos[o + 1] > WALL_HEIGHT - 0.5 || isWallCell(worldToGridX(pos[o]), worldToGridZ(pos[o + 2]))) {   // outside the beam, out of range, or drifted into a wall
            // respawn somewhere inside the beam, in open air
            for (let tries = 0; tries < 4; tries++) {
                const dist = 3 + Math.pow(Math.random(), 0.8) * 27, spread = dist * 0.5;
                const a = (Math.random() - 0.5) * 2 * spread, b = (Math.random() - 0.5) * 2 * spread;
                const x = cx + dx * dist + rx * a + ux * b, y = cy + dy * dist + uy * b, z = cz + dz * dist + rz * a + uz * b;
                if (y > 1 && y < WALL_HEIGHT - 1 && !isWallCell(worldToGridX(x), worldToGridZ(z))) { pos[o] = x; pos[o + 1] = y; pos[o + 2] = z; break; }
                pos[o + 1] = -50;                                                           // park it out of sight until the next frame
            }
            D.life[i] = 0; vel[o] = vel[o + 1] = vel[o + 2] = 0;
            ex = pos[o] - cx; ey = pos[o + 1] - cy; ez = pos[o + 2] - cz; d = Math.hypot(ex, ey, ez); cosA = d > 0.001 ? (ex * dx + ey * dy + ez * dz) / d : 0;
        }
        D.life[i] = Math.min(1, D.life[i] + delta * 1.5);
        const bf = clamp01((cosA - cosOuter) / (cosInner - cosOuter)), df = Math.pow(clamp01(1 - d / 30), 1.3);
        const b = bf * bf * (3 - 2 * bf) * df * fr * D.life[i] * (0.45 + 0.35 * Math.sin(lightState.lightClock * 2.3 + D.seed[i]));
        col[o] = b; col[o + 1] = b * 0.93; col[o + 2] = b * 0.75;
    }
    D.geo.attributes.position.needsUpdate = true;
    D.geo.attributes.color.needsUpdate = true;
}

// Builds the fixture meshes: one lens mesh + one halo mesh per brightness bucket, and one dark-lens mesh for dead / switched-off units.
export function lightingBuildFixtures(aniso, lens) {
    const n = lightState.fixtures.length, dummy = new THREE.Object3D();
    FX.n = n; FX.maxFailed = Math.max(3, Math.round(n * 0.07));      // never let a long session black the whole map out
    for (const k of ['t', 'dur', 'gate', 'lvl', 'aux', 'depth', 'ph', 'warm', 'dimCur', 'dimAmt', 'dimFrom', 'dimUntil', 'nextFault', 'bri']) FX[k] = new Float32Array(n);
    FX.mode = new Uint8Array(n); FX.faulty = new Uint8Array(n); FX.bucket = new Int8Array(n);
    for (let i = 0; i < n; i++) { FX.ph[i] = Math.random() * 6.2832; FX.faulty[i] = Math.random() < 0.06 ? 1 : 0; }
    FX.matD = []; FX.matG = []; FX.deadMats = [];
    lightState.fixtures.forEach((f) => {
        dummy.position.set(f.x, WALL_HEIGHT - 0.25, f.z); dummy.rotation.set(f.tilt[0], f.tilt[1], f.tilt[2]); dummy.updateMatrix(); FX.matD.push(dummy.matrix.clone());
        dummy.position.set(f.x, WALL_HEIGHT - 0.04, f.z); dummy.rotation.set(Math.PI / 2, 0, 0); dummy.updateMatrix(); FX.matG.push(dummy.matrix.clone());
    });
    const boxGeo = new THREE.BoxGeometry(6.5, 0.35, 1.8), planeGeo = new THREE.PlaneGeometry(13, 6.5);
    const glowTex = envTexture(envBuildGlowCanvas(), { aniso: 1 });
    worldState.envDisposables.push(boxGeo, planeGeo);
    const make = (geo, mat, count) => { const m = new THREE.InstancedMesh(geo, mat, Math.max(1, count)); m.frustumCulled = false; m.count = 0; gfxState.scene.add(m); worldState.objects.push(m); worldState.envDisposables.push(mat); return m; };
    FX.lit = []; FX.glow = [];
    LIGHT.levels.forEach((lv) => {
        const mat = new THREE.MeshBasicMaterial({ color: 0xfff2b0, map: lens });
        FX.lit.push({ mesh: make(boxGeo, mat, n), mat });
        const gmat = new THREE.MeshBasicMaterial({ map: glowTex, color: 0xffe2a0, transparent: true, opacity: 0.32 * lv, blending: THREE.AdditiveBlending, depthWrite: false });
        const gm = make(planeGeo, gmat, n); gm.renderOrder = 3;
        FX.glow.push({ mesh: gm, mat: gmat });
    });
    fixtureMat = FX.lit[3].mat; fixtureMesh = FX.lit[3].mesh; lightState.fixtureGlowMat = FX.glow[3].mat;   // the full-brightness bucket keeps the old names
    FX.off = make(boxGeo, new THREE.MeshStandardMaterial({ color: 0x59564a, roughness: 0.4, metalness: 0.05 }), lightState.deadFixtures.length + n);
    lightState.deadFixtures.forEach((f, i) => {
        dummy.position.set(f.x, WALL_HEIGHT - 0.25, f.z); dummy.rotation.set(f.tilt[0], f.tilt[1], f.tilt[2]); dummy.updateMatrix();
        FX.off.setMatrixAt(i, dummy.matrix); FX.deadMats.push(dummy.matrix.clone());
    });
    lightingFxReset();
}

// ============================================================================
// ATMOSPHERE: flickering lights, tension vignette
// ============================================================================
export function updateAtmosphere(delta) {
    lightState.lightClock += delta;
    const t = audioState.tensionSmooth;

    // Tension-driven stutter (kept): while he is near, the lights around you stutter in short bursts and the flashlight falters.
    // It no longer fires when he is far away, and each fixture reacts independently (see lightingUpdateFixtures).
    if (dipState.dur > 0) {
        dipState.dur -= delta;
    } else if (t > 0.25) {
        dipState.timer -= delta;
        if (dipState.timer <= 0) {
            dipState.dur = rand(0.12, 0.55);
            dipState.amt = rand(0.12, 0.55);
            dipState.timer = rand(8, 26) / (1 + t * 2.5);
            playLightPop();
        }
    }

    // Individual fluorescent behaviour + rare horror events
    FX.clock += delta;
    lightingEvents(delta, t);
    lightingUpdateFixtures(delta);
    const shimmer = 1 + 0.04 * Math.sin(lightState.lightClock * 0.7) + 0.03 * Math.sin(lightState.lightClock * 9.1) + 0.02 * Math.sin(lightState.lightClock * 23.7 + 1.7);
    if (FX.n) lightingApplyMaterials(shimmer);

    // Flashlight: strong with a barely perceptible tremor; stutters when the lights fail while he is close
    if (playerState.flashlight && playerState.flashlightOn) {
        let fi = FLASH_INTENSITY * (0.985 + 0.015 * Math.sin(lightState.lightClock * 31));
        if (dipState.dur > 0 && t > 0.5) fi *= 0.6;
        if (batteryLow()) fi *= batteryFlickerMult();
        playerState.flashlight.intensity = fi;
    }
    // The spill light and the dust follow the flashlight's actual output, so battery flicker and the off state apply to them too
    const fr = playerState.flashlight ? playerState.flashlight.intensity / FLASH_INTENSITY : 0;
    if (flashlightSpill) flashlightSpill.intensity = LIGHT.spill.intensity * fr;
    lightingUpdateDust(delta, fr);

    // Pool lights glue themselves to the nearest working fixtures (fade out / in when they change)
    lightState.poolTimer -= delta;
    if (lightState.poolTimer <= 0 && lightState.fixtures.length > 0) {
        lightState.poolTimer = 0.3;
        const order = lightingPoolOrder();
        const taken = new Set();
        poolLights.forEach(pl => { if (order.includes(pl.userData.fix)) { taken.add(pl.userData.fix); pl.userData.want = pl.userData.fix; } else pl.userData.want = -1; });
        const free = order.filter(i => !taken.has(i));
        poolLights.forEach(pl => { if (pl.userData.want === -1 && free.length) pl.userData.want = free.shift(); });
    }
    let level = 0;
    poolLights.forEach(pl => {
        const u = pl.userData;
        if (u.want !== undefined && u.want !== u.fix) {
            u.fade -= delta * 6;
            if (u.fade <= 0) {
                u.fade = 0;
                u.fix = u.want;
                if (u.fix >= 0) pl.position.set(lightState.fixtures[u.fix].x, WALL_HEIGHT - 1.5, lightState.fixtures[u.fix].z);
            }
        } else if (u.fix >= 0) {
            u.fade = Math.min(1, u.fade + delta * 3);
        }
        // each pool light carries the brightness of ITS fixture: when that light fails, the space around it really goes dark
        pl.intensity = u.fix >= 0 ? LIGHT.poolIntensity * u.fade * FX.bri[u.fix] : 0;
        if (u.fix >= 0) {                                  // how much of it actually reaches the player (same falloff the renderer applies)
            const dx = pl.position.x - gfxState.playerYawObject.position.x, dy = pl.position.y - gfxState.playerYawObject.position.y, dz = pl.position.z - gfxState.playerYawObject.position.z;
            level += u.fade * FX.bri[u.fix] * Math.pow(Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy + dz * dz) / LIGHT.poolDistance), LIGHT.poolDecay);
        }
    });
    // "flick" is now the light level around the player, 1 = well lit, 0 = dark (it still drives the buzz loudness, the enemy photo's
    // brightness and the fog). A working light that is too far away to reach you does not count.
    lightState.flick += ((FX.n ? Math.min(1.15, level / LIGHT.levelRef) : 1) - lightState.flick) * Math.min(1, delta * 10);

    lightingUpdateFog(delta, fr);

    // Danger tint + subtle tremor when he's very close
    if (uiDanger) uiDanger.style.opacity = (Math.pow(t, 1.5) * 0.55).toFixed(3);
    gfxState.camera.rotation.z = t > 0.65 ? Math.sin(lightState.lightClock * 38) * 0.004 * (t - 0.65) / 0.35 : 0;
    if (gfxState.renderer) gfxState.renderer.domElement.classList.toggle('glitch', dipState.dur > 0 && t > 0.6 && !ai.caught);
}
