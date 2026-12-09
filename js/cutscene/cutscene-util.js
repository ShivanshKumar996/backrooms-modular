// Cutscene timing constants and small easing / noise helpers.
import { clamp01, smooth01 } from '../core/utils.js';

// ============================================================================
// OPENING CUTSCENE (30 s) - plays after Begin on the difficulty screen, before every new game.
//
//   0-5    black + VHS static, camcorder timestamp, tape ambience
//   5-10   first-person walk down an ordinary corridor
//   10-14  the floor gives way: fall, distortion, shake, sudden audio cut-out
//   14-20  waking on the yellow carpet, fluorescent buzz fades in
//   20-26  slow approach down the hallway, a barely-there silhouette, a light flicker, gone
//   26-30  fade to black, "SURVIVE.", straight into the run
//
// Architecture: its own state (GAME_STATE.CUTSCENE), its own rAF loop, its own 2D canvas and its own audio bus into
// the existing masterGain. Nothing here touches the gameplay loop; startGame() is called exactly once, at the end.
// ============================================================================
export const CUT_DURATION = 30;
export const CUT_SKIP_FADE = 0.35;       // seconds, mirrored by #cut-fade.on in style.css
export const CUT_LEAVE_MS = 1300;        // mirrored by #cutscene.leaving in style.css
export const CUT_LOW_H = 270;            // internal render height: the low resolution is what gives the tape its softness

// ---------- small helpers ----------
export const cutLerp = (a, b, k) => a + (b - a) * k;
export const cutSeg = (t, a, b) => clamp01((t - a) / (b - a));
export const cutEase = (k) => smooth01(k);
export function cutHash(n) { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }
// piecewise eased keyframes: [[time, value], ...]
export function cutKeys(t, k) {
    if (t <= k[0][0]) return k[0][1];
    for (let i = 1; i < k.length; i++) {
        if (t < k[i][0]) return cutLerp(k[i - 1][1], k[i][1], cutEase((t - k[i - 1][0]) / (k[i][0] - k[i - 1][0])));
    }
    return k[k.length - 1][1];
}
export const cutPad = (n) => (n < 10 ? '0' : '') + n;

// Light dip + stutter shared by the picture and the audio. Blackout 23.55-23.85: the silhouette is gone when the light returns.
export function cutLightMul(t) {
    let m = 1 + 0.03 * Math.sin(t * 9.1) + 0.02 * Math.sin(t * 23.7 + 1.7);
    if (t >= 17.9 && t < 18.1) m *= 0.7;                          // a small stumble while he sits up
    if (t >= 23.15 && t < 24.1) {
        const u = t - 23.15;
        if (t >= 23.55 && t < 23.85) m *= 0.05;
        else m *= (Math.sin(u * 70) * Math.sin(u * 29 + 1) > 0.15) ? 0.25 : 0.9;
    }
    return m;
}
