// Procedural canvas textures: wallpaper, carpet, ceiling, overlays, props atlas.
import { MAP_HEIGHT, MAP_WIDTH, TILE_SIZE } from '../core/constants.js';
import { lightState, worldState } from '../core/state.js';
import { gridToWorldX, gridToWorldZ, isWallCell } from './grid.js';

export const ENV_HALF_W = MAP_WIDTH * TILE_SIZE / 2;          // floor / ceiling planes span +-this around the origin
export const ENV_HALF_D = MAP_HEIGHT * TILE_SIZE / 2;
export const ENV_CEIL_TILE = TILE_SIZE / 4;                    // one ceiling tile, 4 per map cell
export const ENV_BASEBOARD_H = 1.1;
export const ENV_BASEBOARD_D = 0.45;

export function envMakeRng(seed) {                             // mulberry32: deterministic per seed, so any look can be reproduced
    let a = seed >>> 0;
    return function () {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// Smooth, organic outline radius multiplier f(angle): a few low harmonics with random phases (no per-vertex noise = no spikes).
function envWobble(R, amp) {
    const ph = [R() * 6.2832, R() * 6.2832, R() * 6.2832], a = amp === undefined ? 1 : amp;
    return (t) => 1 + a * (0.14 * Math.sin(2 * t + ph[0]) + 0.09 * Math.sin(3 * t + ph[1]) + 0.05 * Math.sin(5 * t + ph[2]));
}

function envCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
}

// Soft cloudy discolouration: random low-res noise stretched with smoothing. Several scales layered = natural blotches.
function envBlotch(ctx, x, y, w, h, cells, rgb, maxA, R) {
    const sc = envCanvas(cells, cells), sg = sc.getContext('2d'), img = sg.createImageData(cells, cells);
    for (let i = 0; i < cells * cells; i++) {
        const k = i * 4;
        img.data[k] = rgb[0]; img.data[k + 1] = rgb[1]; img.data[k + 2] = rgb[2];
        img.data[k + 3] = (R() * maxA * 255) | 0;
    }
    sg.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sc, x, y, w, h);
}

function envGrain(canvas, amount, R) {                  // fine film grain: a small noise tile composited with 'overlay' (zero-mean, cheap)
    const T = 256, n = envCanvas(T, T), ng = n.getContext('2d'), img = ng.createImageData(T, T), d = img.data;
    for (let i = 0; i < d.length; i += 4) { d[i] = d[i + 1] = d[i + 2] = 128 + (R() - 0.5) * amount * 4; d[i + 3] = 255; }
    ng.putImageData(img, 0, 0);
    const g = canvas.getContext('2d');
    g.save(); g.globalCompositeOperation = 'overlay'; g.fillStyle = g.createPattern(n, 'repeat'); g.fillRect(0, 0, canvas.width, canvas.height); g.restore();
}

// Height map (red channel) -> tangent-space normal map. wrap=true for textures that tile.
function envNormalMap(hCanvas, strength, wrap) {
    const w = hCanvas.width, h = hCanvas.height;
    const src = hCanvas.getContext('2d').getImageData(0, 0, w, h).data;
    const out = envCanvas(w, h), og = out.getContext('2d'), img = og.createImageData(w, h), d = img.data;
    const k = strength / 255;
    for (let y = 0; y < h; y++) {
        const yu = wrap ? (y - 1 + h) % h : Math.max(0, y - 1), yd = wrap ? (y + 1) % h : Math.min(h - 1, y + 1);
        for (let x = 0; x < w; x++) {
            const xl = wrap ? (x - 1 + w) % w : Math.max(0, x - 1), xr = wrap ? (x + 1) % w : Math.min(w - 1, x + 1);
            const nx = (src[(y * w + xl) * 4] - src[(y * w + xr) * 4]) * k;
            const ny = (src[(yd * w + x) * 4] - src[(yu * w + x) * 4]) * k;
            const il = 1 / Math.sqrt(nx * nx + ny * ny + 1);
            const o = (y * w + x) * 4;
            d[o] = (nx * il * 0.5 + 0.5) * 255; d[o + 1] = (ny * il * 0.5 + 0.5) * 255; d[o + 2] = (il * 0.5 + 0.5) * 255; d[o + 3] = 255;
        }
    }
    og.putImageData(img, 0, 0);
    return out;
}

export function envTexture(canvas, opts) {
    const o = opts || {};
    const t = new THREE.CanvasTexture(canvas);
    if (o.repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; t.repeat.set(o.repeat[0], o.repeat[1]); }
    t.anisotropy = o.aniso || 1;
    worldState.envDisposables.push(t);
    return t;
}

