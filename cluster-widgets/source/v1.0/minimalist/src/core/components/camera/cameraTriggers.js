// What calls the camera up by itself ("Mostrar": em curvas, ponto cego). No DOM and no bridge,
// so dev/check-minimalist-camera.mjs can run it under node.

// Steering wheel degrees either side of straight: past the first it is a turn, and it stays one
// until back under the second.
export const CURVE_ON_DEG = 60;
export const CURVE_OFF_DEG = 40;
// How long the camera stays after the cause ends. It also bridges the turn light's blinking: the
// car reports the lamp, not the lever.
export const TRIGGER_HOLD_MS = 3000;

const lit = (value) => value === true || String(value).trim() === '1' || value === 'true';

/**
 * [onChange] gets ('curve' | 'blindSpot', boolean) when that cause starts, and again
 * TRIGGER_HOLD_MS after it ends.
 */
export function createCameraTriggers(onChange, timers = {
    set: (fn, ms) => setTimeout(fn, ms),
    clear: (id) => clearTimeout(id)
}) {
    const held = (name) => {
        let on = false;
        let timer = null;
        const stop = () => {
            if (timer !== null) timers.clear(timer);
            timer = null;
        };
        return {
            set: (active) => {
                if (active) {
                    stop();
                    if (!on) {
                        on = true;
                        onChange(name, true);
                    }
                } else if (on && timer === null) {
                    timer = timers.set(() => {
                        timer = null;
                        on = false;
                        onChange(name, false);
                    }, TRIGGER_HOLD_MS);
                }
            },
            cancel: stop
        };
    };

    const curve = held('curve');
    const blindSpot = held('blindSpot');
    const car = { left: false, right: false, hazard: false, turned: false };
    // The hazard lights blink both sides without anyone turning.
    const applyCurve = () => curve.set(car.turned || (!car.hazard && (car.left || car.right)));

    return {
        setTurnLight: (side, value) => {
            car[side] = lit(value);
            applyCurve();
        },
        setHazard: (value) => {
            car.hazard = lit(value);
            applyCurve();
        },
        setSteeringAngle: (value) => {
            const degrees = Math.abs(parseFloat(value));
            if (!Number.isFinite(degrees)) return;
            car.turned = degrees >= (car.turned ? CURVE_OFF_DEG : CURVE_ON_DEG);
            applyCurve();
        },
        setBlindSpot: (left, right) => blindSpot.set(lit(left) || lit(right)),
        cleanup: () => {
            curve.cancel();
            blindSpot.cancel();
        }
    };
}
