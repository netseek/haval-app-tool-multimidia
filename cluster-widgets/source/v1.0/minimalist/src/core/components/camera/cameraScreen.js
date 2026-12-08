import { getState, setState, subscribe } from '../../state.js';
import { div, span } from '../../../../../shared/utils/createElement.js';
import { loadPrefIn, savePref } from '../../../../../shared/utils/preferences.js';
import {
    CAMERA_OPTIONS, cameraPlacement, cameraView, isOptionEnabled, mapArea, nextValue, stepOption
} from './cameraLogic.js';

// Scrolling past "Câmera" in the menu must not stop and restart the map.
const MAP_BLOCK_SETTLE_MS = 1200;

const STATE_KEYS = [
    'cardId', 'screen', 'focusedMenuItem', 'menuFocusArea', 'clusterEnabled', 'warningActive',
    'warningDismissed', 'cameraSource', 'cameraPosition', 'cameraOverMap', 'cameraAlways',
    'cameraConfigFocus', 'clusterCameraState', 'projectionMirrorInDash', 'carPlayInDash',
    'aaClusterInDash', 'carPlayClusterInDash', 'projectionPreparingD3',
    // What moves the theme's bars, and with them the map's area.
    'topBarVisibility', 'bottomBarVisibility', 'mapInDash', 'appInDash'
];

const hostCamera = () =>
    typeof window.Android?.setClusterCamera === 'function' ? window.Android : null;

/** The camera under the theme exists from bridge 1.0.4; the simulator fakes it. */
export function isCameraSupported() {
    return !!hostCamera() || process.env.NODE_ENV === 'development';
}

function restoreSettings() {
    CAMERA_OPTIONS.filter((o) => o.stateKey).forEach((o) => {
        setState(o.stateKey, loadPrefIn(o.stateKey, o.values, o.values[0]));
    });
}

/**
 * The native camera sits UNDER the WebView, so the theme only leaves a hole for it and draws
 * around and on top: the fade (backdrop, in the mask layer) and the texts and config menu
 * (element, above the dashboard). [getInsets] returns the {top, bottom} the theme's bars take.
 */
