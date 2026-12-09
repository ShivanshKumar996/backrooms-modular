// Three.js scene / camera / renderer / lights creation (init) and window resize.
import { initAudio } from '../audio/engine.js';
import { EYE_HEIGHT, FLASH_INTENSITY, WALL_HEIGHT } from '../core/constants.js';
import { gfxState, playerState } from '../core/state.js';
import { LIGHT, lightingInitFlashlightRig, poolLights } from './lighting.js';
import { createListeners } from '../core/listeners.js';

const L = createListeners();

export function init() {
    // Darker, oppressive atmosphere: thick-but-subtle fog tinted with the Backrooms yellow
    const fogColor = 0x0b0904;
    gfxState.scene = new THREE.Scene();
    gfxState.scene.background = new THREE.Color(fogColor);
    gfxState.scene.fog = new THREE.FogExp2(fogColor, LIGHT.fogDensity);   // density and colour are then driven by the lights (lightingUpdateFog)

    gfxState.camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 1000);

    // Hierarchy: playerYawObject (position + horizontal rotation) -> playerPitchObject (vertical pitch) -> camera (head bob + flashlight)
    gfxState.playerPitchObject = new THREE.Object3D();
    gfxState.playerPitchObject.add(gfxState.camera);

    gfxState.playerYawObject = new THREE.Object3D();
    gfxState.playerYawObject.position.y = EYE_HEIGHT;
    gfxState.playerYawObject.add(gfxState.playerPitchObject);
    gfxState.scene.add(gfxState.playerYawObject);

    // Reduced ambient light - the world is mostly lit by the flashlight and a few dying fluorescents
    gfxState.ambientLight = new THREE.AmbientLight(0xfff0c0, LIGHT.ambient);
    gfxState.scene.add(gfxState.ambientLight);

    // Flashlight attached to camera so beam follows player look direction accurately.
    // Bright core, very soft edges (large penumbra), a reach of ~70 units rather than the whole corridor.
    // No shadow map: the light sits exactly at the camera, so every surface the camera can see is by definition unoccluded
    // from the light. A shadow could never be visible; dropping it saves a full-scene depth pass and shadow sampling per frame.
    playerState.flashlight = new THREE.SpotLight(0xfff0c0, FLASH_INTENSITY, LIGHT.flash.distance, LIGHT.flash.angle, LIGHT.flash.penumbra, LIGHT.flash.decay);
    playerState.flashlight.position.set(0, 0, 0);
    playerState.flashlight.target.position.set(0, 0, -1);
    playerState.flashlight.castShadow = false;
    gfxState.camera.add(playerState.flashlight);
    gfxState.camera.add(playerState.flashlight.target);
    lightingInitFlashlightRig();      // broad spill light for nearby walls + dust motes in the beam

    // Pool of dim point lights that gather around the nearest ceiling fluorescents
    for (let i = 0; i < 3; i++) {
        const pl = new THREE.PointLight(0xffe6a0, 0, LIGHT.poolDistance, LIGHT.poolDecay);
        pl.position.set(0, WALL_HEIGHT - 1.5, 0);
        pl.userData = { fix: -1, fade: 0 };
        gfxState.scene.add(pl);
        poolLights.push(pl);
    }

    gfxState.renderer = new THREE.WebGLRenderer({ antialias: false });
    gfxState.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    gfxState.renderer.setSize(window.innerWidth, window.innerHeight);
    gfxState.renderer.shadowMap.enabled = true;
    gfxState.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.body.appendChild(gfxState.renderer.domElement);

    L.on(window, 'resize', onWindowResize);

    initAudio();
}

function onWindowResize() {
    if (!gfxState.camera || !gfxState.renderer) return;
    gfxState.camera.aspect = window.innerWidth / window.innerHeight;
    gfxState.camera.updateProjectionMatrix();
    gfxState.renderer.setSize(window.innerWidth, window.innerHeight);
}

export function unbindScene() { L.removeAll(); }
