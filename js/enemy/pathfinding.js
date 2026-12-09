// A* on the maze grid (8-connected, no corner cutting).
import { MAP_HEIGHT, MAP_WIDTH } from '../core/constants.js';
import { isWallCell } from '../world/grid.js';

// ============================================================================
// PATHFINDING — A* on the real maze grid (8-connected, no corner cutting)
// ============================================================================
export function findPath(sx, sz, gx, gz) {
    if (isWallCell(sx, sz) || isWallCell(gx, gz)) return null;
    if (sx === gx && sz === gz) return [];
    const W = MAP_WIDTH, N = MAP_WIDTH * MAP_HEIGHT;
    const gScore = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const heapF = [], heapI = [];

    const push = (f, i) => {
        let n = heapF.length;
        heapF.push(f); heapI.push(i);
        while (n > 0) {
            const p = (n - 1) >> 1;
            if (heapF[p] <= heapF[n]) break;
            [heapF[p], heapF[n]] = [heapF[n], heapF[p]];
            [heapI[p], heapI[n]] = [heapI[n], heapI[p]];
            n = p;
        }
    };
    const pop = () => {
        const top = heapI[0];
        const lastF = heapF.pop(), lastI = heapI.pop();
        if (heapF.length > 0) {
            heapF[0] = lastF; heapI[0] = lastI;
            let n = 0;
            for (;;) {
                const l = 2 * n + 1, r = l + 1;
                let m = n;
                if (l < heapF.length && heapF[l] < heapF[m]) m = l;
                if (r < heapF.length && heapF[r] < heapF[m]) m = r;
                if (m === n) break;
                [heapF[m], heapF[n]] = [heapF[n], heapF[m]];
                [heapI[m], heapI[n]] = [heapI[n], heapI[m]];
                n = m;
            }
        }
        return top;
    };
    const heur = (x, z) => {
        const dx = Math.abs(x - gx), dz = Math.abs(z - gz);
        return (dx + dz) + (1.41421356 - 2) * Math.min(dx, dz);
    };

    const start = sx + sz * W, goal = gx + gz * W;
    gScore[start] = 0;
    push(heur(sx, sz), start);
    const dirs = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.41421356], [1, -1, 1.41421356], [-1, 1, 1.41421356], [-1, -1, 1.41421356]];

    while (heapF.length > 0) {
        const cur = pop();
        if (closed[cur]) continue;
        if (cur === goal) break;
        closed[cur] = 1;
        const cx = cur % W, cz = Math.floor(cur / W);
        for (const [dx, dz, cost] of dirs) {
            const nx = cx + dx, nz = cz + dz;
            if (isWallCell(nx, nz)) continue;
            if (dx !== 0 && dz !== 0 && (isWallCell(cx + dx, cz) || isWallCell(cx, cz + dz))) continue; // no corner cutting
            const ni = nx + nz * W;
            if (closed[ni]) continue;
            const ng = gScore[cur] + cost;
            if (ng < gScore[ni]) {
                gScore[ni] = ng;
                came[ni] = cur;
                push(ng + heur(nx, nz), ni);
            }
        }
    }
    if (came[goal] === -1) return null;
    const path = [];
    for (let c = goal; c !== start; c = came[c]) path.push([c % W, Math.floor(c / W)]);
    path.reverse();
    return path;
}
