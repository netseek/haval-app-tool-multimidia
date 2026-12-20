"""Smoke test the exact offline OTA package using Chrome and a minimal host."""
from pathlib import Path
from xml.etree import ElementTree

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent
package = root.parents[2] / "Themes/v1.0/VectorGT"
for asset in ("theme.xml", "thumbnail.png"):
    assert (root / asset).read_bytes() == (package / asset).read_bytes()
assert (root / "dist/app.html").read_bytes() == (package / "app.html").read_bytes()
profiles = ElementTree.parse(package / "theme.xml").findtext(".//options").split(", ")

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(viewport={"width": 1920, "height": 720}, offline=True)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script("""
        window.Android = {
            setAppDefaultDimensions: (...args) => { window.projectedBounds = args; },
            getAvailableKeys: () => '["car.basic.vehicle_speed"]',
            getPreference: (key, fallback) => fallback,
            savePreference: (key, value) => { window.saved = [key, value]; },
            subscribe: keys => { window.subscribed = JSON.parse(keys); },
            unsubscribe: keys => { window.unsubscribed = JSON.parse(keys); }
        };
    """)
    page.goto((package / "app.html").as_uri())
    run = page.evaluate

    def frame():
        run("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))")

    frame()
    rect = ElementTree.parse(package / "theme.xml").find("AppDefaultPosition")
    bounds = [int(rect.findtext(k)) for k in ("x","y","width","height")]
    assert run("projectedBounds") == bounds == [240,90,1440,540]
    assert ElementTree.parse(package / "theme.xml").find("TurnByTurn").get("owner") == "theme"
    assert not errors, errors
    run("document.fonts.ready")
    assert run("document.fonts.check('140px Vector')")
    assert run("""() => {
        const reserved = [[238,315,342,375],[225,475,315,565],[330,445,430,545]];
        return [...document.querySelectorAll('.velocity .number,.velocity .tick,.velocity .sheen ellipse,.g20-speed strong')]
            .every(node => {
                const r = node.getBoundingClientRect();
                return reserved.every(([x,y,x2,y2]) =>
                    r.right < x || r.left > x2 || r.bottom < y || r.top > y2);
            });
    }""")
    # A diagonal blade can pass beside an OEM sign inside its bounding rectangle.
    # Sample the actual SVG fill at each pixel along the reserved perimeter.
    assert run("""() => {
        const panes = [...document.querySelectorAll('.velocity .pane,.velocity .track,.velocity .meter')];
        if (panes.length !== 5 || new Set(panes.map(p => p.getAttribute('d'))).size !== 5) return false;
        // The gauges are mirrored. Use local coordinates for both sides.
        panes.push(document.querySelector('.velocity .rim'));
        const point = panes[0].ownerSVGElement.createSVGPoint();
        for (const [x,y,w,h,behindGlass] of [[238,315,104,60],[225,475,90,90,true],[330,445,100,100,true],
                [0,396,62,78], [330,50,163,78], [116,164,53,62], [0,245,68,60]]) {
            for (let row = y; row <= y+h; row++) {
                point.y = row;
                for (let col = x; col <= x+w; col += row === y || row === y+h ? 1 : w) {
                    point.x = col;
                    // Only the glass may pass behind the fixed sign and ESP.
                    if (panes.some(p => !(behindGlass && p.matches('.pane')) &&
                        p.isPointInFill(point))) return false;
                }
            }
        }
        return true;
    }""")
    # The pump and plug must clear the amber lamp, including its lower margin.
    for icon in page.locator(".side-gauge g").all():
        assert icon.bounding_box()["y"] >= 480
    # Measure the lower slope on the actual paths, including the inactive modes.
    assert run("""() => {
        const paths = document.querySelectorAll('.velocity .track,.velocity .meter');
        return [...paths].every(p => {
            const a = p.getPointAtLength(1), b = p.getPointAtLength(60);
            return Math.abs((b.x-a.x)/(b.y-a.y) - 128/275) < .002;
        });
    }""")
    # All modes widen toward the foot, with the inside edge leaning
    # farther outward than the edge beside ESP. Caps lean the other way.
    assert run("""() => {
        const panes = [...document.querySelectorAll('.velocity .pane')];
        return panes.every((el,i) => {
            const path = el.getAttribute('d');
            const [foot, bottom, left, top, right, inner] = path.match(/[0-9.]+/g).map(Number);
            const roof = document.querySelectorAll('#inset-' + i + ' path')[1];
            const [low, y1, high, y2, corner, topY, anchor, tip] = roof.getAttribute('d').match(/[0-9.]+/g).map(Number);
            return Math.abs((foot-left)/(bottom-top) - 128/275) < .001
                && Math.abs((high-low)/(y1-y2) - 240/191) < .001
                && foot < 325 && bottom === 624 && inner - right > foot - left
                && (inner - right)/(bottom - top) > .60 && corner >= 525
                && (anchor - tip)/(y1 - topY) > 1.5;
        });
    }""")
    assert "app.preferences.vectorGTProfile" in run("subscribed")
    assert "app.preferences.vectorGTOdometer" in run("subscribed")
    clock = page.locator("#g20-clock")
    odometer = page.locator(".g20-odometer")

    def check_notch(show_km):
        assert odometer.is_visible() == show_km
        assert clock.is_visible()
        field = odometer if show_km else clock
        box = field.bounding_box()
        assert box["x"] + box["width"] / 2 == 960
        assert 640 <= box["y"] and box["y"] + box["height"] <= 720
        if show_km:
            assert clock.bounding_box()["x"] < 600

    check_notch(False)  # No telemetry yet.
    run("onDataChanged('car.basic.total_odometer', 0)")
    frame()
    check_notch(True)
    run("onDataChanged('app.preferences.vectorGTOdometer', 'false')")
    frame()
    check_notch(False)
    run("control('enableOdometer', false); onDataChanged('app.preferences.vectorGTOdometer', true)")
    frame()
    check_notch(False)
    run("control('enableOdometer', true); onDataChanged('car.basic.total_odometer', 999999)")
    frame()
    check_notch(True)
    assert page.locator("#g20-odometer").inner_text() == "999999"
    for selector in ["#g20-mode", "#g20-propulsion"]:
        box = page.locator(selector).bounding_box()
        assert box["y"] >= 630 and box["y"] + box["height"] < 700
        assert 560 <= box["x"] and box["x"] + box["width"] <= 1360
    assert "car.basic.vehicle_speed" in run("subscribed")
    assert page.locator("#g20-speed").inner_text() == "--"
    def nav(data):
        run("d => onDataChanged('app.navigation.directions',JSON.stringify(d))", data)
    def radar(data):
        run("d => onDataChanged('app.navigation.radar',JSON.stringify(d))", data)
    route = page.locator("#g20-tbt")
    nav(dict(active=True, turn="TURN_LEFT", street="Av. Brasil", distance="210 m"))
    page.wait_for_timeout(550)
    assert run("""() => getComputedStyle(document.querySelector('.sill')).clipPath.includes('lane-window')""")
    assert odometer.bounding_box()["y"] >= 670
    assert route.is_visible() and route.locator(".vector-turn g").get_attribute("transform")
    assert route.bounding_box()["y"] >= 64 and route.bounding_box()["y"] + route.bounding_box()["height"] < 195
    nav(dict(active=True, turn="KEEP_RIGHT", lanes=[[dict(s=1,h=True)],[dict(s=5,h=False)]]))
    assert route.locator(".dashboard-tbt-lane").count() == 2
    assert route.locator(".dashboard-tbt-lanes").bounding_box()["y"] >= 185
    assert route.locator(".vector-turn g").get_attribute("transform") is None
    nav(dict(active=True, turn="ROUNDABOUT", turn_angle=90, exit_number=2))
    assert route.locator(".dashboard-tbt-exit").inner_text() == "2"
    nav(dict(active=True, street="Sem manobra", distance="300 m"))
    assert route.locator(".dashboard-tbt-glyph").is_hidden()
    radar(dict(active=True, limit_kmh=60, distance_m=120, over=True))
    assert route.locator(".dashboard-tbt-radar-sign").is_visible()
    radar(dict(active=False))
    assert route.locator(".dashboard-tbt-glyph").is_hidden()
    nav(dict(active=False))
    page.wait_for_timeout(350)
    assert route.is_hidden()
    assert page.locator("#g20-menu").is_hidden()
    assert page.locator(".power .side-gauge").is_visible()
    assert page.locator(".velocity .side-gauge").is_visible()
    assert page.locator(".g20-lens").is_visible()
    assert page.locator(".power .rim").is_visible()
    assert page.locator(".native-lip").is_visible()
    assert page.locator(".power .live").is_hidden()
    assert page.locator(".power .number").first.is_hidden()
    assert page.locator("#vector-power").is_visible()
    assert run("G20Colors.PALETTES.map(p => p.name)") == profiles
    run("""() => {
        onCardChanged(1);
        onDataChanged("car.basic.vehicle_speed", 111);
        onDataChanged("car.ev_info.power_battery_voltage", 400);
        onDataChanged("car.ev_info.cur_charge_current", -60);
        onDataChanged("car.drive_setting.drive_mode", 2);
    }""")
    frame()
    assert page.locator("#g20-speed").inner_text() == "118"
    assert page.locator(".g20-lens").is_hidden()
    assert page.locator(".native-lip").is_hidden()
    assert page.locator(".power .live").is_visible()
    assert page.locator(".vector-car").count() == 0
    # Sweep both pointers through the quadratic corner. The top of each
    # active fill must meet the point of its needle on every sample.
    for speed in range(98, 129, 2):
        run("""speed => {
            onDataChanged("car.basic.vehicle_speed", speed);
            onDataChanged("car.ev_info.cur_charge_current", (speed - 52) * 2.5);
        }""", speed)
        frame()
        assert run("""() => [...document.querySelectorAll('.cursor')].every(cursor => {
            const tip = cursor.getPointAtLength(0);
            const fill = cursor.parentNode.querySelector('.live');
            const track = cursor.parentNode.querySelector('.track');
            const sample = cursor.ownerSVGElement.createSVGPoint();
            sample.x = tip.x + 36;
            sample.y = tip.y + 1;
            return track.isPointInFill(sample) && fill.isPointInFill(sample)
                && Math.abs(fill.getBBox().y - tip.y) < 0.2;
        })"""), speed
    run("onDataChanged('car.basic.vehicle_speed',111); onDataChanged('car.ev_info.cur_charge_current',-60)")
    frame()
    run("""() => {
        onDataChanged("car.ev_info.fuel_mode_remain_odometer", 1250);
        onDataChanged("car.ev_info.electric_mode_remain_odometer", 108);
    }""")
    for pct in [0, 25, 50, 100, None]:
        run("""pct => {
            onDataChanged("car.basic.remain_fuel_percentage", pct);
            onDataChanged("car.ev_info.cur_battery_power_percentage", pct);
        }""", pct)
        frame()
        for side in ["velocity", "power"]:
            group = page.locator("." + side + " .side-gauge")
            assert group.is_visible()
            ratio = group.evaluate("""e => e.querySelector('.level').getBBox().height /
                e.querySelector('.meter').getBBox().height""")
            assert abs(ratio - (pct or 0)/100) < .001
    for side, expected in [("fuel", "1250"), ("battery", "108")]:
        label = page.locator(".g20-level-" + side)
        assert label.locator("em").inner_text() == expected
        pct_box = label.locator("b").bounding_box()
        km_box = label.locator("span").bounding_box()
        assert km_box["y"] == pct_box["y"] + pct_box["height"]
        assert km_box["x"] - pct_box["x"] == (18 if side == "fuel" else -18)
    assert page.locator(".velocity .sheen").is_visible()
    assert page.locator(".horizon").is_visible()
    assert run("""() => {
        const marks = [...document.querySelectorAll('.velocity .number')];
        return marks.slice(1).every((node, i) => {
            const prev = marks[i].getBoundingClientRect(), next = node.getBoundingClientRect();
            return next.bottom < prev.top || next.left > prev.right;
        });
    }""")
    def settle():
        page.wait_for_function("!document.querySelector('#g20').hasAttribute('data-sweep')")
        frame()

    def project(enabled):
        run("v => control('aaClusterInDash', v)", enabled)
        frame()

    def sweep(direction):
        assert run("""direction => {
            const root = document.querySelector('#g20');
            const times = side => [...root.querySelectorAll('.' + side + ' .main-cell')].map(cell =>
                parseFloat(getComputedStyle(cell,'::before').animationDelay));
            const delays = times('left');
            return root.dataset.sweep === direction && delays.length === 10 &&
                delays.every((d,i) => !i || (direction === 'open' ? d < delays[i-1] : d > delays[i-1])) &&
                JSON.stringify(delays) === JSON.stringify(times('right')) &&
                document.getAnimations().some(a => a.animationName === 'facet-pass' &&
                    a.effect.getTiming().duration === 300) &&
                Math.abs(Math.abs(delays[1] - delays[0]) - .045) < .001;
        }""", direction)

    project(True)
    sweep("open")
    settle()
    assert page.locator(".horizon").is_hidden()
    assert page.locator(".glass-flare").first.is_hidden()
    assert page.locator(".velocity .sheen").is_hidden()
    assert run("document.getAnimations().every(a => a.animationName !== 'facet-pulse')")
    project(False)
    sweep("close")
    settle()
    assert page.locator(".velocity .sheen").is_visible()
    assert page.locator(".glass-flare").first.is_visible()
    # A second session ending must not close a still-active map.
    project(True)
    run("control('appInDash', true)")
    project(False)
    assert run("document.querySelector('#g20').classList.contains('is-projecting')")
    run("control('appInDash', false)")
    frame()
    sweep("close")
    run("control('warningActive', true)")
    frame()
    assert page.locator("#g20").get_attribute("data-sweep") is None
    run("control('warningActive', false)")
    frame()
    dial = page.locator("#drive-reading")
    gear = page.locator("#g20-gear")
    assert dial.is_visible() and gear.bounding_box()["y"] < 100
    assert dial.locator("strong").inner_text() == "0,0"
    assert dial.locator("small").inner_text() == "REGEN 24 kW"
    for cmd, clear in [("onCardChanged(0)", "onCardChanged(1)"),
                       ("control('warningActive',true)", "control('warningActive',false)"),
                       ("control('aaClusterInDash',true)", "control('aaClusterInDash',false)")]:
        run(cmd)
        frame()
        assert dial.is_hidden() and gear.is_visible()
        run(clear)
        frame()
        assert dial.is_visible()
    settle()
    assert page.locator("#vector-power small").text_content() == "-24 kW"
    assert page.locator("#vector-power b").text_content() == "-48%"
    assert run("""['::before','::after'].every(part => getComputedStyle(
        document.querySelector('.g20-menu-head h2'),part).content !== 'none')""")
    assert page.locator(".g20-metric-kw b").inner_text() == "-48%"
    assert page.locator(".power .number").all_text_contents() == ["0","25","50","75","100%"]
    assert run("[-60,-50,-25,0,70,140,180,null].map(G20Gauges.percent)") == [-100,-100,-50,0,50,100,100,None]
    assert page.locator(".power .charging").get_attribute("d")
    assert page.locator("#g20").get_attribute("data-drive") == "ECO"
    assert page.locator(".edge").first.evaluate("e => getComputedStyle(e).stroke") == "rgb(154, 255, 180)"
    # Active insets reach the footer. The same paths clip the moving lights.
    assert run("""() => [...document.querySelectorAll('.velocity .pane')].every((el, i) =>
        el.getBBox().y + el.getBBox().height > 623 &&
        el.getAttribute('d') === document.querySelector('#inset-' + i + ' path').getAttribute('d'))""")
    def check_fade(mode):
        assert run("""mode => [...document.querySelectorAll('.sheen,.glass-flare')].every(
            el => getComputedStyle(el).maskImage.includes('#inset-fade-' + mode))""", mode)

        assert run("""() => {
            const [a,b] = document.querySelectorAll('.sheen');
            const left = [...document.querySelectorAll('.glass-flare.left .facet')];
            const right = document.querySelectorAll('.glass-flare.right .facet');
            return a.innerHTML === b.innerHTML && left.length === right.length && left.every((l,i) => {
                const r = right[i], x = getComputedStyle(l,'::before'), y = getComputedStyle(r,'::before');
                return l.className === r.className && l.style.cssText === r.style.cssText &&
                    getComputedStyle(l).opacity === '1' && getComputedStyle(r).opacity === '1' &&
                    x.backgroundImage === y.backgroundImage && Math.abs(+x.opacity - +y.opacity) < .005;
            });
        }""")

    check_fade(2)

    def pulse_count():
        return run("document.getAnimations().filter(a => a.animationName === 'facet-pulse').length")

    assert pulse_count() == 38
    assert run("""() => {
        const pulses = document.getAnimations().filter(a => a.animationName === 'facet-pulse');
        return new Set(pulses.map(a => a.effect.getTiming().duration)).size > 10 &&
            new Set(pulses.map(a => a.effect.getTiming().delay)).size > 10;
    }""")
    page.emulate_media(reduced_motion="reduce")
    frame()
    project(True)
    assert page.locator(".velocity .sheen").is_hidden()
    assert page.locator("#g20").get_attribute("data-sweep") is None
    project(False)
    assert run("document.getAnimations().every(a => a.animationName !== 'facet-pulse')")
    page.emulate_media(reduced_motion="no-preference")
    frame()
    # Test the commanded styles, independent of compositor timing.
    flare = page.locator(".glass-flare.left")
    assert page.locator(".velocity .eco-cut").is_visible()
    assert page.locator(".velocity .sport-cut").is_hidden()
    load = page.locator(".glass-flare.right")
    def peak(side):
        return side.evaluate("""e => Math.max(...Array.from(e.querySelectorAll('.facet'),
            cell => Number(cell.dataset.light || 0)))""")

    def halo_time(side):
        return side.evaluate("e => getComputedStyle(e.querySelector('.facet'), '::after').transitionDuration")

    assert halo_time(load) == "0.42s, 0.34s"
    assert not flare.evaluate("e => e.classList.contains('returning')")
    assert load.evaluate("e => e.classList.contains('returning')")
    assert run("""() => {
        const halo = side => getComputedStyle(document.querySelector('.glass-flare.' + side + ' .facet'), '::after');
        return halo('left').backgroundImage !== halo('right').backgroundImage;
    }""")
    assert peak(load) == 4
    assert load.evaluate("e => getComputedStyle(e).mixBlendMode") == "screen"
    assert load.locator(".main-cell").nth(6).get_attribute("data-light") == "4"
    def check_units():
        assert run("""() => [...document.querySelectorAll('[data-page="power"] .g20-metric')].every(metric => {
            const center = selector => {
                const box = metric.querySelector(selector).getBoundingClientRect();
                return box.top + box.height / 2;
            };
            return Math.abs(center('strong') - center('span')) < 0.5;
        })""")
    check_units()
    hint = page.locator("#ev-hint")
    for propulsion, speed, amps, cue in [
        (3, 80, 39, "leaf"), (3, 80, 40, "lift"), (3, 80, 49, "lift"),
        (3, 80, 50, "lift"), (3, 80, 46, "lift"), (3, 80, 39, "lift"), (3, 80, 38, "leaf"),
        (3, 80, -10, None), (3, 9, 30, None), (3, 80, None, None),
        (1, 80, 30, None), (0, 80, 60, None)
    ]:
        run("""([propulsion, speed, amps]) => {
            onDataChanged("car.ev_setting.power_model_config", propulsion);
            onDataChanged("car.basic.vehicle_speed", speed);
            onDataChanged("car.ev_info.cur_charge_current", amps);
        }""", [propulsion, speed, amps])
        frame()
        assert hint.get_attribute("data-hint") == cue and hint.is_visible() == bool(cue), (propulsion, speed, amps)
        if cue:
            assert hint.locator(".ev-" + cue).is_visible()
            box = hint.bounding_box()
            assert abs(box["x"] + box["width"] / 2 - 960) < .5 and box["y"] > 420
    # 400 V at 40 A is 16 kW. At 80 km/h that is exactly 20 kWh/100 km.
    for speed, amps, green in [(80, 39, True), (80, 40, False), (80, 41, False),
                               (80, -10, False), (5, 1, False), (80, None, False)]:
        run("""([speed, amps]) => {
            onDataChanged("car.basic.vehicle_speed", speed);
            onDataChanged("car.ev_info.cur_charge_current", amps);
        }""", [speed, amps])
        frame()
        assert run("document.querySelector('#g20').classList.contains('efficient')") == green
        expected = "--" if speed < 10 or amps is None else str(max(0, amps) * 40 / speed).replace(".", ",")
        assert dial.locator("strong").inner_text() == expected
    run("onDataChanged('car.drive_setting.drive_mode', 1); onDataChanged('car.basic.vehicle_speed', 0)")
    frame()
    check_fade(1)
    check_units()
    assert dial.locator("small").text_content() == ""
    assert pulse_count() == 36
    assert page.locator(".velocity .sport-cut").is_visible()
    assert page.locator(".velocity .eco-cut").is_hidden()
    assert peak(flare) == 0
    run("onDataChanged('car.ev_info.cur_charge_current', 0)")
    page.wait_for_timeout(150)
    run("onDataChanged('car.basic.vehicle_speed', 12)")
    frame()
    assert peak(flare) == 6
    assert peak(load) == 0
    assert halo_time(flare) == "0.165s, 0.135s"
    assert page.locator('.glass-flare.left .sport-cut[data-light="6"],.glass-flare.left .sport-cut[data-light="5"]').count() == 2
    assert page.locator('.glass-flare.right [data-light]:not([data-light="0"])').count() == 0
    # Changing battery flow must not cancel or redirect a speed pulse.
    run("onDataChanged('car.ev_info.cur_charge_current', -60)")
    frame()
    assert load.evaluate("e => e.classList.contains('returning')")
    assert flare.evaluate("e => !e.classList.contains('returning')")
    page.wait_for_timeout(550)
    assert peak(load) == 4
    assert peak(flare) == 0
    run("onDataChanged('car.ev_info.cur_charge_current', 0)")
    frame()
    assert peak(load) == 0
    run("onDataChanged('car.ev_info.cur_charge_current', 210)")
    frame()
    assert peak(flare) > 0
    baseline = peak(load)
    run("onDataChanged('car.basic.engine_speed', 4600)")
    frame()
    assert peak(load) > baseline
    assert dial.locator("strong").inner_text() == "60"
    assert dial.locator("small").inner_text() == "4600 rpm"
    run("onDataChanged('car.basic.engine_speed', 0)")
    frame()
    assert dial.locator("small").text_content() == ""
    assert load.evaluate("""el => {
        const cells = [...el.querySelectorAll('.main-cell')].sort((a,b) =>
            Number(a.dataset.light || 0) - Number(b.dataset.light || 0));
        const spread = cell => Number(getComputedStyle(cell).getPropertyValue('--spread'));
        return spread(cells.at(-1)) > spread(cells[0]);
    }""")
    run("onDataChanged('car.drive_setting.drive_mode', 0)")
    frame()
    assert peak(flare) == 0
    assert load.evaluate("e => !e.classList.contains('returning')")
    check_fade(0)
    assert dial.is_hidden()
    page.wait_for_function("document.querySelector('#g20-gear').getAnimations().length === 0")
    assert page.locator(".g20-speed strong").bounding_box()["y"] == gear.bounding_box()["y"]
    assert pulse_count() == 22
    assert page.locator('.glass-flare.right .main-cell[data-light="2"]').count() > 0
    # Stable kW and small fluctuations should cause no new style writes.
    run("""() => {
        window.writes = 0;
        window.probe = new MutationObserver(records => window.writes += records.length);
        document.querySelectorAll('.glass-flare,.glass-flare .facet').forEach(el => probe.observe(el, {attributes:true}));
    }""")
    for amps in [209, 211, 210]:
        run("amps => onDataChanged('car.ev_info.cur_charge_current', amps)", amps)
        frame()
    assert run("probe.disconnect(); window.writes") == 0
    run("onDataChanged('car.ev_info.cur_charge_current', null); onDataChanged('car.basic.vehicle_speed', null)")
    frame()
    assert peak(flare) == 0
    run("onDataChanged('car.basic.vehicle_speed', 111); onDataChanged('car.drive_setting.drive_mode', 0)")
    frame()
    assert page.locator(".velocity .sport-cut").is_hidden()
    assert page.locator(".velocity .eco-cut").is_hidden()
    for section in ["power", "trip", "tires", "vehicle", "look"]:
        if section != "power":
            page.wait_for_timeout(65)  # Wheel events within 50 ms are debounced.
            run("onKeyEvent('DOWN')")
            frame()
        assert page.locator(f'[data-page="{section}"]').is_visible(), section
        if section == "tires":
            assert page.locator(".vector-pager span").all_text_contents() == ["Potência", "Viagem", "Pneus", "Veículo", "Aparência"]
            car = page.locator(".g20-tires")
            def car_image():
                return car.evaluate("el => getComputedStyle(el,'::before').backgroundImage")
            h6 = car_image()
            assert "data:image/webp;base64," in h6
            run("control('vectorGTCar','H6 GT')")
            frame()
            assert "data:image/webp;base64," in car_image() and h6 != car_image()
            assert car.evaluate("el => getComputedStyle(el,'::before').opacity") == "0.74"
    for key, expected in [("DOWN",["Veículo","Aparência","Entorno","Potência","Viagem"]),
                          ("UP",["Pneus","Veículo","Aparência","Entorno","Potência"])]:
        page.wait_for_timeout(70)
        run("onKeyEvent", key)
        frame()
        assert page.locator(".vector-pager span").all_text_contents() == expected
        if key == "DOWN":
            assert page.locator("#g20.oem-view").count() == 1
            assert run("""() => getComputedStyle(document.querySelector('#g20')).backgroundImage === 'none'""")
            assert page.locator('#g20-menu section:visible').count() == 0
            assert page.locator('#g20-menu footer').is_hidden()
            run("onCardChanged(3)")
            frame()
            assert page.locator("#g20.oem-view").count() == 0
            run("onCardChanged(1)")
            frame()
            assert page.locator("#g20.oem-view").count() == 1
    assert page.locator("#g20.oem-view").count() == 0
    pager = page.locator(".vector-pager")
    page.wait_for_timeout(350)
    assert pager.is_visible()
    assert pager.evaluate("el => getComputedStyle(el).opacity") == "1"
    assert pager.evaluate("""el => {
        const slots = [...el.querySelectorAll("span")];
        const boxes = slots.map(s => s.getBoundingClientRect());
        return boxes.every((b,i) => b.y === boxes[0].y && (!i || b.x >= boxes[i-1].right - .1))
            && Number(getComputedStyle(slots[0]).opacity) < Number(getComputedStyle(slots[1]).opacity);
    }""")
    assert page.locator('[data-page="look"] .is-active b').is_hidden()
    assert page.locator('.g20-swatch').evaluate_all("""items => new Set(items.map(
        i => getComputedStyle(i, '::after').animationDelay)).size""") == 5
    pager.wait_for(state="hidden", timeout=4000)
    for key in ["ENTER", "DOWN", "ENTER"]:
        page.wait_for_timeout(65)
        run("onKeyEvent", key)
    frame()
    assert run("saved") == ["vectorGTProfile", "Reduzido"]
    assert page.locator(".number").first.is_hidden()
    assert flare.is_hidden() and load.is_hidden()
    assert run("document.getAnimations().every(a => a.animationName !== 'facet-pulse')")
    assert page.locator(".velocity .sheen").is_hidden()
    run("onCardChanged(3)")
    frame()
    assert page.locator('[data-page="ac"]').is_visible()
    run("control('warningActive', true)")
    frame()
    assert page.locator("#g20-menu").is_hidden()
    assert page.locator(".power .wing").is_hidden()
    assert page.locator(".power .side-gauge").is_hidden()
    assert page.locator("#g20-battery").is_visible()
    run("onCardChanged(0)")
    frame()
    assert page.locator(".power .rim").is_hidden()
    assert page.locator(".right-sill").evaluate("e => getComputedStyle(e).clipPath") != "none"
    assert page.locator(".g20-lens").bounding_box()["width"] <= 342
    run("control('warningActive', false)")
    frame()
    assert page.locator(".power .rim").is_visible()
    assert page.locator(".g20-lens").bounding_box()["width"] > 342
    assert page.locator("#vector-power").is_visible()
    run("onCardChanged(1)")
    run("control('warningActive', false); control('aaClusterInDash', true)")
    frame()
    assert page.locator("#g20-menu").is_visible()
    assert run("document.querySelector('#g20').classList.contains('is-projecting')")
    def centre(selector):
        box = page.locator(selector).bounding_box()
        return box["x"] + box["width"] / 2
    assert centre("#g20-menu") == 1498 and centre("#g20-gear") == 1440
    delta = abs(centre(".g20-speed strong") - centre(".g20-speed > span"))
    assert delta < .5, delta
    assert page.locator(".g20-speed > span").bounding_box()["y"] > 370
    run("""() => {
        onDataChanged("car.ev_setting.power_model_config", 3);
        onDataChanged("car.ev_info.cur_charge_current", 20);
        onCardChanged(3);
    }""")
    frame()
    aux = page.locator("#vector-power").bounding_box()
    assert centre("#vector-power") == centre("#g20-gear")
    assert aux["y"] >= 80 and aux["y"] + aux["height"] < 118 and aux["x"] + aux["width"] < 1538
    assert hint.is_hidden()
    run("onDataChanged('car.drive_setting.drive_mode', 2)")
    frame()
    assert hint.bounding_box()["y"] >= 650
    assert page.locator('[data-page="ac"]').is_visible()
    run("control('clusterEnabled', false)")
    assert run("getComputedStyle(document.documentElement).opacity") == "0"
    run("control('clusterEnabled', true); cleanup(); cleanup(); onDataChanged('car.basic.vehicle_speed', 10)")
    frame()
    assert run("subscribed") == run("unsubscribed")
    assert flare.is_hidden() and load.is_hidden()
    assert run("document.getAnimations().every(a => a.animationName !== 'facet-pulse')")
    assert page.locator("#g20-speed").inner_text() == "118"
    assert not errors, errors
    for owner in ("host", "none"):
        other = browser.new_page(offline=True)
        other.add_init_script("""window.Android={getTurnByTurnHost:()=>JSON.stringify({owner:'%s'})}""" % owner)
        other.goto((package / "app.html").as_uri())
        other.evaluate("onDataChanged('app.navigation.directions',{active:true,turn:'TURN_LEFT'})")
        assert other.locator(".dashboard-tbt-strip").count() == 0
        other.close()
    browser.close()
print("VectorGT offline package, telemetry, profiles, cards, warning and cleanup passed")