// ---------------------------------------------------------------------------
// WALLPAPER ATLAS: 4 x 2 tiles of 512 px. Each tile = one 15 x 16 unit wall face.
// Layers per tile: strips of paper + pinstripes + damask, uneven fading, smoke and rising damp, water stains,
// mildew, peeling patches, scuffs and scratches, seams, painted skirting. Plus a height and a roughness map.
// ---------------------------------------------------------------------------
function envPaintWallTile(L, R, dmg, pal) {
    const S = 512, c = L.c, h = L.h, r = L.r;
    const rr = (a, b) => a + (b - a) * R();
    const RGBA = (v, a) => 'rgba(' + v[0] + ',' + v[1] + ',' + v[2] + ',' + a + ')';
    const BB = 477;                                                    // skirting starts here (35 px = 1.1 world units)

    c.fillStyle = 'rgb(' + pal[0] + ',' + pal[1] + ',' + pal[2] + ')'; c.fillRect(0, 0, S, S);
    h.fillStyle = 'rgb(128,128,128)'; h.fillRect(0, 0, S, S);
    r.fillStyle = 'rgb(232,232,232)'; r.fillRect(0, 0, S, S);

    // paper strips (4 per face): each aged a little differently
    for (let s = 0; s < 4; s++) {
        c.fillStyle = R() < 0.55 ? RGBA([95, 72, 25], rr(0.015, 0.075)) : RGBA([255, 247, 205], rr(0.02, 0.06));
        c.fillRect(s * 128, 0, 128, S);
        if (R() < 0.4) {                                               // sun-faded strip
            const g = c.createLinearGradient(0, 0, 0, S);
            g.addColorStop(0, RGBA([255, 245, 200], rr(0.05, 0.12))); g.addColorStop(1, 'rgba(255,245,200,0)');
            c.fillStyle = g; c.fillRect(s * 128, 0, 128, S);
        }
    }
    // pinstripes and a faint diamond motif (also embossed in the height map)
    for (let x = 0; x < S; x += 8) {
        c.fillStyle = 'rgba(125,98,40,0.055)'; c.fillRect(x, 0, 2, S);
        c.fillStyle = 'rgba(255,250,220,0.05)'; c.fillRect(x + 4, 0, 1, S);
        h.fillStyle = 'rgba(255,255,255,0.12)'; h.fillRect(x, 0, 2, S);
        h.fillStyle = 'rgba(0,0,0,0.10)'; h.fillRect(x + 4, 0, 1, S);
    }
    for (let y = 32, row = 0; y < S; y += 64, row++) {
        for (let x = row % 2 ? 32 : 0; x < S; x += 64) {
            for (const [ctx, fill] of [[c, 'rgba(150,118,45,0.07)'], [h, 'rgba(255,255,255,0.16)']]) {
                ctx.fillStyle = fill; ctx.beginPath();
                ctx.moveTo(x, y - 9); ctx.lineTo(x + 6, y); ctx.lineTo(x, y + 9); ctx.lineTo(x - 6, y); ctx.closePath(); ctx.fill();
            }
        }
    }

    // uneven discolouration at several scales
    envBlotch(c, 0, 0, S, S, 3, [150, 115, 40], 0.07 + 0.10 * dmg, R);
    envBlotch(c, 0, 0, S, S, 6, [120, 95, 35], 0.045 + 0.07 * dmg, R);
    envBlotch(c, 0, 0, S, S, 12, [255, 248, 205], 0.07, R);
    envBlotch(c, 0, 0, S, S, 5, [70, 58, 22], 0.03 + 0.07 * dmg, R);

    // smoke / dust darkening toward the ceiling
    let g = c.createLinearGradient(0, 0, 0, 130);
    g.addColorStop(0, RGBA([62, 48, 22], 0.16 + 0.16 * dmg)); g.addColorStop(1, 'rgba(62,48,22,0)');
    c.fillStyle = g; c.fillRect(0, 0, S, 130);

    // rising damp: wavy tide line above the skirting
    const damp = Math.min(1, 0.2 + dmg * 0.9 + R() * 0.25);
    const tBase = BB - rr(40, 60 + 120 * damp), p1 = rr(0, 6.3), p2 = rr(0, 6.3), p3 = rr(0, 6.3), a1 = rr(8, 22), a2 = rr(4, 11);
    const tide = [];
    for (let x = 0; x <= S; x += 8) tide.push([x, Math.max(120, Math.min(BB - 10, tBase - a1 * Math.sin(x * 0.011 + p1) - a2 * Math.sin(x * 0.029 + p2) - 3 * Math.sin(x * 0.07 + p3) + rr(-1.5, 1.5)))]);
    const topY = Math.min.apply(null, tide.map((p) => p[1]));
    g = c.createLinearGradient(0, topY, 0, BB);
    g.addColorStop(0, 'rgba(95,72,28,0)'); g.addColorStop(1, RGBA([88, 66, 26], 0.22 + 0.26 * damp));
    const dampPath = (ctx) => { ctx.beginPath(); ctx.moveTo(0, BB); tide.forEach((p) => ctx.lineTo(p[0], p[1])); ctx.lineTo(S, BB); ctx.closePath(); };
    c.fillStyle = g; dampPath(c); c.fill();
    c.strokeStyle = 'rgba(105,78,28,0.22)'; c.lineWidth = 1.5; c.beginPath(); tide.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.stroke();
    r.fillStyle = 'rgba(150,150,150,0.5)'; dampPath(r); r.fill();   // damp paper is a little glossier

    // water stains: ceiling leaks running down the wall, or tide-ring blotches
    const nStain = 1 + (R() < dmg ? 1 : 0) + (R() < dmg * 0.6 ? 1 : 0);
    for (let i = 0; i < nStain; i++) {
        if (R() < 0.55) {                                              // drip
            const x = rr(40, S - 40), len = rr(110, 330), w = rr(14, 38);
            const edge = [];
            for (let y = 0; y <= len; y += 14) edge.push(rr(-4, 4));
            const path = (ctx) => {
                ctx.beginPath(); ctx.moveTo(x - w, 0);
                edge.forEach((e, k) => ctx.lineTo(x - w * (1 - 0.35 * k / edge.length) + e, k * 14));
                ctx.quadraticCurveTo(x, len + w * 0.9, x + w * 0.6, len);
                for (let k = edge.length - 1; k >= 0; k--) ctx.lineTo(x + w * (1 - 0.35 * k / edge.length) + edge[k], k * 14);
                ctx.lineTo(x + w, 0); ctx.closePath();
            };
            g = c.createLinearGradient(x - w, 0, x + w, 0);
            g.addColorStop(0, 'rgba(105,76,24,0.05)'); g.addColorStop(0.5, RGBA([108, 78, 24], 0.12 + 0.14 * dmg)); g.addColorStop(1, 'rgba(105,76,24,0.05)');
            c.fillStyle = g; path(c); c.fill();
            c.strokeStyle = 'rgba(95,66,20,0.2)'; c.lineWidth = 1; c.stroke();
            for (let k = 0; k < 3; k++) { const sx = x + rr(-w * 0.5, w * 0.5); c.strokeStyle = 'rgba(90,62,18,0.14)'; c.beginPath(); c.moveTo(sx, 0); c.lineTo(sx + rr(-4, 4), len * rr(0.5, 0.95)); c.stroke(); }
            r.fillStyle = 'rgba(170,170,170,0.55)'; path(r); r.fill();
            h.fillStyle = 'rgba(255,255,255,0.08)'; path(h); h.fill();   // dried paper cockles slightly
        } else {                                                       // tide-ring blotch
            const cx = rr(70, S - 70), cy = rr(70, 330), rad = rr(35, 105), n = 56, wob = envWobble(R, 1.6);
            const path = (ctx, k) => {
                ctx.beginPath();
                for (let a = 0; a < n; a++) {
                    const ang = a / n * Math.PI * 2, rv = rad * k * wob(ang);
                    ctx[a ? 'lineTo' : 'moveTo'](cx + Math.cos(ang) * rv * 1.1, cy + Math.sin(ang) * rv);
                }
                ctx.closePath();
            };
            g = c.createRadialGradient(cx, cy, 4, cx, cy, rad * 1.15);
            g.addColorStop(0, RGBA([120, 90, 34], 0.05)); g.addColorStop(0.8, RGBA([108, 78, 24], 0.14 + 0.1 * dmg)); g.addColorStop(1, 'rgba(108,78,24,0.2)');
            c.fillStyle = g; path(c, 1); c.fill();
            c.strokeStyle = 'rgba(92,64,18,' + (0.22 + 0.1 * dmg) + ')'; c.lineWidth = 2; c.stroke();
            c.strokeStyle = 'rgba(92,64,18,0.14)'; c.lineWidth = 1; path(c, 0.72); c.stroke();
            r.fillStyle = 'rgba(165,165,165,0.55)'; path(r, 1); r.fill();
        }
    }

    // mildew
    if (R() < 0.25 + dmg * 0.7) {
        const cx = rr(40, S - 40), cy = rr(300, 465), n = 40 + (R() * 90 * (0.4 + dmg)) | 0;
        for (let i = 0; i < n; i++) {
            const a = R() * Math.PI * 2, d = (R() + R() + R() - 1.5) * 45, rad = rr(0.7, 3.2);
            c.fillStyle = RGBA([52, 56, 26], rr(0.12, 0.4)); c.beginPath(); c.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.7, rad, 0, 7); c.fill();
        }
    }

    // peeling paper at the seams: exposed under-layer, curled flap
    const nPeel = Math.round(dmg * 2 * R()) + (R() < 0.3 ? 1 : 0);
    for (let i = 0; i < nPeel; i++) {
        const sx = [128, 256, 384][(R() * 3) | 0] + rr(-3, 3), y0 = rr(30, 290), w = rr(34, 72), len = rr(110, 230);
        const pts = [[sx, y0]], wp = rr(0, 6.3);
        for (let k = 1; k <= 9; k++) pts.push([sx + w * Math.pow(Math.sin(k / 10 * Math.PI), 0.8) * (0.85 + 0.2 * Math.sin(k * 1.7 + wp)), y0 + len * k / 10]);
        pts.push([sx, y0 + len]);
        const path = (ctx) => { ctx.beginPath(); pts.forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); };
        g = c.createLinearGradient(sx, 0, sx + w, 0);
        g.addColorStop(0, 'rgb(104,90,62)'); g.addColorStop(1, 'rgb(170,152,112)');
        c.fillStyle = g; path(c); c.fill();
        c.strokeStyle = 'rgba(60,44,18,0.35)'; c.lineWidth = 1.5; c.stroke();
        c.strokeStyle = 'rgba(245,235,190,0.45)'; c.lineWidth = 1; c.beginPath(); pts.slice(1, -1).forEach((p, k) => (k ? c.lineTo(p[0] + 3, p[1]) : c.moveTo(p[0] + 3, p[1]))); c.stroke();
        h.fillStyle = 'rgba(0,0,0,0.35)'; path(h); h.fill();
        r.fillStyle = 'rgb(252,252,252)'; path(r); r.fill();
        const fy = y0 + len * 0.5, fw = w * 0.85;                      // the curled flap
        c.fillStyle = 'rgba(30,22,8,0.28)'; c.beginPath(); c.moveTo(sx - 1, fy + 2); c.quadraticCurveTo(sx + fw * 0.8, fy + 10, sx + fw, fy + 30); c.lineTo(sx - 1, fy + 34); c.closePath(); c.fill();
        c.fillStyle = 'rgba(232,220,168,0.96)'; c.beginPath(); c.moveTo(sx - 1, fy - 8); c.quadraticCurveTo(sx + fw * 0.7, fy - 2, sx + fw, fy + 22); c.quadraticCurveTo(sx + fw * 0.5, fy + 20, sx - 1, fy + 24); c.closePath(); c.fill();
        c.strokeStyle = 'rgba(255,250,222,0.55)'; c.lineWidth = 1; c.beginPath(); c.moveTo(sx - 1, fy - 8); c.quadraticCurveTo(sx + fw * 0.7, fy - 2, sx + fw, fy + 22); c.stroke();
        h.fillStyle = 'rgba(255,255,255,0.55)'; h.beginPath(); h.moveTo(sx - 1, fy - 8); h.quadraticCurveTo(sx + fw * 0.7, fy - 2, sx + fw, fy + 22); h.quadraticCurveTo(sx + fw * 0.5, fy + 20, sx - 1, fy + 24); h.closePath(); h.fill();
    }

    // scuffs (trolleys, chairs) at hip height, and scratches
    for (let i = 0, n = 2 + ((R() * 4) | 0); i < n; i++) {
        const y = rr(240, 460), x = rr(0, S - 140), len = rr(40, 200);
        c.strokeStyle = RGBA([80, 60, 25], rr(0.05, 0.14)); c.lineWidth = rr(3, 10); c.lineCap = 'round';
        c.beginPath(); c.moveTo(x, y); c.lineTo(x + len, y + rr(-6, 6)); c.stroke();
    }
    c.lineCap = 'butt';
    for (let i = 0, n = 10 + ((dmg * 28) | 0); i < n; i++) {
        const x = R() * S, y = R() * (BB - 20), a = R() < 0.5 ? Math.PI / 2 + rr(-0.3, 0.3) : rr(-0.25, 0.25) + (R() < 0.3 ? rr(0, 3) : 0), len = rr(14, 110);
        const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
        c.strokeStyle = R() < 0.55 ? RGBA([255, 250, 222], rr(0.14, 0.38)) : RGBA([70, 50, 15], rr(0.1, 0.3)); c.lineWidth = 1;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x2, y2); c.stroke();
        h.strokeStyle = 'rgba(0,0,0,0.4)'; h.beginPath(); h.moveTo(x, y); h.lineTo(x2, y2); h.stroke();
    }

    // seams between paper strips: dark gap, light lip, yellowed edges, groove in the height map
    for (let s = 0; s < 4; s++) {
        const x = s * 128 + 2;
        const band = c.createLinearGradient(x - 9, 0, x + 9, 0);
        band.addColorStop(0, 'rgba(140,105,40,0)'); band.addColorStop(0.5, RGBA([140, 105, 40], 0.08 + 0.1 * dmg)); band.addColorStop(1, 'rgba(140,105,40,0)');
        c.fillStyle = band; c.fillRect(x - 9, 0, 18, S);
        c.fillStyle = RGBA([70, 52, 18], rr(0.18, 0.34)); c.fillRect(x - 1, 0, 2, S);
        c.fillStyle = 'rgba(255,248,215,0.14)'; c.fillRect(x + 1, 0, 1, S);
        h.fillStyle = 'rgba(0,0,0,0.5)'; h.fillRect(x - 1, 0, 2, S);
        h.fillStyle = 'rgba(255,255,255,0.28)'; h.fillRect(x + 1, 0, 1, S);
    }

    // painted skirting board
    g = c.createLinearGradient(0, BB, 0, S);
    g.addColorStop(0, 'rgb(104,90,56)'); g.addColorStop(1, 'rgb(70,58,34)');
    c.fillStyle = g; c.fillRect(0, BB, S, S - BB);
    c.fillStyle = 'rgba(200,180,128,0.55)'; c.fillRect(0, BB, S, 2);
    c.fillStyle = 'rgba(20,14,6,0.35)'; c.fillRect(0, BB + 2, S, 2);
    for (let i = 0; i < 14; i++) { c.strokeStyle = RGBA([160, 140, 98], rr(0.1, 0.32)); c.lineWidth = 1; const x = R() * S; c.beginPath(); c.moveTo(x, BB + rr(6, 28)); c.lineTo(x + rr(10, 60), BB + rr(6, 28)); c.stroke(); }
    envBlotch(c, 0, BB, S, S - BB, 24, [30, 22, 10], 0.35, R);
    h.fillStyle = 'rgb(190,190,190)'; h.fillRect(0, BB, S, S - BB);
    h.fillStyle = 'rgb(240,240,240)'; h.fillRect(0, BB, S, 2);
    r.fillStyle = 'rgb(200,200,200)'; r.fillRect(0, BB, S, S - BB);
}

