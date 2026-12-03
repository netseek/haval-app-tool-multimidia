(function () {
  'use strict';
  const C = window.RadarReviewCore;
  const $ = id => document.getElementById(id);
  const ui = Object.fromEntries(['file-input', 'save-project', 'export-corrections', 'package-summary', 'observation-count', 'correction-count', 'observation-select', 'observation-detail', 'focus-observation', 'discard-observation', 'correction-list', 'selected-targets', 'selected-count', 'candidates', 'candidate-summary', 'operation', 'position-fields', 'speed-fields', 'new-limit', 'latitude', 'longitude', 'use-observation-position', 'note', 'confirm-correction', 'editor-error', 'editor-title', 'clear-draft', 'map', 'map-canvas', 'tiles', 'welcome', 'legend', 'scale', 'map-hint', 'map-tooltip', 'map-source', 'map-opacity', 'map-opacity-control', 'map-opacity-value', 'show-paths', 'show-observations', 'status'].map(id => [id.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase()), $(id)]));
  const state = { diagnostics: [], diagnosticPoint: null, project: null, fileName: '', dirty: false, loading: false, observationId: null, index: new Map(), application: [], hiddenSources: new Set(), selected: new Set(), editingId: null, newPosition: null, markers: [], width: 0, height: 0, zoom: 14, center: { lat: -15.8, lon: -47.89 }, tileElements: new Map(), drawing: false, drag: null, tab: 'corrections', logs: new Map(), queued: new Set(), visibleKeys: new Set() };
  const context = ui.mapCanvas.getContext('2d');
  const beforeQueue = new Map();
  const disablesByKey = new Map();
  const queuedRadarKeys = new Set();
  const centralRadarKeys = new Set();
  const correctionRingColors = { queue: '#9a5400', central: '#087760' };
  const observationOriginColor = '#7545a2';
  let central = null;
  let locatedCorrection = null;
  let hoveredCandidate = null;
  let hoveredMapMarker = null;
  let measuring = false;
  let measuredPoints = [];
  const operationLabels = {
    disable: 'Desativar alertas', relocate: 'Corrigir posição', speed: 'Corrigir velocidade', revoke: 'Revogar correção'
  };
  const mayLoadTiles = /^https?:$/.test(location.protocol);
  ui.mapSource.value = 'local';
  function updateMapOpacity() { ui.tiles.style.opacity = Number(ui.mapOpacity.value) / 100; ui.mapOpacityValue.textContent = ui.mapOpacity.value + '%'; }
  ui.mapOpacity.addEventListener('input', updateMapOpacity);
  updateMapOpacity();
  ui.mapSource.title = 'O mapa online consulta o OpenStreetMap e revela a região visualizada.';
  const formatDate = value => new Date(value).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const coordinateText = value => value ? value.lat.toFixed(6) + ', ' + value.lon.toFixed(6) : 'Sem posição utilizável';
  const selectedObservation = () => state.project?.observations.find(o => o.id === state.observationId) || null;
  function element(tag, text, className) { const node = document.createElement(tag); if (text != null) node.textContent = String(text); if (className) node.className = className; return node; }
  function status(message, error = false) { ui.status.textContent = message; ui.status.classList.toggle('error', error); }
  function resetDraft() { state.selected.clear(); state.editingId = null; state.newPosition = null; ui.operation.value = 'disable'; ui.note.value = ''; ui.newLimit.value = ''; ui.latitude.value = ''; ui.longitude.value = ''; ui.editorError.textContent = ''; $('editor-conflicts').replaceChildren(); }
  function updateIndex() {
    state.index = C.cameraIndex(state.project?.cameras || []);
    state.application = C.applications(state.project?.cameras || [], state.project?.corrections || []);
    disablesByKey.clear();
    queuedRadarKeys.clear();
    centralRadarKeys.clear();
    for (const correction of central?.corrections.values() || []) {
      if (correction.operation === 'revoke') continue;
      for (const target of correction.targets) centralRadarKeys.add(target.key);
    }
    for (const { correction, state: applicability } of state.application) {
      if (state.queued.has(correction.id)) for (const target of correction.targets) queuedRadarKeys.add(target.key);
      if (applicability !== 'active' || correction.operation !== 'disable') continue;
      for (const target of correction.targets) disablesByKey.set(target.key, correction);
    }
  }
  function cameraForKey(key) { return state.index.get(key)?.[0] || state.project?.corrections.flatMap(c => c.targets).find(c => c.key === key) || state.project?.observations.flatMap(o => o.alerts.flatMap(a => a.origins)).find(c => c.key === key); }
  function sourceDot(source) { const dot = element('span', null, 'source-dot ' + C.SOURCES[source].shape); dot.style.setProperty('--source', C.SOURCES[source].color); dot.setAttribute('aria-hidden', 'true'); return dot; }
  function formatTarget(camera) {
    const heading = C.cameraLabel(camera) + ' · ' + C.kindLabel(camera);
    const limit = camera.limitKmh == null ? 'Limite não informado' : camera.limitKmh + ' km/h';
    const basis = { TRAFFIC: 'sentido do trânsito', OSM_ORIENTATION: 'orientação da câmera',
      OSM_WAY_ORIENTATION: 'orientação da via OSM', ANTT_INFERRED: 'direção inferida na base ANTT' }[camera.directionBasis];
    const direction = camera.bearing == null ? 'Direção da base não informada' :
      'Direção da base ' + camera.bearing + '°' + (camera.bidirectional ? ' e sentido oposto' : '') +
      (basis ? ' · ' + basis : '') + (camera.useDirection ? '' : ' · filtro de direção desativado');
    return { heading, detail: limit + ' · ' + direction, position: coordinateText(camera) };
  }
  function createTarget(camera, options = {}) {
    const label = element('label', null, 'target-card' + (state.selected.has(camera.key) ? ' selected' : ''));
    const check = element('input'); check.type = 'checkbox'; check.checked = state.selected.has(camera.key); check.disabled = Boolean(options.ambiguous && !check.checked);
    check.setAttribute('aria-label', 'Selecionar ' + C.cameraLabel(camera) + ' em ' + coordinateText(camera));
    check.addEventListener('change', () => { if (check.checked) state.selected.add(camera.key); else state.selected.delete(camera.key); renderEditor(); requestDraw(); });
    const content = element('span', null, 'target-content'), title = element('span', null, 'target-title'), details = formatTarget(camera);
    title.append(sourceDot(camera.source), element('span', details.heading));
    content.append(title, element('span', details.detail, 'target-meta'), element('span', details.position, 'target-meta'));
    const existingDisable = disablesByKey.get(camera.key);
    if (existingDisable && options.showDisableStatus !== false) content.append(element('span', disableStatus(existingDisable), 'target-meta'));
    if (options.reason) content.append(element('span', options.reason, 'target-meta'));
    if (options.ambiguous) content.append(element('span', 'Registro duplicado: correspondência ambígua', 'error'));
    if (options.missing) content.append(element('span', 'Ausente do contexto atual; ficará pendente', 'error'));
    label.append(check, content); return label;
  }
  function renderLegend() {
    ui.legend.replaceChildren();
    for (const [source, info] of Object.entries(C.SOURCES)) {
      const count = state.diagnostics.filter(p => p.source === source).length;
      const label = element('label'), checkbox = element('input'); checkbox.type = 'checkbox'; checkbox.checked = !state.hiddenSources.has(source);
      checkbox.addEventListener('change', () => { if (checkbox.checked) state.hiddenSources.delete(source); else state.hiddenSources.add(source); updateVisibleRadars(); });
      label.append(checkbox, sourceDot(source), element('span', info.name + ' (' + count + ')')); ui.legend.append(label);
    }
    const observation = element('span', null, 'key'); observation.append(element('span', '◎'), element('span', 'Marcação'));
    const corrected = element('span', null, 'key'); corrected.append(element('span', '✚'), element('span', 'Posição corrigida')); ui.legend.append(observation, corrected);
    ui.legend.append(element('span', '◎ Alerta identificado · ponto simples: passagem', 'key'));
    const observationOrigin = element('span', null, 'key');
    const observationSymbol = element('span', null, 'correction-ring');
    observationSymbol.style.setProperty('--ring-color', observationOriginColor);
    observationSymbol.setAttribute('aria-hidden', 'true');
    observationOrigin.append(observationSymbol, element('span', 'Radar da marcação selecionada'));
    ui.legend.append(observationOrigin);
    for (const [group, label] of [['queue', 'Correção na fila'], ['central', 'Correção registrada na central']]) {
      const key = element('span', null, 'key');
      const symbol = element('span', null, 'correction-ring ' + group);
      symbol.style.setProperty('--ring-color', correctionRingColors[group]);
      symbol.setAttribute('aria-hidden', 'true');
      key.append(symbol, element('span', label));
      ui.legend.append(key);
    }
    ui.mapHint.style.bottom = (ui.legend.offsetHeight + 50) + 'px';
  }
  function observationAlertGroups(observation) {
    const groups = new Map();
    for (const alert of observation?.alerts || []) {
      if (!alert.origins.length) continue;
      const key = alert.origins.map(origin => origin.key).sort().join(';');
      if (!groups.has(key)) groups.set(key, { origins: alert.origins, limit: alert.limitKmh, count: 0 });
      groups.get(key).count++;
    }
    return [...groups.values()];
  }
  function renderObservation() {
    const project = state.project, observation = selectedObservation();
    ui.observationSelect.replaceChildren();
    if (!project?.observations.length) { ui.observationSelect.append(element('option', project ? 'Nenhuma marcação neste pacote' : 'Abra um pacote para começar')); ui.observationSelect.disabled = true; }
    else {
      ui.observationSelect.disabled = false;
      for (const [i, value] of project.observations.entries()) { const option = element('option', (i + 1) + ' · ' + formatDate(value.createdAtMs) + (value.state !== 'complete' ? ' · incompleta' : '')); option.value = value.id; option.selected = value.id === state.observationId; ui.observationSelect.append(option); }
    }
    ui.observationDetail.replaceChildren();
    if (observation) {
      const dl = element('dl');
      const add = (name, value) => dl.append(element('dt', name), element('dd', value));
      add('Posição', coordinateText(observation.position));
      add('Registro', observation.state === 'complete' ? 'Completo' : observation.state === 'collecting' ? 'Coleta interrompida ou ainda em andamento' : 'Incompleto');
      if (observation.issue) add('Limitação', observation.issue);
      add('Percurso', observation.samples.length + ' amostras · 5 s antes/depois');
      add('Alertas', observation.alerts.length ? observation.alerts.length + ' no contexto' : 'Nenhum alerta associado');
      if (observation.position) { add('Idade GPS', observation.position.ageMs + ' ms'); add('Precisão', observation.position.accuracyM == null ? 'Não informada' : observation.position.accuracyM + ' m'); add('Rumo', observation.position.bearing == null ? 'Não informado' : observation.position.bearing.toFixed(0) + '°'); }
      ui.observationDetail.append(dl);
      for (const group of observationAlertGroups(observation)) {
        const bases = [...new Set(group.origins.map(C.cameraLabel))].join(' + ');
        const label = [bases, group.limit == null ? null : group.limit + ' km/h',
          group.count + (group.count === 1 ? ' registro' : ' registros')].filter(Boolean).join(' · ');
        ui.observationDetail.append(actionButton(label, () => fitPoints(group.origins)));
      }
    } else ui.observationDetail.append(element('p', project ? 'É possível revisar as correções e selecionar radares diretamente no mapa.' : 'O registro do volante conserva o contexto disponível e ainda não altera os alertas.'));
    ui.focusObservation.disabled = !observation || (!observation.position && !observation.samples.length && !observation.alerts.length);
    ui.discardObservation.disabled = !observation;
    ui.useObservationPosition.disabled = !observation?.position;
  }
  function renderEditor() {
    $('editor-conflicts').replaceChildren();
    ui.editorError.textContent = '';
    if (ui.operation.value === 'relocate' && !state.newPosition && state.selected.size) {
      const seed = selectedObservation()?.position || [...state.selected].map(cameraForKey).find(Boolean);
      if (seed) setNewPosition({ lat: seed.lat, lon: seed.lon });
    }
    ui.editorTitle.textContent = state.editingId ? 'Editar correção pessoal' : 'Preparar correção';
    ui.selectedCount.textContent = state.selected.size;
    ui.selectedTargets.replaceChildren();
    for (const key of state.selected) {
      const camera = cameraForKey(key);
      if (!camera) continue;
      const card = createTarget(camera, { ambiguous: (state.index.get(key)?.length || 0) > 1, missing: !state.index.has(key) });
      card.addEventListener('mouseenter', () => { hoveredCandidate = camera; requestDraw(); });
      card.addEventListener('mouseleave', () => { hoveredCandidate = null; requestDraw(); });
      ui.selectedTargets.append(card);
    }
    if (state.diagnosticPoint?.camera) {
      const check = diagnosticDetail.querySelector('input[type=checkbox]');
      if (check) check.checked = state.selected.has(state.diagnosticPoint.camera.key);
    }
    if (!state.selected.size) ui.selectedTargets.append(element('p', 'Nenhum registro confirmado.', 'muted'));
    if (hoveredCandidate) {
      hoveredCandidate = null;
      requestDraw();
    }
    ui.candidates.replaceChildren();
    const rows = state.project ? C.suggestions(state.project, state.diagnosticPoint ? { position: state.diagnosticPoint, samples: [], alerts: [] } : selectedObservation()) : [];
    ui.candidateSummary.textContent = 'Cadastros próximos (' + rows.length + ')';
    for (const row of rows) {
      const card = createTarget(row.camera, { ambiguous: row.ambiguous,
        reason: row.alert ? 'Origem de um alerta registrado' : Math.round(row.distanceM) + ' m do percurso · não confirmado' });
      card.addEventListener('mouseenter', () => { hoveredCandidate = row.camera; requestDraw(); });
      card.addEventListener('mouseleave', () => { hoveredCandidate = null; requestDraw(); });
      ui.candidates.append(card);
    }
    if (!rows.length) ui.candidates.append(element('p', 'Nenhum cadastro próximo no pacote carregado.', 'help'));
    ui.positionFields.hidden = ui.operation.value !== 'relocate';
    ui.speedFields.hidden = !['speed', 'relocate'].includes(ui.operation.value);
    ui.confirmCorrection.disabled = !state.project || !state.selected.size;
    ui.clearDraft.disabled = !state.project;
  }
  function sameCorrection(a, b) { return b && JSON.stringify(a) === JSON.stringify(b); }
  function correctionGroup(correction) {
    if (state.queued.has(correction.id)) return 'queue';
    return sameCorrection(correction, central?.corrections.get(correction.id)) ? 'central' : 'unverified';
  }
  function disableStatus(correction) {
    return {
      queue: 'Desativação na fila',
      central: 'Desativação registrada na central',
      unverified: 'Desativação registrada no projeto'
    }[correctionGroup(correction)];
  }
  function actionButton(label, handler) {
    const button = element('button', label);
    button.type = 'button';
    button.addEventListener('click', handler);
    return button;
  }
  function correctionCard(correction, group, application) {
    const card = element('article', null, 'correction-card');
    card.id = group + '-correction-' + correction.id;
    card.tabIndex = -1;
    const title = element('h3');
    if (group === 'queue' || group === 'central') {
      const locate = () => {
        locatedCorrection = { id: correction.id, group };
        fitPoints(correction.operation === 'relocate' ? [...correction.targets, correction] : correction.targets);
        ui.mapTooltip.hidden = true;
        showSidebar(false);
        status('Radar destacado no mapa · ' + coordinateText(correction.targets[0]));
      };
      const button = actionButton(operationLabels[correction.operation] + ' · Mostrar no mapa', locate);
      button.className = 'correction-location';
      title.append(button);
      card.classList.add('locatable-correction');
      card.addEventListener('click', event => {
        if (!event.target.closest('button')) locate();
      });
    } else title.textContent = operationLabels[correction.operation];
    card.append(title);
    card.append(element('p', formatDate(correction.updatedAtMs) + ' · revisão ' + correction.revision, 'muted'));
    for (const target of correction.targets) card.append(element('p', C.cameraLabel(target) + ' · ' + coordinateText(target)));
    if (correction.operation === 'relocate') card.append(element('p', 'Nova posição · ' + coordinateText(correction)));
    if (correction.newLimitKmh != null) card.append(element('p', 'Novo limite · ' + correction.newLimitKmh + ' km/h'));
    if (correction.note) card.append(element('p', correction.note));
    if (application?.state === 'pending') card.append(element('p', application.reason, 'help'));
    const buttons = element('div', null, 'button-row');
    const current = group !== 'central' || sameCorrection(correction, state.project?.corrections.find(c => c.id === correction.id));
    if (current && correction.operation !== 'revoke') {
      buttons.append(actionButton('Editar', () => editCorrection(correction)));
      if (group !== 'queue') buttons.append(actionButton('Desfazer', () => revokeCorrection(correction)));
    }
    if (group === 'queue') buttons.append(actionButton('Retirar do lote', () => removeFromQueue(correction.id)));
    if (buttons.childElementCount) card.append(buttons);
    return card;
  }
  function renderCorrections() {
    const groups = { queue: [], central: [], unverified: [] };
    const applications = new Map(state.application.map(a => [a.correction.id, a]));
    for (const application of state.application) {
      const group = correctionGroup(application.correction);
      if (group !== 'central') groups[group].push(application);
    }
    for (const correction of central?.corrections.values() || []) {
      if (correction.operation === 'revoke') continue;
      const application = applications.get(correction.id);
      groups.central.push({ correction, state: sameCorrection(correction, application?.correction) ? application.state : null,
        reason: application?.reason });
    }
    const lists = { queue: $('queue-list'), central: $('central-list'), unverified: ui.correctionList };
    const empty = { queue: 'Nenhuma correção na fila.', central: 'Nenhuma correção registrada no estado disponível.', unverified: 'Nenhuma outra correção local.' };
    for (const [group, rows] of Object.entries(groups)) {
      $(group + '-count').textContent = rows.length;
      lists[group].replaceChildren();
      if (!rows.length) lists[group].append(element('p', empty[group], 'muted'));
      rows.sort((a, b) => b.correction.updatedAtMs - a.correction.updatedAtMs);
      for (const row of rows) lists[group].append(correctionCard(row.correction, group, row));
    }
    $('central-source').textContent = central
      ? central.source + ' · ' + formatDate(central.atMs) + '. A lista reflete o estado registrado nessa data.'
      : 'Importe um pacote exportado pela central para ver o último estado registrado.';
  }
  function render() {
    const project = state.project;
    ui.welcome.hidden = Boolean(project || state.diagnostics.length);
    ui.packageSummary.textContent = project ? state.fileName + (state.dirty ? ' · alterações não salvas' : '') : 'Nenhum pacote aberto';
    ui.observationCount.textContent = project?.observations.length || 0;
    ui.correctionCount.textContent = project?.corrections.filter(c => c.operation !== 'revoke').length || 0;
    ui.saveProject.disabled = !project;
    ui.exportCorrections.disabled = !project || !project.corrections.length;
    ui.exportCorrections.textContent = state.queued.size ? 'Exportar lote (' + state.queued.size + ')' : 'Exportar todas';
    renderObservation(); renderEditor(); renderCorrections(); renderRadarCorrections(); renderLegend(); requestDraw();
  }
  function selectObservation(id, focus = true) { state.diagnosticPoint = null; state.observationId = id; resetDraft(); renderObservation(); renderEditor(); if (focus) fitObservation(); requestDraw(); }
  function showSidebar(show) { document.body.classList.toggle('sidebar-open', show); $('toggle-sidebar').setAttribute('aria-expanded', String(show)); }
  function showTab(tab) { state.tab = tab; for (const name of ['observations', 'corrections']) { $('tab-' + name).setAttribute('aria-selected', String(tab === name)); $(name + '-panel').hidden = tab !== name; } }
  function ask(title, lines, yes = 'Confirmar', no = 'Voltar') {
    const dialog = $('confirm-dialog'); $('confirm-title').textContent = title; $('confirm-description').replaceChildren();
    for (const line of lines) $('confirm-description').append(element('p', line));
    $('dialog-confirm').textContent = yes; $('dialog-cancel').textContent = no;
    return new Promise(resolve => {
      let settled = false;
      const finish = value => { if (settled) return; settled = true; dialog.close(); $('dialog-confirm').removeEventListener('click', confirm); $('dialog-cancel').removeEventListener('click', cancel); dialog.removeEventListener('cancel', escape); resolve(value); };
      const confirm = () => finish(true), cancel = () => finish(false), escape = event => { event.preventDefault(); finish(false); };
      $('dialog-confirm').addEventListener('click', confirm); $('dialog-cancel').addEventListener('click', cancel); dialog.addEventListener('cancel', escape); dialog.showModal();
    });
  }
  async function openFiles(files, fromCentral = false) {
    if (!files.length || state.loading) return;
    state.loading = true;
    ui.fileInput.disabled = true;
    const errors = [];
    let accepted = 0;
    try {
      for (const file of files) try {
        if (file.size > C.LIMITS.bytes) throw new Error('Arquivo acima de 64 MiB.');
        if (/\.json$/i.test(file.name)) {
          const raw = C.parseBytes(await file.arrayBuffer());
          const incoming = C.readPackage(raw, file.size);
          if (fromCentral && raw.schema !== 'impulse.radar.review') throw new Error('Selecione o pacote gerado por “Exportar revisão” no Impulse.');
          if (fromCentral && central && incoming.exportedAtMs < central.atMs) throw new Error('Este pacote é anterior ao último registro da central.');
          const conflicts = C.mergeCorrections(state.project?.corrections || [], incoming.corrections).conflicts;
          state.project = C.mergeReview(state.project, incoming);
          if (fromCentral) {
            central = { source: file.name, atMs: incoming.exportedAtMs, corrections: new Map(incoming.corrections.map(c => [c.id, c])) };
            for (const correction of state.project.corrections) {
              if (!sameCorrection(correction, central.corrections.get(correction.id))) continue;
              beforeQueue.delete(correction.id);
              state.queued.delete(correction.id);
            }
          }
          if (conflicts.length) errors.push(file.name + ' · ' + conflicts.length + ' conflitos mantiveram a revisão aberta.');
        } else {
          const events = C.readRadarLog(await file.text(), file.name);
          if (!events.length) throw new Error('Nenhum registro de radar reconhecido.');
          for (const event of events) state.logs.set(event.id, event);
        }
        accepted++;
      } catch (error) { errors.push(file.name + ' · ' + error.message); }
      if (accepted) {
        state.fileName = 'Revisão local';
        state.dirty = true;
        updateIndex();
        loadDiagnostics(true);
        render();
      }
      status(accepted + ' arquivo(s) incorporado(s).' + (errors.length ? ' ' + errors.join(' | ') : ''), !!errors.length);
    } finally { ui.fileInput.value = ''; $('central-input').value = ''; ui.fileInput.disabled = false; state.loading = false; }
  }
  function download(value, prefix) {
    const json = JSON.stringify(value, null, 2) + '\n', bytes = new TextEncoder().encode(json);
    if (bytes.length > C.LIMITS.bytes) throw new Error('O arquivo excede 64 MiB; nenhum conteúdo foi cortado.');
    const blob = new Blob([bytes], { type: 'application/json;charset=utf-8' }), url = URL.createObjectURL(blob), anchor = element('a');
    anchor.href = url; anchor.download = prefix + '-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json'; document.body.append(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function draftCorrection(keys) {
    const previous = state.project.corrections.find(c => c.id === state.editingId);
    const operation = ui.operation.value, targets = [...keys].map(cameraForKey);
    if (!targets.length || targets.some(camera => !camera || !state.index.has(camera.key))) throw new Error('Selecione ao menos um registro original.');
    if (targets.some(camera => (state.index.get(camera.key)?.length || 0) > 1)) throw new Error('Um alvo possui registros duplicados. Desmarque-o e revise a base.');
    let lat = null, lon = null;
    if (operation === 'relocate') { if (ui.latitude.value.trim() === '' || ui.longitude.value.trim() === '') throw new Error('Informe a nova latitude e longitude, ou arraste a cruz no mapa.'); lat = Number(ui.latitude.value); lon = Number(ui.longitude.value); C.coordinates(lat, lon, 'Nova posição'); }
    if (operation !== 'disable' && targets.length !== 1) throw new Error('Selecione um cadastro para alterar posição ou limite.');
    if (!crypto.randomUUID && !previous) throw new Error('Este navegador não oferece geração segura de identificadores. Use um navegador atual em HTTP local ou HTTPS.');
    return C.readCorrection({ id: previous?.id || crypto.randomUUID(), revision: previous ? previous.revision + 1 : 1, updatedAtMs: Date.now(), operation, targets, lat, lon, newLimitKmh: ['speed', 'relocate'].includes(operation) && ui.newLimit.value.trim() !== '' ? Number(ui.newLimit.value) : null, note: ui.note.value, observationId: previous?.observationId || state.observationId });
  }
  function queueCorrection(id) {
    if (!state.queued.has(id)) beforeQueue.set(id, state.project.corrections.find(c => c.id === id));
    state.queued.add(id);
  }
  function removeFromQueue(id) {
    const previous = beforeQueue.get(id);
    state.project.corrections = state.project.corrections.filter(c => c.id !== id);
    if (previous) state.project.corrections.push(previous);
    beforeQueue.delete(id);
    state.queued.delete(id);
    state.dirty = true;
    resetDraft(); updateIndex(); render();
    status('Correção retirada do lote.');
  }
  async function confirmCorrection() {
    ui.editorError.textContent = '';
    $('editor-conflicts').replaceChildren();
    try {
      const existing = state.project.corrections.filter(c =>
        c.id !== state.editingId && c.operation !== 'revoke' && c.targets.some(t => state.selected.has(t.key)));
      const skipped = new Map();
      if (ui.operation.value === 'disable' && !state.editingId) {
        for (const key of state.selected) {
          const owner = disablesByKey.get(key);
          if (owner) skipped.set(key, owner);
        }
      }
      const keys = new Set([...state.selected].filter(key => !skipped.has(key)));
      const conflicts = existing.filter(c => c.targets.some(t => keys.has(t.key)));
      if (conflicts.length || !keys.size) {
        if (conflicts.length) ui.editorError.textContent = 'Há radares selecionados com uma correção existente.';
        else status('A seleção já tem uma desativação registrada.');
        const groupLabels = { queue: 'Fila atual', central: 'Aplicadas na central', unverified: 'Outras correções locais' };
        for (const correction of conflicts.length ? conflicts : new Set(skipped.values())) {
          const group = correctionGroup(correction);
          const card = element('div', null, 'correction-card');
          card.append(element('h3', groupLabels[group] + ' · ' + operationLabels[correction.operation]));
          for (const target of correction.targets.filter(t => state.selected.has(t.key) && (!conflicts.length || keys.has(t.key)))) {
            card.append(element('p', C.cameraLabel(target) + ' · ' + coordinateText(target)));
          }
          card.append(actionButton('Ver correção existente', () => openCorrection(group, correction.id)));
          $('editor-conflicts').append(card);
        }
        return;
      }
      const draft = draftCorrection(keys);
      const incoming = draft.operation === 'disable' && !state.editingId ?
        draft.targets.map((target, i) => C.readCorrection({ ...draft, id: i ? crypto.randomUUID() : draft.id, targets: [target] })) : [draft];
      const preview = incoming.flatMap(c => c.targets.map(target => C.cameraLabel(target) + ' · ' +
        coordinateText(target) + (c.operation === 'disable' ? ' · desativar' :
          (c.operation === 'relocate' ? ' → ' + coordinateText(c) : '') +
          (c.newLimitKmh == null ? '' : ' · ' + c.newLimitKmh + ' km/h'))));
      for (const [key, correction] of skipped) {
        const target = correction.targets.find(t => t.key === key);
        preview.push(disableStatus(correction) + ' · ' + C.cameraLabel(target) + ' · ' +
          coordinateText(target) + ' · fora deste acréscimo');
      }
      if (!await ask('Adicionar correções ao lote', preview, 'Adicionar à fila', 'Voltar')) return;
      const ids = new Set(incoming.map(c => c.id));
      const values = state.project.corrections.filter(c => !ids.has(c.id)).concat(incoming);
      if (values.length > C.LIMITS.corrections) throw new Error('Limite de correções atingido.');
      for (const id of ids) queueCorrection(id);
      state.project.corrections = values;
      state.dirty = true; resetDraft(); updateIndex(); render(); showTab('corrections');
      status(incoming.length + ' correção(ões) adicionada(s) ao lote.' +
        (skipped.size ? ' ' + skipped.size + ' já tinha(m) desativação registrada.' : ''));
    } catch (error) { ui.editorError.textContent = error.message; status(error.message, true); }
  }
  function openCorrection(group, id) {
    showTab('corrections');
    $(group + '-section').open = true;
    const card = $(group + '-correction-' + id);
    card?.focus();
    card?.scrollIntoView({ block: 'nearest' });
  }
  function editCorrection(correction) {
    state.editingId = correction.id; $('editor-title').scrollIntoView({ block: 'nearest' }); state.observationId = correction.observationId; state.selected = new Set(correction.targets.map(c => c.key)); ui.operation.value = correction.operation; ui.newLimit.value = correction.newLimitKmh ?? ''; ui.note.value = correction.note;
    state.newPosition = correction.operation === 'relocate' ? { lat: correction.lat, lon: correction.lon } : null; ui.latitude.value = state.newPosition?.lat ?? ''; ui.longitude.value = state.newPosition?.lon ?? ''; ui.editorError.textContent = ''; renderObservation(); renderEditor(); fitPoints(correction.targets.concat(state.newPosition ? [state.newPosition] : [])); showSidebar(true); requestDraw();
  }
  async function revokeCorrection(correction) {
    if (!await ask('Desfazer correção?', ['A decisão será marcada como desfeita e poderá ser exportada. Os cadastros originais voltarão a valer na central após a importação.'], 'Desfazer correção', 'Voltar')) return;
    try {
      const revoked = C.readCorrection({ ...correction, revision: correction.revision + 1, updatedAtMs: Date.now(), operation: 'revoke', lat: null, lon: null, newLimitKmh: null });
      queueCorrection(revoked.id);
      state.project.corrections = state.project.corrections.map(c => c.id === revoked.id ? revoked : c); state.dirty = true; resetDraft(); updateIndex(); render(); status('Correção desfeita no projeto. Exporte a decisão para a central.');
    } catch (error) { status('Não foi possível desfazer: ' + error.message + ' A correção anterior foi mantida.', true); }
  }
  function setNewPosition(position) { C.coordinates(position.lat, position.lon); state.newPosition = position; ui.latitude.value = position.lat.toFixed(7); ui.longitude.value = position.lon.toFixed(7); requestDraw(); }
  function screenPoint(point) { const center = C.projectPoint(state.center.lat, state.center.lon, state.zoom), projected = C.projectPoint(point.lat, point.lon, state.zoom), size = 256 * 2 ** state.zoom; let dx = projected.x - center.x; if (dx > size / 2) dx -= size; if (dx < -size / 2) dx += size; return { x: dx + state.width / 2, y: projected.y - center.y + state.height / 2 }; }
  function geoPoint(x, y) { const center = C.projectPoint(state.center.lat, state.center.lon, state.zoom); return C.unprojectPoint(center.x + x - state.width / 2, center.y + y - state.height / 2, state.zoom); }
  function fitPoints(points) {
    const values = points.filter(p => p && Number.isFinite(p.lat) && Number.isFinite(p.lon)); if (!values.length) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const value of values) { const point = C.projectPoint(value.lat, value.lon); minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x); minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y); }
    state.center = C.unprojectPoint((minX + maxX) / 2, (minY + maxY) / 2);
    const ratio = Math.min((state.width - 100) / Math.max(maxX - minX, 0.00008), (state.height - 160) / Math.max(maxY - minY, 0.00008)); state.zoom = Math.max(3, Math.min(18, Math.floor(Math.log2(Math.max(8, ratio))))); requestDraw();
  }
  function fitObservation() {
    const o = selectedObservation();
    if (o) fitPoints([o.position, ...o.samples, ...o.alerts, ...o.alerts.flatMap(a => a.origins)]);
  }
  function fitAll() { fitPoints(state.visiblePoints || []); }
  function zoomBy(amount, anchor) { const next = Math.max(3, Math.min(19, state.zoom + amount)); if (next === state.zoom) return; const before = anchor ? geoPoint(anchor.x, anchor.y) : null; state.zoom = next; if (before) { const after = screenPoint(before), center = C.projectPoint(state.center.lat, state.center.lon, state.zoom); state.center = C.unprojectPoint(center.x + after.x - anchor.x, center.y + after.y - anchor.y, state.zoom); } requestDraw(); }
  function drawTiles() {
    if ((!state.project && !state.diagnostics.length) || !mayLoadTiles || ui.mapSource.value !== 'osm') { ui.tiles.replaceChildren(); state.tileElements.clear(); return; }
    const count = 2 ** state.zoom, center = C.projectPoint(state.center.lat, state.center.lon, state.zoom), left = center.x - state.width / 2, top = center.y - state.height / 2;
    const needed = new Set();
    for (let x = Math.floor(left / 256); x <= Math.floor((left + state.width) / 256); x++) for (let y = Math.floor(top / 256); y <= Math.floor((top + state.height) / 256); y++) {
      if (y < 0 || y >= count) continue; const normalizedX = (x % count + count) % count, key = state.zoom + '/' + x + '/' + y; needed.add(key);
      let image = state.tileElements.get(key);
      if (!image) { image = element('img'); image.alt = ''; image.draggable = false; image.referrerPolicy = 'strict-origin-when-cross-origin'; image.src = 'https://tile.openstreetmap.org/' + state.zoom + '/' + normalizedX + '/' + y + '.png'; image.addEventListener('error', () => { image.hidden = true; }); state.tileElements.set(key, image); ui.tiles.append(image); }
      image.style.left = Math.round(x * 256 - left) + 'px'; image.style.top = Math.round(y * 256 - top) + 'px';
    }
    for (const [key, image] of state.tileElements) if (!needed.has(key)) { image.remove(); state.tileElements.delete(key); }
  }
  function cameraShape(camera, point, radius, selected, disabled) {
    context.beginPath(); const shape = C.SOURCES[camera.source].shape;
    if (shape === 'triangle') { context.moveTo(point.x, point.y - radius - 1); context.lineTo(point.x + radius + 1, point.y + radius); context.lineTo(point.x - radius - 1, point.y + radius); context.closePath(); }
    else if (shape === 'square') context.rect(point.x - radius, point.y - radius, radius * 2, radius * 2);
    else if (shape === 'diamond') { context.moveTo(point.x, point.y - radius - 1); context.lineTo(point.x + radius + 1, point.y); context.lineTo(point.x, point.y + radius + 1); context.lineTo(point.x - radius - 1, point.y); context.closePath(); }
    else context.arc(point.x, point.y, radius, 0, Math.PI * 2);
    context.fillStyle = C.SOURCES[camera.source].color; context.fill(); context.strokeStyle = '#ffffff'; context.lineWidth = 1; context.stroke();
    if (selected) { context.beginPath(); context.arc(point.x, point.y, radius + 4, 0, Math.PI * 2); context.strokeStyle = '#172b3a'; context.lineWidth = 2; context.stroke(); }
    if (disabled) { context.beginPath(); context.moveTo(point.x - 6, point.y - 6); context.lineTo(point.x + 6, point.y + 6); context.moveTo(point.x + 6, point.y - 6); context.lineTo(point.x - 6, point.y + 6); context.strokeStyle = '#172b3a'; context.lineWidth = 2; context.stroke(); }
    if (selected && Number.isFinite(camera.bearing)) {
      drawBearing(point, camera.bearing);
      if (camera.bidirectional) drawBearing(point, camera.bearing + 180);
    }
  }
  function drawBearing(point, bearing) {
    const radians = bearing * Math.PI / 180;
    const dx = Math.sin(radians), dy = -Math.cos(radians);
    const tipX = point.x + dx * 24, tipY = point.y + dy * 24;
    const neckX = tipX - dx * 6, neckY = tipY - dy * 6;
    context.beginPath();
    context.moveTo(point.x + dx * 10, point.y + dy * 10);
    context.lineTo(tipX, tipY);
    context.lineTo(neckX - dy * 4, neckY + dx * 4);
    context.moveTo(tipX, tipY);
    context.lineTo(neckX + dy * 4, neckY - dx * 4);
    context.strokeStyle = '#ffffff'; context.lineWidth = 4; context.stroke();
    context.strokeStyle = '#124a70'; context.lineWidth = 2; context.stroke();
  }
  const diagnosticDetail = $('diagnostic-detail');
  const localDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' });
  function matchesRadarKind(event, kind) {
    if (kind === 'overspeed') return event.type === 'alert' && (event.alertKind === 'OVERSPEED' || event.overLimit === true);
    return kind === 'all' || event.type === kind;
  }
  function diagnosticPoints() {
    const query = $('radar-search').value.trim().toLowerCase();
    const date = $('radar-date').value;
    const kind = $('radar-kind').value;
    return state.diagnostics.filter(p =>
      !state.hiddenSources.has(p.source) &&
      (!query || (p.bases + ' ' + coordinateText(p) + ' ' + (p.camera?.limitKmh ?? '')).toLowerCase().includes(query)) &&
      p.events.some(e => (!date || e.day === date) && matchesRadarKind(e, kind)));
  }
  function updateVisibleRadars() {
    const points = diagnosticPoints();
    state.visiblePoints = points;
    state.visibleKeys = new Set(points.map(p => p.camera?.key).filter(Boolean));
    const date = $('radar-date').value;
    state.visibleAlertKeys = new Set();
    for (const point of points) {
      point.hasVisibleAlert = point.events.some(e => e.type === 'alert' && (!date || date === e.day));
      if (point.camera && point.hasVisibleAlert) state.visibleAlertKeys.add(point.camera.key);
    }
    if (state.diagnosticPoint && !points.includes(state.diagnosticPoint)) {
      state.diagnosticPoint = null;
      diagnosticDetail.textContent = 'Selecione um radar no mapa para ver o cadastro.';
      renderEditor();
    }
    const kind = $('radar-kind').value;
    const unlocatedAlerts = [...state.logs.values()].filter(e => e.type === 'alert' && !e.origins.length &&
      matchesRadarKind(e, kind) && (!date || localDay.format(e.atMs) === date));
    const unidentified = unlocatedAlerts.length;
    const overspeed = unlocatedAlerts.filter(e => e.alertKind === 'OVERSPEED').sort((a, b) => b.atMs - a.atMs);
    const excessDetails = $('overspeed-events');
    excessDetails.hidden = kind !== 'overspeed' && !overspeed.length;
    excessDetails.open = kind === 'overspeed';
    $('overspeed-summary').textContent = 'Excessos sem posição (' + overspeed.length + ')';
    $('overspeed-list').replaceChildren(...overspeed.map(e => element('li', formatDate(e.atMs))));
    $('diagnostic-count').textContent = points.length + ' radares' +
      (unidentified ? ' · ' + unidentified + ' eventos de alerta sem cadastro associado' : '');
    requestDraw();
  }
  function renderRadarCorrections() {
    const container = $('radar-corrections');
    const key = state.diagnosticPoint?.camera?.key;
    if (!container || !key) return;
    const matches = c => c.targets.some(target => target.key === key);
    const labels = { queue: 'Na fila', central: 'Registrada na central', unverified: 'Correção local sem confirmação' };
    const rows = [];
    for (const c of central?.corrections.values() || []) {
      if (c.operation !== 'revoke' && matches(c)) rows.push({ correction: c, group: 'central' });
    }
    for (const c of state.project?.corrections || []) {
      if (!matches(c)) continue;
      const group = correctionGroup(c);
      if (group !== 'central') rows.push({ correction: c, group });
    }
    container.hidden = !rows.length;
    container.replaceChildren();
    if (!rows.length) return;
    container.append(element('h3', 'Correções deste radar'));
    for (const { correction: c, group } of rows) {
      const item = element('div', null, 'radar-correction-status');
      item.append(element('strong', labels[group]));
      const summary = [operationLabels[c.operation], 'revisão ' + c.revision];
      if (c.newLimitKmh != null) summary.push(c.newLimitKmh + ' km/h');
      if (c.operation === 'relocate') summary.push(coordinateText(c));
      if (group === 'central') summary.push('registro de ' + formatDate(central.atMs));
      item.append(element('p', summary.join(' · ')),
        actionButton('Ver correção', () => openCorrection(group, c.id)));
      container.append(item);
    }
    const active = state.project?.corrections.find(c => c.operation !== 'revoke' && matches(c));
    if (active) container.append(actionButton('Editar correção existente', () => editCorrection(active)));
  }
  function inspectRadar(p) {
    diagnosticDetail.replaceChildren(element('strong', p.bases + ' · ' + coordinateText(p)));
    diagnosticDetail.append(element('p', p.events.some(e => e.type === 'alert') ? 'Alerta identificado no histórico' : 'Passagem registrada', 'help'));
    if (p.camera) {
      diagnosticDetail.append(createTarget(p.camera, {
        ambiguous: state.index.get(p.camera.key)?.length !== 1, showDisableStatus: false
      }));
      const correctionStatus = element('section');
      correctionStatus.id = 'radar-corrections';
      correctionStatus.setAttribute('aria-label', 'Correções deste radar');
      diagnosticDetail.append(correctionStatus);
      renderRadarCorrections();
      if (state.index.get(p.camera.key)?.length === 1) {
        diagnosticDetail.append(actionButton('Preparar correção', () => {
          if (state.editingId) resetDraft();
          state.selected.add(p.camera.key);
          renderEditor();
          requestDraw();
          ui.editorTitle.scrollIntoView({ block: 'start' });
        }));
      }
    } else {
      diagnosticDetail.append(element('p', 'O log informa a base e as coordenadas. Para corrigir este radar, carregue o cadastro original.'));
      diagnosticDetail.append(actionButton('Importar pacote de revisão', () => ui.fileInput.click()));
    }
    if (p.events.length) {
      const history = element('details');
      history.append(element('summary', 'Histórico · ' + p.events.length + ' registros'));
      for (const e of p.events.slice(0, 50)) {
        const extra = e.directionSource ?
          ' · direção aplicada ' + e.directionSource + ' · diferença ' + e.headingDelta + '°' : '';
        history.append(element('p', (e.type === 'alert' ? 'Alerta · ' : 'Passagem · ') +
          e.at + extra + (e.ref ? ' · ' + e.ref : '')));
      }
      if (p.events.length > 50) history.append(element('p', 'Outros registros estão nos arquivos da coleta.'));
      diagnosticDetail.append(history);
    }
  }
  function chooseDiagnostic(p) {
    state.diagnosticPoint = p;
    if (!selectedObservation()?.alerts.some(a => a.origins.some(c => c.key === p.camera?.key))) state.observationId = null;
    inspectRadar(p);
    $('candidates-section').open = true;
    renderObservation(); renderEditor(); requestDraw();
    showSidebar(true);
    diagnosticDetail.scrollIntoView({ block: 'nearest' });
  }
  function drawDiagnosticContext() {
    for (const p of state.visiblePoints || []) {
      if (p.camera) continue;
      const xy = screenPoint(p);
      if (xy.x < 0 || xy.y < 0 || xy.x > state.width || xy.y > state.height) continue;
      context.beginPath();
      context.arc(xy.x, xy.y, state.diagnosticPoint === p ? 8 : 5, 0, Math.PI * 2);
      context.fillStyle = p.suspect ? '#ce6420' : '#7e8b96';
      context.fill();
      context.strokeStyle = '#ffffff'; context.lineWidth = 2; context.stroke();
      if (p.hasVisibleAlert) drawAlertRing(xy);
      state.markers.push({ ...xy, type: 'diagnostic', point: p });
    }
  }
  function loadDiagnostics(focus = false) {
    const grouped = new Map();
    const camerasAt = new Map();
    for (const c of state.project?.cameras || []) {
      const key = C.cameraLocation(c);
      const matches = camerasAt.get(key) || [];
      matches.push(c); camerasAt.set(key, matches);
    }
    function add({ source, lat, lon, camera, bases, sourceName }, event) {
      const key = C.cameraLocation({ source: source || bases, lat, lon });
      const matches = (camerasAt.get(key) || []).filter(c => !sourceName || c.sourceName?.toLowerCase() === sourceName.toLowerCase());
      const origin = camera || (matches.length === 1 ? matches[0] : null);
      const id = origin?.key || key + ':' + (sourceName || '');
      if (!grouped.has(id)) grouped.set(id, { id: grouped.size + 1, lat: origin?.lat ?? lat,
        lon: origin?.lon ?? lon, source,
        bases: origin ? C.cameraLabel(origin) : sourceName || C.SOURCES[source]?.name || bases,
        camera: origin, events: [], seen: new Set() });
      const row = grouped.get(id), eventId = event.id || event.ref || event.at;
      if (!row.seen.has(eventId)) { row.seen.add(eventId); row.events.push(event); }
    }
    for (const e of state.logs.values()) for (const origin of e.origins) {
      add(origin, { ...e, at: formatDate(e.atMs), day: localDay.format(e.atMs) });
    }
    for (const o of state.project?.observations || []) for (const a of o.alerts) {
      for (const c of a.origins) add({ ...c, camera: c }, { id: a.atMs + ':' + c.key,
        type: 'alert', overLimit: a.overLimit, at: formatDate(a.atMs), day: localDay.format(a.atMs) });
    }
    state.diagnostics = [...grouped.values()];
    for (const p of state.diagnostics) p.suspect = p.events.some(e => e.suspect);
    state.diagnosticPoint = null;
    diagnosticDetail.textContent = 'Selecione um radar no mapa para ver o cadastro.';
    ui.welcome.hidden = Boolean(state.project || state.diagnostics.length);
    updateVisibleRadars();
    renderLegend();
    if (focus && state.visiblePoints.length) fitPoints(state.visiblePoints);
  }
  $('load-diagnostics').addEventListener('click', fitAll);
  for (const id of ['radar-search', 'radar-date', 'radar-kind']) {
    $(id).addEventListener(id === 'radar-search' ? 'input' : 'change', updateVisibleRadars);
  }
  let coordinateSearchTimer;
  $('radar-search').addEventListener('input', () => {
    clearTimeout(coordinateSearchTimer);
    const value = $('radar-search').value.trim();
    if (!/^[+-]?\d{1,2}\.\d+\s*,\s*[+-]?\d{1,3}\.\d+$/.test(value)) return;
    coordinateSearchTimer = setTimeout(() => {
      if (state.visiblePoints.length) fitPoints(state.visiblePoints);
    }, 500);
  });
  $('clear-radar-search').addEventListener('click', () => {
    clearTimeout(coordinateSearchTimer);
    $('radar-search').value = '';
    updateVisibleRadars();
    $('radar-search').focus();
  });
  function draw() {
    state.drawing = false; const ratio = window.devicePixelRatio || 1;
    if (ui.mapCanvas.width !== Math.round(state.width * ratio) || ui.mapCanvas.height !== Math.round(state.height * ratio)) { ui.mapCanvas.width = Math.round(state.width * ratio); ui.mapCanvas.height = Math.round(state.height * ratio); }
    context.setTransform(ratio, 0, 0, ratio, 0, 0); context.clearRect(0, 0, state.width, state.height); state.markers = []; drawTiles();
    drawDiagnosticContext();
    if (!state.project) return;
    const groups = ui.showObservations.checked ? observationAlertGroups(selectedObservation()) : [];
    const highlighted = new Set(groups.flatMap(g => g.origins.map(origin => origin.key)));
    if (ui.showPaths.checked) for (const observation of state.project.observations) {
      if (!observation.samples.length) continue; context.beginPath();
      observation.samples.forEach((sample, i) => { const p = screenPoint(sample); if (!i) context.moveTo(p.x, p.y); else context.lineTo(p.x, p.y); }); context.strokeStyle = observation.id === state.observationId ? '#f29b1b' : '#a4aeba'; context.lineWidth = observation.id === state.observationId ? 3 : 1.5; context.stroke();
    }
    for (const group of groups) {
      const origins = group.origins.filter(c => state.visibleKeys.has(c.key) && !state.hiddenSources.has(c.source));
      if (origins.length < 2) continue;
      context.beginPath();
      for (const [i, camera] of origins.entries()) {
        const point = screenPoint(camera);
        if (i === 0) context.moveTo(point.x, point.y); else context.lineTo(point.x, point.y);
      }
      context.strokeStyle = observationOriginColor; context.lineWidth = 1.5; context.stroke();
    }
    const corrected = new Map(); for (const application of state.application) if (application.state === 'active') for (const target of application.correction.targets) corrected.set(target.key, application.correction);
    for (const camera of state.project.cameras) {
      if (state.hiddenSources.has(camera.source) || !state.visibleKeys.has(camera.key)) continue;
      const point = screenPoint(camera), correction = corrected.get(camera.key);
      const selected = state.selected.has(camera.key) || state.diagnosticPoint?.camera?.key === camera.key;
      if (point.x >= -14 && point.y >= -14 && point.x <= state.width + 14 && point.y <= state.height + 14) {
        context.globalAlpha = correction ? 0.55 : 1;
        cameraShape(camera, point, selected ? 6 : state.zoom < 11 ? 2.4 : 4.5, selected, correction?.operation === 'disable');
        context.globalAlpha = 1;
        if (highlighted.has(camera.key)) drawRadarRing(point, state.zoom < 11 ? 6 : 9, observationOriginColor, [], 2);
        else if (state.visibleAlertKeys.has(camera.key)) drawAlertRing(point);
        state.markers.push({ ...point, type: 'camera', camera });
      }
      if (correction?.operation === 'relocate') { const moved = screenPoint(correction); if (moved.x > -16 && moved.y > -16 && moved.x < state.width + 16 && moved.y < state.height + 16) { cameraShape(camera, moved, 5.5, selected, false); context.beginPath(); context.arc(moved.x, moved.y, 9, 0, Math.PI * 2); context.strokeStyle = '#146b5b'; context.lineWidth = 2; context.stroke(); state.markers.push({ ...moved, type: 'camera', camera, moved: true }); } }
    }
    if (ui.showObservations.checked) for (const observation of state.project.observations) {
      if (!observation.position) continue; const p = screenPoint(observation.position), selected = observation.id === state.observationId;
      context.beginPath(); context.arc(p.x, p.y, selected ? 8 : 6, 0, Math.PI * 2); context.fillStyle = selected ? '#f29b1b' : '#fff'; context.fill(); context.strokeStyle = '#172b3a'; context.lineWidth = 2; context.stroke(); context.beginPath(); context.arc(p.x, p.y, 2, 0, Math.PI * 2); context.fillStyle = '#172b3a'; context.fill(); state.markers.push({ ...p, type: 'observation', observation });
    }
    if (ui.operation.value === 'relocate' && state.newPosition) { const p = screenPoint(state.newPosition); context.beginPath(); context.arc(p.x, p.y, 11, 0, Math.PI * 2); context.fillStyle = '#ffffff'; context.fill(); context.strokeStyle = '#b84c0c'; context.lineWidth = 2; context.stroke(); context.beginPath(); context.moveTo(p.x - 15, p.y); context.lineTo(p.x + 15, p.y); context.moveTo(p.x, p.y - 15); context.lineTo(p.x, p.y + 15); context.stroke(); state.markers.push({ ...p, type: 'draft' }); }
    drawLocatedCorrection();
    if (measuredPoints.length) {
      const points = measuredPoints.map(screenPoint);
      if (points.length === 2) {
        context.beginPath(); context.moveTo(points[0].x, points[0].y); context.lineTo(points[1].x, points[1].y);
        context.strokeStyle = '#b22a51'; context.lineWidth = 2; context.stroke();
      }
      for (const [i, point] of points.entries()) {
        context.beginPath(); context.arc(point.x, point.y, 7, 0, Math.PI * 2);
        context.fillStyle = '#b22a51'; context.fill(); context.fillStyle = '#fff';
        context.font = 'bold 10px sans-serif'; context.textAlign = 'center'; context.textBaseline = 'middle';
        context.fillText(String(i + 1), point.x, point.y);
      }
    }
    for (const marker of state.markers) {
      if (marker.type === 'camera') drawCorrectionStatus(marker, marker.camera.key);
    }
    if (hoveredCandidate) {
      const point = screenPoint(hoveredCandidate);
      cameraShape(hoveredCandidate, point, 7, true, disablesByKey.has(hoveredCandidate.key));
      drawRadarRing(point, 22, '#172b3a');
      drawCorrectionStatus(point, hoveredCandidate.key);
    }
    if (hoveredMapMarker) {
      const marker = state.markers.find(item => item.camera?.key === hoveredMapMarker.camera.key &&
        Boolean(item.moved) === Boolean(hoveredMapMarker.moved));
      if (marker) {
        drawBearing(marker, marker.camera.bearing);
        if (marker.camera.bidirectional) drawBearing(marker, marker.camera.bearing + 180);
      }
    }
    const metresPerPixel = Math.cos(state.center.lat * Math.PI / 180) * 40075016.686 / (256 * 2 ** state.zoom), target = metresPerPixel * 80, pow = 10 ** Math.floor(Math.log10(target)), scale = [1, 2, 5, 10].map(n => n * pow).filter(n => n <= target).pop() || pow;
    ui.scale.textContent = (scale >= 1000 ? (scale / 1000) + ' km' : Math.round(scale) + ' m') + ' · zoom ' + state.zoom;
    const length = scale / metresPerPixel, x = state.width - length - 16, y = state.height - 36; context.strokeStyle = '#263c46'; context.lineWidth = 2; context.beginPath(); context.moveTo(x, y - 4); context.lineTo(x, y); context.lineTo(x + length, y); context.lineTo(x + length, y - 4); context.stroke();
  }
  function drawLocatedCorrection() {
    if (!locatedCorrection) return;
    const { id, group } = locatedCorrection;
    const correction = group === 'central' ? central?.corrections.get(id) :
      state.queued.has(id) && state.project.corrections.find(c => c.id === id);
    if (!correction || (group === 'central' && correction.operation === 'revoke')) return;
    const drawTarget = (camera, position, moved = false) => {
      const point = screenPoint(position);
      if (point.x < -16 || point.y < -16 || point.x > state.width + 16 || point.y > state.height + 16) return;
      cameraShape(camera, point, 7, true, !moved && correction.operation === 'disable');
      drawRadarRing(point, 22, '#172b3a');
      state.markers.push({ ...point, type: 'camera', camera, moved });
    };
    for (const camera of correction.targets) drawTarget(camera, camera);
    if (correction.operation === 'relocate') drawTarget(correction.targets[0], correction, true);
  }
  function drawCorrectionStatus(point, key) {
    const queued = queuedRadarKeys.has(key);
    const distant = state.zoom < 11;
    const width = distant ? 1.25 : 1.6;
    const radius = state.visibleAlertKeys.has(key) ? (distant ? 8 : 12) : (distant ? 5.5 : 9);
    if (queued) drawRadarRing(point, radius, correctionRingColors.queue, distant ? [2, 2] : [3, 2], width);
    if (centralRadarKeys.has(key)) {
      drawRadarRing(point, radius + (queued ? (distant ? 2.5 : 3) : 0), correctionRingColors.central, [], width);
    }
  }
  function drawAlertRing(point) {
    drawRadarRing(point, state.zoom < 11 ? 6 : 9, '#172b3a', [], state.zoom < 11 ? 1 : 1.5);
  }
  function drawRadarRing(point, radius, color, dash = [], width = 3) {
    context.save();
    context.beginPath();
    context.arc(point.x, point.y, radius, 0, Math.PI * 2);
    context.strokeStyle = color;
    context.lineWidth = width;
    context.setLineDash(dash);
    context.stroke();
    context.restore();
  }
  function requestDraw() { if (!state.drawing) { state.drawing = true; requestAnimationFrame(draw); } }
  function resize() { state.width = ui.map.clientWidth; state.height = ui.map.clientHeight; requestDraw(); ui.mapHint.style.bottom = (ui.legend.offsetHeight + 50) + 'px'; }
  function pointerPosition(event) { const rect = ui.mapCanvas.getBoundingClientRect(); return { x: event.clientX - rect.left, y: event.clientY - rect.top }; }
  function hit(point) { let closest = null, best = 14; for (let i = state.markers.length - 1; i >= 0; i--) { const marker = state.markers[i], distance = Math.hypot(marker.x - point.x, marker.y - point.y); if (distance < best) { closest = marker; best = distance; } } return closest; }
  ui.mapCanvas.addEventListener('pointerdown', event => { if (event.button !== 0 || (!state.project && !state.diagnostics.length)) return; const p = pointerPosition(event), marker = hit(p); state.drag = { pointerId: event.pointerId, start: p, previous: p, distance: 0, kind: marker?.type === 'draft' ? 'draft' : 'pan' }; ui.mapCanvas.setPointerCapture(event.pointerId); ui.mapTooltip.hidden = true; });
  ui.mapCanvas.addEventListener('pointermove', event => {
    const p = pointerPosition(event);
    if (state.drag?.pointerId === event.pointerId) {
      const drag = state.drag; drag.distance = Math.max(drag.distance, Math.hypot(p.x - drag.start.x, p.y - drag.start.y));
      if (drag.kind === 'draft') setNewPosition(geoPoint(p.x, p.y));
      else { const center = C.projectPoint(state.center.lat, state.center.lon, state.zoom); state.center = C.unprojectPoint(center.x - p.x + drag.previous.x, center.y - p.y + drag.previous.y, state.zoom); requestDraw(); }
      drag.previous = p; return;
    }
    const marker = hit(p);
    const hovered = marker?.type === 'camera' && Number.isFinite(marker.camera.bearing) ? marker : null;
    if (hovered?.camera.key !== hoveredMapMarker?.camera.key || hovered?.moved !== hoveredMapMarker?.moved) {
      hoveredMapMarker = hovered;
      requestDraw();
    }
    if (!marker) { ui.mapTooltip.hidden = true; return; }
    ui.mapTooltip.textContent = marker.type === 'diagnostic' ? 'Passagem · ' + marker.point.bases + '\n' + marker.point.events.map(e => e.at).join(', ') : marker.type === 'camera' ? [formatTarget(marker.camera).heading, formatTarget(marker.camera).detail, marker.moved ? 'Posição corrigida' : coordinateText(marker.camera)].join('\n') : marker.type === 'observation' ? 'Marcação · ' + formatDate(marker.observation.createdAtMs) : 'Arraste para ajustar a nova posição';
    ui.mapTooltip.style.left = Math.min(p.x + 15, Math.max(5, state.width - 265)) + 'px'; ui.mapTooltip.style.top = Math.max(5, Math.min(p.y + 15, state.height - 115)) + 'px'; ui.mapTooltip.hidden = false;
  });
  function endPointer(event, cancelled) {
    const drag = state.drag; if (!drag || drag.pointerId !== event.pointerId) return; state.drag = null;
    if (ui.mapCanvas.hasPointerCapture(event.pointerId)) ui.mapCanvas.releasePointerCapture(event.pointerId);
    if (cancelled || drag.distance > 4 || (drag.kind === 'draft' && !measuring)) return;
    const marker = hit(pointerPosition(event));
    if (measuring) {
      const point = marker?.type === 'camera' ? (marker.moved ? state.application.find(a => a.correction.targets.some(t => t.key === marker.camera.key) && a.correction.operation === 'relocate')?.correction : marker.camera) :
        marker?.type === 'diagnostic' ? marker.point : marker?.type === 'observation' ? marker.observation.position : null;
      const click = pointerPosition(event);
      let chosen = point;
      if (!chosen && ui.showPaths.checked) {
        let best = 12;
        for (const observation of state.project?.observations || []) for (const sample of observation.samples) {
          const position = screenPoint(sample), delta = Math.hypot(position.x - click.x, position.y - click.y);
          if (delta < best) { best = delta; chosen = sample; }
        }
      }
      if (measuredPoints.length === 2) measuredPoints = [];
      measuredPoints.push(chosen || geoPoint(click.x, click.y));
      $('measure-clear').hidden = false;
      if (measuredPoints.length === 2) {
        const metres = C.distance(measuredPoints[0], measuredPoints[1]);
        $('measure-result').textContent = metres < 1000 ? metres.toFixed(1) + ' m' : (metres / 1000).toFixed(2) + ' km';
      } else $('measure-result').textContent = 'Selecione o segundo ponto';
      requestDraw(); return;
    }
    if (marker?.type === 'diagnostic') chooseDiagnostic(marker.point);
    else if (marker?.type === 'observation') { selectObservation(marker.observation.id, false); showSidebar(true); }
    else if (marker?.type === 'camera') {
      const row = state.diagnostics.find(p => p.camera?.key === marker.camera.key);
      if (row) chooseDiagnostic(row);
      showSidebar(true);
    }
  }
  ui.mapCanvas.addEventListener('pointerup', event => endPointer(event, false)); ui.mapCanvas.addEventListener('pointercancel', event => endPointer(event, true));
  $('measure-toggle').addEventListener('click', () => {
    measuring = !measuring;
    $('measure-toggle').setAttribute('aria-pressed', String(measuring));
    $('measure-result').textContent = measuring ? 'Selecione dois pontos no mapa' : '';
    measuredPoints = []; $('measure-clear').hidden = true; requestDraw();
  });
  $('measure-clear').addEventListener('click', () => {
    measuredPoints = []; $('measure-clear').hidden = true;
    $('measure-result').textContent = measuring ? 'Selecione dois pontos no mapa' : '';
    requestDraw();
  });
  ui.mapCanvas.addEventListener('pointerleave', () => {
    if (!state.drag) ui.mapTooltip.hidden = true;
    if (hoveredMapMarker) { hoveredMapMarker = null; requestDraw(); }
  });
  ui.mapCanvas.addEventListener('wheel', event => { if (!state.project && !state.diagnostics.length) return; event.preventDefault(); zoomBy(event.deltaY < 0 ? 1 : -1, pointerPosition(event)); }, { passive: false });
  ui.map.addEventListener('keydown', event => { if (event.target !== ui.map) return; if (event.key === '+' || event.key === '=') { event.preventDefault(); zoomBy(1); } else if (event.key === '-') { event.preventDefault(); zoomBy(-1); } else if (event.key === 'Home') { event.preventDefault(); fitAll(); } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) { event.preventDefault(); const point = C.projectPoint(state.center.lat, state.center.lon, state.zoom); state.center = C.unprojectPoint(point.x + (event.key === 'ArrowRight' ? 80 : event.key === 'ArrowLeft' ? -80 : 0), point.y + (event.key === 'ArrowDown' ? 80 : event.key === 'ArrowUp' ? -80 : 0), state.zoom); requestDraw(); } });
  $('toggle-sidebar').addEventListener('click', () => showSidebar(!document.body.classList.contains('sidebar-open'))); $('close-sidebar').addEventListener('click', () => showSidebar(false)); $('sidebar-backdrop').addEventListener('click', () => showSidebar(false));
  $('tab-observations').addEventListener('click', () => showTab('observations')); $('tab-corrections').addEventListener('click', () => showTab('corrections'));
  ui.fileInput.addEventListener('change', () => openFiles([...ui.fileInput.files]));
  $('central-input').addEventListener('change', event => openFiles([...event.target.files], true));
  $('show-corrections').addEventListener('click', () => {
    showTab('corrections');
    $('queue-section').open = true;
    $('queue-section').scrollIntoView({ block: 'start' });
  });
  ui.observationSelect.addEventListener('change', () => selectObservation(ui.observationSelect.value));
  ui.focusObservation.addEventListener('click', fitObservation); $('fit-map').addEventListener('click', fitAll); $('zoom-in').addEventListener('click', () => zoomBy(1)); $('zoom-out').addEventListener('click', () => zoomBy(-1));
  ui.discardObservation.addEventListener('click', async () => { const observation = selectedObservation(); if (!observation || !await ask('Descartar marcação?', ['A marcação será removida deste projeto. Correções já criadas e o arquivo original permanecerão intactos.'], 'Descartar', 'Voltar')) return; state.project.observations = state.project.observations.filter(o => o.id !== observation.id); loadDiagnostics(); state.observationId = state.project.observations[0]?.id || null; state.dirty = true; resetDraft(); render(); status('Marcação descartada do projeto no navegador.'); });
  ui.clearDraft.addEventListener('click', () => { resetDraft(); renderEditor(); requestDraw(); });
  ui.operation.addEventListener('change', () => { if (ui.operation.value === 'relocate' && !state.newPosition) { const position = selectedObservation()?.position || [...state.selected].map(cameraForKey).find(Boolean); if (position) setNewPosition({ lat: position.lat, lon: position.lon }); } renderEditor(); requestDraw(); });
  ui.useObservationPosition.addEventListener('click', () => { const position = selectedObservation()?.position; if (position) { setNewPosition({ lat: position.lat, lon: position.lon }); fitPoints([position, ...[...state.selected].map(cameraForKey)]); } });
  for (const input of [ui.latitude, ui.longitude]) input.addEventListener('input', () => { try { if (!ui.latitude.value.trim() || !ui.longitude.value.trim()) { state.newPosition = null; requestDraw(); return; } C.coordinates(Number(ui.latitude.value), Number(ui.longitude.value)); state.newPosition = { lat: Number(ui.latitude.value), lon: Number(ui.longitude.value) }; ui.editorError.textContent = ''; requestDraw(); } catch (_) { ui.editorError.textContent = 'Informe latitude e longitude válidas.'; } });
  ui.confirmCorrection.addEventListener('click', confirmCorrection);
  ui.saveProject.addEventListener('click', () => { try { download(C.savePackage(state.project), 'impulse-radar-projeto'); state.dirty = false; render(); status('Download do projeto preparado. Confira o arquivo salvo antes de fechar.'); } catch (error) { status(error.message, true); } });
  ui.exportCorrections.addEventListener('click', async () => {
    try {
      const batch = state.queued.size > 0;
      const items = state.application.filter(a => !batch || state.queued.has(a.correction.id));
      const corrections = items.map(a => a.correction);
      const actions = { disable: 'Desativar', speed: 'Alterar limite', relocate: 'Mover', revoke: 'Desfazer' };
      const preview = items.flatMap(({ correction: c, state: outcome }) => c.targets.map(t =>
        actions[c.operation] + ' · ' + C.cameraLabel(t) + ' · ' + coordinateText(t) +
        (c.operation === 'relocate' ? ' → ' + coordinateText(c) : '') +
        (c.newLimitKmh == null ? '' : ' · ' + c.newLimitKmh + ' km/h') +
        (outcome === 'pending' ? ' · Pendente no contexto local' : '')));
      if (!await ask(batch ? 'Exportar lote de correções' : 'Exportar todas as correções do projeto', preview, 'Baixar arquivo', 'Voltar')) return;
      download(C.correctionPackage({ corrections }), 'impulse-radar-correcoes');
      status('Arquivo preparado. Use “Importar correções” no Impulse e revise a prévia.');
    } catch (error) { status(error.message, true); }
  });
  $('load-example').addEventListener('click', () => { state.project = C.readPackage(C.exampleProject()); state.fileName = 'Exemplo fictício · Brasília'; state.observationId = state.project.observations[0].id; state.dirty = false; resetDraft(); central = null; beforeQueue.clear(); state.queued.clear(); updateIndex(); loadDiagnostics(); render(); fitObservation(); status('Exemplo sintético aberto. Não representa radares reais e não deve ser importado no veículo.'); });
  ui.mapSource.addEventListener('change', () => { if (ui.mapSource.value === 'osm' && !mayLoadTiles) { ui.mapSource.value = 'local'; status('Para usar o mapa OSM online, abra a página por um servidor HTTP local.', true); } ui.mapOpacityControl.hidden = ui.mapSource.value !== 'osm'; requestDraw(); });
  for (const control of [ui.showPaths, ui.showObservations]) control.addEventListener('change', requestDraw);
  window.addEventListener('beforeunload', event => { if (state.dirty) { event.preventDefault(); event.returnValue = ''; } });
  new ResizeObserver(resize).observe(ui.map);
  render(); resize(); loadDiagnostics(true);
  if (selectedObservation()?.alerts.length) {
    showTab('observations');
    fitObservation();
  }
})();
