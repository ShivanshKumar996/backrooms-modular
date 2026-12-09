// Opening cutscene: rendering, lifecycle, skip.
import { initAudioCore, resumeAudio } from '../audio/engine.js';
import { GAME_STATE } from '../core/constants.js';
import { uiHud } from '../core/dom.js';
import { audioState, cutsceneState, enemyState, runState } from '../core/state.js';
import { cutAudioDispose, cutAudioFade, cutAudioTick } from './cutscene-audio.js';
import {
    CUT_DURATION,
    CUT_LEAVE_MS,
    CUT_LOW_H,
    CUT_SKIP_FADE,
    cutEase,
    cutHash,
    cutKeys,
    cutLerp,
    cutLightMul,
    cutPad,
    cutSeg
} from './cutscene-util.js';
import { ensureWorld } from '../game/flow.js';
import { exitGamePointerLock, isPointerLocked, resetInputStates } from '../player/input-state.js';
import { clearCatchEffects } from '../ui/hud.js';
import { hideAllScreens, updateContinueButton } from '../ui/screens.js';
import { createListeners } from '../core/listeners.js';

const L = createListeners();

let cutLeaveTimer = 0;
let lockHintTimer = 0;

// ---------- the two places ----------
const CUT_HALL = {   // an ordinary, slightly tired institutional corridor: cold greys, linoleum, brown doors
    halfW: 2.1, ceilH: 2.9, zFar: 30, period: 6,
    wall: [124, 132, 122], floorA: [76, 80, 74], floorB: [67, 71, 66], ceil: [134, 138, 130], panel: [214, 226, 218],
    base: [46, 50, 46], door: [96, 76, 54], fog: [7, 9, 9], end: [60, 70, 64]
};
const CUT_BACK = {   // the familiar yellow: damp wallpaper, carpet, dying fluorescents
    halfW: 2.3, ceilH: 3.0, zFar: 36, period: 6,
    wall: [176, 160, 86], floorA: [128, 110, 52], floorB: [120, 103, 48], ceil: [152, 150, 128], panel: [255, 240, 176],
    base: [86, 73, 34], door: null, fog: [26, 22, 10], end: [74, 64, 30]
};
const cutMod = (v, n) => ((v % n) + n) % n;
const cutPool = (wz, period) => 0.5 + 0.5 * Math.cos((((wz % period) + period) % period - period / 2) * Math.PI / period);