export function envBuildWallAtlas(R) {
    const S = 512;
    const cc = envCanvas(S * 4, S * 2), hc = envCanvas(S * 2, S), rc = envCanvas(S * 2, S);
    const g = cc.getContext('2d'), gh = hc.getContext('2d'), gr = rc.getContext('2d');
    const pals = [[255, 247, 184], [255, 238, 174], [255, 252, 192], [252, 234, 164], [255, 241, 176], [255, 246, 196], [254, 237, 172], [255, 248, 182]];
    const dmgs = [0.15, 0.35, 0.6, 0.9, 0.25, 0.5, 0.75, 0.4];
    for (let i = dmgs.length - 1; i > 0; i--) { const j = (R() * (i + 1)) | 0; [dmgs[i], dmgs[j]] = [dmgs[j], dmgs[i]]; }
    for (let t = 0; t < 8; t++) {
        const ox = (t % 4) * S, oy = Math.floor(t / 4) * S;
        g.save(); g.beginPath(); g.rect(ox, oy, S, S); g.clip(); g.translate(ox, oy);
        gh.save(); gh.beginPath(); gh.rect(ox / 2, oy / 2, S / 2, S / 2); gh.clip(); gh.translate(ox / 2, oy / 2); gh.scale(0.5, 0.5);
        gr.save(); gr.beginPath(); gr.rect(ox / 2, oy / 2, S / 2, S / 2); gr.clip(); gr.translate(ox / 2, oy / 2); gr.scale(0.5, 0.5);
        envPaintWallTile({ c: g, h: gh, r: gr }, R, dmgs[t], pals[t]);
        g.restore(); gh.restore(); gr.restore();
    }
    envGrain(cc, 9, R);
    return { color: cc, normal: envNormalMap(hc, 3.2, false), rough: rc };
}

