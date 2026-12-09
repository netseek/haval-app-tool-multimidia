// Pure rules of the "Câmera" menu: options, geometry and when the camera is on screen.
// No DOM and no bridge here, so dev/check-minimalist-camera.mjs can run it under node.

export const CAMERA_MENU_ID = 'option_camera';

// First value of each option is its default.
export const CAMERA_OPTIONS = [
    { id: 'camera_source', label: 'Câmera', stateKey: 'cameraSource', values: ['avm360', 'principal', 'ambas'], labels: ['360°', 'Principal', 'Ambas'] },
    { id: 'camera_position', label: 'Posição', stateKey: 'cameraPosition', values: ['direita', 'centro'], labels: ['Direita', 'Centro'] },
    { id: 'camera_over_map', label: 'Sobrepor mapa', stateKey: 'cameraOverMap', values: ['nao', 'sim'], labels: ['Não', 'Sim'], onlyCentered: true },
    // What the turn-by-turn card does while the camera covers the map (only then: it is the map's
    // companion): hidden, one compact line at the top (drawn by this theme), or the usual card.
    { id: 'camera_directions', label: 'Direções', stateKey: 'cameraDirections', values: ['ocultar', 'compacto', 'padrao'], labels: ['Ocultar', 'Compacto', 'Padrão'], onlyCentered: true, onlyOverMap: true },
    { id: 'camera_always', label: 'Sempre visível', stateKey: 'cameraAlways', values: ['nao', 'sim'], labels: ['Não', 'Sim'], onlyCentered: true },
    { id: 'camera_back', label: 'Voltar' }
];

// The car composes one 1760x720 picture: a 700px top view, then the 1056px selected view.
const SOURCES = {
    avm360: { variant: 'birdseye', aspect: 700 / 720 },
    principal: { variant: 'camera', aspect: 1056 / 720 },
    // Both, side by side; the app gives each its own pane. Centred only: too small on the right.
    ambas: { variant: 'full', aspect: (700 + 1056) / 720 }
};

// A narrow column on the right, clear of the odometer above and the range and regen readings
// below. The app softens its edges (ClusterCameraHost).
const RIGHT_BOX = { x: 1360, y: 95, width: 560, height: 565 };
// The soft edges the app gives a side picture (ClusterCameraHost, GlFanout), as a share of its
// width and in px; dev/check-minimalist-camera.mjs keeps them in step.
export const SIDE_FADE_LEFT = 0.45;
export const SIDE_FADE_TOP_BOTTOM = 48;

/** How much of a side picture shows at [t] (0..1) along its left fade: the side masks' curve. */
export function sideFadeAlpha(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    if (t < 0.5725) return 0.588 * (t / 0.5725) ** 2;
    return 0.588 + 0.412 * ((t - 0.5725) / 0.4275);
}

// Where the app stops the AA / CarPlay map for the car's own card (AaClusterVideoHost:
// NATIVE_CARD_LEFT + CARD_EDGE_FADE_WIDTH); dev/check-minimalist-camera.mjs keeps them in step.
export const NATIVE_CARD_MAP_RIGHT = 1498;
export const NATIVE_CARD_FADE_WIDTH = 154;

/** The area the map takes between the theme's bars ([insets], as given to setAppDefaultDimensions). */
export function mapArea(insets) {
    return { x: 0, y: insets.top, width: 1920, height: 720 - insets.top - insets.bottom };
}

/** The whole picture, as large as [box] allows. */
function fit(aspect, box) {
    return {
        width: Math.round(Math.min(box.width, box.height * aspect)),
        height: Math.round(Math.min(box.height, box.width / aspect))
    };
}

/** The camera values on offer at [position]; other options have the same everywhere. */
export function optionValues(option, position) {
    if (option.stateKey !== 'cameraSource' || position === 'centro') return option.values;
    return option.values.filter((value) => value !== 'ambas');
}

/** What an option shows and uses: a saved "Ambas" stands for 360° while the camera is on the right. */
export function effectiveValue(option, current, position) {
    return optionValues(option, position).includes(current) ? current : option.values[0];
}

/**
 * Never cropped. Centred: the full height of the map's [area], in the middle of the cluster (the
 * theme paints black beside it). Right: against the right edge, nothing painted around it.
 * The app tells the two apart by the rectangle being centred or not.
 */
export function cameraPlacement(source, position, area) {
    const { variant, aspect } = SOURCES[effectiveValue(CAMERA_OPTIONS[0], source, position)];
    const centered = position === 'centro';
    const box = centered ? area : RIGHT_BOX;
    const { width, height } = fit(aspect, box);
    const x = centered ? box.x + Math.round((box.width - width) / 2) : box.x + box.width - width;
    const y = box.y + Math.round((box.height - height) / 2);
    return { variant, x, y, width, height };
}

export function isOptionEnabled(option, position, overMap) {
    if (option.onlyCentered && position !== 'centro') return false;
    return !option.onlyOverMap || overMap === 'sim';
}

/** Next enabled option above (-1) or below (+1), wrapping. */
export function stepOption(currentId, step, position, overMap) {
    const ids = CAMERA_OPTIONS.filter((o) => isOptionEnabled(o, position, overMap)).map((o) => o.id);
    const index = ids.indexOf(currentId);
    if (index === -1) return ids[0];
    return ids[(index + step + ids.length) % ids.length];
}

export function nextValue(option, current, position) {
    const values = optionValues(option, position);
    const index = values.indexOf(effectiveValue(option, current, position));
    return values[(index + 1) % values.length];
}

/**
 * On the right the camera always shows, over a running map too.
 * Centred it takes the map's area, so only one of them is up; "Sobrepor mapa" decides who wins:
 *  - sim: the camera does, drawn over the map;
 *  - nao: the map does, and the camera steps aside while one is on the cluster.
 * The theme stops asking for the map only while the camera is pinned ("Sempre visível"): merely
 * passing over the menu item must not stop it, since starting it again takes seconds.
 */
export function cameraView(s) {
    const selected = Number(s.cardId) === 1 && s.screen === 'main_menu' && s.focusedMenuItem === CAMERA_MENU_ID;
    const centered = s.position === 'centro';
    const pinned = centered && s.always === 'sim';
    // A warning takes the right side: a side picture goes, a centred one is cut short of it.
    const wanted = (!s.warning || centered) && s.clusterEnabled !== false && (selected || pinned);
    const hiddenByMap = wanted && centered && s.overMap !== 'sim' && !!s.projection;
    return {
        selected: selected && wanted,
        wanted,
        hiddenByMap,
        show: wanted && !hiddenByMap,
        // The camera covers the map: the turn-by-turn card follows the "Direções" option.
        coversMap: wanted && centered && s.overMap === 'sim',
        blocksMap: wanted && pinned && s.overMap === 'sim'
    };
}
