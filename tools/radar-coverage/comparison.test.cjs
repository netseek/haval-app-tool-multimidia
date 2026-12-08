"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { compare, distanceMetres, parseRegionalCsv, parseBoundary } = require("./comparison.js");
require("./osm-recuts.js");

const point = (source, lat, lon) => ({ source, id: `${source}/${lat}/${lon}`, lat, lon });

test("usa distância esférica em metros", () => {
    assert.equal(distanceMetres(point("OSM", 0, 0), point("SCDB", 0, 0)), 0);
    const d = distanceMetres(point("OSM", 0, 0), point("SCDB", 0, 0.001));
    assert.ok(d > 111 && d < 112);
});

test("separa a cobertura em quatro grupos exclusivos e aceita mudar referência", () => {
    const bases = {
        OSM: [0, 1, 2, 3].map(lon => point("OSM", 0, lon)),
        MapaRadar: [0, 1].map(lon => point("MapaRadar", 0.0001, lon)),
        SCDB: [0, 2].map(lon => point("SCDB", 0.0001, lon))
    };
    const rows = compare(bases, "OSM", 20);
    assert.deepEqual(rows.map(row => row.group), ["both", "MapaRadar", "SCDB", "none"]);
    assert.equal(rows[0].nearest.SCDB.point, bases.SCDB[0]);
    assert.deepEqual(compare(bases, "SCDB", 20).map(row => row.group), ["both", "OSM"]);
    assert.deepEqual(compare(bases, "SCDB", 10).map(row => row.group), ["MapaRadar", "none"]);
});

test("compara vizinhos diretos, sem propagar a associação por um terceiro ponto", () => {
    const bases = {
        OSM: [point("OSM", 0, 0)],
        MapaRadar: [point("MapaRadar", 0, 0.00015)],
        SCDB: [point("SCDB", 0, 0.0003)]
    };
    assert.equal(compare(bases, "OSM", 20)[0].group, "MapaRadar");
    assert.equal(compare(bases, "OSM", 50)[0].group, "both");
    assert.equal(compare({ OSM: bases.OSM }, "OSM", 50)[0].group, "none");
});

test("lê CSV de coordenadas e iGO/TXT, preservando atributos e descartando linhas inválidas", () => {
    const scdb = parseRegionalCsv('\uFEFFid,longitude,latitude,street,SPEED,direction_listing\r\n123,-48.1,-15.7,"Via, teste",70,S\r\n124,-48.1,invalid,,60,', "SCDB");
    assert.deepEqual(scdb, { points: [
        { id: "123", source: "SCDB", lat: -15.7, lon: -48.1, speed: "70", direction: "S" }
    ], skipped: 1 });
    const maparadar = parseRegionalCsv('X;Y;TYPE;SPEED;DirType;Direction\n-48,1;-15,7;1;60;1;180\n-47,9;-15,8;4;40;1;10\n', "MapaRadar");
    assert.deepEqual(maparadar, { points: [
        { id: "2", source: "MapaRadar", lat: -15.7, lon: -48.1, speed: "60", direction: "180" }
    ], skipped: 1 });
    assert.throws(() => parseRegionalCsv("id,X,Y\n1,-48,99", "SCDB"), /Nenhum cadastro/);
    assert.throws(() => parseRegionalCsv('X,Y\n-48,"-15', "SCDB"), /aspas/);
});

test("os recortes têm todos os IDs exclusivos e dados de origem válidos", () => {
    const { df, sp } = globalThis.RadarCoverageOsm;
    for (const [rows, count, bounds] of [[df, 275, [-17, -15, -49, -46]], [sp, 888, [-25, -23, -47, -46]]]) {
        assert.equal(rows.length, count);
        assert.equal(new Set(rows.map(([id]) => id)).size, count);
        for (const [id, lat, lon, speed, direction] of rows) {
            assert.ok(Number.isSafeInteger(id) && id > 0);
            assert.ok(lat > bounds[0] && lat < bounds[1] && lon > bounds[2] && lon < bounds[3]);
            assert.equal(typeof speed, "string");
            assert.equal(typeof direction, "string");
        }
    }
});

test("delimita as importações por multipolígono GeoJSON, preservando buracos", () => {
    const rectangle = (x, y, side) => [[x, y], [x + side, y], [x + side, y + side], [x, y + side], [x, y]];
    const boundary = parseBoundary(JSON.stringify({
        type: "FeatureCollection", features: [{ type: "Feature", geometry: {
            type: "MultiPolygon", coordinates: [
                [rectangle(0, 0, 10), rectangle(1, 1, 2)], [rectangle(11, 11, 3)]
            ]
        } }]
    }));
    const coordinates = [[0, 0], [2, 2], [5, 5], [12, 12], [11, 10]];
    assert.deepEqual(coordinates.map(([lat, lon]) => boundary({ lat, lon })), [true, false, true, true, false]);
    assert.throws(() => parseBoundary('{"type":"Point","coordinates":[0,0]}'), /Polygon/);
});