// ---------------------------------------------------------------------------
// CARPET (fine detail only; 1024 px = 30 world units): loop-pile weave, fibre strokes, flecks, modular-tile seams
// with a slightly different tint per carpet tile. All large-scale variation is in the floor overlay.
// ---------------------------------------------------------------------------
export function envBuildCarpet(R) {
    const S = 1024, TS = 128;
    const col = envCanvas(S, S), cg = col.getContext('2d'), hgt = envCanvas(S, S), hg = hgt.getContext('2d');
    const ci = cg.createImageData(S, S), hi = hg.createImageData(S, S), cd = ci.data, hd = hi.data;
    const tint = [];
    for (let i = 0; i < 64; i++) { const b = 0.965 + R() * 0.07; tint.push([b, b * (0.99 + R() * 0.02), b * (0.985 + R() * 0.03)]); }   // barely-there brightness shift per tile
    const coarse = new Float32Array(256 * 256);
    for (let i = 0; i < coarse.length; i++) coarse[i] = R();
    const loopLUT = new Float32Array(64);                              // tufts on an 8 px grid (tiles seamlessly)
    for (let i = 0; i < 64; i++) { const lx = (i & 7) - 3.5, ly = (i >> 3) - 3.5; loopLUT[i] = 1 - Math.min(1, Math.sqrt(lx * lx + ly * ly) / 4.2); }
    let sx = ((R() * 4294967296) >>> 0) || 1;                          // inline xorshift32: ~1M pixels, no function call per pixel
    for (let y = 0; y < S; y++) {
        const rowTint = (y >> 7) * 8, rowC = (y >> 2) * 256, rowL = (y & 7) * 8;
        for (let x = 0; x < S; x++) {
            sx ^= sx << 13; sx ^= sx >>> 17; sx ^= sx << 5;
            const n1 = (sx >>> 0) * 2.3283064365386963e-10, tn = tint[rowTint + (x >> 7)], n2 = coarse[rowC + (x >> 2)], loop = loopLUT[rowL + (x & 7)];
            const v = 0.78 + 0.22 * n1 + 0.16 * (n2 - 0.5) + 0.12 * loop;
            const o = (y * S + x) * 4;
            cd[o] = 192 * v * tn[0]; cd[o + 1] = 166 * v * tn[1]; cd[o + 2] = 95 * v * tn[2]; cd[o + 3] = 255;
            hd[o] = hd[o + 1] = hd[o + 2] = 96 + 70 * loop + 52 * n1 + 26 * (n2 - 0.5); hd[o + 3] = 255;
        }
    }
    cg.putImageData(ci, 0, 0); hg.putImageData(hi, 0, 0);
    // fibres, batched into a handful of big paths (one canvas call per style instead of one per stroke)
    const segs = { dark: [], light: [] };
    for (let i = 0; i < 16000; i++) {
        const x = R() * S, y = R() * S, a = R() * 7, dx = Math.cos(a) * (3 + R() * 7), dy = Math.sin(a) * (3 + R() * 7) * 0.8 + Math.sin(a) * 2, list = R() < 0.55 ? segs.dark : segs.light;
        for (const ox of (x < 12 ? [0, S] : x > S - 12 ? [0, -S] : [0])) for (const oy of (y < 12 ? [0, S] : y > S - 12 ? [0, -S] : [0])) list.push(x + ox, y + oy, x + ox + dx, y + oy + dy);   // wraps around the tile edges
    }
    const strokeSegs = (ctx, list, style) => { ctx.strokeStyle = style; ctx.lineWidth = 1; ctx.beginPath(); for (let i = 0; i < list.length; i += 4) { ctx.moveTo(list[i], list[i + 1]); ctx.lineTo(list[i + 2], list[i + 3]); } ctx.stroke(); };
    strokeSegs(cg, segs.dark, 'rgba(58,46,22,0.2)'); strokeSegs(cg, segs.light, 'rgba(206,186,120,0.16)');
    strokeSegs(hg, segs.dark, 'rgba(0,0,0,0.25)'); strokeSegs(hg, segs.light, 'rgba(255,255,255,0.2)');
    cg.fillStyle = 'rgba(40,32,16,0.3)'; cg.beginPath();                // grit, lint and dark specks
    for (let i = 0; i < 1600; i++) cg.rect(R() * S, R() * S, 1 + (R() * 2 | 0), 1 + (R() * 2 | 0));
    cg.fill();
    cg.fillStyle = 'rgba(225,215,170,0.2)'; cg.beginPath();
    for (let i = 0; i < 1000; i++) cg.rect(R() * S, R() * S, 1 + (R() * 2 | 0), 1 + (R() * 2 | 0));
    cg.fill();
    for (let k = 0; k < 8; k++) {                                      // modular carpet-tile seams
        const p = k * TS;
        cg.fillStyle = 'rgba(30,24,10,0.22)'; cg.fillRect(p, 0, 2, S); cg.fillRect(0, p, S, 2);
        cg.fillStyle = 'rgba(210,195,140,0.08)'; cg.fillRect(p + 2, 0, 1, S); cg.fillRect(0, p + 2, S, 1);
        hg.fillStyle = 'rgba(0,0,0,0.5)'; hg.fillRect(p, 0, 2, S); hg.fillRect(0, p, S, 2);
    }
    return { color: col, normal: envNormalMap(hgt, 1.7, true) };
}

