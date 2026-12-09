// Maze generation and the exit door.
import { MAP_HEIGHT, MAP_WIDTH, TILE_SIZE, WALL_HEIGHT, mazeSizeForDifficulty, setMapSize } from '../core/constants.js';
import { DIFFICULTIES } from '../core/difficulty.js';
import { enemyState, gfxState, playerState, runState, worldState } from '../core/state.js';
import { spawnEnemy } from '../enemy/enemy.js';
import { spawnBatteries } from '../player/battery.js';
import { resetPlayerTransform } from '../player/movement.js';
import { buildEnvironment } from './environment.js';
import { gridToWorldX, gridToWorldZ } from './grid.js';

// Unbiased shuffle (the old `sort(() => Math.random() - 0.5)` is biased and engine-dependent). Math.random is unseeded: every
// call to generateMap() gets a different layout.
function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

// The maze is now rebuilt for every new run, so the enemy / exit door of the previous maze must free their GPU resources.
function disposeTree(root) {
    root.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
        mats.forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
    });
}

export function generateMap() {
    worldState.objects.forEach(obj => gfxState.scene.remove(obj));
    worldState.objects = [];
    if (enemyState.enemy) { gfxState.scene.remove(enemyState.enemy); disposeTree(enemyState.enemy); enemyState.enemy = null; }
    if (worldState.exitDoor) { gfxState.scene.remove(worldState.exitDoor); disposeTree(worldState.exitDoor); }
    playerState.batteries.forEach(b => gfxState.scene.remove(b.mesh));
    playerState.batteries = [];

    // The selected difficulty decides the maze size BEFORE anything reads MAP_WIDTH / MAP_HEIGHT (live bindings, see constants.js).
    const diffKey = runState.activeDifficultyKey;
    setMapSize(mazeSizeForDifficulty(diffKey, Object.keys(DIFFICULTIES).indexOf(diffKey)));

    // Recursive Backtracker Maze Generation
    worldState.mapGrid = Array.from({ length: MAP_WIDTH }, () => Array(MAP_HEIGHT).fill(1)); // 1=wall, 0=floor

    // Cells sit on odd coordinates. Odd sizes (35, 45) end exactly on the outer wall; even sizes (40, 50) leave one spare column / row.
    const carve = (x, y) => {
        const dirs = shuffle([[0, -1], [0, 1], [-1, 0], [1, 0]]);
        for (let [dx, dy] of dirs) {
            let nx = x + dx * 2, ny = y + dy * 2;
            if (nx > 0 && nx < MAP_WIDTH - 1 && ny > 0 && ny < MAP_HEIGHT - 1 && worldState.mapGrid[nx][ny] === 1) {
                worldState.mapGrid[nx][ny] = 0;
                worldState.mapGrid[x + dx][y + dy] = 0;
                carve(nx, ny);
            }
        }
    };

    worldState.mapGrid[1][1] = 0;
    carve(1, 1);

    // Even sizes: the carver cannot reach the last interior column / row (index size-2), which would be a double-thick wall.
    // Open it wherever it touches a carved cell, so it becomes an edge corridor joined to the maze (stays connected by construction).
    if (MAP_WIDTH % 2 === 0) {
        const ex = MAP_WIDTH - 2;
        for (let y = 1; y < MAP_HEIGHT - 1; y++) if (worldState.mapGrid[ex - 1][y] === 0) worldState.mapGrid[ex][y] = 0;
    }
    if (MAP_HEIGHT % 2 === 0) {
        const ey = MAP_HEIGHT - 2;
        for (let x = 1; x < MAP_WIDTH - 1; x++) if (worldState.mapGrid[x][ey - 1] === 0) worldState.mapGrid[x][ey] = 0;
    }

    // Break walls to create open chambers and pillars (count scaled with the area so bigger mazes get proportionally more rooms)
    const chambers = Math.round(30 * (MAP_WIDTH * MAP_HEIGHT) / (35 * 35));
    for (let i = 0; i < chambers; i++) {
        let rx = Math.floor(Math.random() * (MAP_WIDTH - 4)) + 2;
        let ry = Math.floor(Math.random() * (MAP_HEIGHT - 4)) + 2;
        let rw = Math.floor(Math.random() * 5) + 2;
        let rh = Math.floor(Math.random() * 5) + 2;
        for (let x = rx; x < rx + rw; x++) {
            for (let y = ry; y < ry + rh; y++) {
                if (x > 0 && x < MAP_WIDTH - 1 && y > 0 && y < MAP_HEIGHT - 1) {
                    worldState.mapGrid[x][y] = 0;
                    if (x % 2 === 0 && y % 2 === 0 && Math.random() > 0.8) worldState.mapGrid[x][y] = 1;
                }
            }
        }
    }

    // Ensure starting area is open
    worldState.mapGrid[1][1] = 0; worldState.mapGrid[1][2] = 0; worldState.mapGrid[2][1] = 0; worldState.mapGrid[2][2] = 0;

    sealUnreachableCells();

    // Walls, floor, ceiling, fixtures and decals (see ENVIRONMENT section). Collision still reads mapGrid only.
    buildEnvironment();

    // Initial Player Spawn
    resetPlayerTransform();

    spawnExit();
    spawnBatteries();
    spawnEnemy();
}

