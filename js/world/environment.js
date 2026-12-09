// Environment geometry + build (walls, floor, ceiling, props, fixtures) and its disposal.
import { MAP_HEIGHT, MAP_WIDTH, TILE_SIZE, WALL_HEIGHT } from '../core/constants.js';
import { gfxState, lightState, worldState } from '../core/state.js';
import {
    ENV_BASEBOARD_D,
    ENV_BASEBOARD_H,
    ENV_CEIL_TILE,
    ENV_DECAL,
    ENV_HALF_D,
    ENV_HALF_W,
    envBuildCarpet,
    envBuildCeilingOverlay,
    envBuildCeilingTile,
    envBuildFixtureCanvas,
    envBuildFloorOverlay,
    envBuildPropsAtlas,
    envBuildWallAtlas,
    envMakeRng,
    envOpenCells,
    envTexture
} from './environment-textures.js';
import { gridToWorldX, gridToWorldZ, isWallCell, worldToGridX, worldToGridZ } from './grid.js';
import { lightingBuildFixtures, poolLights } from './lighting.js';

// ---------------------------------------------------------------------------
// GEOMETRY BUILDING (pure array builders; converted to BufferGeometry in envToGeometry)
// ---------------------------------------------------------------------------
function envGeoNew() { return { p: [], n: [], uv: [], c: [], i: [], v: 0 }; }

// One quad from 4 explicit corners, CCW seen from the side the normal points to.
function envPushQuad(G, P, n, UV, C) {
    for (let k = 0; k < 4; k++) {
        G.p.push(P[k][0], P[k][1], P[k][2]); G.n.push(n[0], n[1], n[2]);
        G.uv.push(UV[k][0], UV[k][1]); G.c.push(C[k][0], C[k][1], C[k][2]);
    }
    G.i.push(G.v, G.v + 1, G.v + 2, G.v, G.v + 2, G.v + 3);
    G.v += 4;
}

// Rectangle from centre + two unit axes (r = "right", u = "up"); normal = r x u. uv = [u0, v0, u1, v1]. col = [r,g,b] or 4 of them.
function envPushRect(G, c, r, u, hw, hh, uv, flip, col) {
    const P = [];
    for (const [sr, su] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.push([c[0] + r[0] * hw * sr + u[0] * hh * su, c[1] + r[1] * hw * sr + u[1] * hh * su, c[2] + r[2] * hw * sr + u[2] * hh * su]);
    const n = [r[1] * u[2] - r[2] * u[1], r[2] * u[0] - r[0] * u[2], r[0] * u[1] - r[1] * u[0]];
    const ul = flip ? uv[2] : uv[0], ur = flip ? uv[0] : uv[2];
    const UV = [[ul, uv[1]], [ur, uv[1]], [ur, uv[3]], [ul, uv[3]]];
    const C = col.length === 4 && Array.isArray(col[0]) ? col : [col, col, col, col];
    envPushQuad(G, P, n, UV, C);
}

function envToGeometry(G) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(G.p), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(G.n), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(G.uv), 2));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(G.c), 3));
    geo.setIndex(new THREE.BufferAttribute(G.v > 65535 ? new Uint32Array(G.i) : new Uint16Array(G.i), 1));
    geo.computeBoundingSphere();
    worldState.envDisposables.push(geo);
    return geo;
}

