"use strict";

const { sources, compare, parseRegionalCsv, parseBoundary } = globalThis.RadarCoverage;
const regions = globalThis.RadarCoverageOsm;
const imported = { df: {}, sp: {} };
const boundaries = { df: null, sp: null };
const colors = { OSM: "#006478", MapaRadar: "#78319c", SCDB: "#984900" };
const symbols = { OSM: "●", MapaRadar: "■", SCDB: "▲" };
const byId = id => document.getElementById(id);
const region = byId("region");
const reference = byId("reference");
const tolerance = byId("tolerance");
const group = byId("group");
const selection = byId("selection");
const status = byId("status");
const canvas = byId("map");
const ctx = canvas.getContext("2d");
const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

let bases;
let results;
let visible;
let selected;
let center;
let scale = 1;
let width;
let height;
let longitudeFactor;
let drag;

function updateComparison() {
    const boundary = boundaries[region.value];
    bases = { OSM: regions[region.value].map(([id, lat, lon, speed, direction]) => ({
        id: String(id), lat, lon, speed, direction, source: "OSM"
    })) };
    for (const [source, points] of Object.entries(imported[region.value])) {
        const regional = boundary ? points.filter(boundary) : points;
        if (regional.length) bases[source] = regional;
    }
    const previous = reference.value;
    const available = sources.filter(source => bases[source]);
    reference.replaceChildren(...available.map(source => new Option(source, source)));
    if (available.includes(previous)) reference.value = previous;
    const compared = available.filter(source => source !== reference.value);
    const groups = compared.length === 2 ? [["both", "Nas duas outras bases"]] : [];
    groups.push(...compared.map(source => [source, `Somente em ${source}`]));
    if (compared.length) groups.push(["none", "Sem vizinho nas bases carregadas"]);
    const previousGroup = group.value;
    group.replaceChildren(new Option("Todos", "all"), ...groups.map(([key, label]) => new Option(label, key)));
    if (groups.some(([key]) => key === previousGroup)) group.value = previousGroup;
    group.disabled = !groups.length;
    results = compare(bases, reference.value, Number(tolerance.value));
    byId("counts").replaceChildren(
        countRow(`Total em ${reference.value}`, results.length.toLocaleString("pt-BR")),
        ...groups.map(([key, label]) => {
            const count = results.filter(result => result.group === key).length;
            return countRow(label, `${count.toLocaleString("pt-BR")} · ${decimal.format(100 * count / results.length)}%`);
        })
    );
    byId("legend").replaceChildren(...available.map(source => {
        const entry = document.createElement("span");
        entry.className = "legend-item";
        entry.textContent = `${symbols[source]} ${source} (${bases[source].length.toLocaleString("pt-BR")})`;
        entry.style.color = colors[source];
        return entry;
    }));
    const summary = compared.length
        ? `Comparando ${reference.value} com ${compared.join(" e ")}.`
        : "Carregue MapaRadar ou SCDB para calcular a cobertura em relação ao OSM.";
    const outside = Object.entries(imported[region.value]).map(([source, points]) =>
        `${source}: ${points.length - (bases[source]?.length || 0)} fora do limite`);
    status.textContent = boundary
        ? [summary, "Limite geográfico aplicado às importações.", ...outside].join(" · ")
        : summary;
    updateFilter();
}

function countRow(label, value) {
    const row = document.createElement("div");
    const term = document.createElement("dt");
    const count = document.createElement("dd");
    term.textContent = label;
    count.textContent = value;
    row.append(term, count);
    return row;
}

function updateFilter() {
    visible = group.value === "all" ? results : results.filter(result => result.group === group.value);
    selection.replaceChildren(new Option("Selecione no mapa", ""), ...visible.map(({ point }, index) =>
        new Option(`${point.id} · ${point.lat.toFixed(6)}, ${point.lon.toFixed(6)}`, String(index))
    ));
    showPoint(null);
}