// ---------------------------------------------------------------------------
// CEILING TILE (fine detail only; 8 x 8 tiles of 3.75 units): mineral-fibre pits and fissures, bevelled edges,
// painted T-bar grid. Per-tile tint. Discolouration / stains are in the ceiling overlay; damage is a decal.
// ---------------------------------------------------------------------------
export function envBuildCeilingTile(R) {
    const S = 1024, TS = 128;
    const col = envCanvas(S, S), cg = col.getContext('2d'), hgt = envCanvas(S, S), hg = hgt.getContext('2d');
    const ci = cg.createImageData(S, S), hi = hg.createImageData(S, S), cd = ci.data, hd = hi.data;
    const tint = [];
    for (let i = 0; i < 64; i++) { const b = 0.96 + R() * 0.07; tint.push([b, b, b * (0.98 + R() * 0.03)]); }
    let sx = ((R() * 4294967296) >>> 0) || 1;
    for (let y = 0; y < S; y++) {
        const rowTint = (y >> 7) * 8;
        for (let x = 0; x < S; x++) {
            sx ^= sx << 13; sx ^= sx >>> 17; sx ^= sx << 5;
            const n = (sx >>> 0) * 2.3283064365386963e-10, tn = tint[rowTint + (x >> 7)], v = 0.92 + 0.1 * n, o = (y * S + x) * 4;
            cd[o] = 236 * v * tn[0]; cd[o + 1] = 230 * v * tn[1]; cd[o + 2] = 196 * v * tn[2]; cd[o + 3] = 255;
            hd[o] = hd[o + 1] = hd[o + 2] = 150 + 30 * n; hd[o + 3] = 255;
        }
    }
    cg.putImageData(ci, 0, 0); hg.putImageData(hi, 0, 0);
    for (const [alpha, count] of [[0.1, 2400], [0.17, 2400], [0.25, 1700]]) {   // pits, batched by darkness
        cg.fillStyle = 'rgba(70,64,44,' + alpha + ')'; hg.fillStyle = 'rgba(0,0,0,0.55)';
        cg.beginPath(); hg.beginPath();
        for (let i = 0; i < count; i++) { const x = R() * S, y = R() * S, rad = 0.6 + R() * 1.5; cg.moveTo(x + rad, y); cg.arc(x, y, rad, 0, 7); hg.moveTo(x + rad, y); hg.arc(x, y, rad, 0, 7); }
        cg.fill(); hg.fill();
    }
    cg.strokeStyle = 'rgba(80,72,50,0.13)'; hg.strokeStyle = 'rgba(0,0,0,0.4)'; cg.lineWidth = hg.lineWidth = 1;
    cg.beginPath(); hg.beginPath();                                    // fissures
    for (let i = 0; i < 700; i++) {
        let x = R() * S, y = R() * S, a = R() * 7;
        cg.moveTo(x, y); hg.moveTo(x, y);
        for (let k = 0; k < 5; k++) { a += (R() - 0.5) * 1.2; x += Math.cos(a) * 5; y += Math.sin(a) * 5; cg.lineTo(x, y); hg.lineTo(x, y); }
    }
    cg.stroke(); hg.stroke();
    for (let ty = 0; ty < 8; ty++) {                                   // bevelled edges
        for (let tx = 0; tx < 8; tx++) {
            const x0 = tx * TS, y0 = ty * TS;
            cg.fillStyle = 'rgba(40,36,24,0.16)';
            cg.fillRect(x0, y0, TS, 6); cg.fillRect(x0, y0, 6, TS); cg.fillRect(x0, y0 + TS - 6, TS, 6); cg.fillRect(x0 + TS - 6, y0, 6, TS);
            hg.fillStyle = 'rgba(0,0,0,0.22)';
            hg.fillRect(x0, y0, TS, 6); hg.fillRect(x0, y0, 6, TS); hg.fillRect(x0, y0 + TS - 6, TS, 6); hg.fillRect(x0 + TS - 6, y0, 6, TS);
        }
    }
    for (let k = 0; k < 8; k++) {                                      // T-bar grid: dark reveal either side of a painted bar
        const p = k * TS;
        cg.fillStyle = 'rgba(36,34,26,0.5)'; cg.fillRect(p - 3, 0, 6, S); cg.fillRect(0, p - 3, S, 6);
        cg.fillStyle = 'rgba(196,194,180,0.92)'; cg.fillRect(p - 1.5, 0, 3, S); cg.fillRect(0, p - 1.5, S, 3);
        hg.fillStyle = 'rgba(0,0,0,0.7)'; hg.fillRect(p - 4, 0, 8, S); hg.fillRect(0, p - 4, S, 8);
        hg.fillStyle = 'rgba(255,255,255,0.5)'; hg.fillRect(p - 1.5, 0, 3, S); hg.fillRect(0, p - 1.5, S, 3);
    }
    return { color: col, normal: envNormalMap(hgt, 2.0, true) };
}