// Draws a one-point-perspective corridor. World: x lateral, y down (eye = 0), z forward. Returns the projector.
function cutCorridor(c, spec, cam, lum) {
    const W = cutsceneState.cut.W, H = cutsceneState.cut.H, f = cam.f;
    const vx = W / 2 + cam.vx, vy = cam.vy;
    const yF = cam.eye, yC = cam.eye - spec.ceilH, hw = spec.halfW, zFar = spec.zFar, dz = 0.5, fog = spec.fog;
    const P = (x, y, z) => { const k = f / z; return [vx + x * k, vy + y * k]; };
    const shade = (base, z, wz, extra) => {
        const fk = Math.pow(Math.min(1, z / zFar), 0.85);
        const lt = (0.42 + 0.58 * cutPool(wz, spec.period)) * lum * (extra === undefined ? 1 : extra);
        return 'rgb(' + ((base[0] * lt * (1 - fk) + fog[0] * fk) | 0) + ',' + ((base[1] * lt * (1 - fk) + fog[1] * fk) | 0) + ',' + ((base[2] * lt * (1 - fk) + fog[2] * fk) | 0) + ')';
    };
    const quad = (fill, a, b, d, e) => {
        c.fillStyle = fill; c.beginPath();
        c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.lineTo(d[0], d[1]); c.lineTo(e[0], e[1]);
        c.closePath(); c.fill();
    };

    c.save();
    c.translate(W / 2, H / 2); c.rotate(cam.roll); c.translate(-W / 2, -H / 2);

    // far end of the corridor
    quad('rgb(' + fog[0] + ',' + fog[1] + ',' + fog[2] + ')', P(-hw, yC, zFar), P(hw, yC, zFar), P(hw, yF, zFar), P(-hw, yF, zFar));
    const ew = spec.door ? 0.55 : 1.0, eh = spec.door ? 2.0 : spec.ceilH;
    const eb = cam.endGlow === undefined ? 1 : cam.endGlow;
    quad('rgb(' + ((spec.end[0] * lum * eb) | 0) + ',' + ((spec.end[1] * lum * eb) | 0) + ',' + ((spec.end[2] * lum * eb) | 0) + ')',
        P(-ew, yF - eh, zFar - 0.01), P(ew, yF - eh, zFar - 0.01), P(ew, yF, zFar - 0.01), P(-ew, yF, zFar - 0.01));

    for (let zs = zFar - dz; zs > 0.2; zs -= dz) {
        const z0 = Math.max(zs, 0.25), z1 = zs + dz + 0.03;
        const wz = zs + cam.z + dz / 2;
        const par = Math.floor((zs + cam.z) / 1.5) & 1;
        quad(shade(par ? spec.floorA : spec.floorB, z1, wz), P(-hw, yF, z0), P(hw, yF, z0), P(hw, yF, z1), P(-hw, yF, z1));   // floor
        quad(shade(spec.ceil, z1, wz), P(-hw, yC, z0), P(hw, yC, z0), P(hw, yC, z1), P(-hw, yC, z1));                      // ceiling
        for (let side = -1; side <= 1; side += 2) {
            const x = side * hw;
            let hole = false, door = false;
            if (spec.door) { const q = side < 0 ? cutMod(wz, 12) : cutMod(wz + 6, 12); door = q > 2 && q < 3.4; }                       // doors, alternating sides
            else { const q = side < 0 ? cutMod(wz, 17) : cutMod(wz + 5, 23); hole = side < 0 ? (q > 7 && q < 10) : (q > 10 && q < 13); }   // dark side openings
            quad(hole ? shade([12, 10, 5], z1, wz) : shade(spec.wall, z1, wz), P(x, yC, z0), P(x, yC, z1), P(x, yF, z1), P(x, yF, z0));   // wall
            if (!hole) {
                const xi = x - side * 0.006;
                quad(shade(spec.base, z1, wz), P(xi, yF - 0.22, z0), P(xi, yF - 0.22, z1), P(xi, yF, z1), P(xi, yF, z0));             // baseboard
                if (door) quad(shade(spec.door, z1, wz), P(xi, yF - 2.1, z0), P(xi, yF - 2.1, z1), P(xi, yF, z1), P(xi, yF, z0));    // door
            }
        }
        const pm = (((wz % spec.period) + spec.period) % spec.period);
        if (pm > spec.period / 2 - 0.55 && pm < spec.period / 2 + 0.55) {
            const k = Math.pow(Math.min(1, z1 / zFar), 0.85), g = lum * (1 - k);                                                      // fluorescent panel
            c.fillStyle = 'rgb(' + ((spec.panel[0] * g + fog[0] * k) | 0) + ',' + ((spec.panel[1] * g + fog[1] * k) | 0) + ',' + ((spec.panel[2] * g + fog[2] * k) | 0) + ')';
            c.beginPath();
            const a = P(-0.45, yC + 0.01, z0), b = P(0.45, yC + 0.01, z0), d = P(0.45, yC + 0.01, z1), e = P(-0.45, yC + 0.01, z1);
            c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.lineTo(d[0], d[1]); c.lineTo(e[0], e[1]); c.closePath(); c.fill();
        }
    }
    c.restore();
    // projector for things that are drawn on top (already includes the roll, applied by the caller via the same transform)
    return { P, yF, yC, hw };
}

// ---------- 5-10.5: the ordinary corridor, and the floor giving way ----------
function cutHallCam(t, f) {
    const H = cutsceneState.cut.H;
    const tt = Math.min(t, 10.5);
    const wt = Math.max(0, Math.min(tt, 10.2) - 5);
    const walkK = cutEase(cutSeg(tt, 5, 6.2)) * (1 - cutEase(cutSeg(tt, 9.95, 10.3)));
    const p = wt * Math.PI / 0.56;                                   // one step every 0.56 s (the audio uses the same clock)
    return {
        f, vx: Math.sin(p) * cutsceneState.cut.W * 0.006 * walkK,
        vy: H * 0.5 + Math.cos(p * 2) * H * 0.008 * walkK - H * 0.1 * cutEase(cutSeg(tt, 10.15, 10.5)),
        eye: 1.55, roll: Math.sin(p) * 0.006 * walkK, z: 1.4 * wt
    };
}

