// Rules of Minimalist's "Câmera" menu (components/camera/cameraLogic.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
    CAMERA_OPTIONS, NATIVE_CARD_FADE_WIDTH, NATIVE_CARD_MAP_RIGHT, SIDE_FADE_LEFT, SIDE_FADE_TOP_BOTTOM,
    cameraPlacement, cameraView, isOptionEnabled, mapArea, pageOptions, stepOption, nextValue, effectiveValue,
    sideFadeAlpha
} from '../source/v1.0/minimalist/src/core/components/camera/cameraLogic.js';
import {
    CURVE_OFF_DEG, CURVE_ON_DEG, TRIGGER_HOLD_MS, createCameraTriggers
} from '../source/v1.0/minimalist/src/core/components/camera/cameraTriggers.js';

// Defaults are the first value of each option.
assert.deepEqual(
    CAMERA_OPTIONS.filter((o) => o.stateKey).map((o) => [o.stateKey, o.values[0]]),
    [['cameraSource', 'avm360'], ['cameraPosition', 'direita'], ['cameraShow', 'menu'], ['cameraOverMap', 'nao'],
        ['cameraDirections', 'ocultar'], ['cameraNight', 'sim'], ['cameraDetect', 'nao']]
);
assert.deepEqual(CAMERA_OPTIONS[0].values, ['avm360', 'principal', 'ambas']);
// Main list: no Voltar (BACK leaves it); Avançado opens the popup, which ends with Voltar.
const ids = (page, position, overMap, vision) => pageOptions(page, position, overMap, vision).map((o) => o.id);
assert.deepEqual(ids('main', 'centro'), ['camera_source', 'camera_position', 'camera_show', 'camera_advanced']);
assert.deepEqual(ids('advanced', 'centro', 'sim'),
    ['camera_over_map', 'camera_directions', 'camera_night', 'camera_detect', 'camera_back']);
assert.equal(CAMERA_OPTIONS.find((o) => o.id === 'camera_advanced').opens, 'advanced');
assert.equal(CAMERA_OPTIONS.find((o) => o.id === 'camera_back').opens, 'main');
// The image options need the app's bridge 1.0.5.
assert.equal(isOptionEnabled(CAMERA_OPTIONS.find((o) => o.id === 'camera_night'), 'direita', 'nao', false), false);
assert.deepEqual(ids('advanced', 'direita', 'nao', false), ['camera_back']);

// Right: the whole picture in a narrow column against the right edge, clear of the readings above and below.
const side = { variant: 'birdseye', x: 1371, y: 95, width: 549, height: 565 };
assert.deepEqual(cameraPlacement('avm360', 'direita'), side);
assert.deepEqual(cameraPlacement('principal', 'direita'), { variant: 'camera', x: 1360, y: 187, width: 560, height: 382 });
// No "Ambas" there: a saved one shows as 360°, and comes back when centred.
assert.deepEqual(cameraPlacement('ambas', 'direita'), side);
assert.equal(effectiveValue(CAMERA_OPTIONS[0], 'ambas', 'direita'), 'avm360');
assert.equal(effectiveValue(CAMERA_OPTIONS[0], 'ambas', 'centro'), 'ambas');

// Centred: the whole picture at the full height of the map's area, in the middle.
const bare = mapArea({ top: 0, bottom: 0 });
assert.deepEqual(bare, { x: 0, y: 0, width: 1920, height: 720 });
const barred = mapArea({ top: 95, bottom: 60 });
assert.deepEqual(barred, { x: 0, y: 95, width: 1920, height: 565 });
assert.deepEqual(cameraPlacement('avm360', 'centro', bare), { variant: 'birdseye', x: 610, y: 0, width: 700, height: 720 });
assert.deepEqual(cameraPlacement('principal', 'centro', bare), { variant: 'camera', x: 432, y: 0, width: 1056, height: 720 });
assert.deepEqual(cameraPlacement('ambas', 'centro', bare), { variant: 'full', x: 82, y: 0, width: 1756, height: 720 });
// The app reads "centred rectangle" as the full-screen picture; a side one must not look like it.
for (const source of ['avm360', 'principal', 'ambas']) {
    for (const area of [bare, barred]) {
        const c = cameraPlacement(source, 'centro', area);
        assert.ok(Math.abs(c.x - (1920 - c.x - c.width)) <= 2);
        assert.deepEqual([c.y, c.height], [area.y, area.height]);
        const r = cameraPlacement(source, 'direita', area);
        assert.ok(Math.abs(r.x - (1920 - r.x - r.width)) > 2);
    }
}

// Same line as the app's map beside the car's card.
const host = fs.readFileSync(new URL('../../app/src/main/java/br/com/redesurftank/havalshisuku/projectors/AaClusterVideoHost.kt', import.meta.url), 'utf8');
const panel = Number(host.match(/PANEL_WIDTH = (\d+)/)[1]);
const share = Number(host.match(/NATIVE_CARD_LEFT = \(PANEL_WIDTH \* ([\d.]+)f\)/)[1]);
const fade = Number(host.match(/CARD_EDGE_FADE_WIDTH = (\d+)/)[1]);
assert.equal(NATIVE_CARD_MAP_RIGHT, Math.trunc(panel * share) + fade);
assert.equal(NATIVE_CARD_FADE_WIDTH, fade);