// Safety net: flood-fill from the spawn cell and turn any floor cell the player could never reach back into wall, so the exit
// (and batteries / enemy spawns, which pick floor cells) can never land in a sealed pocket. One O(w*h) pass.
function sealUnreachableCells() {
    const g = worldState.mapGrid, seen = new Uint8Array(MAP_WIDTH * MAP_HEIGHT), stack = [1 * MAP_HEIGHT + 1];
    seen[stack[0]] = 1;
    while (stack.length) {
        const c = stack.pop(), x = (c / MAP_HEIGHT) | 0, y = c % MAP_HEIGHT;
        for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= MAP_WIDTH || ny >= MAP_HEIGHT) continue;
            const i = nx * MAP_HEIGHT + ny;
            if (seen[i] || g[nx][ny] !== 0) continue;
            seen[i] = 1; stack.push(i);
        }
    }
    for (let x = 0; x < MAP_WIDTH; x++) for (let y = 0; y < MAP_HEIGHT; y++) if (g[x][y] === 0 && !seen[x * MAP_HEIGHT + y]) g[x][y] = 1;
}

function spawnExit() {
    let farX = MAP_WIDTH - 2, farY = MAP_HEIGHT - 2;
    while (worldState.mapGrid[farX][farY] !== 0) {
        farX--;
        if (farX <= 1) { farX = MAP_WIDTH - 2; farY--; }
    }

    const doorGeo = new THREE.BoxGeometry(TILE_SIZE * 0.7, WALL_HEIGHT * 0.7, 1);
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x331111, roughness: 0.5 });
    worldState.exitDoor = new THREE.Mesh(doorGeo, doorMat);
    worldState.exitDoor.position.set(gridToWorldX(farX), WALL_HEIGHT * 0.35, gridToWorldZ(farY));
    worldState.exitDoor.userData.cell = [farX, farY];

    const signGeo = new THREE.PlaneGeometry(6, 2);
    const signMat = new THREE.MeshBasicMaterial({ color: 0xff0000, side: THREE.DoubleSide });
    const sign = new THREE.Mesh(signGeo, signMat);
    sign.position.set(0, WALL_HEIGHT * 0.4, 0.6);
    worldState.exitDoor.add(sign);

    const exitLight = new THREE.PointLight(0xff0000, 1.5, 40);
    exitLight.position.set(0, WALL_HEIGHT * 0.4, 2);
    worldState.exitDoor.add(exitLight);

    gfxState.scene.add(worldState.exitDoor);
}
