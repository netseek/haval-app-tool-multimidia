const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../core.js');
const clone = value => JSON.parse(JSON.stringify(value));
const project = () => C.readPackage(C.exampleProject());
const correction = (camera, operation = 'disable', extra = {}) => ({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', revision: 1, updatedAtMs: 1794312000000, operation, targets: [camera], lat: null, lon: null, note: '', observationId: null, ...extra });

test('valid review keeps null GPS and 5+5-second samples through save/reopen', () => {
  const initial = project(), reopened = C.readPackage(JSON.stringify(C.savePackage(initial, 1794312000100)));
  assert.equal(reopened.observations[1].position, null);
  assert.equal(reopened.observations[0].samples.length, 11);
  assert.deepEqual(reopened.cameras, initial.cameras);
  assert.deepEqual(reopened.observations, initial.observations);
});
test('Kotlin Float identity is preserved at centidegree rounding boundaries', () => {
  const camera = { ...project().cameras[0], bearing: 0.005 };
  camera.key = C.cameraKey(camera);
  assert.equal(camera.key.split('|')[5], '0');
  assert.equal(C.readCamera(camera).key, camera.key);
  assert.equal(C.cameraKey({ ...camera, sourceName: 'Outro nome', useDirection: false }), camera.key);
  const decimal = { ...camera, bearing: 20.005 };
  assert.equal(C.cameraKey(decimal).split('|')[5], '2000');
});
test('forged camera keys and noncanonical UUIDs are rejected', () => {
  const initial = project(); initial.cameras[0].lat += 0.001;
  assert.throws(() => C.readPackage(initial), /chave/);
  const upper = project(); upper.observations[0].id = 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA';
  assert.throws(() => C.readPackage(upper), /identificador/);
});
test('null or old GPS is never coerced to zero/current and complete requires position', () => {
  const initial = project(); initial.observations[0].position.lat = null;
  assert.throws(() => C.readPackage(initial), /número inválido/);
  const old = project(); old.observations[0].position.ageMs = 3001;
  assert.throws(() => C.readPackage(old), /antiga/);
  const missing = project(); missing.observations[0].position = null;
  assert.throws(() => C.readPackage(missing), /posição utilizável/);
});
test('samples outside the capture window and unknown versions are rejected', () => {
  const initial = project(); initial.observations[0].samples[0].elapsedMs -= 1;
  assert.throws(() => C.readPackage(initial), /janela/);
  const newer = project(); newer.version = 3;
  assert.throws(() => C.readPackage(newer), /versão/);
  assert.throws(() => C.readPackage(project(), C.LIMITS.bytes + 1), /64 MiB/);
});
test('limits and duplicate correction IDs are rejected without truncation', () => {
  const initial = project();
  initial.observations = Array(C.LIMITS.observations + 1).fill(initial.observations[0]);
  assert.throws(() => C.readPackage(initial), /limite/);
  const repeated = project(), value = correction(repeated.cameras[0]); repeated.corrections = [value, clone(value)];
  assert.throws(() => C.readPackage(repeated), /identificador repetido/);
  const wrongRange = project(); wrongRange.cameras[0].limitKmh = 301;
  assert.throws(() => C.readPackage(wrongRange), /número inválido/);
});
test('file decoding rejects malformed UTF-8 rather than silently replacing bytes', () => {
  const valid = new TextEncoder().encode(JSON.stringify(project()));
  assert.equal(C.readPackage(C.parseBytes(valid)).observations.length, 2);
  const invalid = new Uint8Array([0x7b, 0x22, 0x78, 0x22, 0x3a, 0x22, 0xc3, 0x28, 0x22, 0x7d]);
  assert.throws(() => C.parseBytes(invalid), /UTF-8 inválido/);
});
test('depth guard excludes quoted braces and rejects nesting beyond 32 before parsing', () => {
  assert.deepEqual(C.parseText('{"note":"{[\\\"texto\\\"]}"}'), { note: '{["texto"]}' });
  const tooDeep = '{"x":' + '['.repeat(32) + '0' + ']'.repeat(32) + '}';
  assert.throws(() => C.parseBytes(new TextEncoder().encode(tooDeep)), /aninhado/);
  assert.throws(() => C.parseText('{}{}'), /JSON/);
});
test('suggestions do not select or mutate any target or source data', () => {
  const initial = project(), before = JSON.stringify(initial);
  const suggested = C.suggestions(initial, initial.observations[0]);
  assert.equal(suggested.filter(v => v.alert).length, 3);
  assert.equal(initial.corrections.length, 0);
  assert.equal(JSON.stringify(initial), before);
  assert.ok(suggested.every(v => v.alert || v.distanceM <= 500));
});
test('an exact correction affects confirmed targets only, never a nearby camera', () => {
  const initial = project(); const target = initial.cameras[0], neighbour = initial.cameras[1];
  const value = C.readCorrection(correction(target));
  assert.equal(C.applications(initial.cameras, [value])[0].state, 'active');
  assert.equal(value.targets.some(v => v.key === neighbour.key), false);
  assert.equal(C.applications([neighbour], [value])[0].state, 'pending');
});
test('duplicate source rows, changed attributes or overlapping active corrections are pending', () => {
  const initial = project(), target = initial.cameras[0], value = correction(target);
  assert.equal(C.applications([target, clone(target)], [value])[0].state, 'pending');
  const changed = { ...target, limitKmh: 70 }; changed.key = C.cameraKey(changed);
  assert.equal(C.applications([changed], [value])[0].state, 'pending');
  const second = correction(target, 'relocate', { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', lat: -15.81, lon: -47.9 });
  assert.ok(C.applications(initial.cameras, [value, second]).every(v => v.state === 'pending'));
});
test('relocation and revocation preserve original targets through interchange', () => {
  const initial = project(), target = clone(initial.cameras[0]);
  initial.corrections = [C.readCorrection(correction(target, 'relocate', { lat: -15.8004, lon: -47.8934 }))];
  const returned = C.readPackage(C.correctionPackage(initial));
  assert.deepEqual(returned.corrections[0].targets[0], target);
  assert.notEqual(returned.corrections[0].lat, target.lat);
  const revoked = C.readCorrection({ ...returned.corrections[0], revision: 2, operation: 'revoke', lat: null, lon: null });
  assert.equal(C.applications(initial.cameras, [revoked])[0].state, 'revoked');
  assert.equal(revoked.id, initial.corrections[0].id);
});
test('merge is idempotent, preserves absent local corrections and requires explicit conflict replacement', () => {
  const initial = project(), local = correction(initial.cameras[0]), unrelated = correction(initial.cameras[1], 'disable', { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' });
  const same = C.mergeCorrections([local, unrelated], [clone(local)]);
  assert.equal(same.unchanged, 1); assert.equal(same.corrections.length, 2);
  const change = { ...local, revision: 2, note: 'Revisado' };
  const kept = C.mergeCorrections([local, unrelated], [change]);
  assert.equal(kept.conflicts.length, 1); assert.equal(kept.corrections.find(v => v.id === local.id).revision, 1);
  const accepted = C.mergeCorrections(kept.corrections, [change], new Set([change.id]));
  assert.equal(accepted.corrections.find(v => v.id === local.id).revision, 2);
  assert.ok(accepted.corrections.some(v => v.id === unrelated.id));
});
test('malicious note is data and known contract fixture can be reopened', () => {
  const initial = project(); initial.corrections = [correction(initial.cameras[0], 'disable', { note: '<img src=x onerror=alert(1)>' })];
  assert.equal(C.readPackage(C.savePackage(initial)).corrections[0].note, '<img src=x onerror=alert(1)>');
  const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures/review-v1.json'), 'utf8'));
  assert.equal(C.readPackage(fixture).observations.length, 2);
});
test('projection roundtrip preserves ordinary coordinates for editable maps', () => {
  const initial = { lat: -23.5505, lon: -46.6333 };
  const projected = C.projectPoint(initial.lat, initial.lon, 16), result = C.unprojectPoint(projected.x, projected.y, 16);
  assert.ok(Math.abs(result.lat - initial.lat) < 1e-8); assert.ok(Math.abs(result.lon - initial.lon) < 1e-8);
});


test('speed corrections preserve raw identity and require version 2', () => {
  const p = project(), target = p.cameras[0], key = target.key;
  const change = C.readCorrection(correction(target, 'speed', { newLimitKmh: 40 }));
  p.corrections = [change];
  const exported = C.correctionPackage(p);
  assert.equal(exported.version, 2);
  assert.equal(C.readPackage(exported).corrections[0].newLimitKmh, 40);
  assert.equal(C.readPackage(C.savePackage(p)).corrections[0].targets[0].key, key);
  assert.equal(target.key, key);
  assert.throws(() => C.readPackage({ ...exported, version: 1 }));
  for (const limit of [0, 301, 40.5, '40', NaN, null])
    assert.throws(() => C.readCorrection({ ...change, newLimitKmh: limit }));
});
test('speed may accompany relocation and revoke must clear it', () => {
  const target = project().cameras[0];
  const change = C.readCorrection(correction(target, 'relocate', { lat: -15.81, lon: -47.91, newLimitKmh: 80 }));
  assert.equal(change.newLimitKmh, 80);
  assert.throws(() => C.readCorrection({ ...change, operation: 'revoke', lat: null, lon: null }));
  assert.equal(C.readCorrection({ ...change, operation: 'revoke', lat: null, lon: null, newLimitKmh: null }).operation, 'revoke');
});
test('passage logs retain each origin and leave unaffiliated alerts unattributed', () => {
  const header = 'epochMs=1795430274613 session=test';
  const rows = C.readRadarLog([
    header + ' seq=1 event=radar_passage origin_coords=OSM:-15.838152,-47.918864;MAPARADAR:-15.838151,-47.918863 closest_m=3',
    header + ' seq=2 event=radar_passage origin_coords=OTHER:-15.841557,-47.950459 origin_count=1 other_name=SCDB',
    header + ' seq=3 event=radar_alert alert_present=true',
    header + ' seq=4 event=radar_alert alert_present=false'
  ].join('\n'), 'radar.log');
  assert.deepEqual(rows.map(row => row.id), ['test:1', 'test:2', 'test:3']);
  assert.deepEqual(rows[0].origins.map(origin => origin.source), ['o', 'm']);
  assert.equal(rows[1].origins[0].sourceName, 'SCDB');
  assert.deepEqual(rows[2].origins, []);
});

test('review import deduplicates snapshots while preserving ambiguous records within one snapshot', () => {
  const current = project();
  const merged = C.mergeReview(current, current);
  assert.equal(merged.cameras.length, current.cameras.length);
  assert.equal(merged.observations.length, current.observations.length);
  const withDuplicate = { ...current, cameras: [...current.cameras, current.cameras[0]] };
  const ambiguous = C.mergeReview(current, withDuplicate);
  assert.equal(C.cameraIndex(ambiguous.cameras).get(current.cameras[0].key).length, 2);
});

test('historical merged passages use distinct original positions only when corroborated', () => {
  const point = { bases: 'MapaRadar+Outros (SCDB)', lat: -15, lon: -47 };
  const event = C.readRadarLog(
    'epochMs=1795430274613 session=t seq=1 event=radar_passage radar_lat=-15 radar_lon=-47 ' +
    'origin_coords=MAPARADAR:-15,-47;OTHER:-15.0001,-47 origin_count=2 origins_omitted=0 other_name=SCDB',
    'radar.log')[0];
  assert.deepEqual(C.historicalPassageOrigins(point, [event]), [
    { source: 'm', lat: -15, lon: -47 },
    { source: 's', lat: -15.0001, lon: -47, sourceName: 'SCDB' }
  ]);
  assert.deepEqual(C.historicalPassageOrigins(point, [event, { ...event,
    origins: [event.origins[0], { ...event.origins[1], lat: -15.0002 }] }]), []);
  assert.deepEqual(C.historicalPassageOrigins(point, [{ ...event, completeOrigins: false }]), []);
});

test('review snapshots expose known and unknown excess status without breaking older packages', () => {
  const input = C.exampleProject();
  const alert = input.observations.flatMap(observation => observation.alerts)[0];
  assert.ok(alert);
  assert.equal(C.readPackage(input).observations.flatMap(observation => observation.alerts)[0].overLimit, null);
  alert.overLimit = true;
  assert.equal(C.readPackage(input).observations.flatMap(observation => observation.alerts)[0].overLimit, true);
  alert.overLimit = "true";
  assert.throws(() => C.readPackage(input), /excesso/);
});