// Same soft edges as the app draws on a side picture.
const camera = fs.readFileSync(new URL('../../app/src/main/java/br/com/redesurftank/havalshisuku/projectors/ClusterCameraHost.kt', import.meta.url), 'utf8');
assert.equal(SIDE_FADE_LEFT, Number(camera.match(/SIDE_FADE_LEFT = ([\d.]+)f/)[1]));
assert.equal(SIDE_FADE_TOP_BOTTOM, Number(camera.match(/SIDE_FADE_TOP_BOTTOM = (\d+)/)[1]));
const shader = fs.readFileSync(new URL('../../app/src/main/java/br/com/redesurftank/havalshisuku/streams/GlFanout.kt', import.meta.url), 'utf8');
assert.ok(shader.includes('0.588 * q * q : mix(0.588, 1.0, (t - 0.5725) / 0.4275)'));
assert.deepEqual([0, 0.5725, 1].map(sideFadeAlpha), [0, 0.588, 1]);

// "Mostrar" has one more choice centred: only there can the camera be pinned.
const mostrar = CAMERA_OPTIONS.find((o) => o.id === 'camera_show');
assert.deepEqual(mostrar.labels, ['Neste menu', 'Em curvas', 'Ponto cego', 'Ambos', 'Sempre']);
assert.equal(nextValue(mostrar, 'ambos', 'centro'), 'sempre');
assert.equal(nextValue(mostrar, 'ambos', 'direita'), 'menu');
assert.equal(effectiveValue(mostrar, 'sempre', 'direita'), 'menu');
assert.equal(CAMERA_OPTIONS.find((o) => o.id === 'camera_directions').label, 'Turn-by-turn');

// "Sobrepor mapa" is skipped unless centred.
assert.equal(stepOption('camera_position', 1, 'direita'), 'camera_show');
assert.equal(stepOption('camera_position', 1, 'centro'), 'camera_show');
assert.equal(stepOption('camera_show', 1, 'centro'), 'camera_advanced');
assert.equal(stepOption('camera_advanced', 1, 'centro'), 'camera_source');
assert.equal(stepOption('camera_source', -1, 'direita'), 'camera_advanced');
// "Turn-by-turn" only matters while the camera covers the map.
assert.equal(stepOption('camera_over_map', 1, 'centro', 'nao', 'advanced'), 'camera_night');
assert.equal(stepOption('camera_over_map', 1, 'centro', 'sim', 'advanced'), 'camera_directions');
assert.equal(stepOption('camera_back', 1, 'direita', 'sim', 'advanced'), 'camera_night');
assert.deepEqual(CAMERA_OPTIONS.find((o) => o.id === 'camera_directions').values, ['ocultar', 'compacto', 'padrao']);
assert.equal(nextValue(CAMERA_OPTIONS[0], 'principal', 'centro'), 'ambas');
assert.equal(nextValue(CAMERA_OPTIONS[0], 'ambas', 'centro'), 'avm360');
assert.equal(nextValue(CAMERA_OPTIONS[0], 'principal', 'direita'), 'avm360');
assert.equal(nextValue(CAMERA_OPTIONS[0], 'ambas', 'direita'), 'principal');

const base = {
    cardId: 1, screen: 'main_menu', focusedMenuItem: 'option_camera', clusterEnabled: true,
    warning: false, position: 'direita', mode: 'menu', overMap: 'nao', projection: false
};
const view = (patch) => cameraView({ ...base, ...patch });

assert.equal(view({}).show, true);
assert.equal(view({}).blocksMap, false);
assert.equal(view({ focusedMenuItem: 'option_7' }).show, false);
assert.equal(view({ cardId: 0 }).show, false);
assert.equal(view({ cardId: 3, screen: 'aircon' }).show, false);
assert.equal(view({ warning: true }).wanted, false);
assert.equal(view({ clusterEnabled: false }).wanted, false);

// On the right the camera shows with or without a map, and never stops it.
for (const overMap of ['nao', 'sim']) {
    const right = view({ overMap, projection: true });
    assert.deepEqual([right.show, right.hiddenByMap, right.blocksMap], [true, false, false]);
}

// Centred, map and camera are exclusive.
const centro = { position: 'centro' };
assert.deepEqual([view({ ...centro, projection: true }).show, view({ ...centro, projection: true }).hiddenByMap], [false, true]);
assert.equal(view({ ...centro, overMap: 'sim', projection: true }).show, true);
assert.equal(view({ ...centro, overMap: 'sim', projection: true }).coversMap, true);
assert.equal(view({ ...centro, projection: true }).coversMap, false);
// Passing over the menu item does not stop the map (starting it again takes seconds): only a
// pinned camera does, and leaving the menu or unpinning gives it back.
assert.equal(view({ ...centro, overMap: 'sim', projection: true }).blocksMap, false);
assert.equal(view({ ...centro, overMap: 'sim', mode: 'sempre', focusedMenuItem: 'option_7' }).blocksMap, true);
assert.equal(view({ ...centro, overMap: 'sim', mode: 'menu', focusedMenuItem: 'option_info' }).blocksMap, false);
assert.equal(view({ ...centro, overMap: 'nao', mode: 'sempre', focusedMenuItem: 'option_7' }).blocksMap, false);

