/* Thailand-only dashboard. The original Kuan Kreng controller stays separate. */
(async () => {
  'use strict';
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const data = KKData;
  const hour = 3600000;
  const currentHour = () => new Date(Math.floor(Date.now() / hour) * hour);
  const dateTime = new Intl.DateTimeFormat('th-TH', {timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short'});
  const dateOnly = new Intl.DateTimeFormat('th-TH', {timeZone: 'Asia/Bangkok', dateStyle: 'medium'});
  const number = new Intl.NumberFormat('th-TH', {maximumFractionDigits: 2});
  const escape = value => String(value ?? '—').replace(/[&<>"']/g, c =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const svg = path => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>';
  const smokeColors = ['#e0cfe3','#c0a4ce','#a97fae','#bb6c84','#c25c54','#a83835'];
  const pm25Labels = ['ดีมาก', 'ดี', 'ปานกลาง', 'เริ่มมีผลต่อสุขภาพ', 'มีผลต่อสุขภาพ'];
  const presets = [0, 6, 24, 48, 72];
  const layers = {
    air: {label: 'ฝุ่นในอากาศ', color: '#65aac5', enabled: true},
    fire: {label: 'จุดความร้อน', color: '#cc753a', enabled: true},
    wind: {label: 'ลม', color: '#3e8f82', enabled: true},
    tracks: {label: 'ทิศทางควัน', color: '#8272b5', enabled: false},
    surface: {label: 'ควัน PM₂.₅ · ระดับ 2 เมตร', color: '#b95860', enabled: false}
  };
  // Keep shared forecast links and make their requested layers visible.
  const linkView = location.hash.slice(1);
  let smokeClock = linkView === 'smoke';
  if (linkView === 'fire' || smokeClock) layers.air.enabled = false;
  if (smokeClock) layers.tracks.enabled = layers.surface.enabled = true;
  if (params.has('layers')) {
    const enabled = new Set(params.get('layers').split(','));
    for (const [key, layer] of Object.entries(layers)) layer.enabled = enabled.has(key);
  }
  const requestedTime = Date.parse(params.get('at'));
  let time = Number.isFinite(requestedTime) ? new Date(requestedTime) : currentHour();
  let product = params.get('product') || 'cams_direct_pm25';
  let pollutant = ['pm25', 'pm1', 'pm01'].includes(params.get('pollutant')) ? params.get('pollutant') : 'pm25';
  let request = 0;
  let playback = 0;

  const mapCard = $('map-card');
  const header = document.querySelector('.page-header');
  const logo = document.querySelector('.brand-logo').cloneNode(true);
  const about = $('open-about');
  const changeArea = document.querySelector('.mode-return');
  const windPanel = $('map-wind-panel');
  const layerPanel = $('map-layers-panel');
  const mapWrap = mapCard.querySelector('.map-wrap');
  const mapControls = $('map-controls-panel');
  mapCard.replaceChildren(mapWrap);
  mapWrap.querySelectorAll('.map-info-stack, #map-air-toggle, #map-air-panel, #map-stations-toggle, #map-stations-panel, .map-hint, #aod-map-legend, .map-navigation-dock').forEach(element => {
    if (element.classList.contains('map-navigation-dock')) mapWrap.querySelector('.map-floating-tools').append($('map-controls-toggle'));
    element.remove();
  });
  $('main').replaceChildren(header, mapCard);
  document.querySelector('.sidebar').remove();
  $('page-title').textContent = 'THAILAND MONITORING';
  header.firstElementChild.prepend(logo);
  $('view-eyebrow').parentElement.remove();
  $('open-data-status').remove();
  about.setAttribute('aria-controls', 'th-about-dialog');
  about.textContent = 'เกี่ยวกับข้อมูล';
  changeArea.textContent = 'เปลี่ยนพื้นที่';
  header.querySelector('.header-actions').prepend(changeArea, about);

  function panelHeading(title, closeLabel) {
    return '<div class="map-panel-heading"><h2>' + title + '</h2>' +
      '<button type="button" class="map-panel-close" data-close-map-panel aria-label="' + closeLabel + '">×</button></div>';
  }

  const timePanel = document.createElement('section');
  timePanel.id = 'map-time-panel';
  timePanel.className = 'map-tool-panel th-time-panel';
  timePanel.setAttribute('aria-label', 'เวลาแสดงผล');
  timePanel.hidden = true;
  timePanel.innerHTML = panelHeading('เวลาแสดงผล', 'ปิดตัวเลือกเวลา') + [
    '<div class="th-panel-content">',
    '<label class="th-field">วันและเวลาไทย<input id="th-time" type="datetime-local" step="3600" required></label>',
    '<div class="th-quick"><button type="button" id="th-now">ปัจจุบัน</button><button type="button" id="th-latest">ไฟล่าสุด</button></div>',
    '<div class="th-player"><div class="th-player-header"><strong id="th-clock-source">CAMS / GFS</strong><time id="th-time-label"></time></div>',
    '<input id="th-range" type="range" min="0" max="72" value="0" aria-label="ช่วงพยากรณ์ 72 ชั่วโมง">',
    '<div class="th-range-labels"><span>เริ่มรอบ</span><span>+24</span><span>+48</span><span>+72 ชม.</span></div>',
    '<div class="th-player-actions"><button type="button" id="th-prev-time" aria-label="ชั่วโมงก่อนหน้า">‹</button>',
    '<button type="button" id="th-play" aria-label="เล่นลำดับเวลา" aria-pressed="false">▶</button>',
    '<button type="button" id="th-next-time" aria-label="ชั่วโมงถัดไป">›</button></div>',
    '<div class="th-forecast-presets" aria-label="ข้ามไปเวลาพยากรณ์">',
    ...presets.map(lead => '<button type="button" data-lead="' + lead + '" aria-pressed="false">' +
      (lead === 0 ? 'เริ่มรอบ' : '+' + lead + ' ชม.') + '</button>'),
    '</div></div><button type="button" id="th-smoke-latest">เปิดชุดควันล่าสุด</button></div>'
  ].join('');
  const workspace = document.createElement('div');
  workspace.className = 'th-workspace';
  mapCard.before(workspace);
  workspace.append(mapCard, timePanel);
  timePanel.hidden = false;

  layerPanel.setAttribute('aria-label', 'ชั้นข้อมูล');
  layerPanel.innerHTML = panelHeading('ชั้นข้อมูล', 'ปิดชั้นข้อมูล') + [
    '<div class="th-panel-content"><div class="th-toggles">',
    ...Object.entries(layers).map(([key, layer]) =>
      '<label class="th-layer-option"><i aria-hidden="true" style="--layer-color:' + layer.color + '"></i><span>' +
      layer.label + '</span><input id="th-' + key + '" type="checkbox"' + (layer.enabled ? ' checked' : '') + '></label>'),
    '</div><div class="th-product-options">',
    '<label class="th-field">ผลิตภัณฑ์ข้อมูล<select id="th-product">',
    '<option value="cams_et_pm25">CAMS 550 → ET · PM₂.₅</option>',
    '<option value="cams_direct_pm25">CAMS Direct · PM₂.₅</option>',
    '<option value="cams_aod550">CAMS · AOD 550 nm</option></select></label>',
    '<fieldset class="th-particle-picker"><legend>ขนาดฝุ่น</legend>',
    ...['pm25', 'pm1', 'pm01'].map(key => '<label><input type="radio" name="th-particle" value="' +
      key + '"' + (pollutant === key ? ' checked' : '') + '><span>' + data.labels[key] + '</span></label>'),
    '</fieldset></div></div>'
  ].join('');

  const toolStrip = mapWrap.querySelector('.map-floating-tools');
  function tool(panelId, title, path) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'map-tool-button th-tool';
    button.setAttribute('aria-controls', panelId);
    button.setAttribute('aria-expanded', 'false');
    button.innerHTML = svg(path) + '<span>' + title + '</span>';
    return button;
  }
  const layerTool = $('map-layers-toggle');
  layerTool.removeAttribute('aria-label');
  layerTool.title = 'ชั้นข้อมูล';
  layerTool.insertAdjacentHTML('beforeend', '<span>ชั้นข้อมูล</span>');
  const windTool = $('map-wind-toggle');
  windTool.setAttribute('aria-label', 'ตั้งค่าลม GFS');
  windTool.title = 'ตั้งค่าลม GFS';
  windTool.insertAdjacentHTML('beforeend', '<span>ลม</span>');
  const mapTool = $('map-controls-toggle');
  mapTool.insertAdjacentHTML('beforeend', '<span>แผนที่</span>');
  toolStrip.replaceChildren(windTool, mapTool);
  const layerRail = document.createElement('div');
  layerRail.className = 'th-layer-rail';
  layerRail.append(layerTool, layerPanel);
  workspace.append(layerRail);
  layerPanel.hidden = false;
  layerTool.hidden = true;

  const summary = document.createElement('details');
  summary.className = 'th-map-summary';
  summary.open = true;
  summary.innerHTML = '<summary>สรุปบนแผนที่</summary><div id="th-metrics"></div>';
  timePanel.append(summary);
  const footer = document.createElement('div');
  const aodLegend = document.createElement('section');
  aodLegend.className = 'th-aod-floating';
  aodLegend.hidden = true;
  aodLegend.innerHTML = '<button type="button" aria-label="ปิดเกณฑ์ AOD">×</button><strong>Aerosol optical depth at 550 nm · CAMS</strong><div class="th-aod-numbers"></div><div class="th-aod-gradient"></div>';
  aodLegend.querySelector('button').onclick = () => { aodLegend.hidden = true; };
  mapWrap.append(aodLegend);
  footer.className = 'th-map-footer';
  footer.innerHTML = '<div id="th-status" role="status">กำลังโหลดข้อมูล…</div><div id="th-legend"></div>';
  mapCard.append(footer);
  $('main').insertAdjacentHTML('beforeend',
    '<section class="th-chart"><div class="th-chart-heading"><h2>จุดความร้อนรายวันในประเทศไทย</h2><label>ย้อนหลัง <select id="th-chart-days"><option value="7">7 วัน</option><option value="15" selected>15 วัน</option><option value="30">30 วัน</option></select></label></div>' +
    '<p id="th-chart-readout">เลือกจุดบนกราฟเพื่อดูวันนั้นบนแผนที่</p>' +
    '<div id="th-fire-chart" class="th-plot" aria-label="จำนวนจุดความร้อน FIRMS รายวันในประเทศไทย"></div></section>');
  document.body.insertAdjacentHTML('beforeend',
    '<dialog id="th-about-dialog" aria-labelledby="th-about-title"><form method="dialog">' +
    '<h2 id="th-about-title">เกี่ยวกับข้อมูล</h2><button aria-label="ปิดเกี่ยวกับข้อมูล">×</button></form>' +
    '<div id="th-source-detail">กำลังโหลดแหล่งข้อมูล…</div></dialog>');
  const dialog = $('th-about-dialog');
  about.onclick = () => dialog.showModal();
  dialog.addEventListener('close', () => {
    about.setAttribute('aria-expanded', 'false');
    about.focus();
  });
  about.addEventListener('click', () => about.setAttribute('aria-expanded', 'true'));

  const panels = [layerTool, windTool, mapTool];
  function showPanel(active) {
    for (const button of panels) {
      const open = button === active;
      if (button === layerTool) continue;
      button.setAttribute('aria-expanded', String(open));
      $(button.getAttribute('aria-controls')).hidden = !open;
    }
  }
  for (const button of panels) {
    const panel = $(button.getAttribute('aria-controls'));
    function closePanel() { showPanel(); button.focus(); }
    button.onclick = () => showPanel(panel.hidden ? button : null);
    panel.querySelector('[data-close-map-panel]').onclick = closePanel;
    panel.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.stopPropagation(); closePanel(); }
    });
  }

  $('map').setAttribute('aria-label', 'แผนที่ประเทศไทยและเอเชียตะวันออกเฉียงใต้');
  $('fit-map').querySelector('span').textContent = 'กลับประเทศไทย';
  mapControls.querySelector('.map-navigation').insertAdjacentHTML('afterbegin',
    '<button type="button" id="th-locate">' + svg('M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0ZM12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z') +
    '<span>ตำแหน่งฉัน</span></button>');
  $('basemap-grid').parentElement.insertAdjacentHTML('afterend',
    '<label class="th-relief"><input type="checkbox" id="th-relief" disabled>เงาภูมิประเทศ · Natural Terrain</label>' +
    '<p id="th-location-status" role="status"></p>');

  const map = PlatformMapCore.create('map');
  // Scrolling the page over the map should not zoom it. Zoom buttons and pinch remain available.
  map.scrollWheelZoom.enable();
  const airPane = map.createPane('th-air-surface');
  airPane.style.zIndex = '325';
  airPane.style.pointerEvents = 'none';
  const mapLayers = Object.fromEntries(['air', 'fire', 'tracks', 'surface'].map(key => [key, L.layerGroup().addTo(map)]));
  let reliefMap;
  let locationMarker;
  let locationAccuracy;
  function applyRelief() {
    if (!reliefMap) return;
    for (const layer of reliefMap.getStyle()?.layers || []) {
      if (['hillshade', 'color-relief'].includes(layer.type) || layer.id === 'ocean-relief') {
        reliefMap.setLayoutProperty(layer.id, 'visibility', $('th-relief').checked ? 'visible' : 'none');
      }
    }
  }
  $('th-relief').onchange = applyRelief;
  $('th-locate').onclick = () => {
    const label = $('th-location-status');
    if (!navigator.geolocation) { label.textContent = 'เบราว์เซอร์นี้ไม่รองรับการระบุตำแหน่ง'; return; }
    $('th-locate').disabled = true;
    label.textContent = 'กำลังระบุตำแหน่ง…';
    navigator.geolocation.getCurrentPosition(({coords}) => {
      const point = [coords.latitude, coords.longitude];
      locationMarker?.remove();
      locationAccuracy?.remove();
      locationAccuracy = L.circle(point, {radius: coords.accuracy, color: '#1d719b', weight: 1, fillOpacity: .15, interactive: false}).addTo(map);
      locationMarker = L.circleMarker(point, {radius: 8, color: '#fff', weight: 3, fillColor: '#176a95', fillOpacity: 1})
        .bindPopup('ตำแหน่งปัจจุบัน · คลาดเคลื่อนประมาณ ' + number.format(coords.accuracy) + ' เมตร').addTo(map);
      map.setView(point, 11);
      label.textContent = 'แสดงตำแหน่งปัจจุบันแล้ว';
      $('th-locate').disabled = false;
      showPanel();
    }, error => {
      label.textContent = error.code === 1 ? 'กรุณาอนุญาตตำแหน่งในการตั้งค่าเบราว์เซอร์' : 'หาตำแหน่งไม่สำเร็จ กรุณาลองอีกครั้ง';
      $('th-locate').disabled = false;
    }, {timeout: 12000, maximumAge: 60000});
  };

  const cache = new Map();
  function read(path) {
    if (cache.has(path)) return cache.get(path);
    const pending = (async () => {
      const response = await fetch('data/thailand/' + path, {signal: AbortSignal.timeout(30000)});
      if (!response.ok) throw new Error(path + ': HTTP ' + response.status);
      let bytes = await response.arrayBuffer();
      if (bytes.byteLength > 28 * 1024 * 1024) throw new Error('ไฟล์ข้อมูลเกินขนาดที่รองรับ');
      if (new Uint8Array(bytes)[0] === 31) {
        bytes = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      }
      return JSON.parse(new TextDecoder().decode(bytes));
    })();
    cache.set(path, pending);
    if (cache.size > 20) cache.delete(cache.keys().next().value);
    pending.catch(() => { if (cache.get(path) === pending) cache.delete(path); });
    return pending;
  }
  const optional = path => read(path).catch(() => null);

  function legendRow(title, colors, ranges, labels = []) {
    return '<section><h3>' + title + '</h3><ul class="th-bands" style="--band-count:' + colors.length + '">' +
      colors.map((color, i) => '<li style="--swatch:' + color + '"><i aria-hidden="true">' +
        (labels.length ? ['☺', '☺', '–', '⌢', '☹'][i] : '') + '</i><div>' +
        (labels[i] ? '<span>' + labels[i] + '</span>' : '') + '<strong>' + escape(ranges[i]) + '</strong></div></li>').join('') +
      '</ul></section>';
  }
  function ranges(breaks) {
    return [...breaks.map((end, i) => (i ? '>' + breaks[i - 1] : '0') + '–' + end), '>' + breaks.at(-1)];
  }
  function updateLegend(kind, frame) {
    let html = '';
    aodLegend.hidden = kind !== 'aod550' || !layers.air.enabled;
    aodLegend.querySelector('.th-aod-numbers').innerHTML = [...data.breaks.aod550, 3].map(value => '<span>' + value + '</span>').join('');
    if (layers.air.enabled) {
      const isAod = kind === 'aod550';
      if (!isAod) html = legendRow('ความเข้มข้น ' + data.labels[kind] + ' · µg/m³',
        isAod ? data.aodPalette : data.palette, ranges(data.breaks[kind]), kind === 'pm25' ? pm25Labels : []);
      if (kind === 'pm25') html += '<p>ชื่อระดับอ้างอิงเกณฑ์ PM₂.₅ เฉลี่ย 24 ชม. สีบนแผนที่ใช้ค่าประมาณรายชั่วโมง</p>';
    }
    if (layers.surface.enabled && frame?.concentration_path) {
      html += legendRow('ควัน PM₂.₅ จาก GFAS · ระดับ 2 เมตร · µg/m³', smokeColors,
        ['1–5', '5–15', '15–25', '25–37.5', '37.5–75', '≥75']);
    }
    $('th-legend').innerHTML = html;
    $('th-legend').hidden = !html;
  }

  try {
    const [boundary, air, grid, fireIndex, windIndex, smoke, pipelineStatus] = await Promise.all([
      read('boundary.geojson'), read('cams.json.gz'), read('cams-grid.geojson.gz'),
      read('fire/index.json'), read('wind/index.json'), optional('smoke/manifest.json'), optional('status.json')
    ]);
    const windFields = Promise.all(windIndex.runs.map(run => optional(run.path))).then(fields => fields.filter(Boolean));
    const smokeWindFields = smoke?.wind_paths?.length
      ? Promise.all(smoke.wind_paths.map(path => optional('smoke/' + path))).then(fields => fields.filter(Boolean))
      : windFields;
    const boundaryLayer = L.geoJSON(boundary, {
      style: {color: '#247259', weight: 1.5, dashArray: '5 4', fill: true, fillOpacity: 0}
    }).addTo(map);
    const bounds = boundaryLayer.getBounds();
    map.fitBounds(bounds, {padding: [18, 18]});
    PlatformMapControls.attach(map, {
      fitBounds: () => bounds,
      toast: message => { $('th-status').textContent = message; },
      placeFloatingPanels: false,
      onBasemapChange(gl, id) {
        reliefMap = id === 'natural' ? gl : null;
        $('th-relief').disabled = !reliefMap;
        applyRelief();
      }
    });
    const wind = GFSWind.attach(map, null);
    wind.setOptions({mode: 'animated', density: .85, speed: 1.2, trail: .92, respectReducedMotion: false});
    const pauseWind = document.createElement('button');
    pauseWind.type = 'button';
    pauseWind.className = 'th-wind-pause';
    pauseWind.textContent = 'พักลม';
    pauseWind.setAttribute('aria-pressed', 'false');
    pauseWind.onclick = () => {
      const paused = pauseWind.getAttribute('aria-pressed') !== 'true';
      wind.setOptions({paused});
      pauseWind.setAttribute('aria-pressed', String(paused));
      pauseWind.textContent = paused ? 'เล่นลมต่อ' : 'พักลม';
    };
    windPanel.append(pauseWind);
    $('wind-source').closest('label').hidden = true;
    $('show-wind').checked = layers.wind.enabled;
    $('wind-opacity').oninput = () => wind.setOpacity(Number($('wind-opacity').value));
    let windData = null;

    const projection = proj4('EPSG:4326', '+proj=aeqd +lat_0=13 +lon_0=101 +datum=WGS84 +units=m');
    const cells = grid.features.map(({properties: p}) => {
      const [x, y] = projection.forward([p.longitude, p.latitude]);
      return {id: p.grid_id, area: p.overlap_m2, x, y};
    });
    const surfaces = new Map();
    let pointSampler = null;
    let pointPopup = null;
    const forecastAnchor = () => Date.parse(smokeClock && smoke ? smoke.reference_time_utc : windIndex.reference_time_utc);
    if (smokeClock && smoke && !Number.isFinite(requestedTime)) time = new Date(smoke.reference_time_utc);
    const fireDays = fireIndex.days
      .filter(day => Number.isInteger(day.national_count) && day.national_count > 0)
      .sort((left, right) => left.date.localeCompare(right.date));
    const fireByDate = new Map(fireIndex.days.map(day => [day.date, day]));
    $('th-product').value = Object.hasOwn(air.products, product) ? product : 'cams_direct_pm25';
    product = $('th-product').value;
    $('th-smoke-latest').disabled = !smoke;
    $('th-latest').disabled = !fireDays.length;

    function syncTime() {
      const offset = (+time - forecastAnchor()) / hour;
      const inRange = offset >= 0 && offset <= 72;
      const range = $('th-range');
      range.value = String(Math.max(0, Math.min(72, offset)));
      range.disabled = !inRange;
      range.style.setProperty('--progress', (range.value / 72 * 100) + '%');
      range.setAttribute('aria-valuetext', inRange ? '+' + offset + ' ชั่วโมง' : 'อยู่นอกช่วงพยากรณ์');
      $('th-time').value = new Date(+time + 7 * hour).toISOString().slice(0, 16);
      $('th-time-label').dateTime = time.toISOString();
      $('th-time-label').textContent = dateTime.format(time);
      $('th-clock-source').textContent = smokeClock && smoke ? 'รอบควัน GFAS / GFS' : 'รอบ CAMS / GFS';
      for (const button of timePanel.querySelectorAll('[data-lead]')) {
        button.setAttribute('aria-pressed', String(offset === Number(button.dataset.lead)));
      }
    }

    function loadSelection() {
      const url = new URL(location.href);
      url.searchParams.set('at', time.toISOString());
      url.searchParams.set('product', product);
      url.searchParams.set('pollutant', pollutant);
      url.searchParams.set('layers', Object.keys(layers).filter(key => layers[key].enabled).join(','));
      url.hash = smokeClock ? 'smoke' : layers.air.enabled ? 'overview' : 'fire';
      history.replaceState(null, '', url);
      void render();
    }
    function setTime(value) {
      const next = new Date(value);
      if (!Number.isFinite(+next)) { syncTime(); return; }
      time = next;
      loadSelection();
    }
    function play(on) {
      clearInterval(playback);
      playback = on ? setInterval(() => {
        if (document.hidden) return;
        const lead = (+time - forecastAnchor()) / hour;
        const next = lead >= 0 && lead < 72 ? Math.floor(lead) + 1 : 0;
        setTime(forecastAnchor() + next * hour);
      }, 1750) : 0;
      $('th-play').setAttribute('aria-pressed', String(on));
      $('th-play').setAttribute('aria-label', on ? 'พักการเล่นเวลา' : 'เล่นลำดับเวลา');
      $('th-play').textContent = on ? 'Ⅱ' : '▶';
    }

    function changeLayer(key, on) {
      layers[key].enabled = on;
      $('th-' + key).checked = on;
      if (key === 'wind') $('show-wind').checked = on;
    }
    function selectFire(date) {
      play(false);
      smokeClock = false;
      changeLayer('fire', true);
      const endOfDay = Date.parse(date + 'T23:00:00+07:00');
      setTime(Math.min(endOfDay, +currentHour()));
    }
    $('th-time').onchange = () => { play(false); setTime($('th-time').value + ':00+07:00'); };
    $('th-now').onclick = () => { play(false); smokeClock = false; setTime(currentHour()); };
    $('th-latest').onclick = () => selectFire(fireDays.at(-1).date);
    $('th-smoke-latest').onclick = () => {
      play(false);
      smokeClock = true;
      changeLayer('tracks', true);
      changeLayer('surface', true);
      setTime(smoke.reference_time_utc);
    };
    $('th-prev-time').onclick = () => { play(false); setTime(+time - hour); };
    $('th-next-time').onclick = () => { play(false); setTime(+time + hour); };
    $('th-range').oninput = () => { play(false); setTime(forecastAnchor() + Number($('th-range').value) * hour); };
    $('th-play').onclick = () => play(!playback);
    for (const button of timePanel.querySelectorAll('[data-lead]')) {
      button.onclick = () => { play(false); setTime(forecastAnchor() + Number(button.dataset.lead) * hour); };
    }
    $('th-product').onchange = () => { product = $('th-product').value; changeLayer('air', true); loadSelection(); };
    for (const input of layerPanel.querySelectorAll('[name="th-particle"]')) {
      input.onchange = () => { pollutant = input.value; changeLayer('air', true); loadSelection(); };
    }
    for (const key of Object.keys(layers)) {
      $('th-' + key).onchange = event => { changeLayer(key, event.target.checked); loadSelection(); };
    }
    $('show-wind').onchange = event => { changeLayer('wind', event.target.checked); loadSelection(); };

    const plot = $('th-fire-chart');
    const defaultReadout = 'เลือกจุดบนกราฟเพื่อดูวันนั้นบนแผนที่';
    let chartWidth = 0;
    function drawChart() {
      chartWidth = plot.clientWidth;
      const cutoff = new Date(+currentHour() - (Number($('th-chart-days').value) - 1) * 24 * hour);
      const firstDate = data.thaiDay(cutoff);
      const lastDate = data.thaiDay(currentHour());
      DropLineChart.render(plot, fireDays.filter(day => day.date >= firstDate && day.date <= lastDate).map(day => ({date: day.date, value: day.national_count})), {
        unit: 'จุด', color: '#b8652e', selectedDate: data.thaiDay(time), format: value => number.format(value),
        dateText: date => dateOnly.format(new Date(date + 'T12:00:00+07:00')), onSelect: selectFire,
        onInspect: description => { $('th-chart-readout').textContent = description; },
        emptyMessage: 'ยังไม่มีวันที่ตรวจพบจุดความร้อนในประเทศไทย'
      });
    }
    const chartObserver = new ResizeObserver(drawChart);
    $('th-chart-days').onchange = drawChart;
    chartObserver.observe(plot);
    drawChart();

    async function paintAir(job, frame, kind, samples) {
      pointSampler = null;
      if (!layers.air.enabled || !frame) { mapLayers.air.clearLayers(); return false; }
      // IDW in metres. Bound interpolation to nearby source cells.
      const sample = KKIDW.createSampler(samples);
      if (!sample) { mapLayers.air.clearLayers(); return false; }
      const supported = (x, y) => {
        const result = sample(x, y);
        return result.distance <= 100000 ? result : {value: null};
      };
      const key = product + '|' + kind + '|' + frame.valid_time_utc;
      let rendered = surfaces.get(key);
      if (!rendered) {
        mapLayers.air.clearLayers();
        const colors = kind === 'aod550' ? data.aodPalette : data.palette;
        const rgb = new Map(colors.map(color => [color, [1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16))]));
        rendered = await KKSurface.render(boundary, bounds, supported, projection, () => job !== request,
          value => rgb.get(data.color(value, kind)), 4000);
      }
      if (!rendered || job !== request) return false;
      if (surfaces.size >= 6) surfaces.delete(surfaces.keys().next().value);
      surfaces.set(key, rendered);
      mapLayers.air.clearLayers();
      L.imageOverlay(rendered.url, bounds, {pane: 'th-air-surface', opacity: .62, interactive: false, className: 'th-idw-surface'})
        .addTo(mapLayers.air);
      pointSampler = supported;
      return true;
    }

    boundaryLayer.on('click', event => {
      if (!pointSampler) return;
      const [x, y] = projection.forward([event.latlng.lng, event.latlng.lat]);
      const {value} = pointSampler(x, y);
      const kind = product === 'cams_aod550' ? 'aod550' : pollutant;
      const unit = kind === 'aod550' ? '' : ' µg/m³';
      pointPopup = L.popup().setLatLng(event.latlng)
        .setContent('<strong>' + data.labels[kind] + ' · CAMS / IDW</strong><br>' +
          (Number.isFinite(value) ? number.format(value) + unit : 'ไม่มีข้อมูลใกล้ตำแหน่งนี้') +
          '<br><small>' + dateTime.format(time) + '</small>').openOn(map);
    });
    map.on('click', event => {
      if (panels.some(button => button.getAttribute('aria-expanded') === 'true')) showPanel();
      const value = wind.sample(event.latlng.lng, event.latlng.lat);
      $('wind-point-reading').textContent = value
        ? 'ลม ' + number.format(value.speed) + ' m/s · ' + number.format(value.direction) + '°'
        : 'ไม่มีข้อมูลลม ณ จุดและเวลานี้';
    });
    map.on('unload', () => { request++; play(false); chartObserver.disconnect(); wind.destroy(); });
    window.addEventListener('pagehide', event => { if (!event.persisted) map.remove(); else play(false); }, {once: true});

    async function render() {
      const job = ++request;
      pointPopup?.remove();
      syncTime();
      const day = data.thaiDay(time);
      DropLineChart.select(plot, day);
      const chartDay = fireByDate.get(day);
      $('th-chart-readout').textContent = chartDay?.national_count > 0
        ? dateOnly.format(time) + ' · ' + number.format(chartDay.national_count) + ' จุด' : defaultReadout;
      const selectedProduct = air.products[product];
      const frame = UnifiedModel.frame(selectedProduct.frames, time, true);
      const aod = product === 'cams_aod550';
      const kind = aod ? 'aod550' : pollutant;
      const unit = aod ? 'ไม่มีหน่วย' : 'µg/m³';
      for (const field of layerPanel.querySelectorAll('[name="th-particle"]')) field.disabled = aod;
      const sourceValues = new Map(frame?.cells || []);
      const samples = cells.map(cell => {
        const raw = sourceValues.get(cell.id);
        return {...cell, value: aod ? raw : data.concentration(raw, pollutant)};
      }).filter(cell => Number.isFinite(cell.value) && cell.value >= 0);
      const totalArea = samples.reduce((sum, cell) => sum + cell.area, 0);
      const mean = totalArea ? samples.reduce((sum, cell) => sum + cell.area * cell.value, 0) / totalArea : null;
      const smokeFrame = smoke?.frames.find(item => Date.parse(item.valid_time_utc) === +time);
      const frameTime = new Date(time);
      for (const key of ['fire', 'tracks', 'surface']) mapLayers[key].clearLayers();

      $('th-status').textContent = dateTime.format(time) + ' · กำลังโหลดชั้นข้อมูล';
      updateLegend(kind, smokeFrame);
      const values = await Promise.allSettled([
        paintAir(job, frame, kind, samples),
        chartDay ? optional(chartDay.path) : null,
        layers.tracks.enabled && smokeFrame?.trajectory_path ? optional('smoke/' + smokeFrame.trajectory_path) : null,
        layers.surface.enabled && smokeFrame?.concentration_path ? optional('smoke/' + smokeFrame.concentration_path) : null,
        smokeClock ? smokeWindFields : windFields
      ]);
      if (job !== request) return;
      const [hasAir, fire, tracks, surface, winds] = values.map(result => result.status === 'fulfilled' ? result.value : null);
      const national = fire ? UnifiedModel.visibleFire(fire.features, frameTime, day) : [];
      const detections = fire && smokeClock ? UnifiedModel.visibleFire(fire.features, frameTime, day, true) : national;
      if (layers.fire.enabled) {
        for (const feature of detections) {
          const [lon, lat] = feature.geometry.coordinates;
          const props = feature.properties;
          L.circleMarker([lat, lon], {radius: 3.5, weight: .7, color: '#fff', fillColor: '#c56a2c', fillOpacity: .9})
            .bindPopup('<strong>FIRMS · ' + escape(props.satellite) + '</strong><br>' + escape(dateTime.format(new Date(props.acquired_utc))) +
              '<br>FRP ' + (Number.isFinite(props.frp_mw) ? number.format(props.frp_mw) : '—') + ' MW')
            .addTo(mapLayers.fire);
        }
      }
      if (tracks) L.geoJSON(tracks, {
        style: {color: '#726bb2', weight: 1.5, opacity: .7, dashArray: '5 6'},
        onEachFeature: (feature, layer) => {
          layer.bindPopup('ทิศทางควัน · ' + escape(feature.properties.source_id));
          const lines = feature.geometry.type === 'MultiLineString' ? feature.geometry.coordinates : [feature.geometry.coordinates];
          for (const line of lines) {
            const end = line.at(-1);
            const previous = line.findLast(point => point[0] !== end[0] || point[1] !== end[1]);
            if (!previous) continue;
            const angle = Math.atan2(-(end[1] - previous[1]), (end[0] - previous[0]) * Math.cos(end[1] * Math.PI / 180)) * 180 / Math.PI;
            L.marker([end[1], end[0]], {interactive: false, icon: L.divIcon({className: 'th-smoke-arrow', iconSize: [14,14], iconAnchor: [7,7], html: '<span style="transform:rotate(' + angle + 'deg)">➤</span>'})}).addTo(mapLayers.tracks);
          }
        }
      }).addTo(mapLayers.tracks);
      if (surface) L.geoJSON(surface, {
        style: feature => ({color: '#986260', weight: .4, fillOpacity: .5, fillColor: smokeColors[feature.properties.concentration_band - 1]}),
        onEachFeature: (feature, layer) => {
          const p = feature.properties;
          layer.bindPopup('<strong>ควัน PM₂.₅ จาก GFAS · ระดับ 2 เมตร</strong><br>' +
            escape(p.concentration_lower_ugm3) + '–' + escape(p.concentration_upper_ugm3 ?? 'ขึ้นไป') +
            ' µg/m³<br><small>ค่าเฉลี่ยเซลล์ 5 กม. ณ ' + dateTime.format(frameTime) + '</small>');
        }
      }).addTo(mapLayers.surface);
      mapLayers.fire.eachLayer(layer => layer.bringToFront());

      const pool = winds || [];
      const selectedWind = GFSWind.choose({
        time: frameTime, bounds: (smokeClock ? UnifiedModel.domains.regional : UnifiedModel.domains.thailand).bounds,
        forecast: pool.at(-1), archives: pool.slice(0, -1)
      });
      if (selectedWind.data !== windData) {
        windData = selectedWind.data;
        wind.setData(windData);
      }
      wind.setTime(frameTime);
      wind.toggle(layers.wind.enabled);
      $('wind-time-status').textContent = windData ? 'GFS · ' + dateTime.format(frameTime) : 'ไม่มีข้อมูลลมตรงเวลา';
      $('wind-source-caption').textContent = windData && layers.wind.enabled ? 'NOAA GFS · 10 เมตร' : '';

      const metric = (title, value, sub, color) => '<div class="th-metric"><i aria-hidden="true" style="--swatch:' +
        color + '">' + (title.includes('จุดความร้อน') ? '♨' : kind === 'pm25' ? (['☺','☺','−','☹','☹'][data.palette.indexOf(color)] || '−') : '−') + '</i><div><span>' + title + '</span><strong>' + value + '</strong><small>' + sub + '</small></div></div>';
      $('th-metrics').innerHTML =
        metric(data.labels[kind] + ' · เฉลี่ยประเทศไทย', mean === null ? 'ไม่มีข้อมูล' : number.format(mean) + ' ' + unit,
          product === 'cams_et_pm25' ? 'CAMS 550 → ET' : escape(selectedProduct.title), data.color(mean, kind) || '#9ba9a2') +
        metric('จุดความร้อนในประเทศไทย', fire ? number.format(national.length) + ' จุด' : 'ไม่มีข้อมูล',
          'FIRMS · ถึงเวลาที่เลือก', '#cc753a');

      const availability = [
        layers.air.enabled && (hasAir ? 'CAMS · IDW' : 'ฝุ่น · ไม่มีข้อมูลตรงเวลา'),
        layers.fire.enabled && (fire ? 'FIRMS' : 'FIRMS · ไม่มีข้อมูลของวันนี้'),
        layers.wind.enabled && (windData ? 'ลม GFS' : 'ลม · ไม่มีข้อมูลตรงเวลา'),
        layers.tracks.enabled && (tracks ? 'ทิศทางควัน' : 'ทิศทางควัน · ไม่มีข้อมูลตรงเวลา'),
        layers.surface.enabled && (surface ? 'ควัน GFAS · แบบจำลองทดลอง' : 'ควัน GFAS · ไม่มีข้อมูลตรงเวลา')
      ].filter(Boolean);
      $('th-status').textContent = [dateTime.format(frameTime), ...availability].join(' · ');
      $('th-source-detail').innerHTML =
        '<h3>ฝุ่นจาก CAMS</h3><p>' + escape(selectedProduct.title) + ' · รับข้อมูล ' + escape(selectedProduct.retrieved_at_utc) +
        ' · เวลาที่เลือก ' + dateTime.format(frameTime) + '</p>' +
        '<p>ผืนสีใช้ IDW กำลัง 2 จากศูนย์กลางกริด CAMS 0.4° สูงสุด 12 จุด แสดงเฉพาะในขอบเขตประเทศไทยและภายใน 100 กม. จากกริดที่มีค่า ระยะตัวอย่างผืนสีประมาณ 4 กม. ค่าเฉลี่ยประเทศถ่วงพื้นที่จากกริดต้นทาง</p>' +
        '<p>CAMS AOD 550 → Extra Trees เดิมเป็นการประยุกต์โมเดลทดลอง PM₁ และ PM₀.₁ ใช้สมการเดิม ช่วงสีของสองขนาดนี้ใช้แสดงความเข้มข้น ชื่อระดับ PM₂.₅ อ้างอิง <a href="https://www.pcd.go.th/wp-content/uploads/2025/08/pcdnew-2025-08-01_07-12-19_226372.pdf#page=48" target="_blank" rel="noopener">เกณฑ์ 24 ชม. ของกรมควบคุมมลพิษ</a></p>' +
        '<h3>จุดความร้อนและลม</h3><p>FIRMS · MODIS, NOAA-20, NOAA-21 · นับตามวันไทยถึงเวลาที่เลือก กราฟแสดงยอดเต็มวันเฉพาะวันที่ตรวจพบไฟ</p>' +
        '<p>NOAA GFS · ลม 10 เมตร · กริด 0.25° · รอบ ' + escape(windData?.model_run_time) + '</p>' +
        '<h3>ควันไฟป่า</h3><p>' + escape(smoke?.note || 'ยังไม่มีผล GFAS ตรงเวลา') + '</p>' +
        (smoke?.gfas_periods?.length ? '<p>ช่วงปล่อยที่ใช้จาก GFAS: ' +
          smoke.gfas_periods.map(period => dateTime.format(new Date(period.start_utc)) + ' – ' + dateTime.format(new Date(period.end_utc))).join(', ') +
          ' · เริ่มพยากรณ์ ' + dateTime.format(new Date(smoke.reference_time_utc)) + '</p>' : '') +
        (smoke?.refresh_warning ? '<p>' + escape(smoke.refresh_warning) + '</p>' : '') +
        (pipelineStatus?.status === 'partial' ? '<p>อัปเดตบางส่วน · คงข้อมูลชุดก่อนสำหรับ ' +
          escape(Object.entries(pipelineStatus.components || {}).filter(([, v]) => v.status === 'retained').map(([k]) => k).join(', ')) + '</p>' : '');
    }
    await render();
  } catch (error) {
    $('th-status').textContent = 'โหลดข้อมูลไม่สำเร็จ · ' + error.message;
    console.error(error);
  }
})();