// ---------------------------------------------------------------------------
// FLUORESCENT DIFFUSER: prismatic lens, two tubes, burnt-out ends, grime, dead insects
// ---------------------------------------------------------------------------
export function envBuildFixtureCanvas(R) {
    const W = 512, H = 128, c = envCanvas(W, H), g = c.getContext('2d');
    g.fillStyle = 'rgb(232,224,172)'; g.fillRect(0, 0, W, H);
    for (let x = 0; x < W; x += 6) { g.fillStyle = 'rgba(150,135,80,0.09)'; g.fillRect(x, 0, 2, H); }
    for (const cy of [36, 92]) {
        const gr = g.createLinearGradient(0, cy - 14, 0, cy + 14);
        gr.addColorStop(0, 'rgba(255,248,214,0)'); gr.addColorStop(0.5, 'rgba(255,253,235,1)'); gr.addColorStop(1, 'rgba(255,248,214,0)');
        g.fillStyle = gr; g.fillRect(14, cy - 14, W - 28, 28);
    }
    for (const [x0, dir] of [[14, 1], [W - 14, -1]]) {                 // blackened tube ends
        const gr = g.createLinearGradient(x0, 0, x0 + dir * 54, 0);
        gr.addColorStop(0, 'rgba(150,96,30,0.6)'); gr.addColorStop(1, 'rgba(150,96,30,0)');
        g.fillStyle = gr; g.fillRect(dir > 0 ? x0 : x0 - 54, 0, 54, H);
    }
    envBlotch(g, 0, 0, W, H, 10, [90, 74, 34], 0.32, R);
    for (let i = 0; i < 10; i++) { g.fillStyle = 'rgba(40,30,12,' + (0.3 + R() * 0.4) + ')'; g.beginPath(); g.arc(R() * W, R() * H, 0.8 + R() * 1.6, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(110,100,70,0.9)'; g.lineWidth = 5; g.strokeRect(2.5, 2.5, W - 5, H - 5);
    return c;
}

export function envBuildGlowCanvas() {                                        // soft halo (alpha only; tinted by the material)
    const c = envCanvas(128, 128), g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,0.85)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return c;
}

// ---------------------------------------------------------------------------
// FLOOR / CEILING OVERLAYS: one map each, covering the whole plane exactly once (2048 px over 525 units), painted
// from the real maze: dirt gathers along walls, stains are scattered over open floor, fixtures smoke the ceiling above them.
// Mapping (derived from the plane rotations): floor row = (z+H)/(2H); ceiling row = (H-z)/(2H); column = (x+W)/(2W).
// ---------------------------------------------------------------------------
const ENV_OV = 2048;
function envOvX(x) { return (x + ENV_HALF_W) / (2 * ENV_HALF_W) * ENV_OV; }
function envOvYFloor(z) { return (z + ENV_HALF_D) / (2 * ENV_HALF_D) * ENV_OV; }
function envOvYCeil(z) { return (ENV_HALF_D - z) / (2 * ENV_HALF_D) * ENV_OV; }
const ENV_PX_PER_UNIT = ENV_OV / (2 * ENV_HALF_W);

export function envOpenCells() {
    const out = [];
    for (let gx = 1; gx < MAP_WIDTH - 1; gx++) for (let gz = 1; gz < MAP_HEIGHT - 1; gz++) if (worldState.mapGrid[gx][gz] === 0) out.push([gx, gz]);
    return out;
}

// Soft dirt along every wall edge of every open cell. rowFn converts world z to overlay row.
function envWallEdgeDirt(ctx, R, rowFn, rgb, aMin, aMax, depthMin, depthMax) {
    const half = TILE_SIZE / 2, k = ENV_PX_PER_UNIT;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let gx = 1; gx < MAP_WIDTH - 1; gx++) {
        for (let gz = 1; gz < MAP_HEIGHT - 1; gz++) {
            if (worldState.mapGrid[gx][gz] !== 0) continue;
            const cx = gridToWorldX(gx), cz = gridToWorldZ(gz);
            for (const [dx, dz] of dirs) {
                if (!isWallCell(gx + dx, gz + dz)) continue;
                const depth = (depthMin + R() * (depthMax - depthMin)) * k, a = aMin + R() * (aMax - aMin);
                const ex = cx + dx * half, ez = cz + dz * half;           // midpoint of the shared edge
                const px = envOvX(ex), py = rowFn(ez), len = TILE_SIZE * k;
                const rowDir = Math.sign(rowFn(1) - rowFn(0));                // +1 for the floor (row grows with z), -1 for the ceiling
                const ix = px - dx * depth, iy = py - dz * rowDir * depth;     // inward = away from the wall
                const g = ctx.createLinearGradient(px, py, ix, iy);
                g.addColorStop(0, 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + a + ')'); g.addColorStop(1, 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',0)');
                ctx.fillStyle = g;
                if (dx !== 0) ctx.fillRect(Math.min(px, ix), py - len / 2, depth, len);
                else ctx.fillRect(px - len / 2, Math.min(py, iy), len, depth);
            }
        }
    }
}

export function envBuildFloorOverlay(R) {
    const c = envCanvas(ENV_OV, ENV_OV), g = c.getContext('2d'), k = ENV_PX_PER_UNIT;
    const rr = (a, b) => a + (b - a) * R();
    envBlotch(g, 0, 0, ENV_OV, ENV_OV, 22, [66, 50, 24], 0.14, R);       // building-scale mottling (22 units per blob)
    envBlotch(g, 0, 0, ENV_OV, ENV_OV, 70, [70, 54, 26], 0.12, R);
    envBlotch(g, 0, 0, ENV_OV, ENV_OV, 190, [58, 44, 20], 0.09, R);
    envBlotch(g, 0, 0, ENV_OV, ENV_OV, 40, [205, 188, 124], 0.12, R);   // worn, lighter patches
    envWallEdgeDirt(g, R, envOvYFloor, [44, 34, 16], 0.2, 0.4, 2.2, 5.0);

    const open = envOpenCells();
    const pick = () => open[(R() * open.length) | 0];
    for (let i = 0; i < 46 && open.length; i++) {                       // spills: coffee rings and wet blotches
        const [gx, gz] = pick();
        const x = envOvX(gridToWorldX(gx) + rr(-6, 6)), y = envOvYFloor(gridToWorldZ(gz) + rr(-6, 6));
        const rad = rr(1.0, 4.2) * k, big = R() < 0.18, rv = big ? rad * 2.6 : rad;
        const wob = envWobble(R, 1.5);
        const path = (kk) => { g.beginPath(); for (let a = 0; a < 40; a++) { const t = a / 40 * 6.2832, v = rv * kk * wob(t); g[a ? 'lineTo' : 'moveTo'](x + Math.cos(t) * v, y + Math.sin(t) * v * 0.9); } g.closePath(); };
        const gr = g.createRadialGradient(x, y, 1, x, y, rv * 1.1);
        gr.addColorStop(0, 'rgba(60,44,20,' + (big ? 0.2 : 0.14) + ')'); gr.addColorStop(0.85, 'rgba(50,36,16,' + (big ? 0.34 : 0.26) + ')'); gr.addColorStop(1, 'rgba(50,36,16,0.3)');
        g.fillStyle = gr; path(1); g.fill();
        g.strokeStyle = 'rgba(30,22,8,' + (big ? 0.3 : 0.42) + ')'; g.lineWidth = Math.max(1, 0.08 * k); g.stroke();
    }
    for (let i = 0; i < 90 && open.length; i++) {                       // dark flecks, burns, gum
        const [gx, gz] = pick();
        g.fillStyle = 'rgba(30,22,10,' + rr(0.25, 0.55) + ')';
        g.beginPath(); g.arc(envOvX(gridToWorldX(gx) + rr(-7, 7)), envOvYFloor(gridToWorldZ(gz) + rr(-7, 7)), rr(0.12, 0.45) * k, 0, 7); g.fill();
    }
    for (let i = 0; i < 40 && open.length; i++) {                       // dragged marks / wheel tracks
        const [gx, gz] = pick();
        const x = envOvX(gridToWorldX(gx) + rr(-6, 6)), y = envOvYFloor(gridToWorldZ(gz) + rr(-6, 6)), a = R() < 0.5 ? 0 : Math.PI / 2, len = rr(3, 9) * k;
        g.strokeStyle = 'rgba(40,30,14,' + rr(0.08, 0.2) + ')'; g.lineWidth = rr(0.3, 0.9) * k; g.lineCap = 'round';
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
    }
    return c;
}

