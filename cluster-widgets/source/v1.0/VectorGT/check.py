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
    assert not errors, errors
    assert "app.preferences.vectorGTProfile" in run("subscribed")
    assert "car.basic.vehicle_speed" in run("subscribed")
    assert page.locator("#g20-speed").inner_text() == "--"
    assert page.locator("#g20-menu").is_hidden()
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
    assert page.locator("#vector-power").inner_text() == "-24 kW"
    assert page.locator(".power .charging").get_attribute("d")
    assert page.locator("#g20").get_attribute("data-drive") == "ECO"
    assert page.locator(".edge").first.evaluate("e => getComputedStyle(e).stroke") == "rgb(134, 255, 237)"
    for section in ["power", "trip", "tires", "vehicle", "look"]:
        if section != "power":
            page.wait_for_timeout(65)  # Wheel events within 50 ms are debounced.
            run("onKeyEvent('DOWN')")
            frame()
        assert page.locator(f'[data-page="{section}"]').is_visible(), section
    for key in ["ENTER", "DOWN", "ENTER"]:
        page.wait_for_timeout(65)
        run("onKeyEvent", key)
    frame()
    assert run("saved") == ["vectorGTProfile", "Reduzido"]
    assert page.locator(".number").first.is_hidden()
    run("onCardChanged(3)")
    frame()
    assert page.locator('[data-page="ac"]').is_visible()
    run("control('warningActive', true)")
    frame()
    assert page.locator("#g20-menu").is_hidden()
    assert page.locator(".power .wing").is_hidden()
    run("control('warningActive', false); control('aaClusterInDash', true)")
    frame()
    assert page.locator("#g20-menu").is_visible()
    assert run("document.querySelector('#g20').classList.contains('is-projecting')")
    run("control('clusterEnabled', false)")
    assert run("getComputedStyle(document.documentElement).opacity") == "0"
    run("control('clusterEnabled', true); cleanup(); cleanup(); onDataChanged('car.basic.vehicle_speed', 10)")
    frame()
    assert run("subscribed") == run("unsubscribed")
    assert page.locator("#g20-speed").inner_text() == "118"
    assert not errors, errors
    browser.close()
print("VectorGT offline package, telemetry, profiles, cards, warning and cleanup passed")