function cutHole(c, cam, rp, t) {
    const a = cutEase(cutSeg(t, 10.0, 10.5));
    if (a <= 0.01) return;
    const W = cutsceneState.cut.W, H = cutsceneState.cut.H;
    c.save();
    c.translate(W / 2, H / 2); c.rotate(cam.roll); c.translate(-W / 2, -H / 2);
    const cz = 2.0, rx = rp.hw * 1.05 * a, rz = 1.5 * a + 0.2;
    const pts = [], out = [];
    for (let i = 0; i < 14; i++) {
        const th = i / 14 * Math.PI * 2, r = 0.7 + cutHash(i * 3.1) * 0.55;
        pts.push(rp.P(Math.max(-rp.hw, Math.min(rp.hw, Math.cos(th) * rx * r)), rp.yF, Math.max(0.5, cz + Math.sin(th) * rz * r)));
        out.push(rp.P(Math.max(-rp.hw, Math.min(rp.hw, Math.cos(th) * rx * r * 1.7)), rp.yF, Math.max(0.5, cz + Math.sin(th) * rz * r * 1.7)));
    }
    c.strokeStyle = 'rgba(8,9,8,0.9)'; c.lineWidth = 1;                // cracks
    const ctr = rp.P(0, rp.yF, cz);
    for (let i = 0; i < 14; i += 2) { c.beginPath(); c.moveTo(ctr[0], ctr[1]); c.lineTo(out[i][0], out[i][1]); c.stroke(); }
    c.fillStyle = '#000'; c.beginPath();
    pts.forEach((q, i) => (i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])));
    c.closePath(); c.fill();
    c.restore();
}

function cutDrawHall(c, t, f) {
    const W = cutsceneState.cut.W, H = cutsceneState.cut.H;
    const cam = cutHallCam(t, f);
    c.save();
    if (t >= 10.5) {                                                  // falling: the corridor slides up and away, spinning slightly
        const d = t - 10.5;
        c.translate(W / 2, H / 2);
        c.rotate(0.12 * d + 0.03 * Math.sin(d * 9));
        c.translate(0, -H * (0.08 * d + 0.38 * d * d));
        c.scale(1 + 0.06 * d, 1 + 0.06 * d);
        c.translate(-W / 2, -H / 2);
    }
    const lum = 0.8 * (1 + 0.04 * Math.sin(t * 13) + (cutHash(Math.floor(t * 8)) > 0.97 ? -0.2 : 0));
    const rp = cutCorridor(c, CUT_HALL, cam, lum);
    if (t >= 10.0) cutHole(c, cam, rp, t);
    c.restore();
    if (t >= 10.6) {                                                  // motion streaks rushing upward in the dark
        const d = t - 10.6;
        c.fillStyle = 'rgba(120,132,120,0.2)';
        for (let i = 0; i < 46; i++) {
            const sp = 0.8 + cutHash(i * 1.3) * 1.4, y = H * (1.2 - (((d * sp * 0.9 + cutHash(i * 7.7)) % 1) * 1.5));
            c.fillRect(cutHash(i * 2.9) * W, y, 1, H * (0.12 + cutHash(i * 5.1) * 0.35));
        }
    }
}

// ---------- 14-26: the Backrooms ----------
function cutBuildSilhouette() {
    // The existing enemy photo, crushed to near-black and cut to a figure-shaped mask: you sense it more than see it.
    const s = document.createElement('canvas'); s.width = 64; s.height = 160;
    const g = s.getContext('2d');
    const src = enemyState.enemyPhotoData && enemyState.enemyPhotoData.canvas;
    if (src) {
        let cw = src.height * (64 / 160), ch = src.height;
        if (cw > src.width) { cw = src.width; ch = cw * (160 / 64); }
        g.drawImage(src, (src.width - cw) / 2, 0, cw, ch, 0, 0, 64, 160);
        g.fillStyle = 'rgba(4,3,2,0.88)'; g.fillRect(0, 0, 64, 160);
    } else {
        g.fillStyle = '#050402'; g.fillRect(0, 0, 64, 160);
    }
    const m = document.createElement('canvas'); m.width = 64; m.height = 160;
    const mg = m.getContext('2d');
    mg.fillStyle = '#fff'; mg.shadowColor = '#fff'; mg.shadowBlur = 3;
    mg.beginPath(); mg.ellipse(32, 22, 11, 14, 0, 0, Math.PI * 2); mg.fill();
    mg.beginPath(); mg.moveTo(8, 46); mg.quadraticCurveTo(10, 38, 32, 37); mg.quadraticCurveTo(54, 38, 56, 46); mg.lineTo(52, 160); mg.lineTo(12, 160); mg.closePath(); mg.fill();
    g.globalCompositeOperation = 'destination-in'; g.drawImage(m, 0, 0);
    return s;
}