// Wall mesh: only the faces that border open floor, each a wallpaper tile from the atlas, with real skirting board,
// occasional pilasters, per-face tint and darkened inside corners. Also returns the face list used to place decals.
function envBuildWallData(R) {
    const TS = TILE_SIZE, WH = WALL_HEIGHT, half = TS / 2, D = ENV_BASEBOARD_D, BH = ENV_BASEBOARD_H;
    const G = envGeoNew(), faces = [];
    const PAD_U = 3 / 2048, PAD_V = 3 / 1024, up = [0, 1, 0];
    for (let gx = 0; gx < MAP_WIDTH; gx++) {
        for (let gz = 0; gz < MAP_HEIGHT; gz++) {
            if (worldState.mapGrid[gx][gz] !== 1) continue;
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const fx = gx + dx, fz = gz + dz;
                if (fx < 0 || fx >= MAP_WIDTH || fz < 0 || fz >= MAP_HEIGHT || worldState.mapGrid[fx][fz] === 1) continue;
                const n = [dx, 0, dz], r = [dz, 0, -dx];                     // r = up x n, so r x up = n
                const bx = gridToWorldX(gx) + dx * half, bz = gridToWorldZ(gz) + dz * half;
                const tile = (R() * 8) | 0, flip = R() < 0.5;
                const tu0 = (tile % 4) / 4 + PAD_U, tu1 = (tile % 4 + 1) / 4 - PAD_U;
                const vt = 1 - Math.floor(tile / 4) / 2 - PAD_V, vb = 1 - (Math.floor(tile / 4) + 1) / 2 + PAD_V;
                const uAt = (t) => { const f = (t + half) / TS; return tu0 + (flip ? 1 - f : f) * (tu1 - tu0); };
                const tint = 0.93 + R() * 0.13, warm = (R() - 0.5) * 0.06;
                const concL = isWallCell(fx - dz, fz + dx), concR = isWallCell(fx + dz, fz - dx);   // inside corner on the -r / +r end
                const shade = (bot, endDark) => { const m = tint * (bot ? 0.97 : 0.9) * endDark; return [m * (1 + warm), m, m * (1 - warm)]; };
                const ts = [-half, -half + TS * 0.12, half - TS * 0.12, half], ends = [concL ? 0.7 : 1, 1, 1, concR ? 0.7 : 1];
                for (let k = 0; k < 3; k++) {
                    const P = [[bx + r[0] * ts[k], 0, bz + r[2] * ts[k]], [bx + r[0] * ts[k + 1], 0, bz + r[2] * ts[k + 1]], [bx + r[0] * ts[k + 1], WH, bz + r[2] * ts[k + 1]], [bx + r[0] * ts[k], WH, bz + r[2] * ts[k]]];
                    envPushQuad(G, P, n, [[uAt(ts[k]), vb], [uAt(ts[k + 1]), vb], [uAt(ts[k + 1]), vt], [uAt(ts[k]), vt]], [shade(true, ends[k]), shade(true, ends[k + 1]), shade(false, ends[k + 1]), shade(false, ends[k])]);
                }
                // skirting board: front, top ledge, two end caps (texture = the painted skirting band of the same tile)
                const vbb = vb + (BH / WH) * (vt - vb), sc = [tint * 0.95, tint * 0.95, tint * 0.95];
                envPushRect(G, [bx + n[0] * D, BH / 2, bz + n[2] * D], r, up, half, BH / 2, [uAt(-half), vb, uAt(half), vbb], false, sc);
                envPushRect(G, [bx + n[0] * D / 2, BH, bz + n[2] * D / 2], r, [-n[0], 0, -n[2]], half, D / 2, [uAt(-half), vbb, uAt(half), vbb], false, sc);
                for (const side of [1, -1]) {
                    const a = side > 0 ? [-n[0], 0, -n[2]] : n;
                    envPushRect(G, [bx + r[0] * half * side + n[0] * D / 2, BH / 2, bz + r[2] * half * side + n[2] * D / 2], a, up, D / 2, BH / 2, [uAt(side * half), vb, uAt(side * half), vbb], false, sc);
                }
                // occasional pilaster (structural column stub)
                let pil = null;
                if (R() < 0.07) {
                    pil = (R() - 0.5) * 7;
                    const pc = [bx + r[0] * pil, 0, bz + r[2] * pil], pw = 0.8, pd = 0.8, pcol = [tint * 0.95, tint * 0.95, tint * 0.95];
                    const pu = [0.44, 0.55];
                    const U0 = tu0 + pu[0] * (tu1 - tu0), U1 = tu0 + pu[1] * (tu1 - tu0);
                    envPushRect(G, [pc[0] + n[0] * pd, WH / 2, pc[2] + n[2] * pd], r, up, pw, WH / 2, [U0, vb, U1, vt], false, pcol);
                    for (const side of [1, -1]) {
                        const a = side > 0 ? [-n[0], 0, -n[2]] : n;
                        envPushRect(G, [pc[0] + r[0] * pw * side + n[0] * pd / 2, WH / 2, pc[2] + r[2] * pw * side + n[2] * pd / 2], a, up, pd / 2, WH / 2, [U0, vb, U0 + 0.02, vt], false, pcol.map((q) => q * 0.8));
                    }
                }
                faces.push({ bx, bz, nx: dx, nz: dz, rx: r[0], rz: r[2], pil });
            }
        }
    }
    return { G, faces };
}

