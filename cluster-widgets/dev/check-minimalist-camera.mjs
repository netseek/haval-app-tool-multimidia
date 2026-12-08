// Rules of Minimalist's "Câmera" menu (components/camera/cameraLogic.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
    CAMERA_OPTIONS, NATIVE_CARD_MAP_RIGHT, cameraPlacement, cameraView, mapArea, stepOption, nextValue
} from '../source/v1.0/minimalist/src/core/components/camera/cameraLogic.js';

// Defaults are the first value of each option.
assert.deepEqual(
    CAMERA_OPTIONS.filter((o) => o.stateKey).map((o) => [o.stateKey, o.values[0]]),
    [['cameraSource', 'avm360'], ['cameraPosition', 'direita'], ['cameraOverMap', 'nao'], ['cameraAlways', 'nao']]
);
assert.deepEqual(CAMERA_OPTIONS[0].values, ['avm360', 'principal', 'ambas']);
assert.equal(CAMERA_OPTIONS.at(-1).id, 'camera_back');

// Right: the whole picture against the right edge.
assert.deepEqual(cameraPlacement('avm360', 'direita'), { variant: 'birdseye', x: 1220, y: 0, width: 700, height: 720 });
assert.deepEqual(cameraPlacement('principal', 'direita'), { variant: 'camera', x: 1120, y: 88, width: 800, height: 545 });
assert.deepEqual(cameraPlacement('ambas', 'direita'), { variant: 'full', x: 1120, y: 196, width: 800, height: 328 });

// Centred: the map's area, for every camera.
const bare = mapArea({ top: 0, bottom: 0 }, false);
assert.deepEqual(bare, { x: 0, y: 0, width: 1920, height: 720 });
assert.deepEqual(mapArea({ top: 95, bottom: 60 }, false), { x: 0, y: 95, width: 1920, height: 565 });
assert.deepEqual(mapArea({ top: 0, bottom: 0 }, true), { x: 0, y: 0, width: 1498, height: 720 });
for (const [source, variant] of [['avm360', 'birdseye'], ['principal', 'camera'], ['ambas', 'full']]) {
    assert.deepEqual(cameraPlacement(source, 'centro', bare), { variant, ...bare });
}

// Same line as the app's map beside the car's card.
const host = fs.readFileSync(new URL('../../app/src/main/java/br/com/redesurftank/havalshisuku/projectors/AaClusterVideoHost.kt', import.meta.url), 'utf8');
const panel = Number(host.match(/PANEL_WIDTH = (\d+)/)[1]);
const share = Number(host.match(/NATIVE_CARD_LEFT = \(PANEL_WIDTH \* ([\d.]+)f\)/)[1]);
const fade = Number(host.match(/CARD_EDGE_FADE_WIDTH = (\d+)/)[1]);
assert.equal(NATIVE_CARD_MAP_RIGHT, Math.trunc(panel * share) + fade);

// "Sempre visível" is skipped unless centred.
assert.equal(stepOption('camera_over_map', 1, 'direita'), 'camera_back');
assert.equal(stepOption('camera_over_map', 1, 'centro'), 'camera_always');
assert.equal(stepOption('camera_source', -1, 'direita'), 'camera_back');
assert.equal(nextValue(CAMERA_OPTIONS[0], 'principal'), 'ambas');
assert.equal(nextValue(CAMERA_OPTIONS[0], 'ambas'), 'avm360');

const base = {
    cardId: 1, screen: 'main_menu', focusedMenuItem: 'option_camera', clusterEnabled: true,
    warning: false, position: 'direita', always: 'nao', overMap: 'nao', projection: false
};
const view = (patch) => cameraView({ ...base, ...patch });

assert.equal(view({}).show, true);
assert.equal(view({}).blocksMap, false);
assert.equal(view({ focusedMenuItem: 'option_7' }).show, false);
assert.equal(view({ cardId: 0 }).show, false);
assert.equal(view({ cardId: 3, screen: 'aircon' }).show, false);
assert.equal(view({ warning: true }).wanted, false);
assert.equal(view({ clusterEnabled: false }).wanted, false);

// Map and camera are exclusive.
assert.deepEqual([view({ projection: true }).show, view({ projection: true }).hiddenByMap], [false, true]);
assert.deepEqual([view({ overMap: 'sim', projection: true }).show, view({ overMap: 'sim' }).blocksMap], [true, true]);
// Leaving the menu gives the map back.
assert.equal(view({ overMap: 'sim', focusedMenuItem: 'option_info' }).blocksMap, false);

// Pinned only when centred.
const pinned = { position: 'centro', always: 'sim', focusedMenuItem: 'option_7' };
assert.equal(view(pinned).show, true);
assert.equal(view({ ...pinned, cardId: 3, screen: 'aircon' }).show, true);
assert.equal(view({ ...pinned, cardId: 0 }).show, true);
assert.equal(view({ ...pinned, warning: true }).show, false);
assert.equal(view({ ...pinned, position: 'direita' }).show, false);

console.log('minimalist camera: ok');