export function envBuildCeilingOverlay(R) {
    const c = envCanvas(ENV_OV, ENV_OV), g = c.getContext('2d'), k = ENV_PX_PER_UNIT;
    const rr = (a, b) => a + (b - a) * R();
    const T = ENV_CEIL_TILE * k, nT = Math.round(2 * ENV_HALF_W / ENV_CEIL_TILE);
    envBlotch(g, 0, 0, ENV_OV, ENV_OV, 26, [150, 118, 52], 0.11, R);
    envBlotch(g, 0, 0, ENV_OV, ENV_OV, 90, [120, 92, 40], 0.09, R);
    envWallEdgeDirt(g, R, envOvYCeil, [58, 46, 24], 0.22, 0.42, 2.0, 4.5);   // smoke line where wall meets ceiling

    const smoke = (list) => list.forEach((f) => {                        // fixtures darken the tiles around them
        const x = envOvX(f.x), y = envOvYCeil(f.z), rx = 5.6 * k, ry = 3.0 * k;
        g.save(); g.translate(x, y); g.scale(1, ry / rx);
        const gr = g.createRadialGradient(0, 0, rx * 0.25, 0, 0, rx);
        gr.addColorStop(0, 'rgba(60,46,22,0.38)'); gr.addColorStop(1, 'rgba(60,46,22,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rx, 0, 7); g.fill(); g.restore();
    });
    smoke(lightState.fixtures); smoke(lightState.deadFixtures);

    // discoloured / replaced tiles: whole tiles tinted, aligned to the real tile grid
    for (let i = 0; i < nT * nT * 0.09; i++) {
        const tx = (R() * nT) | 0, ty = (R() * nT) | 0, x = tx * T, y = ty * T, kind = R();
        if (kind < 0.5) g.fillStyle = 'rgba(170,128,50,' + rr(0.16, 0.4) + ')';           // water-yellowed
        else if (kind < 0.8) g.fillStyle = 'rgba(70,56,30,' + rr(0.18, 0.4) + ')';        // smoked
        else g.fillStyle = 'rgba(235,232,215,' + rr(0.2, 0.4) + ')';                      // newer, cleaner tile
        g.fillRect(x, y, T, T);
        if (kind < 0.5) { const gr = g.createRadialGradient(x + T / 2, y + T / 2, 1, x + T / 2, y + T / 2, T * 0.75); gr.addColorStop(0, 'rgba(110,76,26,0.28)'); gr.addColorStop(1, 'rgba(110,76,26,0)'); g.fillStyle = gr; g.fillRect(x - T / 4, y - T / 4, T * 1.5, T * 1.5); }
    }
    const open = envOpenCells();
    for (let i = 0; i < 38 && open.length; i++) {                        // leak rings spanning several tiles
        const [gx, gz] = open[(R() * open.length) | 0];
        const x = envOvX(gridToWorldX(gx) + rr(-6, 6)), y = envOvYCeil(gridToWorldZ(gz) + rr(-6, 6)), rad = rr(1.8, 6.5) * k;
        const gr = g.createRadialGradient(x, y, 1, x, y, rad);
        gr.addColorStop(0, 'rgba(110,80,30,0.1)'); gr.addColorStop(0.85, 'rgba(100,72,26,0.3)'); gr.addColorStop(1, 'rgba(100,72,26,0.34)');
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
        g.strokeStyle = 'rgba(70,48,16,0.38)'; g.lineWidth = Math.max(1, 0.08 * k); g.stroke();
    }
    return c;
}

// ---------------------------------------------------------------------------
// DECAL ATLAS (1024 px, 4 x 4 cells of 256 px, alpha): footprints, stains, peeling paper, drywall patch, outlets,
// switch, vent grille, broken ceiling tile, mildew, scuffs
// ---------------------------------------------------------------------------
export const ENV_DECAL = { FOOT: 0, FOOT_FAINT: 1, STAIN: 2, DRIP: 3, PEEL: 4, PATCH: 5, OUTLET: 6, SWITCH: 7, VENT: 8, BROKEN: 9, MILDEW: 10, SCUFF: 11 };

export function envBuildPropsAtlas(R) {
    const c = envCanvas(1024, 1024), g = c.getContext('2d');
    const rr = (a, b) => a + (b - a) * R();
    const cell = (i, fn) => { g.save(); g.translate((i % 4) * 256, Math.floor(i / 4) * 256); g.beginPath(); g.rect(0, 0, 256, 256); g.clip(); fn(); g.restore(); };
    const blob = (cx, cy, rx, ry, n, jit, jagged) => {
        const wob = envWobble(R, jit / 0.2);
        g.beginPath();
        for (let a = 0; a < n; a++) { const t = a / n * 6.2832, v = jagged ? 1 + (R() - 0.5) * jit : wob(t); g[a ? 'lineTo' : 'moveTo'](cx + Math.cos(t) * rx * v, cy + Math.sin(t) * ry * v); }
        g.closePath();
    };

    const foot = (alpha) => () => {                                    // a dirty shoe sole pointing "up" (+v)
        g.fillStyle = 'rgba(34,26,14,' + alpha + ')';
        blob(128, 92, 44, 66, 22, 0.12); g.fill();                    // sole
        blob(128, 196, 34, 30, 18, 0.14); g.fill();                   // heel
        g.globalCompositeOperation = 'destination-out';              // tread grooves
        g.fillStyle = 'rgba(0,0,0,0.55)';
        for (let y = 50; y < 150; y += 13) g.fillRect(92 + rr(-3, 3), y, 72 + rr(-6, 6), 3.5);
        g.fillRect(100, 188, 56, 3); g.fillRect(104, 204, 48, 3);
        g.globalCompositeOperation = 'source-over';
    };
    cell(ENV_DECAL.FOOT, foot(0.5));
    cell(ENV_DECAL.FOOT_FAINT, foot(0.22));

    cell(ENV_DECAL.STAIN, () => {                                      // ring stain
        const gr = g.createRadialGradient(128, 128, 6, 128, 128, 112);
        gr.addColorStop(0, 'rgba(100,72,26,0.06)'); gr.addColorStop(0.82, 'rgba(96,68,22,0.2)'); gr.addColorStop(1, 'rgba(96,68,22,0.26)');
        g.fillStyle = gr; blob(128, 128, 108, 100, 30, 0.2); g.fill();
        g.strokeStyle = 'rgba(70,48,14,0.38)'; g.lineWidth = 2.5; g.stroke();
        g.strokeStyle = 'rgba(70,48,14,0.16)'; g.lineWidth = 1.5; blob(128, 128, 76, 70, 26, 0.22); g.stroke();
    });
    cell(ENV_DECAL.DRIP, () => {                                       // water streak running down a wall
        const gr = g.createLinearGradient(70, 0, 186, 0);
        gr.addColorStop(0, 'rgba(100,72,22,0)'); gr.addColorStop(0.5, 'rgba(100,72,22,0.3)'); gr.addColorStop(1, 'rgba(100,72,22,0)');
        g.fillStyle = gr; g.beginPath(); g.moveTo(98, 0); for (let y = 0; y <= 220; y += 20) g.lineTo(96 - y * 0.05 + rr(-4, 4), y);
        g.quadraticCurveTo(128, 262, 160, 220); for (let y = 220; y >= 0; y -= 20) g.lineTo(160 + y * 0.05 + rr(-4, 4), y); g.closePath(); g.fill();
        g.fillStyle = 'rgba(70,48,14,0.3)'; blob(128, 226, 24, 14, 14, 0.2); g.fill();
    });
    cell(ENV_DECAL.PEEL, () => {                                       // wallpaper curling away from the wall
        g.fillStyle = 'rgba(112,98,70,0.93)'; g.beginPath(); g.moveTo(18, 22); g.lineTo(150, 12); g.lineTo(198, 96); g.lineTo(168, 196); g.lineTo(96, 226); g.lineTo(30, 170); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(50,38,14,0.4)'; g.lineWidth = 2; g.stroke();
        g.fillStyle = 'rgba(25,18,6,0.3)'; g.beginPath(); g.moveTo(18, 22); g.lineTo(150, 12); g.lineTo(130, 64); g.lineTo(34, 70); g.closePath(); g.fill();
        g.fillStyle = 'rgb(222,208,150)'; g.beginPath(); g.moveTo(18, 22); g.lineTo(150, 12); g.lineTo(138, 52); g.quadraticCurveTo(80, 84, 30, 64); g.closePath(); g.fill();   // the curled flap
        g.strokeStyle = 'rgba(255,248,215,0.6)'; g.lineWidth = 2; g.beginPath(); g.moveTo(26, 62); g.quadraticCurveTo(80, 84, 138, 52); g.stroke();
    });
    cell(ENV_DECAL.PATCH, () => {                                      // torn-out drywall paper
        g.fillStyle = 'rgb(122,108,80)'; blob(128, 128, 84, 78, 16, 0.55, true); g.fill();
        g.strokeStyle = 'rgba(235,225,190,0.7)'; g.lineWidth = 3; g.stroke();
        g.fillStyle = 'rgb(70,60,42)'; blob(120, 132, 44, 40, 12, 0.5, true); g.fill();
        g.fillStyle = 'rgba(0,0,0,0.35)'; blob(116, 140, 26, 22, 10, 0.5, true); g.fill();
    });
    const plate = (draw) => () => {                                    // wall plate (outlet / switch)
        g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(70, 50, 124, 172);
        g.fillStyle = 'rgb(214,205,168)'; g.fillRect(64, 40, 124, 172);
        g.strokeStyle = 'rgba(120,108,76,0.9)'; g.lineWidth = 3; g.strokeRect(64, 40, 124, 172);
        draw();
        envBlotch(g, 64, 40, 124, 172, 6, [90, 72, 34], 0.4, R);
    };
    cell(ENV_DECAL.OUTLET, plate(() => {
        for (const y of [92, 160]) {
            g.fillStyle = 'rgb(60,52,36)'; g.fillRect(104, y - 14, 5, 16); g.fillRect(143, y - 14, 5, 16);
            g.beginPath(); g.arc(126, y + 14, 5, 0, 7); g.fill();
        }
        g.fillStyle = 'rgb(140,126,92)'; g.beginPath(); g.arc(126, 126, 4, 0, 7); g.fill();
    }));
    cell(ENV_DECAL.SWITCH, plate(() => {
        g.fillStyle = 'rgb(236,228,196)'; g.fillRect(100, 74, 52, 92); g.strokeStyle = 'rgba(110,98,68,0.9)'; g.strokeRect(100, 74, 52, 92);
        g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(100, 120, 52, 46);
        g.fillStyle = 'rgb(140,126,92)'; g.beginPath(); g.arc(126, 56, 4, 0, 7); g.arc(126, 196, 4, 0, 7); g.fill();
    }));
    cell(ENV_DECAL.VENT, () => {                                       // ventilation grille
        g.fillStyle = 'rgb(176,172,152)'; g.fillRect(14, 14, 228, 228);
        g.fillStyle = 'rgb(28,26,20)'; g.fillRect(32, 32, 192, 192);
        for (let y = 38; y < 220; y += 18) { g.fillStyle = 'rgb(150,146,126)'; g.fillRect(32, y, 192, 7); g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(32, y + 7, 192, 3); }
        g.strokeStyle = 'rgba(70,64,48,0.8)'; g.lineWidth = 4; g.strokeRect(14, 14, 228, 228);
        envBlotch(g, 14, 14, 228, 228, 8, [60,50,28], 0.45, R);
        for (let i = 0; i < 8; i++) { g.strokeStyle = 'rgba(20,16,8,0.45)'; g.lineWidth = rr(3, 7); g.beginPath(); const x = rr(40, 216); g.moveTo(x, 232); g.lineTo(x + rr(-6, 6), rr(180, 228)); g.stroke(); }   // dirt streaks below the grille
    });
    cell(ENV_DECAL.BROKEN, () => {                                     // collapsed ceiling tile: dark void, jagged remains, a sagging corner
        g.fillStyle = 'rgb(22,20,15)'; g.fillRect(0, 0, 256, 256);
        const gr = g.createRadialGradient(128, 128, 20, 128, 128, 140); gr.addColorStop(0, 'rgba(70,62,44,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
        g.fillStyle = 'rgb(190,183,150)';
        g.beginPath(); g.moveTo(0, 0); g.lineTo(256, 0); g.lineTo(256, 34); for (let x = 256; x > 0; x -= 22) g.lineTo(x, 34 + rr(-8, 40)); g.lineTo(0, 30); g.closePath(); g.fill();
        g.beginPath(); g.moveTo(0, 0); g.lineTo(34, 0); for (let y = 0; y < 256; y += 24) g.lineTo(30 + rr(-6, 34), y); g.lineTo(0, 256); g.closePath(); g.fill();
        g.fillStyle = 'rgba(120,88,34,0.45)'; g.fillRect(0, 0, 256, 56);
        g.fillStyle = 'rgb(176,168,134)'; g.beginPath(); g.moveTo(256, 256); g.lineTo(150, 256); g.lineTo(256, 130); g.closePath(); g.fill();       // sagging corner
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.moveTo(256, 130); g.lineTo(150, 256); g.lineTo(168, 256); g.lineTo(256, 160); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(210,205,180,0.5)'; g.lineWidth = 2; g.beginPath(); g.moveTo(256, 130); g.lineTo(150, 256); g.stroke();
        for (let i = 0; i < 4; i++) { g.strokeStyle = 'rgba(90,86,70,0.8)'; g.lineWidth = 3; g.beginPath(); const x = rr(40, 220); g.moveTo(x, 40); g.lineTo(x + rr(-14, 14), rr(110, 190)); g.stroke(); }   // dangling insulation / wire
    });
    cell(ENV_DECAL.MILDEW, () => {
        for (let i = 0; i < 160; i++) {
            const a = R() * 6.2832, d = (R() + R() + R() - 1.5) * 62, rad = rr(1, 5);
            g.fillStyle = 'rgba(46,52,22,' + rr(0.15, 0.5) + ')'; g.beginPath(); g.arc(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, rad, 0, 7); g.fill();
        }
    });
    cell(ENV_DECAL.SCUFF, () => {
        for (let i = 0; i < 9; i++) {
            g.strokeStyle = R() < 0.5 ? 'rgba(60,44,18,' + rr(0.1, 0.3) + ')' : 'rgba(225,215,170,' + rr(0.1, 0.28) + ')';
            g.lineWidth = rr(2, 9); g.lineCap = 'round'; g.beginPath(); const y = rr(60, 200), x = rr(30, 90); g.moveTo(x, y); g.lineTo(x + rr(80, 170), y + rr(-20, 20)); g.stroke();
        }
    });
    return c;
}
