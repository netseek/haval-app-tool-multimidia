(function (root) {
    "use strict";

    const sources = ["OSM", "MapaRadar", "SCDB"];
    const earthRadiusMetres = 6371000;
    const radians = degrees => degrees * Math.PI / 180;

    function distanceMetres(a, b) {
        const dLat = radians(b.lat - a.lat);
        const dLon = radians(b.lon - a.lon);
        const h = Math.sin(dLat / 2) ** 2
            + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLon / 2) ** 2;
        return 2 * earthRadiusMetres * Math.asin(Math.sqrt(Math.min(1, h)));
    }

    function compare(bases, reference, tolerance) {
        const others = sources.filter(source => source !== reference && bases[source]);
        return bases[reference].map(point => {
            const nearest = Object.fromEntries(others.map(source => {
                let candidate = null;
                for (const other of bases[source]) {
                    const distance = distanceMetres(point, other);
                    if (!candidate || distance < candidate.distance) candidate = { point: other, distance };
                }
                return [source, candidate];
            }));
            const matches = others.filter(source => nearest[source] && nearest[source].distance <= tolerance);
            return { point, nearest, group: matches.length === 2 ? "both" : matches[0] || "none" };
        });
    }

    function readCsv(text, separator) {
        const rows = [];
        let fields = [];
        let field = "";
        let quoted = false;
        for (let index = 0; index < text.length; index++) {
            const char = text[index];
            if (char === '"' && quoted && text[index + 1] === '"') {
                field += '"';
                index++;
            } else if (char === '"') {
                quoted = !quoted;
            } else if (!quoted && char === separator) {
                fields.push(field);
                field = "";
            } else if (!quoted && (char === "\r" || char === "\n")) {
                if (char === "\r" && text[index + 1] === "\n") index++;
                fields.push(field);
                if (fields.some(value => value.trim())) rows.push(fields);
                fields = [];
                field = "";
            } else {
                field += char;
            }
        }
        if (quoted) throw new Error("O arquivo contém um campo entre aspas que não foi fechado.");
        fields.push(field);
        if (fields.some(value => value.trim())) rows.push(fields);
        return rows;
    }

    function parseRegionalCsv(text, source) {
        if (!sources.includes(source) || source === "OSM") throw new Error("Selecione MapaRadar ou SCDB.");
        const data = text.replace(/^\uFEFF/, "").trim();
        const [firstLine] = data.split(/\r?\n/);
        const separator = firstLine.includes(";") ? ";" : ",";
        const [header, ...rows] = readCsv(data, separator);
        const normalized = (header || []).map(value => value.trim().toLowerCase());
        const find = (...names) => normalized.findIndex(value => names.includes(value));
        const lat = find("lat", "latitude", "y");
        const lon = find("lon", "lng", "longitude", "x");
        if (lat < 0 || lon < 0) throw new Error("Inclua colunas latitude/longitude ou Y/X no cabeçalho.");
        const id = find("id", "csv_line");
        const speed = find("maxspeed", "speed", "velocidade");
        const direction = find("direction", "direction_listing", "direção");
        const type = find("type");
        const valid = [];
        let skipped = 0;
        for (const [index, row] of rows.entries()) {
            const value = column => row[column]?.trim() || "";
            const number = column => Number(value(column).replace(",", "."));
            const y = number(lat);
            const x = number(lon);
            if (!value(lat) || !value(lon) || !Number.isFinite(y) || !Number.isFinite(x)
                || Math.abs(y) > 90 || Math.abs(x) > 180
                || (source === "MapaRadar" && type >= 0 && !["1", "2"].includes(value(type)))) {
                skipped++;
                continue;
            }
            valid.push({ id: value(id) || String(index + 2), source, lat: y, lon: x,
                speed: value(speed), direction: value(direction) });
        }
        if (!valid.length) throw new Error("Nenhum cadastro válido foi encontrado.");
        return { points: valid, skipped };
    }

    function pointInRing({ lon, lat }, ring) {
        let inside = false;
        for (let i = 0, last = ring.length - 1; i < ring.length; last = i++) {
            const [x1, y1] = ring[last];
            const [x2, y2] = ring[i];
            const cross = (lon - x1) * (y2 - y1) - (lat - y1) * (x2 - x1);
            if (Math.abs(cross) < 1e-15 && lon >= Math.min(x1, x2) && lon <= Math.max(x1, x2)
                && lat >= Math.min(y1, y2) && lat <= Math.max(y1, y2)) return true;
            if ((y1 > lat) !== (y2 > lat) && lon < x1 + (x2 - x1) * (lat - y1) / (y2 - y1)) {
                inside = !inside;
            }
        }
        return inside;
    }

    function parseBoundary(text) {
        const geoJson = JSON.parse(text.replace(/^\uFEFF/, ""));
        const geometries = geoJson.type === "FeatureCollection"
            ? geoJson.features.map(feature => feature.geometry)
            : [geoJson.type === "Feature" ? geoJson.geometry : geoJson];
        const polygons = geometries.flatMap(geometry => {
            if (geometry?.type === "Polygon") return [geometry.coordinates];
            if (geometry?.type === "MultiPolygon") return geometry.coordinates;
            throw new Error("O GeoJSON deve conter somente Polygon ou MultiPolygon.");
        });
        if (!polygons.length) throw new Error("O GeoJSON não contém polígonos.");
        const bounded = polygons.map(rings => {
            if (!rings?.length || rings.some(ring => !Array.isArray(ring) || ring.length < 4
                || ring.some(coordinates => !coordinates || !Number.isFinite(coordinates[0])
                    || !Number.isFinite(coordinates[1])))) throw new Error("Polígono GeoJSON inválido.");
            let minLon = Infinity;
            let maxLon = -Infinity;
            let minLat = Infinity;
            let maxLat = -Infinity;
            for (const [lon, lat] of rings[0]) {
                minLon = Math.min(minLon, lon);
                maxLon = Math.max(maxLon, lon);
                minLat = Math.min(minLat, lat);
                maxLat = Math.max(maxLat, lat);
            }
            return { rings, minLon, maxLon, minLat, maxLat };
        });
        return point => bounded.some(({ rings: [outer, ...holes], minLon, maxLon, minLat, maxLat }) =>
            point.lon >= minLon && point.lon <= maxLon && point.lat >= minLat && point.lat <= maxLat
            && pointInRing(point, outer) && !holes.some(hole => pointInRing(point, hole)));
    }

    const api = { sources, distanceMetres, compare, parseRegionalCsv, parseBoundary };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.RadarCoverage = api;
})(globalThis);
