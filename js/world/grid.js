// Grid <-> world coordinate helpers and wall lookup.
import { MAP_HEIGHT, MAP_WIDTH, TILE_SIZE } from '../core/constants.js';
import { worldState } from '../core/state.js';

// ============================================================================
// GRID HELPERS
// ============================================================================
export function worldToGridX(x) { return Math.floor(x / TILE_SIZE + MAP_WIDTH / 2 + 0.5); }
export function worldToGridZ(z) { return Math.floor(z / TILE_SIZE + MAP_HEIGHT / 2 + 0.5); }
export function gridToWorldX(gx) { return (gx - MAP_WIDTH / 2) * TILE_SIZE; }
export function gridToWorldZ(gz) { return (gz - MAP_HEIGHT / 2) * TILE_SIZE; }
export function isWallCell(gx, gz) {
    if (gx < 0 || gx >= MAP_WIDTH || gz < 0 || gz >= MAP_HEIGHT) return true;
    return worldState.mapGrid[gx][gz] === 1;
}