export function createCameraScreen(getInsets) {
    restoreSettings();
    setState('cameraConfigFocus', CAMERA_OPTIONS[0].id);

    const ramp = div({ className: 'camera-ramp' });
    const above = div({ className: 'camera-surround' });
    const below = div({ className: 'camera-surround' });
    const frame = div({ className: 'camera-frame' });
    const backdrop = div({ className: 'camera-backdrop', children: [ramp, above, below, frame] });

    const status = div({ className: 'camera-status' });
    const hint = div({
        className: 'camera-hint',
        children: [span({ className: 'camera-hint-key', children: ['OK'] }), ' para config']
    });
    const rows = CAMERA_OPTIONS.map((option) => {
        const value = span({ className: 'camera-option-value', children: [''] });
        const row = div({
            className: `camera-option ${option.stateKey ? '' : 'camera-option-back'}`,
            children: [span({ className: 'camera-option-label', children: [option.label] }), value]
        });
        return { option, row, value };
    });
    const config = div({ className: 'camera-config', children: rows.map((r) => r.row) });
    const element = div({ className: 'camera-overlay', children: [status, config, hint] });

    let sentRequest = null;
    let mapBlocked = null;
    let mapBlockTimer = null;
    let mapBlockListener = null;

    const place = (node, x, y, width, height) => {
        node.style.left = `${x}px`;
        node.style.top = `${y}px`;
        node.style.width = `${width}px`;
        node.style.height = `${height}px`;
    };

    // The theme's side fades would black out much of a centred picture: cut them out there and
    // let the backdrop draw lighter ones.
    const cutSidePanels = (hole) => {
        const left = document.querySelector('.mask-panel.left');
        const right = document.querySelector('.mask-panel.right');
        let leftClip = '';
        let rightClip = '';
        if (hole) {
            const top = `${hole.y}px`;
            const bottom = `${hole.y + hole.height}px`;
            const from = `${hole.x}px`;
            // The right panel hangs from the right edge, whatever its width in each mask mode.
            const to = `calc(100% - ${1920 - hole.x - hole.width}px)`;
            leftClip = `polygon(0 0, 100% 0, 100% ${top}, ${from} ${top}, ${from} ${bottom}, `
                + `100% ${bottom}, 100% 100%, 0 100%)`;
            rightClip = `polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 ${bottom}, ${to} ${bottom}, `
                + `${to} ${top}, 0 ${top})`;
        }
        if (left) left.style.clipPath = leftClip;
        if (right) right.style.clipPath = rightClip;
    };

    const sendRequest = (visible, p) => {
        const key = visible ? [p.variant, p.x, p.y, p.width, p.height].join(',') : 'off';
        if (key === sentRequest) return;
        sentRequest = key;
        hostCamera()?.setClusterCamera(visible, p.variant, p.x, p.y, p.width, p.height);
    };

    const applyMapBlock = (blocked) => {
        clearTimeout(mapBlockTimer);
        if (mapBlocked === null) {
            mapBlocked = blocked;
            return;
        }
        if (blocked === mapBlocked) return;
        mapBlockTimer = setTimeout(() => {
            mapBlocked = blocked;
            mapBlockListener?.(blocked);
        }, MAP_BLOCK_SETTLE_MS);
    };

    const update = () => {
        const position = getState('cameraPosition');
        const view = cameraView({
            cardId: getState('cardId'),
            screen: getState('screen'),
            focusedMenuItem: getState('focusedMenuItem'),
            clusterEnabled: getState('clusterEnabled'),
            warning: getState('warningActive') === true && getState('warningDismissed') !== true,
            position,
            always: getState('cameraAlways'),
            overMap: getState('cameraOverMap'),
            projection: ['projectionMirrorInDash', 'carPlayInDash', 'aaClusterInDash',
                'carPlayClusterInDash', 'projectionPreparingD3'].some((k) => getState(k) === true)
        });
        const centered = position === 'centro';
        const nativeCard = Number(getState('cardId')) === 0;
        const placement = cameraPlacement(getState('cameraSource'), position, mapArea(getInsets(), nativeCard));
        const { x, y, width, height } = placement;
        const focusInConfig = view.selected && getState('menuFocusArea') === 'sub';
        // Centred, the options stay on the right; with the camera on the right they are a popup.
        const configOpen = centered ? view.selected : focusInConfig;
        const hostState = hostCamera() ? getState('clusterCameraState') : 'live';

        sendRequest(view.show, placement);
        applyMapBlock(view.blocksMap);

        const app = document.getElementById('app');
        app?.classList.toggle('camera-right-active', view.show && !centered);
        app?.classList.toggle('camera-center-active', view.show && centered);

        cutSidePanels(view.show && centered ? placement : null);
        backdrop.style.display = view.show ? 'block' : 'none';
        backdrop.classList.toggle('centered', centered);
        backdrop.classList.toggle('dual', placement.variant === 'full');
        backdrop.classList.toggle('live', hostState === 'live');
        // Shade only the edges where the picture reaches the readings.
        backdrop.classList.toggle('shade-top', y === 0);
        backdrop.classList.toggle('shade-bottom', !centered || y + height >= 720);
        backdrop.classList.toggle('native-card', centered && nativeCard);
        place(ramp, x - 240, 0, 240, 720);
        place(above, x, 0, 1920 - x, y);
        place(below, x, y + height, 1920 - x, 720 - y - height);
        place(frame, x, y, width, height);

        element.style.display = view.wanted ? 'block' : 'none';
        place(element, x, y, width, height);
        element.classList.toggle('config-open', configOpen);
        element.classList.toggle('centered', centered);
        element.classList.toggle('short', height < 400);
        element.classList.toggle('over-map', view.hiddenByMap);

        let message = '';
        if (view.hiddenByMap) message = view.selected ? 'Câmera oculta pelo mapa' : '';
        else if (hostState === 'unavailable') message = 'Câmera indisponível';
        else if (hostState !== 'live') message = 'Iniciando câmera…';
        status.textContent = message;
        status.style.display = message && (centered || !configOpen) ? 'block' : 'none';
        // A pinned camera hidden by the map leaves nothing behind.
        hint.style.display = view.selected && !centered && !configOpen ? 'block' : 'none';
        config.style.display = configOpen ? 'flex' : 'none';

        const focused = getState('cameraConfigFocus');
        rows.forEach(({ option, row, value }) => {
            row.classList.toggle('focused', focusInConfig && option.id === focused);
            row.classList.toggle('disabled', !isOptionEnabled(option, position));
            if (option.stateKey) {
                const index = Math.max(0, option.values.indexOf(getState(option.stateKey)));
                value.textContent = option.labels[index];
            }
        });
    };

    const unsubscribers = STATE_KEYS.map((key) => subscribe(key, update));
    update();

    return {
        element,
        backdrop,
        /** True while the theme must not ask for the AA / CarPlay map. */
        blocksMap: () => mapBlocked === true,
        onMapBlockChange: (listener) => { mapBlockListener = listener; },
        /** ENTER on the "Câmera" menu item. */
        openConfig: () => {
            setState('cameraConfigFocus', CAMERA_OPTIONS[0].id);
            setState('menuFocusArea', 'sub');
        },
        /** Wheel keys while the config menu is open. */
        handleConfigKey: (keyName) => {
            const focused = getState('cameraConfigFocus');
            if (keyName === 'UP' || keyName === 'DOWN') {
                setState('cameraConfigFocus',
                    stepOption(focused, keyName === 'UP' ? -1 : 1, getState('cameraPosition')));
                return;
            }
            if (keyName !== 'ENTER') return;
            const option = CAMERA_OPTIONS.find((o) => o.id === focused);
            if (!option?.stateKey) {
                setState('menuFocusArea', 'main');
                return;
            }
            const value = nextValue(option, getState(option.stateKey));
            savePref(option.stateKey, value);
            setState(option.stateKey, value);
        },
        cleanup: () => {
            clearTimeout(mapBlockTimer);
            unsubscribers.forEach((unsubscribe) => unsubscribe());
            sendRequest(false, { variant: '', x: 0, y: 0, width: 0, height: 0 });
        }
    };
}
