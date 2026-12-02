(function (root) {
  'use strict';
  const LIMITS = Object.freeze({ bytes: 64 * 1024 * 1024, cameras: 100000, observations: 10000, corrections: 10000, targets: 500, samples: 64, alerts: 32 });
  const SOURCES = Object.freeze({ o: { name: 'OSM', color: '#2675bd', shape: 'circle' }, a: { name: 'ANTT', color: '#df802d', shape: 'triangle' }, m: { name: 'MapaRadar', color: '#8b54d6', shape: 'square' }, s: { name: 'Outros', color: '#208857', shape: 'diamond' } });
  const DIRECTIONS = new Set(['LEGACY', 'TRAFFIC', 'ANTT_INFERRED', 'OSM_ORIENTATION', 'OSM_WAY_ORIENTATION', 'UNKNOWN']);
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  function fail(message) { throw new Error(message); }
  function object(value, label) { if (!value || typeof value !== 'object' || Array.isArray(value)) fail(label + ': objeto inválido.'); return value; }
  function array(value, max, label) { if (!Array.isArray(value) || value.length > max) fail(label + ': lista ausente ou acima do limite de ' + max + '.'); return value; }
  function number(value, label, min = -Infinity, max = Infinity) { if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) fail(label + ': número inválido.'); return value; }
  function integer(value, label, min = 0, max = Number.MAX_SAFE_INTEGER) { number(value, label, min, max); if (!Number.isSafeInteger(value)) fail(label + ': inteiro inválido.'); return value; }
  function text(value, label, max, empty = true) { if (typeof value !== 'string' || value.length > max || (!empty && !value)) fail(label + ': texto inválido.'); return value; }
  function id(value, label) { if (typeof value !== 'string' || !UUID.test(value)) fail(label + ': identificador inválido.'); return value; }
  function nullableNumber(value, label, min, max) { return value == null ? null : number(value, label, min, max); }
  function nullableFloat(value, label, min = -Infinity) { if (value == null) return null; const result = Math.fround(number(value, label, min)); if (!Number.isFinite(result)) fail(label + ': número inválido.'); return result; }
  function nullableInteger(value, label, min = -2147483648, max = 2147483647) { return value == null ? null : integer(value, label, min, max); }
  function coordinates(lat, lon, label = 'Posição') { number(lat, label + ' latitude', -90, 90); number(lon, label + ' longitude', -180, 180); return { lat, lon }; }
  function rounded(value, factor) { return Math.floor(value * factor + 0.5); }
  function cameraKey(camera) {
    const rawBearing = camera.bearing == null ? null : Math.fround(camera.bearing);
    const bearing = rawBearing == null ? '-' : String(rounded(((rawBearing % 360) + 360) % 360, 100));
    return [camera.source, rounded(camera.lat, 1e7), rounded(camera.lon, 1e7), camera.limitKmh == null ? '-' : camera.limitKmh, camera.kind == null ? '-' : camera.kind, bearing, camera.bidirectional ? 1 : 0, camera.directionBasis].join('|');
  }
  function cameraLocation({ source, lat, lon }) {
    return source + ':' + lat.toFixed(6) + ',' + lon.toFixed(6);
  }
  function readCamera(value) {
    const v = object(value, 'Radar'); coordinates(v.lat, v.lon, 'Radar');
    if (!Object.hasOwn(SOURCES, v.source)) fail('Origem de radar desconhecida.');
    const directionBasis = v.directionBasis == null ? 'LEGACY' : v.directionBasis;
    if (!DIRECTIONS.has(directionBasis)) fail('Convenção de direção desconhecida.');
    if ((v.bidirectional !== undefined && typeof v.bidirectional !== 'boolean') || (v.useDirection !== undefined && typeof v.useDirection !== 'boolean')) fail('Indicador de direção inválido.');
    const camera = { key: text(v.key, 'Chave do radar', 256, false), lat: v.lat, lon: v.lon, source: v.source,
      limitKmh: nullableInteger(v.limitKmh, 'Limite', 0, 300), bearing: nullableFloat(v.bearing, 'Direção'),
      bidirectional: v.bidirectional === true, kind: nullableInteger(v.kind, 'Categoria', 0, 100), directionBasis,
      sourceName: v.sourceName == null ? null : text(v.sourceName, 'Nome da base', 160), useDirection: v.useDirection !== false };
    if (camera.key !== cameraKey(camera)) fail('A chave do radar não corresponde aos seus atributos originais.');
    return camera;
  }
  function readFix(value) {
    const v = object(value, 'Amostra GPS'); coordinates(v.lat, v.lon, 'Amostra GPS');
    return { lat: v.lat, lon: v.lon, atMs: integer(v.atMs, 'Horário GPS'), elapsedMs: integer(v.elapsedMs, 'Tempo GPS'),
      ageMs: integer(v.ageMs, 'Idade GPS'), accuracyM: nullableFloat(v.accuracyM, 'Precisão', 0),
      bearing: nullableFloat(v.bearing, 'Rumo'), speedMps: nullableFloat(v.speedMps, 'Velocidade', 0) };
  }
  function readAlert(value) {
    const v = object(value, 'Alerta'); coordinates(v.lat, v.lon, 'Alerta');
    if (v.overLimit != null && typeof v.overLimit !== 'boolean') fail('Indicador de excesso inválido.');
    return { atMs: integer(v.atMs, 'Horário do alerta'), lat: v.lat, lon: v.lon, limitKmh: nullableInteger(v.limitKmh, 'Limite do alerta', 0), origins: array(v.origins, LIMITS.targets, 'Origens do alerta').map(readCamera), overLimit: v.overLimit ?? null };
  }
  function readObservation(value) {
    const v = object(value, 'Marcação');
    if (!['collecting', 'complete', 'incomplete'].includes(v.state)) fail('Estado da marcação desconhecido.');
    const trigger = integer(v.triggerElapsedMs, 'Tempo da marcação');
    const samples = array(v.samples, LIMITS.samples, 'Percurso').map(readFix);
    if (samples.some(fix => Math.abs(fix.elapsedMs - trigger) > 5000)) fail('O percurso excede a janela de cinco segundos antes/depois.');
    const position = v.position == null ? null : readFix(v.position);
    if (position && position.ageMs > 3000) fail('Uma posição antiga não pode representar o toque.');
    if (v.state === 'complete' && !position) fail('Uma marcação completa precisa de posição utilizável.');
    return { id: id(v.id, 'Marcação'), createdAtMs: integer(v.createdAtMs, 'Horário da marcação'), triggerElapsedMs: trigger,
      position, samples, alerts: array(v.alerts, LIMITS.alerts, 'Alertas').map(readAlert),
      state: v.state, issue: v.issue == null ? null : text(v.issue, 'Limitação da marcação', 160) };
  }
  function readCorrection(value) {
    const v = object(value, 'Correção');
    if (!['disable', 'relocate', 'speed', 'revoke'].includes(v.operation)) fail('Operação de correção desconhecida.');
    const targets = array(v.targets, LIMITS.targets, 'Alvos da correção').map(readCamera);
    if (targets.length === 0 || new Set(targets.map(c => c.key)).size !== targets.length) fail('A correção precisa de alvos explícitos sem repetições.');
    let lat = null, lon = null;
    if (v.operation === 'relocate') { coordinates(v.lat, v.lon, 'Nova posição'); lat = v.lat; lon = v.lon; }
    else if (v.lat != null || v.lon != null) fail('Somente reposicionamento pode definir uma nova coordenada.');
    const newLimitKmh = v.newLimitKmh == null ? null : integer(v.newLimitKmh, 'Novo limite', 1, 300);
    if (v.operation === 'speed' && newLimitKmh == null) fail('Informe o novo limite de velocidade.');
    if (newLimitKmh != null && !['speed', 'relocate'].includes(v.operation)) fail('Novo limite incompatível com a operação.');
    return { newLimitKmh, id: id(v.id, 'Correção'), revision: integer(v.revision, 'Revisão', 1, 2147483647), updatedAtMs: integer(v.updatedAtMs, 'Data da correção'), operation: v.operation, targets, lat, lon,
      note: text(v.note == null ? '' : v.note, 'Nota', 1000), observationId: v.observationId == null ? null : id(v.observationId, 'Marcação associada') };
  }
  function uniqueIds(values, label) { const seen = new Set(); for (const value of values) { if (seen.has(value.id)) fail(label + ': identificador repetido.'); seen.add(value.id); } return values; }
  function parseText(input) {
    if (new TextEncoder().encode(input).byteLength > LIMITS.bytes) fail('O pacote excede 64 MiB.');
    let depth = 0, quoted = false, escaped = false;
    for (const ch of input) {
      if (quoted) { if (escaped) escaped = false; else if (ch === '\\') escaped = true; else if (ch === '"') quoted = false; }
      else if (ch === '"') quoted = true;
      else if (ch === '{' || ch === '[') { if (++depth > 32) fail('JSON excessivamente aninhado.'); }
      else if (ch === '}' || ch === ']') { if (--depth < 0) fail('JSON inválido.'); }
    }
    if (quoted || depth !== 0) fail('JSON inválido.');
    return JSON.parse(input);
  }
  function parseBytes(input) {
    const bytes = input instanceof Uint8Array ? input : input instanceof ArrayBuffer ? new Uint8Array(input) : null;
    if (!bytes) fail('Conteúdo de arquivo inválido.');
    if (bytes.byteLength > LIMITS.bytes) fail('O pacote excede 64 MiB.');
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch (_) { fail('O arquivo contém UTF-8 inválido.'); }
    return parseText(text);
  }
  function readPackage(input, byteLength) {
    if (byteLength != null && byteLength > LIMITS.bytes) fail('O pacote excede 64 MiB.');
    const value = typeof input === 'string' ? parseText(input) : input;
    const v = object(value, 'Pacote');
    if (!['impulse.radar.review', 'impulse.radar.corrections'].includes(v.schema) || ![1, 2].includes(v.version)) fail('Formato ou versão não suportado. Esperado intercâmbio Impulse v1 ou v2.');
    integer(v.exportedAtMs, 'Data do pacote');
    const corrections = uniqueIds(array(v.corrections, LIMITS.corrections, 'Correções').map(readCorrection), 'Correções');
    if (v.version === 1 && corrections.some(c => c.newLimitKmh != null || c.operation === 'speed')) fail('Correção de velocidade exige formato v2.');
    const observations = v.schema === 'impulse.radar.review' ? uniqueIds(array(v.observations, LIMITS.observations, 'Marcações').map(readObservation), 'Marcações') : [];
    const cameras = v.schema === 'impulse.radar.review' ? array(v.cameras, LIMITS.cameras, 'Radares').map(readCamera) : [];
    return { schema: 'impulse.radar.review', version: v.version, exportedAtMs: v.exportedAtMs, observations, cameras, corrections };
  }
  function correctionPackage(project, now = Date.now()) {
    const corrections = project.corrections.map(readCorrection);
    uniqueIds(corrections, 'Correções');
    return { schema: 'impulse.radar.corrections', version: corrections.some(c => c.newLimitKmh != null || c.operation === 'speed') ? 2 : 1, exportedAtMs: integer(now, 'Data da exportação'), corrections };
  }
  function savePackage(project, now = Date.now()) {
    return readPackage({ schema: 'impulse.radar.review', version: project.corrections.some(c => c.newLimitKmh != null || c.operation === 'speed') ? 2 : 1, exportedAtMs: now, observations: project.observations, cameras: project.cameras, corrections: project.corrections });
  }
  function cameraLabel(camera) { return camera.source === 's' && camera.sourceName ? 'Outros (' + camera.sourceName + ')' : SOURCES[camera.source].name; }
  function kindLabel(camera) { return camera.kind === 1 ? 'Radar fixo' : camera.kind === 2 ? 'Semáforo com radar' : 'Categoria não informada'; }
  function distance(a, b) {
    const lat1 = a.lat * Math.PI / 180, lat2 = b.lat * Math.PI / 180;
    const dLat = lat2 - lat1, dLon = (b.lon - a.lon) * Math.PI / 180;
    const sin = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return 6371000 * 2 * Math.atan2(Math.sqrt(Math.max(0, sin)), Math.sqrt(Math.max(0, 1 - sin)));
  }
  function cameraIndex(cameras) { const index = new Map(); for (const camera of cameras) { const list = index.get(camera.key) || []; list.push(camera); index.set(camera.key, list); } return index; }
  function applications(cameras, corrections) {
    const index = cameraIndex(cameras), active = corrections.filter(c => c.operation !== 'revoke');
    const owners = new Map();
    for (const correction of active) for (const target of correction.targets) { const ids = owners.get(target.key) || []; ids.push(correction.id); owners.set(target.key, ids); }
    return corrections.map(correction => {
      if (correction.operation === 'revoke') return { correction, state: 'revoked', reason: 'Desfeita pelo usuário' };
      if (correction.targets.some(target => (owners.get(target.key) || []).length > 1)) return { correction, state: 'pending', reason: 'Mais de uma correção ativa para o mesmo registro' };
      if (correction.targets.some(target => (index.get(target.key) || []).length !== 1)) return { correction, state: 'pending', reason: 'Registro ausente, alterado ou duplicado no contexto exportado' };
      return { correction, state: 'active', reason: 'Alvos originais encontrados de forma única neste pacote' };
    });
  }
  function suggestions(project, observation, max = 30) {
    const explicit = new Set((observation?.alerts || []).flatMap(alert => alert.origins.map(c => c.key)));
    const points = observation?.position ? [observation.position, ...(observation.samples || [])] : (observation?.samples || []);
    const index = cameraIndex(project.cameras);
    return [...index.values()].map(values => {
      const camera = values[0];
      return { camera, ambiguous: values.length !== 1, alert: explicit.has(camera.key), distanceM: points.length ? Math.min(...points.map(point => distance(camera, point))) : null };
    }).filter(row => row.alert || (row.distanceM != null && row.distanceM <= 500))
      .sort((a, b) => Number(b.alert) - Number(a.alert) || (a.distanceM ?? Infinity) - (b.distanceM ?? Infinity) || a.camera.key.localeCompare(b.camera.key)).slice(0, max);
  }
  function mergeCorrections(current, incoming, replace = new Set()) {
    const previous = new Map(uniqueIds(current.map(readCorrection), 'Correções locais').map(c => [c.id, c]));
    const values = uniqueIds(incoming.map(readCorrection), 'Correções importadas');
    const conflicts = []; let additions = 0, unchanged = 0;
    for (const correction of values) {
      const local = previous.get(correction.id);
      if (!local) { previous.set(correction.id, correction); additions++; }
      else if (JSON.stringify(local) === JSON.stringify(correction)) unchanged++;
      else { conflicts.push(correction.id); if (replace.has(correction.id)) previous.set(correction.id, correction); }
    }
    if (previous.size > LIMITS.corrections) fail('O conjunto mesclado excede o limite de correções.');
    return { corrections: [...previous.values()], conflicts, additions, unchanged };
  }
  function projectPoint(lat, lon, zoom = 0) {
    const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
    const sin = Math.sin(clamped * Math.PI / 180), size = 256 * 2 ** zoom;
    return { x: (lon + 180) / 360 * size, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size };
  }
  function unprojectPoint(x, y, zoom = 0) { const size = 256 * 2 ** zoom; return { lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y / size))) * 180 / Math.PI, lon: ((x / size * 360) % 360 + 360) % 360 - 180 }; }
  function exampleProject() {
    const camera = (source, lat, lon, limitKmh, kind, bearing, sourceName = null) => { const c = { source, lat, lon, limitKmh, kind, bearing, bidirectional: false, directionBasis: 'TRAFFIC', sourceName, useDirection: true }; return { key: cameraKey(c), ...c }; };
    const cameras = [camera('o', -15.8002, -47.8930, 60, 1, 90), camera('m', -15.80023, -47.89303, 60, 1, 90), camera('a', -15.8030, -47.8990, 80, 1, 180), camera('s', -15.80018, -47.89298, 60, 1, 90, 'Exemplo pessoal'), camera('m', -15.8007, -47.8948, 60, 2, 270)];
    const now = 1794312000000, trigger = 100000;
    const samples = Array.from({ length: 11 }, (_, i) => ({ lat: -15.8002, lon: -47.894 + i * 0.0002, atMs: now + (i - 5) * 1000, elapsedMs: trigger + (i - 5) * 1000, ageMs: 20, accuracyM: 6, bearing: 90, speedMps: 18 }));
    return { schema: 'impulse.radar.review', version: 1, exportedAtMs: now, cameras, observations: [{ id: '11111111-1111-4111-8111-111111111111', createdAtMs: now, triggerElapsedMs: trigger, position: samples[5], samples, alerts: [{ atMs: now, lat: cameras[0].lat, lon: cameras[0].lon, limitKmh: 60, origins: [cameras[0], cameras[1], cameras[3]] }], state: 'complete', issue: null }, { id: '22222222-2222-4222-8222-222222222222', createdAtMs: now + 60000, triggerElapsedMs: trigger + 60000, position: null, samples: [], alerts: [], state: 'incomplete', issue: 'gps_unavailable' }], corrections: [] };
  }
  function readRadarLog(text, name) {
    const events = [];
    const sourceCodes = { OSM: 'o', ANTT: 'a', MAPARADAR: 'm', OTHER: 's' };
    for (const [index, line] of text.split(/\r?\n/).entries()) {
      if (!/\bevent=radar_(passage|alert)\s/.test(line)) continue;
      const fields = Object.fromEntries([...line.matchAll(/(?:^|\s)(\w+)=([^\s]+)/g)].map(m => [m[1], m[2]]));
      const atMs = Number(fields.epochMs);
      if (!Number.isSafeInteger(atMs) || atMs <= 0) continue;
      const id = fields.session && fields.seq ? fields.session + ':' + fields.seq : line.trim();
      if (fields.event === 'radar_alert') {
        if (fields.alert_present === 'true') events.push({ id, atMs, type: 'alert',
          alertKind: fields.alert_event || null, overLimit: fields.over === 'true', origins: [] });
        continue;
      }
      const originFields = (fields.origin_coords || '').split(';');
      const namedOther = originFields.filter(origin => origin.startsWith('OTHER:')).length === 1 &&
        (fields.origins_omitted === '0' || fields.origin_count === '1');
      const origins = originFields.flatMap(origin => {
        const match = /^(\w+):(-?[\d.]+),(-?[\d.]+)$/.exec(origin);
        if (!match || !sourceCodes[match[1]]) return [];
        const lat = Number(match[2]), lon = Number(match[3]);
        return Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180 ?
          [{ source: sourceCodes[match[1]], lat, lon,
            ...(match[1] === 'OTHER' && fields.other_name && namedOther ? { sourceName: fields.other_name } : {}) }] : [];
      });
      const lat = Number(fields.radar_lat), lon = Number(fields.radar_lon);
      const representative = Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
      const completeOrigins = fields.origins_omitted === '0' && origins.length > 0 && origins.length === Number(fields.origin_count);
      events.push({ id, atMs, type: 'passage', origins, representative, completeOrigins,
        closest: Number(fields.closest_m) || 0, ref: name + ':' + (index + 1) });
    }
    return events;
  }
  function historicalPassageOrigins(point, events) {
    const sources = point.bases.toUpperCase().split('+').map(base => ({
      OSM: 'o', ANTT: 'a', MAPARADAR: 'm', 'OUTROS/SCDB': 's', 'OUTROS (SCDB)': 's'
    })[base.trim()]);
    if (sources.some(source => !source)) return [];
    if (sources.length === 1) return [{ lat: point.lat, lon: point.lon, source: sources[0],
      ...(sources[0] === 's' ? { sourceName: 'SCDB' } : {}) }];
    const position = cameraLocation({ ...point, source: '' });
    const baseSet = [...new Set(sources)].sort().join('');
    const matches = events.filter(event => event.completeOrigins && event.representative &&
      cameraLocation({ ...event.representative, source: '' }) === position &&
      [...new Set(event.origins.map(origin => origin.source))].sort().join('') === baseSet);
    const distinct = new Map(matches.map(event => [event.origins.map(origin =>
      cameraLocation(origin) + ':' + (origin.sourceName || '')).sort().join(';'), event.origins]));
    return distinct.size === 1 ? distinct.values().next().value : [];
  }
  function mergeReview(current, incoming) {
    const observations = new Map((current?.observations || []).map(o => [o.id, o]));
    for (const o of incoming.observations) {
      if (!observations.has(o.id) || observations.get(o.id).state === 'collecting') observations.set(o.id, o);
    }
    const cameras = mergeCameraSnapshots([current?.cameras || [], incoming.cameras],
      [...observations.values()].flatMap(o => o.alerts.flatMap(a => a.origins)));
    const corrections = mergeCorrections(current?.corrections || [], incoming.corrections).corrections;
    return savePackage({ observations: [...observations.values()].sort((a,b) => b.createdAtMs - a.createdAtMs),
      cameras, corrections });
  }
  function mergeCameraSnapshots(snapshots, origins) {
    const rows = new Map();
    for (const snapshot of snapshots) {
      const counts = new Map();
      for (const camera of snapshot) {
        const id = JSON.stringify(camera);
        const count = (counts.get(id) || 0) + 1;
        counts.set(id, count);
        if (count > (rows.get(id)?.count || 0)) rows.set(id, { camera, count });
      }
    }
    for (const camera of origins) {
      const id = JSON.stringify(camera);
      if (!rows.has(id)) rows.set(id, { camera, count: 1 });
    }
    return [...rows.values()].flatMap(({ camera, count }) => Array(count).fill(camera));
  }
  const api = Object.freeze({ LIMITS, SOURCES, cameraKey, cameraLocation, coordinates, readCamera, readFix, readObservation, readCorrection, parseText, parseBytes, readPackage, correctionPackage, savePackage, cameraLabel, kindLabel, distance, cameraIndex, applications, suggestions, mergeCorrections, readRadarLog, historicalPassageOrigins, mergeReview, mergeCameraSnapshots, projectPoint, unprojectPoint, exampleProject });
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.RadarReviewCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