// Decals: wall faces (peeling paper, patches, mildew, drips, scuffs, outlets, switches, vents), floor (footprint trails),
// ceiling (broken tiles on the real tile grid, vents).
function envBuildDetailData(R, faces) {
    const G = envGeoNew(), up = [0, 1, 0], WH = WALL_HEIGHT, white = [1, 1, 1];
    const rr = (a, b) => a + (b - a) * R();
    const AT = (i) => { const u0 = (i % 4) / 4 + 0.004, v1 = 1 - Math.floor(i / 4) / 4 - 0.004; return [u0, v1 - 0.25 + 0.008, u0 + 0.25 - 0.008, v1]; };
    const onWall = (f, t, y, w, h, cellIdx, flip, col) => {
        const n = [f.nx, 0, f.nz], r = [f.rx, 0, f.rz], off = 0.05;
        envPushRect(G, [f.bx + r[0] * t + n[0] * off, y, f.bz + r[2] * t + n[2] * off], r, up, w / 2, h / 2, AT(cellIdx), flip, col || white);
    };
    for (const f of faces) {
        const free = (t, w) => f.pil === null || Math.abs(t - f.pil) > 2.2 + w / 2;      // keep decals off pilasters
        const spot = (w) => { for (let k = 0; k < 6; k++) { const t = rr(-5.2, 5.2); if (free(t, w)) return t; } return null; };
        let t;
        if (R() < 0.07 && (t = spot(3.4)) !== null) onWall(f, t, rr(5, 11), 3.2, 3.6, ENV_DECAL.PEEL, R() < 0.5);
        if (R() < 0.04 && (t = spot(2.8)) !== null) onWall(f, t, rr(3, 9), 2.6, 2.6, ENV_DECAL.PATCH, R() < 0.5);
        if (R() < 0.10 && (t = spot(3.4)) !== null) onWall(f, t, rr(2.6, 4.4), 3.4, 3.4, ENV_DECAL.MILDEW, R() < 0.5);
        if (R() < 0.07 && (t = spot(2.4)) !== null) onWall(f, t, WH - 4.2, 2.2, 7.2, ENV_DECAL.DRIP, R() < 0.5);
        if (R() < 0.12 && (t = spot(4.4)) !== null) onWall(f, t, rr(2.8, 7), 4.4, 2.8, ENV_DECAL.SCUFF, R() < 0.5);
        if (R() < 0.07 && (t = spot(0.8)) !== null) onWall(f, t, 2.0, 0.55, 0.9, ENV_DECAL.OUTLET, false);
        if (R() < 0.035 && (t = spot(0.8)) !== null) onWall(f, t, 7.0, 0.55, 0.9, ENV_DECAL.SWITCH, false);
        if (R() < 0.035 && (t = spot(2.8)) !== null) onWall(f, t, WH - 2.2, 2.6, 2.6, ENV_DECAL.VENT, false);
    }

    // footprint trails: a person who came this way. Prints fade along the trail (dirt wearing off the sole).
    const open = envOpenCells();
    for (let tr = 0; tr < 18 && open.length; tr++) {
        const [gx, gz] = open[(R() * open.length) | 0];
        let x = gridToWorldX(gx) + rr(-4, 4), z = gridToWorldZ(gz) + rr(-4, 4), ang = R() < 0.7 ? [0, Math.PI / 2, Math.PI, -Math.PI / 2][(R() * 4) | 0] : R() * 6.2832;
        const steps = 8 + ((R() * 9) | 0);
        for (let s = 0; s < steps; s++) {
            ang += rr(-0.09, 0.09);
            const fwd = [Math.cos(ang), Math.sin(ang)], side = s % 2 ? 1 : -1;
            const px = x + -fwd[1] * 0.55 * side, pz = z + fwd[0] * 0.55 * side;
            if (isWallCell(worldToGridX(px), worldToGridZ(pz)) || isWallCell(worldToGridX(px + fwd[0] * 4), worldToGridZ(pz + fwd[1] * 4))) break;
            // axes on the floor: r = (cos a', 0, sin a'), u = (sin a', 0, -cos a') gives r x u = +y; the print points along u
            const a2 = Math.atan2(fwd[1], fwd[0]) + Math.PI / 2;                // gives u = (cos a, sin a): the toe (+v) points along the walking direction
            const r = [Math.cos(a2), 0, Math.sin(a2)], u = [Math.sin(a2), 0, -Math.cos(a2)];
            const faint = s > steps * 0.55;
            envPushRect(G, [px, 0.06, pz], r, u, 0.5, 1.0, AT(faint ? ENV_DECAL.FOOT_FAINT : ENV_DECAL.FOOT), side > 0, white);
            x += fwd[0] * 1.9; z += fwd[1] * 1.9;
        }
    }

    // ceiling: broken tiles and vents, snapped to the real tile grid and kept clear of every fixture
    const clearOf = (tx, tz) => !isWallCell(worldToGridX(tx), worldToGridZ(tz)) &&
        !lightState.fixtures.concat(lightState.deadFixtures).some((f) => Math.abs(tx - f.x) < 3.25 + 2.4 && Math.abs(tz - f.z) < 0.9 + 2.4);
    const nT = Math.round(2 * ENV_HALF_W / ENV_CEIL_TILE), CY = WH - 0.04;
    const placeTile = (cellIdx, count, size) => {
        let placed = 0;
        for (let tries = 0; tries < count * 40 && placed < count; tries++) {
            const ix = (R() * nT) | 0, iz = (R() * nT) | 0;
            const tx = -ENV_HALF_W + (ix + 0.5) * ENV_CEIL_TILE, tz = -ENV_HALF_D + (iz + 0.5) * ENV_CEIL_TILE;
            if (!clearOf(tx, tz)) continue;
            envPushRect(G, [tx, CY, tz], [1, 0, 0], [0, 0, 1], size / 2, size / 2, AT(cellIdx), R() < 0.5, white);   // r x u = -y: faces down
            placed++;
        }
    };
    placeTile(ENV_DECAL.BROKEN, 38, ENV_CEIL_TILE);
    placeTile(ENV_DECAL.VENT, 26, ENV_CEIL_TILE * 0.92);
    for (let i = 0; i < 22 && open.length; i++) {                                 // loose ceiling stains
        const [gx, gz] = open[(R() * open.length) | 0], s = rr(4, 9);
        envPushRect(G, [gridToWorldX(gx) + rr(-6, 6), CY - 0.01, gridToWorldZ(gz) + rr(-5, 5)], [1, 0, 0], [0, 0, 1], s / 2, s / 2, AT(ENV_DECAL.STAIN), R() < 0.5, white);
    }
    return G;
}