function showPoint(point, result = null) {
    selected = point;
    const index = result ? visible.indexOf(result) : -1;
    selection.value = index < 0 ? "" : String(index);
    const detail = byId("detail");
    detail.replaceChildren();
    if (point) {
        const lines = [
            `${point.source} · cadastro ${point.id}`,
            `${point.lat.toFixed(6)}, ${point.lon.toFixed(6)}`,
            `Limite ${point.speed || "não informado"} · Direção ${point.direction || "não informada"}`
        ];
        for (const [source, candidate] of Object.entries(result?.nearest || {})) {
            if (!candidate) continue;
            const proximity = candidate.distance <= Number(tolerance.value) ? "dentro da tolerância" : "fora da tolerância";
            lines.push(`${source} · ${candidate.point.id} · ${decimal.format(candidate.distance)} m (${proximity})`);
        }
        for (const text of lines) {
            const line = document.createElement("p");
            line.textContent = text;
            detail.append(line);
        }
    }
    draw();
}

function fit() {
    const points = Object.values(bases).flat();
    const latitudes = points.map(point => point.lat);
    const longitudes = points.map(point => point.lon);
    const minLat = Math.min(...latitudes);
    const maxLat = Math.max(...latitudes);
    const minLon = Math.min(...longitudes);
    const maxLon = Math.max(...longitudes);
    center = { lat: (minLat + maxLat) / 2, lon: (minLon + maxLon) / 2 };
    longitudeFactor = Math.cos(center.lat * Math.PI / 180) || 1;
    scale = Math.min((width - 56) / Math.max(0.001, (maxLon - minLon) * longitudeFactor),
        (height - 56) / Math.max(0.001, maxLat - minLat));
    draw();
}

function project(point) {
    return [
        width / 2 + (point.lon - center.lon) * longitudeFactor * scale,
        height / 2 - (point.lat - center.lat) * scale
    ];
}

function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!center) fit();
    else draw();
}

function mapPoints() {
    return [
        ...sources.filter(source => source !== reference.value && bases[source]).flatMap(source => bases[source]),
        ...visible.map(result => result.point)
    ];
}

function draw() {
    if (!center) return;
    ctx.clearRect(0, 0, width, height);
    const interval = 10 ** Math.floor(Math.log10(420 / scale));
    ctx.strokeStyle = "#c5d5dd";
    ctx.fillStyle = "#496575";
    ctx.font = "11px system-ui";
    for (const axis of ["lat", "lon"]) {
        const latitude = axis === "lat";
        const step = interval / (latitude ? 1 : longitudeFactor);
        const half = (latitude ? height : width / longitudeFactor) / 2 / scale;
        for (let n = Math.ceil((center[axis] - half) / step); n * step <= center[axis] + half; n++) {
            const coordinate = n * step;
            const [x, y] = project({ ...center, [axis]: coordinate });
            ctx.beginPath();
            ctx.moveTo(latitude ? 0 : x, latitude ? y : 0);
            ctx.lineTo(latitude ? width : x, latitude ? y : height);
            ctx.stroke();
            ctx.fillText(coordinate.toFixed(Math.min(5, Math.max(2, -Math.floor(Math.log10(step))))),
                latitude ? 4 : x + 4, latitude ? y - 3 : 13);
        }
    }
    if (selected) {
        const match = visible.find(result => result.point === selected);
        ctx.strokeStyle = "#1b303e";
        ctx.setLineDash([4, 3]);
        for (const candidate of Object.values(match?.nearest || {})) {
            if (!candidate) continue;
            ctx.beginPath();
            ctx.moveTo(...project(selected));
            ctx.lineTo(...project(candidate.point));
            ctx.stroke();
        }
        ctx.setLineDash([]);
    }
    for (const point of mapPoints()) {
        const [x, y] = project(point);
        if (x < -12 || x > width + 12 || y < -12 || y > height + 12) continue;
        const radius = point === selected ? 7 : 4;
        ctx.beginPath();
        if (point.source === "MapaRadar") ctx.rect(x - radius, y - radius, 2 * radius, 2 * radius);
        else if (point.source === "SCDB") {
            ctx.moveTo(x, y - radius);
            ctx.lineTo(x + radius, y + radius);
            ctx.lineTo(x - radius, y + radius);
            ctx.closePath();
        } else ctx.arc(x, y, radius, 0, 2 * Math.PI);
        ctx.fillStyle = colors[point.source];
        ctx.fill();
        ctx.strokeStyle = "#fff";
        ctx.stroke();
    }
}

