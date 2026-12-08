"use strict";

const { readFileSync, writeFileSync } = require("node:fs");
const assert = require("node:assert/strict");
const { join } = require("node:path");

const [osmPath, dfPath, spPath] = process.argv.slice(2);
if (!osmPath || !dfPath || !spPath) {
    console.error("Uso: node extract-osm.cjs <snapshot-osm.json> <recorte-df.json> <recorte-sp.json>");
    process.exit(1);
}

const readJson = path => JSON.parse(readFileSync(path, "utf8"));
const snapshot = readJson(osmPath);
assert.equal(snapshot.osm3s.timestamp_osm_base, "2026-11-07T22:36:05Z");
const nodes = new Map(snapshot.elements.filter(element =>
    element.type === "node" && element.tags?.highway === "speed_camera"
).map(element => [String(element.id), element]));

function extract(path, count) {
    const records = readJson(path).records.filter(record => record.source === "osm");
    assert.equal(records.length, count);
    assert.equal(new Set(records.map(record => String(record.id))).size, count);
    return records.map(record => {
        const node = nodes.get(String(record.id));
        assert.ok(node, `Nó OSM ${record.id} ausente do snapshot.`);
        assert.equal(record.latitude, node.lat);
        assert.equal(record.longitude, node.lon);
        return [node.id, node.lat, node.lon, node.tags.maxspeed || "",
            node.tags["camera:direction"] || node.tags.direction || ""];
    }).sort((a, b) => a[0] - b[0]);
}

const render = values => values.map(row => `        ${JSON.stringify(row)}`).join(",\n");
writeFileSync(join(__dirname, "osm-recuts.js"),
    "// Dados © OpenStreetMap contributors, ODbL 1.0. Veja SOURCES.md.\n"
    + "// Gerado por extract-osm.cjs.\n"
    + "globalThis.RadarCoverageOsm = {\n"
    + `    df: [\n${render(extract(dfPath, 275))}\n    ],\n`
    + `    sp: [\n${render(extract(spPath, 888))}\n    ]\n};\n`);