// ---------------------------------------------------------------------------
// ASSEMBLY
// ---------------------------------------------------------------------------
function envDispose() {
    worldState.envDisposables.forEach((o) => { try { o.dispose(); } catch (e) { /* ignore */ } });
    worldState.envDisposables = [];
    lightState.fixtureGlowMat = null;
}

// Slightly crooked / sagging fixtures: most hang true, a few are misaligned.
function envFixtureTilt(R) {
    const k = R();
    if (k < 0.04) return [0, (R() - 0.5) * 0.06, (R() < 0.5 ? -1 : 1) * (0.04 + R() * 0.04)];   // hanging by one side
    if (k < 0.16) return [0, (R() - 0.5) * 0.04, (R() - 0.5) * 0.07];
    return [0, 0, 0];
}

// Metal housing for every fixture (working or not). Lens, halo and dead-lens meshes are built in lightingBuildFixtures().
function envBuildFixtureExtras(R, aniso) {
    const all = lightState.fixtures.concat(lightState.deadFixtures), dummy = new THREE.Object3D();
    const geo = new THREE.BoxGeometry(7.1, 0.3, 2.4), mat = new THREE.MeshStandardMaterial({ color: 0x8c8a7c, roughness: 0.55, metalness: 0.3 });
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, all.length));
    all.forEach((f, i) => {
        dummy.position.set(f.x, WALL_HEIGHT - 0.2, f.z);
        dummy.rotation.set(f.tilt[0], f.tilt[1], f.tilt[2]);
        dummy.updateMatrix();
        m.setMatrixAt(i, dummy.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    m.frustumCulled = false;
    m.receiveShadow = true;
    worldState.envDisposables.push(geo, mat);
    gfxState.scene.add(m); worldState.objects.push(m);
}

// Fluorescent ceiling panels. Some are dead from the start, which leaves dark gaps and unlit rooms.
function buildCeilingFixtures(R, aniso) {
    const rnd = R || Math.random;
    lightState.fixtures = [];
    lightState.deadFixtures = [];
    for (let gx = 1; gx < MAP_WIDTH - 1; gx += 2) {
        for (let gz = 1; gz < MAP_HEIGHT - 1; gz += 2) {
            if (worldState.mapGrid[gx][gz] !== 0) continue;
            const spot = { x: gridToWorldX(gx), z: gridToWorldZ(gz), tilt: envFixtureTilt(rnd) };
            if (Math.random() > 0.25) lightState.fixtures.push(spot); else lightState.deadFixtures.push(spot);   // same 25% chance of a dead unit as before
        }
    }
    const lens = envTexture(envBuildFixtureCanvas(rnd), { aniso: aniso || 1 });
    lightingBuildFixtures(aniso || 1, lens);           // per-fixture state + brightness-bucket meshes (see LIGHTING)
    envBuildFixtureExtras(rnd, aniso);
    poolLights.forEach(pl => { pl.userData.fix = -1; pl.userData.fade = 0; pl.intensity = 0; });
    lightState.poolTimer = 0;
}

export function buildEnvironment() {
    envDispose();
    const R = envMakeRng((Math.random() * 4294967296) >>> 0);
    const aniso = Math.min(8, (gfxState.renderer && gfxState.renderer.capabilities && gfxState.renderer.capabilities.getMaxAnisotropy) ? gfxState.renderer.capabilities.getMaxAnisotropy() : 1);
    const add = (m) => { gfxState.scene.add(m); worldState.objects.push(m); return m; };

    buildCeilingFixtures(R, aniso);                    // first: the ceiling overlay and the decals need to know where the lights are

    // walls: one merged mesh
    const atlas = envBuildWallAtlas(R);
    const wallMat = new THREE.MeshStandardMaterial({
        map: envTexture(atlas.color, { aniso }), normalMap: envTexture(atlas.normal, { aniso }), normalScale: new THREE.Vector2(0.9, 0.9),
        roughnessMap: envTexture(atlas.rough, { aniso }), roughness: 1.0, metalness: 0.0, vertexColors: true
    });
    worldState.envDisposables.push(wallMat);
    const wallData = envBuildWallData(R);
    const walls = new THREE.Mesh(envToGeometry(wallData.G), wallMat);
    walls.castShadow = false; walls.receiveShadow = true;   // no light casts shadows any more (see the flashlight note in init)
    add(walls);

    // floor: fine carpet detail + a single non-repeating dirt overlay
    const planeGeo = new THREE.PlaneGeometry(MAP_WIDTH * TILE_SIZE, MAP_HEIGHT * TILE_SIZE);
    worldState.envDisposables.push(planeGeo);
    const rep = [MAP_WIDTH / 2, MAP_HEIGHT / 2];
    const carpet = envBuildCarpet(R);
    const floorMat = new THREE.MeshStandardMaterial({
        map: envTexture(carpet.color, { repeat: rep, aniso }), normalMap: envTexture(carpet.normal, { repeat: rep, aniso }),
        normalScale: new THREE.Vector2(0.9, 0.9), roughness: 1.0, metalness: 0.0
    });
    worldState.envDisposables.push(floorMat);
    const floor = new THREE.Mesh(planeGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    add(floor);
    const floorOv = new THREE.MeshStandardMaterial({
        map: envTexture(envBuildFloorOverlay(R), { aniso }), transparent: true, depthWrite: false,
        roughness: 0.55, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1       // stained, damp patches are glossier
    });
    worldState.envDisposables.push(floorOv);
    const floorOverlay = new THREE.Mesh(planeGeo, floorOv);
    floorOverlay.rotation.x = -Math.PI / 2; floorOverlay.position.y = 0.02;
    floorOverlay.receiveShadow = true; floorOverlay.renderOrder = 1;
    add(floorOverlay);

    // ceiling: tile detail + overlay (discolouration, leaks, smoke)
    const ceil = envBuildCeilingTile(R);
    const ceilMat = new THREE.MeshStandardMaterial({
        map: envTexture(ceil.color, { repeat: rep, aniso }), normalMap: envTexture(ceil.normal, { repeat: rep, aniso }),
        normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.78, metalness: 0.0
    });
    worldState.envDisposables.push(ceilMat);
    const ceiling = new THREE.Mesh(planeGeo, ceilMat);
    ceiling.rotation.x = Math.PI / 2; ceiling.position.y = WALL_HEIGHT;
    ceiling.receiveShadow = true;
    add(ceiling);
    const ceilOv = new THREE.MeshStandardMaterial({
        map: envTexture(envBuildCeilingOverlay(R), { aniso }), transparent: true, depthWrite: false,
        roughness: 0.8, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
    });
    worldState.envDisposables.push(ceilOv);
    const ceilOverlay = new THREE.Mesh(planeGeo, ceilOv);
    ceilOverlay.rotation.x = Math.PI / 2; ceilOverlay.position.y = WALL_HEIGHT - 0.02;
    ceilOverlay.receiveShadow = true; ceilOverlay.renderOrder = 1;
    add(ceilOverlay);

    // decals + small props: one mesh
    const detailMat = new THREE.MeshStandardMaterial({
        map: envTexture(envBuildPropsAtlas(R), { aniso }), vertexColors: true, transparent: true, alphaTest: 0.02, depthWrite: false,
        roughness: 0.85, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });
    worldState.envDisposables.push(detailMat);
    const detail = new THREE.Mesh(envToGeometry(envBuildDetailData(R, wallData.faces)), detailMat);
    detail.receiveShadow = true; detail.renderOrder = 2; detail.frustumCulled = false;
    add(detail);
}