// Pinned only when centred.
const pinned = { position: 'centro', mode: 'sempre', focusedMenuItem: 'option_7' };
assert.equal(view(pinned).show, true);
assert.equal(view({ ...pinned, cardId: 3, screen: 'aircon' }).show, true);
assert.equal(view({ ...pinned, cardId: 0 }).show, true);
// A warning leaves the centred picture up (cut short of it), not the side one.
assert.equal(view({ ...pinned, warning: true }).show, true);
assert.equal(view({ position: 'centro', warning: true }).show, true);
assert.equal(view({ ...pinned, clusterEnabled: false }).show, false);
assert.equal(view({ ...pinned, position: 'direita' }).show, false);

// "Em curvas", "Ponto cego" and "Ambos" call the camera up away from its menu item.
const away = { focusedMenuItem: 'option_7' };
const calls = { menu: [false, false], curvas: [true, false], pontocego: [false, true], ambos: [true, true], sempre: [false, false] };
for (const [mode, [onCurve, onBlindSpot]] of Object.entries(calls)) {
    assert.equal(view({ ...away, mode }).show, false);
    assert.equal(view({ ...away, mode, curve: true }).show, onCurve);
    assert.equal(view({ ...away, mode, blindSpot: true }).show, onBlindSpot);
    // The menu item itself shows it in every mode.
    assert.equal(view({ mode }).show, true);
}
const turning = { ...away, mode: 'curvas', curve: true };
assert.equal(view({ ...turning, cardId: 3, screen: 'aircon' }).show, true);
// On the right: not over the car's own card, nor over a warning.
assert.equal(view({ ...turning, cardId: 0 }).show, false);
assert.equal(view({ ...turning, warning: true }).show, false);
assert.equal(view({ ...turning, position: 'centro', cardId: 0 }).show, true);
// A curve never stops the map; centred without "Sobrepor mapa" a running map hides it.
assert.equal(view({ ...turning, position: 'centro', overMap: 'sim', projection: true }).blocksMap, false);
assert.equal(view({ ...turning, position: 'centro', overMap: 'sim', projection: true }).show, true);
assert.equal(view({ ...turning, position: 'centro', projection: true }).show, false);

// The causes, with a clock of our own.
let now = 0;
let timer = null;
const seen = [];
const triggers = createCameraTriggers((cause, on) => seen.push([cause, on, now]), {
    set: (fn, ms) => (timer = { fn, at: now + ms }),
    clear: (t) => { if (timer === t) timer = null; }
});
const pass = (ms) => {
    now += ms;
    if (timer && timer.at <= now) {
        const { fn } = timer;
        timer = null;
        fn();
    }
};
const drain = () => seen.splice(0).map(([cause, on]) => [cause, on]);

// A blinking lamp stays one signal, and the camera leaves a moment after the last blink.
for (let i = 0; i < 5; i++) {
    triggers.setTurnLight('left', '1');
    pass(400);
    triggers.setTurnLight('left', '0');
    pass(400);
}
assert.deepEqual(drain(), [['curve', true]]);
pass(TRIGGER_HOLD_MS);
assert.deepEqual(drain(), [['curve', false]]);
// Hazard lights are not a turn.
triggers.setHazard('1');
triggers.setTurnLight('left', '1');
triggers.setTurnLight('right', '1');
assert.deepEqual(drain(), []);
triggers.setTurnLight('left', '0');
triggers.setTurnLight('right', '0');
triggers.setHazard('0');
// The wheel: either way past the first angle, until back under the second.
triggers.setSteeringAngle(String(CURVE_ON_DEG - 1));
assert.deepEqual(drain(), []);
triggers.setSteeringAngle(String(-CURVE_ON_DEG));
assert.deepEqual(drain(), [['curve', true]]);
triggers.setSteeringAngle(String(CURVE_OFF_DEG));
pass(TRIGGER_HOLD_MS * 2);
triggers.setSteeringAngle('');
assert.deepEqual(drain(), []);
triggers.setSteeringAngle(String(CURVE_OFF_DEG - 1));
pass(TRIGGER_HOLD_MS);
assert.deepEqual(drain(), [['curve', false]]);
// Blind spot: held too, and a car coming back within the hold keeps it up.
triggers.setBlindSpot(true, false);
triggers.setBlindSpot(false, false);
pass(TRIGGER_HOLD_MS - 1);
triggers.setBlindSpot(false, true);
pass(TRIGGER_HOLD_MS * 2);
assert.deepEqual(drain(), [['blindSpot', true]]);
triggers.setBlindSpot(false, false);
pass(TRIGGER_HOLD_MS);
assert.deepEqual(drain(), [['blindSpot', false]]);

console.log('minimalist camera: ok');