function cutDrawBack(c, t, f) {
    const W = cutsceneState.cut.W, H = cutsceneState.cut.H;
    const move = Math.max(0, t - 19.8), moveK = cutSeg(t, 19.8, 21);
    const phase = move * Math.PI / 0.95;
    const cam = {
        f: f * (1 + 0.03 * cutSeg(t, 20, 26)),
        vx: Math.sin(t * 0.6) * W * 0.004 + Math.sin(phase) * W * 0.003 * moveK,
        vy: H * 0.5 + cutLerp(H * 0.04, 0, cutEase(cutSeg(t, 15, 19.5))) + Math.cos(phase * 2) * H * 0.004 * moveK,
        eye: cutLerp(0.28, 1.55, cutEase(cutSeg(t, 16.6, 19.6))),
        roll: cutLerp(1.25, 0, cutEase(cutSeg(t, 14.4, 17.4))) + Math.sin(t * 0.9) * 0.01 + Math.sin(phase) * 0.003 * moveK,
        z: 0.7 * move
    };
    const fl = cutLightMul(t);
    cam.endGlow = fl;
    const rp = cutCorridor(c, CUT_BACK, cam, 0.68 * fl);

    // the figure at the far end
    if (t >= 21.6 && t < 23.75) {
        const a = 0.72 * cutSeg(t, 21.6, 22.7) * (fl > 0.2 ? 1 : 0);
        if (a > 0.01) {
            if (!cutsceneState.cut.sil) cutsceneState.cut.sil = cutBuildSilhouette();
            const zr = 25 - cam.z, top = rp.P(0, rp.yF - 2.6, zr), bot = rp.P(0, rp.yF, zr);
            const h = bot[1] - top[1], w = h * (64 / 160);
            c.save();
            c.translate(W / 2, H / 2); c.rotate(cam.roll); c.translate(-W / 2, -H / 2);
            c.globalAlpha = a; c.drawImage(cutsceneState.cut.sil, top[0] - w / 2 + Math.sin(t * 1.3) * 0.25, top[1], w, h);
            c.restore();
        }
    }
    // dust hanging in the light
    c.fillStyle = 'rgba(255,240,180,0.22)';
    for (let i = 0; i < 26; i++) c.fillRect(((cutHash(i * 4.1) + t * 0.01 * (1 + cutHash(i))) % 1) * W, ((cutHash(i * 9.3) + Math.sin(t * 0.3 + i) * 0.02 + 1) % 1) * H, 1, 1);

    // eyes opening, one slow blink
    const open = cutKeys(t, [[14, 0], [15.2, 0.62], [15.9, 0.5], [16.05, 0.04], [16.3, 0.1], [17.2, 1], [30, 1]]);
    if (open < 0.99) {
        const lid = H * 0.5 * (1 - open) + 1;
        let gr = c.createLinearGradient(0, lid - 10, 0, lid + 8);
        gr.addColorStop(0, '#000'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = '#000'; c.fillRect(0, 0, W, lid - 10);
        c.fillStyle = gr; c.fillRect(0, lid - 10, W, 18);
        const lb = H - lid;
        gr = c.createLinearGradient(0, lb + 10, 0, lb - 8);
        gr.addColorStop(0, '#000'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = '#000'; c.fillRect(0, lb + 10, W, H);
        c.fillStyle = gr; c.fillRect(0, lb - 8, W, 18);
    }
}

// ---------- per-frame look: static, aberration, shake, blur, vignette, fades ----------
function cutFx(t) {
    const fx = { stat: 0.05, ca: 0.8, shake: 0, blur: 0, band: false, dark: 0.35 };
    if (t >= 5) {                                                     // occasional analog dropouts
        const slot = Math.floor(t * 3);
        if (cutHash(slot * 1.7 + 3) > 0.93 && t * 3 - slot < 0.35) { fx.stat += 0.2; fx.ca += 1.2; fx.band = true; }
    }
    if (t < 5) {
        fx.band = true;
        fx.stat = t < 0.9 ? cutLerp(0.95, 0.3, cutEase(t / 0.9)) : 0.1;
        if ((t > 2.3 && t < 2.5) || (t > 3.6 && t < 3.72)) { fx.stat = 0.55; fx.ca = 3; }
        if (t > 4.3) { fx.stat = cutLerp(0.1, 0.8, cutEase(cutSeg(t, 4.3, 5))); fx.ca = 2.5; }
    } else if (t < 6) {
        fx.stat = Math.max(fx.stat, cutLerp(0.8, 0.06, cutEase(cutSeg(t, 5, 5.9))));
        fx.ca = Math.max(fx.ca, cutLerp(2.5, 0.8, cutSeg(t, 5, 5.9)));
    }
    if (t >= 10.0 && t < 12.45) {                                     // the fall
        const k = cutSeg(t, 10.0, 12.45);
        fx.ca = 2 + 7 * k; fx.stat = 0.12 + 0.3 * k; fx.blur = 2.2 * k; fx.band = true;
        fx.shake = 0.5 + 7 * cutEase(cutSeg(t, 10.15, 11.0));
    } else if (t >= 12.45 && t < 14) {                                // impact and the dead second after it
        const k = cutSeg(t, 12.45, 12.7);
        fx.stat = t < 12.58 ? 0.95 : 0.2 + (cutHash(Math.floor(t * 10)) > 0.85 ? 0.25 : 0);
        fx.ca = cutLerp(10, 1.2, k); fx.shake = cutLerp(11, 0, cutEase(k)); fx.dark = 0.6;
    } else if (t >= 14 && t < 18.8) {                                 // waking: blur and fringing clear
        const k = cutEase(cutSeg(t, 14, 18.5));
        fx.blur = cutLerp(8, 0, k); fx.ca = Math.max(fx.ca, cutLerp(3.2, 0.8, k)); fx.shake = cutLerp(1.4, 0, cutSeg(t, 14, 14.8));
    }
    if (t >= 23.15 && t < 24.1) { fx.ca = 2.6; fx.stat = Math.max(fx.stat, 0.14); }
    if (t >= 14) fx.dark = 0.4 + 0.3 * cutSeg(t, 19, 26);
    if (t >= 26) fx.stat = Math.max(fx.stat, 0.07 + 0.05 * cutSeg(t, 26, 30));
    return fx;
}

function cutRender(t) {
    const c = cutsceneState.cut.lctx, W = cutsceneState.cut.W, H = cutsceneState.cut.H, f = H * 0.95;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#000'; c.fillRect(0, 0, W, H);

    if (t >= 5 && t < 12.45) cutDrawHall(c, t, f);
    else if (t >= 14 && t < 28) cutDrawBack(c, t, f);

    let veil = 0;                                                     // black veil on top: scene dissolves and fades
    if (t >= 5 && t < 6) veil = 1 - cutEase(cutSeg(t, 5, 5.9));
    else if (t >= 10.5 && t < 12.45) veil = cutEase(cutSeg(t, 10.9, 12.4)) * 0.85;
    else if (t >= 14 && t < 15) veil = 1 - cutEase(cutSeg(t, 14, 14.9));
    else if (t >= 26) veil = cutEase(cutSeg(t, 26, 27));
    if (veil > 0.002) { c.fillStyle = 'rgba(0,0,0,' + veil.toFixed(3) + ')'; c.fillRect(0, 0, W, H); }

    const fx = cutFx(t);
    if (fx.dark > 0 && veil < 0.98) {                                 // vignette
        const gr = c.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
        gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,' + fx.dark.toFixed(2) + ')');
        c.fillStyle = gr; c.fillRect(0, 0, W, H);
    }
    cutComposite(t, fx);
    cutOsd(t);
}

function cutComposite(t, fx) {
    const d = cutsceneState.cut.dctx, dw = cutsceneState.cut.dw, dh = cutsceneState.cut.dh, W = cutsceneState.cut.W, H = cutsceneState.cut.H, rd = cutsceneState.cut.reduce;
    const sx = dw / W, sy = dh / H;
    const amp = fx.shake * rd;
    const zoom = 1.025 + Math.min(0.03, amp * 0.004);
    const dwz = dw * zoom, dhz = dh * zoom;
    const x0 = (dw - dwz) / 2 + (Math.random() - 0.5) * 2 * amp * sx, y0 = (dh - dhz) / 2 + (Math.random() - 0.5) * 2 * amp * sy;
    d.setTransform(1, 0, 0, 1, 0, 0);
    d.globalAlpha = 1; d.globalCompositeOperation = 'source-over';
    d.fillStyle = '#000'; d.fillRect(0, 0, dw, dh);
    d.imageSmoothingEnabled = true;
    const canBlur = 'filter' in d;
    if (canBlur && fx.blur * rd > 0.4) d.filter = 'blur(' + (fx.blur * rd).toFixed(1) + 'px)';

    const ca = fx.ca * rd * sx;
    if (ca > 0.7) {
        // chromatic aberration: 55% base + 45% red copy + 45% cyan copy, nudged apart. At zero offset this equals the plain image.
        cutsceneState.cut.rctx.globalCompositeOperation = 'source-over'; cutsceneState.cut.rctx.drawImage(cutsceneState.cut.lo, 0, 0);
        cutsceneState.cut.rctx.globalCompositeOperation = 'multiply'; cutsceneState.cut.rctx.fillStyle = '#f00'; cutsceneState.cut.rctx.fillRect(0, 0, W, H);
        cutsceneState.cut.cctx.globalCompositeOperation = 'source-over'; cutsceneState.cut.cctx.drawImage(cutsceneState.cut.lo, 0, 0);
        cutsceneState.cut.cctx.globalCompositeOperation = 'multiply'; cutsceneState.cut.cctx.fillStyle = '#0ff'; cutsceneState.cut.cctx.fillRect(0, 0, W, H);
        d.globalAlpha = 0.55; d.drawImage(cutsceneState.cut.lo, x0, y0, dwz, dhz);
        d.globalCompositeOperation = 'lighter'; d.globalAlpha = 0.45;
        d.drawImage(cutsceneState.cut.red, x0 + ca, y0, dwz, dhz);
        d.drawImage(cutsceneState.cut.cyan, x0 - ca, y0, dwz, dhz);
        d.globalCompositeOperation = 'source-over'; d.globalAlpha = 1;
    } else {
        d.drawImage(cutsceneState.cut.lo, x0, y0, dwz, dhz);
    }
    if (canBlur) d.filter = 'none';

    if (fx.band) {                                                    // rolling tracking band: sheared picture + extra noise
        const by = (((t * 0.22) % 1.3) - 0.15) * dh, bh = dh * 0.07;
        for (let y = Math.max(0, by); y < Math.min(dh, by + bh); y += 3) {
            d.drawImage(cutsceneState.cut.lo, 0, y / sy, W, 3 / sy, (Math.random() - 0.5) * dw * 0.05 * rd, y, dw, 3);
        }
        d.globalAlpha = 0.22 * rd; d.fillStyle = cutsceneState.cut.pat; d.setTransform(2, 0, 0, 2, 0, 0);
        d.fillRect(0, Math.max(0, by) / 2, dw / 2, bh / 2);
        d.setTransform(1, 0, 0, 1, 0, 0); d.globalAlpha = 1;
    }

    const st = fx.stat * (rd < 1 ? 0.6 : 1);                           // VHS noise
    if (st > 0.01) {
        const rx = (Math.random() * 256) | 0, ry = (Math.random() * 256) | 0;
        d.globalAlpha = Math.min(1, st); d.fillStyle = cutsceneState.cut.pat;
        d.setTransform(2, 0, 0, 2, -rx, -ry);
        d.fillRect(rx / 2, ry / 2, dw / 2 + 2, dh / 2 + 2);
        d.setTransform(1, 0, 0, 1, 0, 0);
        if (st > 0.3) {                                                // horizontal dropout streaks during heavy static
            d.fillStyle = 'rgba(210,210,200,0.25)';
            for (let i = 0; i < 7; i++) d.fillRect(Math.random() * dw * 0.6, Math.random() * dh, dw * (0.1 + Math.random() * 0.4), 1 + Math.random() * 2);
        }
        d.globalAlpha = 1;
    }
}

// ---------- on-screen camcorder text ----------
function cutStampText(t) {
    if (t < 12.5) {
        const total = 2 * 3600 + 14 * 60 + 36 + Math.floor(t);
        return 'AM ' + cutPad(Math.floor(total / 3600)) + ':' + cutPad(Math.floor(total / 60) % 60) + ':' + cutPad(total % 60) + '\nSEP. 17 1994';
    }
    if (t < 14) return '';
    return 'AM 00:00:' + cutPad(Math.floor(t - 14) % 60) + '\n--- -- ----';                // the tape lost its clock
}

function cutOsd(t) {
    const e = cutsceneState.cut.el;
    const showRec = t >= 0.4 && t < 26.4 && !(t >= 12.5 && t < 13.2);
    const stamp = (t >= 0.7 && t < 26.4) ? cutStampText(t) : '';
    if (cutsceneState.cut.osdRec !== showRec) { cutsceneState.cut.osdRec = showRec; e.rec.classList.toggle('on', showRec); }
    if (cutsceneState.cut.osdStamp !== stamp) { cutsceneState.cut.osdStamp = stamp; e.stamp.textContent = stamp; e.stamp.classList.toggle('on', stamp !== ''); }
    if (t >= 27.0 && !cutsceneState.cut.titleOn) { cutsceneState.cut.titleOn = true; e.title.classList.add('on'); }
}

// ---------- lifecycle ----------
function cutResize() {
    const c = cutsceneState.cut;
    if (!c) return;
    const dw = Math.max(2, window.innerWidth), dh = Math.max(2, window.innerHeight);
    c.canvas.width = dw; c.canvas.height = dh; c.dw = dw; c.dh = dh;
    c.H = CUT_LOW_H;
    c.W = Math.max(96, Math.min(720, Math.round(CUT_LOW_H * dw / dh)));    // any aspect ratio: phones, ultrawide, windowed
    [c.lo, c.red, c.cyan].forEach((cv) => { cv.width = c.W; cv.height = c.H; });
}

function cutNoiseTile() {
    const n = document.createElement('canvas'); n.width = n.height = 256;
    const g = n.getContext('2d'), img = g.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) {
        const v = (Math.pow(Math.random(), 1.4) * 215) | 0;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return n;
}

export function playOpeningCutscene(onDone) {
    if (cutsceneState.cut) return;                                                  // one at a time, always
    clearTimeout(cutLeaveTimer);
    hideLockHint();
    const el = {
        root: document.getElementById('cutscene'), canvas: document.getElementById('cut-canvas'),
        rec: document.getElementById('cut-rec'), stamp: document.getElementById('cut-stamp'), title: document.getElementById('cut-title'),
        hint: document.getElementById('cut-hint'), fade: document.getElementById('cut-fade'), skip: document.getElementById('btn-cut-skip')
    };
    // reset the overlay to its pristine state (it is reused every new game)
    el.root.classList.remove('hidden', 'leaving');
    el.fade.classList.remove('on'); el.title.classList.remove('on'); el.rec.classList.remove('on'); el.stamp.classList.remove('on');
    el.stamp.textContent = ''; el.hint.classList.add('hidden'); el.skip.disabled = false;

    // gameplay is parked: no input, no HUD, no timers (the run clock only advances in GAME_STATE.PLAYING)
    runState.sessionActive = false;
    updateContinueButton();
    hideAllScreens();
    uiHud.classList.add('hidden');
    clearCatchEffects();
    exitGamePointerLock();
    resetInputStates();
    runState.currentState = GAME_STATE.CUTSCENE;

    // audio: the cutscene owns the soundscape; the in-game layers are muted until it is over
    initAudioCore();
    resumeAudio();
    if (audioState.audioCtx && audioState.worldGain) { const t = audioState.audioCtx.currentTime; audioState.worldGain.gain.cancelScheduledValues(t); audioState.worldGain.gain.setValueAtTime(0, t); }

    const c = cutsceneState.cut = {
        el, canvas: el.canvas, dctx: el.canvas.getContext('2d', { alpha: false }),
        lo: document.createElement('canvas'), red: document.createElement('canvas'), cyan: document.createElement('canvas'),
        t: 0, last: performance.now(), ready: false, ending: false, done: false, hidden: false, raf: 0,
        timeouts: [], listeners: [], fired: {}, steps: 0, au: null, sil: null, onDone,
        reduce: (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) ? 0.35 : 1,
        osdRec: null, osdStamp: null, titleOn: false, W: 0, H: 0, dw: 0, dh: 0
    };
    c.lctx = c.lo.getContext('2d'); c.rctx = c.red.getContext('2d'); c.cctx = c.cyan.getContext('2d');
    cutResize();
    c.pat = c.dctx.createPattern(cutNoiseTile(), 'repeat');

    const on = (target, ev, fn, opts) => { target.addEventListener(ev, fn, opts); c.listeners.push([target, ev, fn, opts]); };
    on(window, 'resize', cutResize);
    on(el.skip, 'click', () => finishCutscene(true));
    on(window, 'keydown', (e) => { if (e.code === 'Escape') { e.preventDefault(); finishCutscene(true); } });
    on(document, 'visibilitychange', () => {                          // hidden tab: freeze picture and sound together
        if (!cutsceneState.cut) return;
        if (document.hidden) { cutsceneState.cut.hidden = true; if (audioState.audioCtx && audioState.audioCtx.state === 'running') audioState.audioCtx.suspend().catch(() => {}); }
        else { cutsceneState.cut.hidden = false; cutsceneState.cut.last = performance.now(); resumeAudio(); }
    });
    const gesture = () => { if (audioState.audioCtx && audioState.audioCtx.state !== 'running') resumeAudio(); };   // autoplay policy: any click / key unlocks sound
    on(window, 'pointerdown', gesture, { passive: true });
    on(window, 'keydown', gesture, { passive: true });

    // The heavy one-time world build happens behind the first black frame (no-op on later games)
    c.timeouts.push(setTimeout(() => {
        if (cutsceneState.cut !== c || c.ending) return;
        ensureWorld();
        c.ready = true;
        c.last = performance.now();
    }, 60));

    c.raf = requestAnimationFrame(cutFrame);
    try { el.skip.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
}

function cutFrame(now) {
    const c = cutsceneState.cut;
    if (!c) return;
    c.raf = requestAnimationFrame(cutFrame);
    if (c.hidden) return;
    // Follows the wall clock so the cutscene lasts ~30 s even on a slow machine; only a long stall (tab switch, GC) is clamped.
    const dt = Math.min(0.35, Math.max(0, (now - c.last) / 1000));
    c.last = now;
    try {
        if (c.ready) c.t = Math.min(CUT_DURATION, c.t + dt);
        cutRender(c.t);
        if (!c.ending) {
            cutAudioTick(c.t);
            if (c.t > 0.8) c.el.hint.classList.toggle('hidden', !(audioState.audioCtx && audioState.audioCtx.state !== 'running'));   // only if sound is still blocked
            if (c.t >= CUT_DURATION) finishCutscene(false);
        }
    } catch (err) {
        console.error('Cutscene error, starting the game instead:', err);   // a visual bug must never block the game
        finishCutscene(false);
    }
}

// skipped = true -> short fade to black first. Safe to call any number of times: only the first call does anything.
function finishCutscene(skipped) {
    const c = cutsceneState.cut;
    if (!c || c.ending) return;
    c.ending = true;
    if (skipped) {
        c.el.skip.disabled = true;
        c.el.hint.classList.add('hidden');
        c.el.fade.classList.add('on');
        cutAudioFade(CUT_SKIP_FADE);
        c.timeouts.push(setTimeout(() => completeCutscene(c), CUT_SKIP_FADE * 1000 + 40));
    } else {
        completeCutscene(c);
    }
}

function completeCutscene(c) {
    if (!c || c.done) return;
    c.done = true;
    // 1. tear down everything the cutscene owns
    cancelAnimationFrame(c.raf);
    c.timeouts.forEach(clearTimeout);
    c.listeners.forEach(([target, ev, fn, opts]) => target.removeEventListener(ev, fn, opts));
    c.listeners.length = 0;
    cutAudioDispose(c);
    if (cutsceneState.cut === c) cutsceneState.cut = null;
    const el = c.el;
    el.hint.classList.add('hidden');

    // 2. hand over to the game: the overlay (black or the last frame) fades away on top of the live game
    el.root.classList.add('leaving');
    try {
        c.onDone();
    } finally {
        if (audioState.audioCtx && audioState.worldGain) {                                   // the game's own ambience fades in rather than switching on
            const t = audioState.audioCtx.currentTime;
            audioState.worldGain.gain.cancelScheduledValues(t); audioState.worldGain.gain.setValueAtTime(0, t); audioState.worldGain.gain.linearRampToValueAtTime(1, t + 2.5);
        }
        el.skip.disabled = false;
        cutLeaveTimer = setTimeout(() => { el.root.classList.add('hidden'); el.root.classList.remove('leaving'); el.fade.classList.remove('on'); el.title.classList.remove('on'); }, CUT_LEAVE_MS + 60);
        // browsers only allow mouse capture right after a click; a cutscene that ran to the end may have lost that
        clearTimeout(lockHintTimer);
        lockHintTimer = setTimeout(() => {
            if (runState.currentState === GAME_STATE.PLAYING && !isPointerLocked()) {
                const h = document.getElementById('lock-hint');
                if (h) h.classList.remove('hidden');
                lockHintTimer = setTimeout(hideLockHint, 7000);
            }
        }, 250);
    }
}

function hideLockHint() {
    clearTimeout(lockHintTimer);
    const h = document.getElementById('lock-hint');
    if (h) h.classList.add('hidden');
}

export function bindCutsceneLockHint() {
    L.on(document, 'pointerlockchange', () => { if (isPointerLocked()) hideLockHint(); });
}

export function unbindCutscene() { L.removeAll(); }
