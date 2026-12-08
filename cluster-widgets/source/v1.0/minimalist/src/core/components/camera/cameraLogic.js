// Pure rules of the "Câmera" menu: options, geometry and when the camera is on screen.
// No DOM and no bridge here, so dev/check-minimalist-camera.mjs can run it under node.

export const CAMERA_MENU_ID = 'option_camera';

// First value of each option is its default.
export const CAMERA_OPTIONS = [
    { id: 'camera_source', label: 'Câmera', stateKey: 'cameraSource', values: ['avm360', 'principal', 'ambas'], labels: ['360°', 'Principal', 'Ambas'] },
    { id: 'camera_position', label: 'Posição', stateKey: 'cameraPosition', values: ['direita', 'centro'], labels: ['Direita', 'Centro'] },
    { id: 'camera_over_map', label: 'Sobrepor mapa', stateKey: 'cameraOverMap', values: ['nao', 'sim'], labels: ['Não', 'Sim'] },
    { id: 'camera_always', label: 'Sempre visível', stateKey: 'cameraAlways', values: ['nao', 'sim'], labels: ['Não', 'Sim'], onlyCentered: true },
    { id: 'camera_back', label: 'Voltar' }
];

// The car composes one 1760x720 picture: a 700px top view, then the 1056px selected view.
const SOURCES = {
    avm360: { variant: 'birdseye', aspect: 700 / 720 },
    principal: { variant: 'camera', aspect: 1056 / 720 },
    // Both, side by side; the app gives each its own pane.
    ambas: { variant: 'full', aspect: (700 + 1056) / 720 }
};

// Where the theme's right fade lives.
const RIGHT_BOX = { x: 1120, y: 0, width: 800, height: 720 };
// Where the app stops the AA / CarPlay map for the car's own card (AaClusterVideoHost:
// NATIVE_CARD_LEFT + CARD_EDGE_FADE_WIDTH); dev/check-minimalist-camera.mjs keeps them in step.
export const NATIVE_CARD_MAP_RIGHT = 1498;

/**
 * The area the map takes: full width (short of the car's card when that is up), between the
 * theme's bars. [insets] are the ones the theme gives setAppDefaultDimensions.
 */
export function mapArea(insets, nativeCard) {
    return {
        x: 0,
        y: insets.top,
        width: nativeCard ? NATIVE_CARD_MAP_RIGHT : 1920,
        height: 720 - insets.top - insets.bottom
    };
}

/**
 * Centred: the map's [area]. The app matches the width and crops top and bottom.
 * Right: the whole picture, uncropped, against the right edge.
 */
export function cameraPlacement(source, position, area) {
    const { variant, aspect } = SOURCES[source] || SOURCES.avm360;
    if (position === 'centro') return { variant, ...area };
    const box = RIGHT_BOX;
    const width = Math.round(Math.min(box.width, box.height * aspect));
    const height = Math.round(Math.min(box.height, box.width / aspect));
    const x = box.x + box.width - width;
    const y = box.y + Math.round((box.height - height) / 2);
    return { variant, x, y, width, height };
}

export function isOptionEnabled(option, position) {
    return !option.onlyCentered || position === 'centro';
}

/** Next enabled option above (-1) or below (+1), wrapping. */
export function stepOption(currentId, step, position) {
    const ids = CAMERA_OPTIONS.filter((o) => isOptionEnabled(o, position)).map((o) => o.id);
    const index = ids.indexOf(currentId);
    if (index === -1) return ids[0];
    return ids[(index + step + ids.length) % ids.length];
}

export function nextValue(option, current) {
    const index = option.values.indexOf(current);
    return option.values[(index + 1) % option.values.length];
}

/**
 * Map and camera are mutually exclusive. "Sobrepor mapa" decides who wins:
 *  - sim: the camera does, and the theme does not ask for the map meanwhile;
 *  - nao: the map does, and the camera steps aside while one is on the cluster.
 */
export function cameraView(s) {
    const selected = Number(s.cardId) === 1 && s.screen === 'main_menu' && s.focusedMenuItem === CAMERA_MENU_ID;
    const pinned = s.position === 'centro' && s.always === 'sim';
    const wanted = !s.warning && s.clusterEnabled !== false && (selected || pinned);
    const hiddenByMap = wanted && s.overMap !== 'sim' && !!s.projection;
    return {
        selected: selected && wanted,
        wanted,
        hiddenByMap,
        show: wanted && !hiddenByMap,
        blocksMap: wanted && s.overMap === 'sim'
    };
}