function zoom(factor, x = width / 2, y = height / 2) {
    const next = Math.min(1e7, Math.max(100, scale * factor));
    const delta = 1 / scale - 1 / next;
    center.lon += (x - width / 2) * delta / longitudeFactor;
    center.lat -= (y - height / 2) * delta;
    scale = next;
    draw();
}

canvas.addEventListener("wheel", event => {
    event.preventDefault();
    zoom(event.deltaY < 0 ? 1.25 : 0.8, event.offsetX, event.offsetY);
}, { passive: false });
canvas.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    drag = { x: event.offsetX, y: event.offsetY, travelled: 0 };
});
canvas.addEventListener("pointermove", event => {
    if (!drag) return;
    const dx = event.offsetX - drag.x;
    const dy = event.offsetY - drag.y;
    center.lon -= dx / (longitudeFactor * scale);
    center.lat += dy / scale;
    drag = { x: event.offsetX, y: event.offsetY, travelled: drag.travelled + Math.hypot(dx, dy) };
    draw();
});
canvas.addEventListener("pointerup", event => {
    if (drag && drag.travelled < 4) {
        let hit = null;
        let best = 10;
        for (const point of mapPoints()) {
            const [x, y] = project(point);
            const distance = Math.hypot(x - event.offsetX, y - event.offsetY);
            if (distance <= best) {
                hit = point;
                best = distance;
            }
        }
        showPoint(hit, visible.find(result => result.point === hit));
    }
    drag = null;
});
canvas.addEventListener("pointercancel", () => { drag = null; });
byId("fit").addEventListener("click", fit);
byId("zoom-in").addEventListener("click", () => zoom(1.25));
byId("zoom-out").addEventListener("click", () => zoom(0.8));
region.addEventListener("change", () => { updateComparison(); fit(); });
reference.addEventListener("change", updateComparison);
tolerance.addEventListener("change", updateComparison);
group.addEventListener("change", updateFilter);
selection.addEventListener("change", () => {
    const result = visible[selection.value];
    if (result) center = { lat: result.point.lat, lon: result.point.lon };
    showPoint(result?.point, result);
});
byId("clear").addEventListener("click", () => {
    imported[region.value] = {};
    boundaries[region.value] = null;
    updateComparison();
    fit();
});
for (const [source, input] of Object.entries({ MapaRadar: byId("maparadar"), SCDB: byId("scdb") })) {
    input.addEventListener("change", async () => {
        const file = input.files[0];
        const target = region.value;
        input.value = "";
        if (!file) return;
        try {
            const { points, skipped } = parseRegionalCsv(await file.text(), source);
            imported[target][source] = points;
            if (region.value === target) {
                updateComparison();
                status.textContent += ` ${source} · ${(bases[source]?.length || 0).toLocaleString("pt-BR")} carregados, ${skipped.toLocaleString("pt-BR")} ignorados na leitura.`;
                fit();
            }
        } catch (error) {
            status.textContent = error.message;
        }
    });
}
byId("boundary").addEventListener("change", async event => {
    const input = event.currentTarget;
    const file = input.files[0];
    const target = region.value;
    input.value = "";
    if (!file) return;
    try {
        boundaries[target] = parseBoundary(await file.text());
        if (region.value === target) {
            updateComparison();
            fit();
        }
    } catch (error) {
        status.textContent = error.message;
    }
});
updateComparison();
resize();
new ResizeObserver(resize).observe(canvas);
