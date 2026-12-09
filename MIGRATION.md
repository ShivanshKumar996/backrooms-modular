# THE BACKROOMS — modular refactor report

Run with a local server (ES modules do not load from file://):  `python -m http.server`  then open http://localhost:8000
`original_backup/` holds your untouched single-file version.

## Folder structure
```
index.html            (now loads js/main.js as type="module"; everything else unchanged)
style.css
js/main.js            start-up wiring in the original order + shutdown()
js/core/    constants, difficulty, state, dom, utils, listeners
js/world/   grid, maze, collision, scene, lighting, environment, environment-textures
js/player/  input-state, input, movement, flashlight, battery
js/enemy/   enemy, ai, pathfinding, photo
js/audio/   audio-config, engine, effects, audio, music, scream, custom-audio
js/ui/      screens, menus, hud, difficulty-ui, audio-status, settings
js/cutscene/ cutscene, cutscene-audio, cutscene-util
js/game/    flow, pause, endings, loop
```

## Migration map
| New module | Original lines (script.js) | Main contents |
|---|---|---|
| `js/audio/audio-config.js` | 139–155, 4725–4752, 4767 | loadSettings, saveSettings, audioElFor |
| `js/audio/audio.js` | 2740–2883 | stopAudio, resetAudioState, updateListener, computeTensionTarget, updateAudio |
| `js/audio/custom-audio.js` | 4782–4855, 5226–5228 | isAcceptedAudio, handleAudioFile, applyCustomAudio, clearCustomAudio, onCustomAudioError |
| `js/audio/effects.js` | 2537–2737 | burst, thump, playFootstep, playJumpSound, playLandSound, playFlashlightClick |
| `js/audio/engine.js` | 2293–2303, 2308–2437, 2440–2534, 4753–4765, 3714–3716 | audioReady, mkOsc, mkGain, mkFilter, mkNoise, mkPanner |
| `js/audio/music.js` | 156–157, 160–161, 4949–5102, 5225 | updateMusic, customChaseOn, applyChaseAuto, autoLoadChaseSong, primeChaseAudio, updateChase |
| `js/audio/scream.js` | 158–159, 5107–5214 | onCaught, playScream, stopScream, playDefaultScream, previewScream |
| `js/core/constants.js` | 27–37, 40–41, 44, 92, 96–97, 107–114, 118–123, 84–85, 166–168 |  |
| `js/core/difficulty.js` | 58–83, 86–91, 93, 103–104 | difficulty, enemySpeedMult, batteryEnabled, fullBattery, batteryLow, batteryDead |
| `js/core/dom.js` | 184–205 |  |
| `js/core/state.js` | 5–7, 1738–1755 |  |
| `js/core/utils.js` | 2264–2265, 2304–2306, 3536–3540, 3872–3875 | rand, clamp01, smooth01, formatTime, setText |
| `js/cutscene/cutscene-audio.js` | 4424–4550 | cutAudioBuild, cutOnce, cutStep, cutWhoosh, cutBreath, cutAudioTick |
| `js/cutscene/cutscene-util.js` | 4046–4049, 4053–4079 | cutHash, cutKeys, cutLightMul |
| `js/cutscene/cutscene.js` | 4050–4052, 4080–4423, 4553–4719 | cutCorridor, cutHallCam, cutHole, cutDrawHall, cutBuildSilhouette, cutDrawBack |
| `js/enemy/ai.js` | 2076–2261 | repathEnemy, snapEnemyToValidCell, relocateEnemyNearby, moveEnemyToward, updateEnemyAI |
| `js/enemy/enemy.js` | 130, 1728–1736, 1757–1899, 2266–2288 | spawnEnemy, bfsDistances, nearestFloorCell, chooseEnemySpawnCell, placeEnemyAtSpawn, resetEnemyAI |
| `js/enemy/pathfinding.js` | 1904–1978 | findPath |
| `js/enemy/photo.js` | 270–294, 1629–1723 | setPhotoStatus, loadImageElement, imageToCanvas, preloadEnemyPhoto, createPlaceholderCanvas, applyEnemyPhotoToEnemy |
| `js/game/endings.js` | 3486–3527 | setGameOverFace, gameOver, winGame |
| `js/game/flow.js` | 115, 132, 162, 3368–3400, 3409–3485 | ensureWorld, startGame, resumeGame, continueGame, returnToMainMenu, resetGameStates |
| `js/game/loop.js` | 3669–3708 | animate |
| `js/game/pause.js` | 3401–3408 | pauseGame |
| `js/player/battery.js` | 98–101, 3722–3867 | renderBatteryHud, updateBattery, batteryFlickerMult, getBatteryAssets, createBatteryMesh, spawnBatteries |
| `js/player/flashlight.js` | 129, 332–353 | setFlashlightState, toggleFlashlight |
| `js/player/input-state.js` | 10–17, 24, 297–329 | resetInputStates, requestGamePointerLock, exitGamePointerLock, isPointerLocked |
| `js/player/input.js` | 1379–1515 | onMouseMove, onPointerLockChange, onPointerLockError, onWindowBlur, isTypingInInput, onKeyDown |
| `js/player/movement.js` | 19–23, 125–128, 133, 1585–1598, 3542–3662 | resetPlayerTransform, updatePlayerMovement |
| `js/ui/audio-status.js` | 163, 4768–4780 | defaultStatus, setAudioStatus |
| `js/ui/difficulty-ui.js` | 3877–3892, 3906–4031 | loadSavedDifficulty, setDifficulty, difficultyRows, buildDifficultyUI, selectDifficultyCard, openDifficultyScreen |
| `js/ui/hud.js` | 181, 3361–3364, 3664–3667, 3895–3903 | clearCatchEffects, updateDebug, applyDifficultyHud |
| `js/ui/menus.js` | 208–266 |  |
| `js/ui/screens.js` | 3347–3359 | updateContinueButton, hideAllScreens |
| `js/ui/settings.js` | 4857–4944 | makeAudioRow, buildSettingsUI |
| `js/world/collision.js` | 1980–2070 | clearLine, checkCollision, resolveHorizontalCollisions |
| `js/world/environment-textures.js` | 373–1012 | envMakeRng, envWobble, envCanvas, envBlotch, envGrain, envNormalMap |
| `js/world/environment.js` | 369–371, 1013–1298 | envGeoNew, envPushQuad, envPushRect, envToGeometry, envBuildWallData, envBuildDetailData |
| `js/world/grid.js` | 131, 169, 1520–1528 | worldToGridX, worldToGridZ, gridToWorldX, gridToWorldZ, isWallCell |
| `js/world/lighting.js` | 172–180, 2894–3342 | fxHash, lightingLineClear, fxToggle, fxStartFlicker, fxStartBlink, fxStartBuzz |
| `js/world/maze.js` | 1529–1583, 1600–1624 | generateMap, spawnExit |
| `js/world/scene.js` | 1300–1377, 3529–3534 | init, onWindowResize |

## Shared state
Variables reassigned by more than one module are in `core/state.js` as: gfxState, worldState, lightState, runState, playerState, enemyState, audioState, cutsceneState (e.g. old `stamina` is now `playerState.stamina`). Variables used by one module stayed local. The enemy AI object `ai` and difficulty table are also shared exports. Remaining shared dependencies: THREE (CDN global), DOM element refs (`core/dom.js`).

## Changes beyond moving code
1. `init()` no longer registers input listeners; `bindGameInput()` (player/input.js) does, called right after `init()` in `ensureWorld`. Same events, handlers, options.
2. `pauseGame` is in `game/pause.js` (avoids a circular import).
3. Top-level listener registration became `bind…()` functions using `core/listeners.js`; added matching `unbind…()`, `stopLoop()` and `shutdown()`. The animate loop now keeps its frame handle.
4. No `mobile/` or `stamina.js`: the source has no mobile controls, and stamina is inside movement code.

## Verification performed
- Static: all 43 files parse as modules, every import matches an export, no undeclared identifiers, 0 circular imports.
- Behavioural: headless Chromium, stubbed three.js/Web Audio, seeded random. Same scripted run (menus, settings, how-to-play, levels 1 and 3, cutscene + skip, move/sprint/jump/flashlight/debug, pause, continue, resume, enemy catch, restart, menu) on original vs modular: identical screens, HUD text states, object-construction counts, audio node types, console errors. Exact frame/timer values vary run-to-run even for the original (fake-clock jitter), so they were not compared.
- NOT verified: real three.js rendering, real audio output, levels 2 and 4, battery pickups, victory screen, custom audio/photo upload, localStorage persistence beyond unchanged code paths, mouse look/pointer lock. Please play-test these.
