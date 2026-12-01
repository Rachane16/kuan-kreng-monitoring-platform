/* Shared smoke adapter/layer for Overview and Forest Fire Smoke. No production fixtures. */
(function(root){
'use strict';
const bands=[['#9dd7df',1,5],['#8ecfc0',5,15],['#b1d47b',15,25],['#ead06d',25,37.5],['#e6a055',37.5,75],['#d86452',75,null]];
const loadingBands=[['#f8e9bb',.01,.1],['#f2ca79',.1,1],['#e9a15d',1,10],['#ce7559',10,100],['#9d5270',100,1000],['#6e3f77',1000,null]];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=t=>new Date(t).toLocaleString('th-TH',{timeZone:'Asia/Bangkok',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
const opacity=n=>Math.max(0,Math.min(1,Number(n)/100));
function manifest(m){
  if(!m||m.schema_version!==1||m.mock!==false||!['trajectory_only','horizontal_gaussian_puff','quasi_3d_gaussian_puff'].includes(m.scientific_mode)||!Array.isArray(m.frames)||!m.frames.length||m.frames.length>73)throw Error('Smoke manifest ไม่ผ่านการตรวจสอบ');
  if(!/^[0-9]+-[a-f0-9]{12}$/.test(m.active_run_id))throw Error('Smoke run ID ไม่ถูกต้อง');
  const base=Date.parse(m.reference_time_utc);if(!Number.isFinite(base))throw Error('Smoke ไม่มีเวลาอ้างอิง');
  m.frames.forEach((f,i)=>{if(f.forecast_hour!==i||Date.parse(f.valid_time_utc)!==base+i*3600000)throw Error('Smoke frame เวลาไม่ต่อเนื่อง');for(const k of ['trajectory_path','concentration_path'])if(f[k]?.replace(/\.gz$/,'')!==`runs/${m.active_run_id}/${k==='trajectory_path'?'trajectories':'forecast'}/f${String(i).padStart(3,'0')}.geojson`)throw Error('Smoke frame ข้าม run');});
  if(m.scientific_mode==='trajectory_only'&&m.concentration_available)throw Error('Trajectory ไม่ใช่ความเข้มข้น');
  if(['horizontal_gaussian_puff','quasi_3d_gaussian_puff'].includes(m.scientific_mode)){if(!m.mass_loading_available||(m.scientific_mode==='horizontal_gaussian_puff'&&m.concentration_available)||m.units?.mass_loading!=='kg/km2'||m.scientific_validation_status!=='numerically_verified_experimental_not_observationally_validated')throw Error('Gaussian scientific gate ไม่ผ่าน');m.frames.forEach((f,i)=>{if(f.mass_loading_path?.replace(/\.gz$/,'')!==`runs/${m.active_run_id}/mass_loading/f${String(i).padStart(3,'0')}.geojson`||f.mass_loading_stats?.puffs_used!==f.active_puffs)throw Error('Gaussian frame ไม่ตรง run หรือ puff count');});}
  if(m.scientific_mode==='quasi_3d_gaussian_puff'){
    if(!m.concentration_available||!m.physics_configuration_complete||m.units?.concentration!=='ug/m3'||m.receptor_height_agl_m!==2||m.averaging_period!=='instantaneous'||m.concentration_gate?.status!=='numerical_raster_geometry_gates_passed_pending_observations'||m.vertical_parameterization?.declaration!=='experimental_sensitivity_not_calibrated')throw Error('Surface smoke scientific gate ไม่ผ่าน');
    m.frames.forEach((f,i)=>{if(f.concentration_stats?.puffs_used!==f.active_puffs||f.surface_raster_path?.replace(/\.gz$/,'')!==`runs/${m.active_run_id}/surface_raster/f${String(i).padStart(3,'0')}.json`)throw Error('Surface concentration frame ไม่ผ่านการตรวจสอบ');});
  }
  return m;
}
function geojson(fc,frame,kind){
  if(!fc||fc.type!=='FeatureCollection'||!Array.isArray(fc.features)||fc.features.length>20000)throw Error('Smoke GeoJSON ไม่ถูกต้อง');
  function coords(c){if(!Array.isArray(c))throw Error('Smoke geometry ไม่ถูกต้อง');if(typeof c[0]==='number'){if(c.length!==2||!c.every(Number.isFinite)||Math.abs(c[0])>180||Math.abs(c[1])>90)throw Error('Smoke coordinates ไม่ถูกต้อง');}else c.forEach(coords);}
  for(const f of fc.features){const p=f.properties;if(!p||p.valid_time_utc!==frame.valid_time_utc||p.forecast_hour!==frame.forecast_hour)throw Error('Smoke geometry คนละเวลา');coords(f.geometry?.coordinates);
    if(kind==='trajectory'){if(f.geometry.type!=='LineString'||f.geometry.coordinates.length<2||p.point_times_utc?.length!==f.geometry.coordinates.length||p.point_times_utc.some((t,i,a)=>!Number.isFinite(Date.parse(t))||Date.parse(t)>Date.parse(frame.valid_time_utc)||(i&&Date.parse(t)<Date.parse(a[i-1]))))throw Error('Smoke trajectory ไม่ผ่านการตรวจสอบ');}
    else {const mass=kind==='mass_loading',ramp=mass?loadingBands:bands,band=mass?p.mass_loading_band:p.concentration_band,lo=mass?p.mass_loading_lower_kg_km2:p.concentration_lower_ugm3,hi=mass?p.mass_loading_upper_kg_km2:p.concentration_upper_ugm3;if(!['Polygon','MultiPolygon'].includes(f.geometry.type)||!Number.isInteger(band)||!ramp[band-1]||lo!==ramp[band-1][1]||hi!==ramp[band-1][2]||mass&&(p.unit!=='kg/km2'||p.quantity!=='vertically_integrated_pm25_mass_loading')||!mass&&(p.unit!=='ug/m3'||p.quantity!=='source_specific_surface_smoke_pm25'||p.receptor_height_agl_m!==2||'aqi_level' in p))throw Error('Smoke polygon units/band ไม่ผ่านการตรวจสอบ');const polygons=f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates;for(const polygon of polygons){if(!polygon.length)throw Error('Polygon ไม่มีวงขอบ');for(const ring of polygon)if(ring.length<4||ring[0][0]!==ring.at(-1)[0]||ring[0][1]!==ring.at(-1)[1])throw Error('Polygon วงขอบไม่ปิด');}}
  }return fc;
}
function caseCatalog(c){
  if(c===null)return [];
  if(c?.schema_version!==1||!Array.isArray(c.cases)||c.cases.length>20)throw Error('Historical catalog ไม่ถูกต้อง');
  const ids=new Set();
  for(const row of c.cases){if(!/^[a-z0-9-]+$/.test(row.id)||ids.has(row.id)||row.manifest_path!==`history/${row.id}/manifest.json`||!Number.isFinite(Date.parse(row.preferred_time_utc))||!Array.isArray(row.fire_dates)||!row.fire_dates.length)throw Error('Historical case ไม่ผ่านการตรวจสอบ');ids.add(row.id);
    for(const d of row.fire_dates)if(!/^\d{4}-\d{2}-\d{2}$/.test(d.date)||!Number.isFinite(Date.parse(d.valid_time_utc))||!(d.observations>0))throw Error('วันเกิดไฟย้อนหลังไม่ถูกต้อง');
  }return c.cases;
}
function freshness(m,now=Date.now()){return !m?'unavailable':m.historical?(m.status==='partial'?'historical_partial':'historical'):now-Date.parse(m.reference_time_utc)>3*3600000?'stale':m.status;}
const thaiDay=t=>new Date(Date.parse(t)+7*3600000).toISOString().slice(0,10);
const dateLabel=d=>new Date(d+'T00:00:00Z').toLocaleDateString('th-TH',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'});
function create({map,readJson,onTime,onWind,onHotspots,onNavigate,initialCase='live',initialTime=null,onCase=()=>{}}){
  const $=id=>document.getElementById(id);let m=null,pinnedWind=null,index=0,view='overview',job=0,caseJob=0,selectedCase='live',base='',cases=[],liveManifest=null,trajectory=null,concentration=null,loading=null,hotspots=null,hotspotData=null,hotspotKey=null,fitPending=false,loadedKey=null,layerWarning='',preferences={smoke:false,loading:false,trajectory:false};let overviewPreferences={...preferences};const cache=new Map();
  const controls=document.createElement('section');controls.id='smoke-controls';controls.className='smoke-controls';controls.hidden=true;
  controls.innerHTML=`<header class="smoke-heading"><div><p class="eyebrow" id="smoke-mode-eyebrow">SMOKE PM₂.₅ FORECAST</p><h2><span id="smoke-mode-title">พยากรณ์ควันไฟป่า</span> <span class="smoke-pill" id="smoke-mode-pill">ทดลอง</span></h2></div><button type="button" id="smoke-fit">ดูขอบเขตควัน</button></header><div class="smoke-case-controls"><label for="smoke-case">ชุดผลคำนวณ<select id="smoke-case"><option value="live">สถานการณ์ปัจจุบัน</option></select></label><label id="smoke-history-date-label" for="smoke-history-date" hidden>วันเกิดไฟ<select id="smoke-history-date"></select></label><button type="button" id="smoke-latest-history" hidden>ดูไฟย้อนหลังล่าสุด</button></div><p class="smoke-history-notice" id="smoke-history-notice" hidden>ผลจำลองย้อนหลังใช้จุดความร้อนที่ตรวจพบจริงและลม GFS ที่จัดเก็บในช่วงเหตุการณ์ รวมข้อมูลไฟที่เกิดภายหลังเวลาเริ่มช่วง จึงไม่ใช่การพยากรณ์ล่วงหน้า ณ วันนั้น</p><p id="smoke-state" class="smoke-state" role="status" aria-live="polite">กำลังตรวจข้อมูลควัน</p><div class="smoke-time"><div class="smoke-time-heading"><label for="smoke-range" id="smoke-time-title">เวลาพยากรณ์ · ไทย</label><output id="smoke-valid">—</output></div><input id="smoke-range" type="range" min="0" max="0" value="0" step="1" disabled><div class="smoke-presets" role="group" aria-label="เวลาพยากรณ์ควัน"><button type="button" data-smoke-hour="0">NOW</button><button type="button" data-smoke-hour="24">+24h</button><button type="button" data-smoke-hour="48">+48h</button><button type="button" data-smoke-hour="72">+72h</button></div></div><div class="smoke-layer-options"><label><input type="checkbox" id="smoke-loading" disabled>Smoke Footprint / Mass Loading <small>มวลฝุ่นรวมแนวดิ่ง · kg/km²</small></label><label><input type="checkbox" id="smoke-concentration" disabled>Surface Smoke PM₂.₅ <small id="smoke-concentration-note">ยังไม่ผ่านการยืนยันความเข้มข้น</small></label><label><input type="checkbox" id="smoke-wind">GFS Wind</label><label><input type="checkbox" id="smoke-trajectories">Smoke Trajectories</label><label><input type="checkbox" id="smoke-hotspots">FIRMS Hotspots</label></div><label class="smoke-opacity" for="smoke-opacity">ความทึบชั้นควัน <output id="smoke-opacity-value">75%</output><input type="range" id="smoke-opacity" min="0" max="100" value="75" disabled></label><p id="smoke-domain-note" class="smoke-domain-note"></p><div id="smoke-legend" class="smoke-legend"></div><details class="smoke-model"><summary>ข้อมูลแบบจำลองและข้อจำกัด</summary><dl id="smoke-details"></dl><p>ผลจำลองการแพร่กระจายของควันไฟป่าเชิงทดลอง แสดงค่าประมาณจากแหล่งไฟที่นำมาจำลอง ไม่ใช่ค่าตรวจวัดจริงหรือประกาศเตือนคุณภาพอากาศอย่างเป็นทางการ</p><p lang="en">Experimental wildfire smoke simulation. Modeled fire-source contribution, not an observed concentration or official air quality warning. Trajectory-only mode does not estimate PM₂.₅ concentration.</p></details>`;
  document.querySelector('.map-wrap').after(controls);
  const card=document.createElement('section');card.className='panel smoke-summary';card.id='smoke-summary';card.innerHTML=`<div class="smoke-summary-icon" aria-hidden="true">≋</div><div><p class="eyebrow">FOREST FIRE SMOKE</p><h2>ติดตามควันไฟป่า</h2><p id="smoke-summary-status" role="status">กำลังตรวจชุดข้อมูล</p><small id="smoke-summary-time"></small></div><button type="button" id="open-smoke-history" hidden>ดูไฟย้อนหลังล่าสุด</button><button type="button" id="open-smoke">ดูการพยากรณ์ควันไฟป่า</button>`;
  document.querySelector('.monitor-summary').after(card);
  for(const parent of [document.querySelector('.layer-panel'),$('map-layers-panel')]){const div=document.createElement('div');div.className='smoke-overview-layers';div.innerHTML=`<label><input type="checkbox" data-smoke-layer="loading" disabled>Smoke Footprint <small>มวลฝุ่นรวมแนวดิ่ง · kg/km²</small></label><label><input type="checkbox" data-smoke-layer="smoke" disabled>Surface Smoke PM₂.₅ <small>µg/m³ · ณ ระดับ 2 m · ทดลอง</small></label><label><input type="checkbox" data-smoke-layer="trajectory">Smoke Trajectories</label>`;parent.append(div);}
  map.createPane('smoke');map.getPane('smoke').style.zIndex=445;
  map.createPane('smokeTrajectories');map.getPane('smokeTrajectories').style.zIndex=450;
  const stamp=document.createElement('div');stamp.id='smoke-map-stamp';stamp.className='smoke-map-stamp';stamp.hidden=true;document.querySelector('.map-wrap').append(stamp);
  const mapLegend=document.createElement('div');mapLegend.className='smoke-floating-legend';mapLegend.hidden=true;document.querySelector('.map-wrap').append(mapLegend);
  const extent=()=>preferences.loading&&loading?.getLayers().length?loading:preferences.smoke&&concentration?.getLayers().length?concentration:trajectory;
  const layer=(obj,on)=>{if(obj){if(on&&!map.hasLayer(obj))obj.addTo(map);else if(!on&&map.hasLayer(obj))map.removeLayer(obj);}};
  function active(){return view==='smoke'||view==='overview'&&(preferences.smoke||preferences.loading||preferences.trajectory);}
  function status(){const s=freshness(m);return {unavailable:'ยังไม่มีผลคำนวณควันที่ผ่านการตรวจสอบ',stale:'ข้อมูลควันล่าช้า · คงเวลาเดิมของผลคำนวณ',partial:'ข้อมูลไฟบางแหล่งไม่ครบ · ผลจำลองทดลอง',no_fire_detected:'ไม่พบจุดความร้อนในข้อมูลที่รับสำเร็จ',no_active_smoke:'ไม่มีมวลควันที่กำลังติดตามในโดเมน',historical:'ผลจำลองควันย้อนหลัง · ข้อมูลไฟและลมตามช่วงเหตุการณ์',historical_partial:'ผลจำลองย้อนหลัง · ข้อมูลช่วงเริ่มต้นไม่ครบ',experimental:'ผลจำลองทดลอง · ยังไม่ยืนยันด้วยค่าตรวจวัด'}[s]||s;}
  function render(){
    document.querySelector('#map-card').dataset.smokeActive=String(active());controls.hidden=!active();card.hidden=view!=='overview';stamp.hidden=!active();mapLegend.hidden=!active()||!(m?.mass_loading_available&&preferences.loading||m?.concentration_available&&preferences.smoke);
    $('smoke-state').textContent=status()+(layerWarning?' · '+layerWarning:'')+(m&&m.frames[index].active_puffs===0?' · ไม่มีมวลควันที่กำลังติดตามในเฟรมนี้':'');$('smoke-summary-status').textContent=status();$('open-smoke').textContent=m?.historical?'ดูแผนที่ควันย้อนหลัง':'ดูการพยากรณ์ควันไฟป่า';
    if(!m){$('smoke-fit').disabled=true;$('smoke-range').disabled=true;for(const b of controls.querySelectorAll('[data-smoke-hour]'))b.disabled=true;return;}
    const f=m.frames[index];$('smoke-range').max=m.frames.length-1;$('smoke-range').value=index;$('smoke-range').disabled=false;
    $('smoke-case').value=selectedCase;
    $('smoke-history-notice').hidden=!m.historical;$('smoke-history-date-label').hidden=!m.historical;
    $('smoke-mode-eyebrow').textContent=m.historical?'HISTORICAL FIRE SMOKE':'SMOKE PM₂.₅ FORECAST';
    $('smoke-mode-title').textContent=m.historical?'ผลจำลองควันไฟย้อนหลัง':'พยากรณ์ควันไฟป่า';
    $('smoke-time-title').textContent=m.historical?'เวลาจำลองย้อนหลัง · ไทย':'เวลาพยากรณ์ · ไทย';
    controls.querySelector('[data-smoke-hour="0"]').textContent=m.historical?'เริ่มช่วง':'NOW';
    if(m.historical){const date=(m.fire_dates||[]).find(d=>d.date===thaiDay(f.valid_time_utc));$('smoke-history-date').value=date?.valid_time_utc||'';}
    $('smoke-valid').textContent=`${time(f.valid_time_utc)} น. · ${index?'+'+index+'h':m.historical?'เริ่มเหตุการณ์':'NOW ของรอบนี้'}`;
    $('smoke-summary-time').textContent=`${time(f.valid_time_utc)} น. · ${m.available_hours}h / เป้าหมาย 72h · ${f.observed_sources_count??m.source_count} แหล่ง · ${f.active_puffs} กลุ่มมวลควัน`;
    stamp.textContent=`${m.historical?'ย้อนหลัง · ':''}${m.concentration_available&&preferences.smoke?'Quasi-3D · µg/m³ · 2 m':m.mass_loading_available&&preferences.loading?'Gaussian · kg/km²':'เส้นทางควัน'} · ${time(f.valid_time_utc)} น.${freshness(m)==='stale'?' · ข้อมูลล่าช้า':''}`;
    for(const b of controls.querySelectorAll('[data-smoke-hour]')){b.disabled=+b.dataset.smokeHour>=m.frames.length;b.setAttribute('aria-pressed',String(+b.dataset.smokeHour===index));}
    $('smoke-concentration').disabled=!m.concentration_available;$('smoke-opacity').disabled=!(m.concentration_available||m.mass_loading_available);$('smoke-loading').disabled=!m.mass_loading_available;$('smoke-loading').checked=preferences.loading;$('smoke-mode-pill').textContent=m.concentration_available&&preferences.smoke?'ทดลอง · Quasi-3D · 2 m':m.mass_loading_available&&preferences.loading?'ทดลอง · Gaussian แนวราบ':'ทดลอง · เส้นทางควัน';$('smoke-fit').textContent=m.mass_loading_available?'ดูขอบเขตควัน':'ดูขอบเขตเส้นทาง';
    $('smoke-concentration').checked=preferences.smoke;$('smoke-trajectories').checked=preferences.trajectory;
    $('smoke-concentration-note').hidden=false;$('smoke-concentration-note').textContent=m.concentration_available?'µg/m³ · 2 m · เฉพาะควันไฟที่จำลอง':'ยังไม่มีข้อมูลแนวดิ่งที่ผ่านการตรวจสอบ';
    for(const x of document.querySelectorAll('[data-smoke-layer]')){x.checked=preferences[x.dataset.smokeLayer];if(x.dataset.smokeLayer==='smoke')x.disabled=!m.concentration_available;if(x.dataset.smokeLayer==='loading')x.disabled=!m.mass_loading_available;}
    $('smoke-wind').checked=$('show-wind').checked;$('smoke-hotspots').checked=$('show-hotspots').checked;
    const showSurface=m.concentration_available&&preferences.smoke,showMass=m.mass_loading_available&&preferences.loading;
    if(showSurface||showMass){const ramp=showSurface?bands:loadingBands,title=showSurface?'PM₂.₅ จากควันไฟป่า · µg/m³ ณ 2 m AGL':'มวลฝุ่นรวมแนวดิ่ง · kg/km²',note=showSurface?'ค่าทันที · เฉพาะไฟที่จำลอง · ทดลอง · ไม่ใช่ AQI':'Gaussian · ทดลอง · ไม่ใช่ µg/m³';
      $('smoke-legend').innerHTML=`<strong>${title}</strong><div class="smoke-bands">${ramp.map(([c,a,b])=>`<span style="--band:${c}">${b===null?'≥'+a:a+'–<'+b}</span>`).join('')}</div><small>${note}</small>`;
      mapLegend.innerHTML=`<strong>${title}</strong><div class="smoke-bands">${ramp.map(([c,a,b])=>`<span style="--band:${c}">${b===null?'≥':''}${a}</span>`).join('')}</div><small>${note}</small>`;
    }else $('smoke-legend').innerHTML='<span class="smoke-line-key"></span> เส้นทางการเคลื่อนที่ของกลุ่มควัน · ไม่มีค่าความเข้มข้น';
    const stats=f.mass_loading_stats;const domain=stats?.output_domain_truncated?`โดเมนจำกัด · มวลออกนอกขอบเขตลม ${((stats.exported_fraction||0)*100).toFixed(1)}% · ขอบควันอาจถูกตัด`:'';$('smoke-domain-note').textContent=domain;$('smoke-domain-note').hidden=!domain;if(preferences.loading&&m.mass_loading_available&&f.display_state==='below_display_threshold')$('smoke-state').textContent=status()+(layerWarning?' · '+layerWarning:'')+' · มวลฝุ่นต่ำกว่าเกณฑ์แสดง 0.01 kg/km²';
    if(preferences.smoke&&m.concentration_available&&f.concentration_display_state==='below_display_threshold')$('smoke-state').textContent=status()+' · ควันต่ำกว่าเกณฑ์แสดง 1 µg/m³';
    const detail={'แบบจำลองมวลปล่อย':m.emission_model,'Engine':m.engine,'ข้อมูลลม':m.meteorological_model,'Coverage':`${m.available_hours}h / 72h target`,'การคำนวณ':m.historical?`ผลย้อนหลัง · คำนวณ ${time(m.published_at_utc)} น.`:`เป้าหมาย 30 นาที · สำเร็จ ${time(m.published_at_utc)} น.`,'เวลาของรอบ (UTC)':m.reference_time_utc,'Run ID':m.active_run_id,'สถานการณ์':`${m.scenario_id} · uniform 24h ไม่ใช่ระยะเผาจริง`,'แหล่งข้อมูลลม':m.provider,'รอบโมเดลลม':m.provenance?.wind_model_run_time||'—','Fire commit':m.provenance?.fire_commit||'—','มวลนอกโดเมน':`${f.mass_balance.exported_kg.toFixed(2)} kg`,'มวลยังแก้ไม่ได้':`${f.mass_balance.unresolved_kg.toFixed(2)} kg`,'BLH / receptor / output grid':'ไม่มีการคำนวณความเข้มข้นในโหมดนี้'};
    if(m.mass_loading_available)Object.assign(detail,{'ปริมาณที่แสดง':'มวลฝุ่นรวมแนวดิ่ง · kg/km² · ไม่ใช่ µg/m³','การแพร่ Kx / Ky':`${m.dispersion_parameterization.configuration.kx_m2_s} / ${m.dispersion_parameterization.configuration.ky_m2_s} m²/s · สมมติฐานทดลอง`,'กริดของเฟรม':`${stats.grid_resolution_m} m`,'puff ที่ใช้คำนวณ':stats.puffs_used,'Gaussian cutoff':`${stats.cutoff_sigma}σ · ตัด ${stats.gaussian_truncation_kg.toFixed(3)} kg`,'มวลตัดที่ขอบ raster':`${stats.output_domain_cropped_kg.toFixed(3)} kg`});
    if(m.concentration_available){const v=m.vertical_parameterization,c=f.concentration_stats;Object.assign(detail,{'ปริมาณที่แสดง':preferences.smoke?'ควันไฟที่จำลอง · µg/m³ ณ 2 m · instantaneous':'มวลฝุ่นรวมแนวดิ่ง · kg/km²','BLH / receptor / output grid':`${Number.isFinite(c.hpbl_min_m)?c.hpbl_min_m.toFixed(1):'—'}–${Number.isFinite(c.hpbl_max_m)?c.hpbl_max_m.toFixed(1):'—'} m HPBL / ${m.receptor_height_agl_m} m AGL / ${c.grid_resolution_m} m`,'การแพร่แนวดิ่ง':`Kz=${v.kz_m2_s} m²/s · σz₀=${v.initial_sigma_z_m} m · ${v.boundary}`,'ความสูงปล่อยควัน':`${v.injection_height_agl_m} m AGL · ${v.scenario_id} · สมมติฐานทดลองที่ยังไม่สอบเทียบ`,'ขอบเขตชั้นผสม':'HPBL ตามตำแหน่งและเวลา ใช้ตรวจสอบเท่านั้น; ไม่มี lid หรือ entrainment','ลมตามความสูง':v.transport,'การตกสะสม':`dry ${m.deposition_enabled.dry?'เปิด':'ปิด'} / wet ${m.deposition_enabled.wet?'เปิด':'ปิด'}`,'มวลที่ตกสะสม':`${f.mass_balance.dry_deposited_kg} kg dry / ${f.mass_balance.wet_removed_kg} kg wet`,'สถานะวิทยาศาสตร์':m.scientific_validation_status,'ข้อจำกัด':'ยังไม่ตรวจสอบกับค่าตรวจวัด · ไม่ใช่ PM₂.₅ รวมในบรรยากาศ และไม่บวกกับ CAMS/MAIAC/AirThai'});}
    $('smoke-details').innerHTML=Object.entries(detail).map(([k,v])=>`<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
    layer(trajectory,active()&&preferences.trajectory&&loadedKey===m.active_run_id+':'+index);layer(concentration,active()&&preferences.smoke&&loadedKey===m.active_run_id+':'+index);layer(loading,active()&&preferences.loading&&loadedKey===m.active_run_id+':'+index);layer(hotspots,view==='smoke'&&$('show-hotspots').checked);
    $('smoke-fit').disabled=!extent()?.getLayers().length;
  }
  async function read(path){const key=base+path;if(!cache.has(key)){const promise=readJson('smoke/'+key).catch(e=>{cache.delete(key);throw e;});cache.set(key,promise);if(cache.size>6)cache.delete(cache.keys().next().value);}return cache.get(key);}
  function syncHotspots(){
    if(!m||!hotspotData)return;const f=m.frames[index],key=m.active_run_id+':'+f.valid_time_utc;
    if(key!==hotspotKey){layer(hotspots,false);hotspots=L.geoJSON({type:'FeatureCollection',features:hotspotData.features.filter(item=>Date.parse(item.properties.acquired_utc)<=Date.parse(f.valid_time_utc))},{pane:'hotspots',pointToLayer:(feature,ll)=>L.circleMarker(ll,{radius:4,color:'#ad4e2d',fillColor:'#ed7944',fillOpacity:.9}),onEachFeature(feature,l){l.bindPopup(`<strong>FIRMS · ${esc(feature.properties.source)}</strong><p>${esc(time(feature.properties.acquired_utc))} น.</p>`);}});hotspotKey=key;}
    layer(hotspots,view==='smoke'&&$('show-hotspots').checked);
  }
  async function loadCase(id,desired=null){
    const row=cases.find(c=>c.id===id);if(id!=='live'&&!row)id='live';
    const ticket=++caseJob;++job;layer(trajectory,false);layer(concentration,false);layer(loading,false);layer(hotspots,false);
    trajectory=null;concentration=null;loading=null;hotspots=null;hotspotData=null;hotspotKey=null;loadedKey=null;m=null;pinnedWind=null;cache.clear();
    selectedCase=id;base=id==='live'?'':`history/${id}/`;$('smoke-case').value=id;
    render();$('smoke-state').textContent='กำลังโหลด'+(id==='live'?'สถานการณ์ปัจจุบัน':'เหตุการณ์ย้อนหลังและข้อมูลลมในช่วงนั้น')+'…';
    try{
      const candidate=manifest(id==='live'?liveManifest:await read('manifest.json'));
      if(id!=='live'&&(!candidate.historical||candidate.case_id!==id||candidate.time_basis!=='retrospective_reconstruction'))throw Error('ผลย้อนหลังไม่ตรงเหตุการณ์');
      if(candidate.wind_path?.replace(/\.gz$/,'')!==`runs/${candidate.active_run_id}/wind.json`)throw Error('Smoke wind path ไม่ตรง run');
      const [field,points]=await Promise.all([read(candidate.wind_path),read(`runs/${candidate.active_run_id}/hotspots.geojson`)]);
      GFSWind.validate(field);if(points.type!=='FeatureCollection'||!Array.isArray(points.features))throw Error('จุดความร้อนไม่ถูกต้อง');
      if(ticket!==caseJob)return;m=candidate;pinnedWind=field;hotspotData=points;if(view==='smoke'){preferences.loading=!m.concentration_available&&!!m.mass_loading_available;preferences.smoke=!!m.concentration_available;preferences.trajectory=!m.mass_loading_available&&!m.concentration_available;}
      const selected=desired||row?.preferred_time_utc||m.reference_time_utc;
      const match=m.frames.findIndex(f=>Date.parse(f.valid_time_utc)===Date.parse(selected));index=match<0?0:match;
      $('smoke-history-date').innerHTML='<option value="">เลือกวันเกิดไฟ</option>'+(m.fire_dates||[]).map(d=>`<option value="${esc(d.valid_time_utc)}">${esc(dateLabel(d.date))} · ${d.observations} จุด</option>`).join('');
      fitPending=!!m.historical;onCase(id);onTime(m.frames[index].valid_time_utc);syncHotspots();await draw();
    }catch(e){if(ticket===caseJob){m=null;pinnedWind=null;render();$('smoke-state').textContent='โหลดผลควันไม่สำเร็จ · '+e.message;}}
  }
  function catalogControls(){
    $('smoke-case').innerHTML='<option value="live">สถานการณ์ปัจจุบัน</option>'+cases.map(c=>`<option value="${esc(c.id)}">ย้อนหลัง ${esc(dateLabel(c.fire_dates[0].date))} – ${esc(dateLabel(c.fire_dates.at(-1).date))}</option>`).join('');
    for(const id of ['smoke-latest-history','open-smoke-history']){$(id).hidden=!cases.length;if(cases.length)$(id).textContent='ดูไฟย้อนหลัง '+dateLabel(cases[0].fire_dates.at(-1).date);}
  }
  async function draw(){
    render();if(!m||!active())return;
    const f=m.frames[index],key=m.active_run_id+':'+index;
    if(loadedKey===key)return;
    const ticket=++job;layerWarning='';layer(trajectory,false);layer(concentration,false);layer(loading,false);trajectory=null;concentration=null;loading=null;
    $('smoke-state').textContent='กำลังโหลดผลจำลองควัน '+time(f.valid_time_utc)+' น.';
    try{
      const [fc,smoke,footprint]=await Promise.all([read(f.trajectory_path),m.concentration_available?read(f.concentration_path).catch(e=>({loadError:e.message})):null,m.mass_loading_available?read(f.mass_loading_path).catch(e=>({loadError:e.message})):null]);if(ticket!==job)return;
      geojson(fc,f,'trajectory');
      trajectory=L.geoJSON(fc,{pane:'smokeTrajectories',bubblingMouseEvents:false,style:{color:'#237b72',weight:2,dashArray:'5 5',opacity:.85},onEachFeature(feature,l){const p=feature.properties;l.bindPopup(`<strong>เส้นทางมวลควัน · ทดลอง</strong><p>${esc(time(p.point_times_utc[0]))} – ${esc(time(p.point_times_utc.at(-1)))} น.</p><p>GFS 0.25° · ลม 10 m · RK2<br>${esc(p.event_id)}</p><small>ไม่ใช่ขอบเขตควันหรือค่าความเข้มข้น</small>`);}});
      if(smoke){try{if(smoke.loadError)throw Error(smoke.loadError);geojson(smoke,f,'concentration');concentration=L.geoJSON(smoke,{pane:'smoke',bubblingMouseEvents:false,style:feature=>({color:bands[feature.properties.concentration_band-1][0],weight:.3,fillOpacity:opacity($('smoke-opacity').value)}),onEachFeature(feature,l){const p=feature.properties,v=p.vertical_configuration;l.bindPopup(`<strong>PM₂.₅ จากควันไฟป่า · ทดลอง</strong><p>${p.concentration_lower_ugm3}–${p.concentration_upper_ugm3??'∞'} µg/m³ ณ ${p.receptor_height_agl_m} m AGL</p><p>${esc(time(f.valid_time_utc))} น. · +${f.forecast_hour}h<br>GFS 0.25° · run ${esc(p.model_run_utc)}<br>กริด ${p.output_resolution_m} m · instantaneous</p><p>H=${v?.injection_height_agl_m} m, Kz=${v?.kz_m2_s} m²/s<br>${esc(v?.boundary)} · HPBL ใช้ตรวจสอบ<br>dry ${v?.dry_velocity_m_s>0?'เปิด':'ปิด'} / wet ${v?.wet_enabled?'เปิด':'ปิด'}</p><small>ช่วง isoband · ไม่ใช่ค่าจุดตรวจวัด · ยังไม่สอบเทียบ · ไม่ใช่ AQI หรือ PM₂.₅ รวม</small>`);}});}catch(e){concentration=null;preferences.smoke=false;preferences.loading=!!m.mass_loading_available;preferences.trajectory=!m.mass_loading_available;layerWarning='ความเข้มข้นโหลดไม่ได้ · แสดงมวลควันสำรอง: '+e.message;}}
      if(footprint){try{if(footprint.loadError)throw Error(footprint.loadError);geojson(footprint,f,'mass_loading');loading=L.geoJSON(footprint,{pane:'smoke',bubblingMouseEvents:false,style:feature=>({color:loadingBands[feature.properties.mass_loading_band-1][0],weight:.3,opacity:.5,fillOpacity:opacity($('smoke-opacity').value)}),onEachFeature(feature,l){const p=feature.properties;l.bindPopup(`<strong>มวลฝุ่นรวมแนวดิ่ง · ทดลอง</strong><p>${p.mass_loading_lower_kg_km2}–${p.mass_loading_upper_kg_km2??'∞'} kg/km²</p><p>${esc(time(f.valid_time_utc))} น.</p><small>Gaussian แนวราบ · ไม่ใช่ค่าความเข้มข้นระดับพื้นดินหรือ AQI</small>`);}});}catch(e){loading=null;preferences.loading=false;if(!concentration)preferences.trajectory=true;layerWarning='แสดงเส้นทางสำรอง · ขอบควันโหลดไม่ได้: '+e.message;}}
      loadedKey=key;render();syncHotspots();if(fitPending&&extent()?.getLayers().length){fitPending=false;map.fitBounds(extent().getBounds(),{paddingTopLeft:[35,50],paddingBottomRight:[75,115],maxZoom:10});}if(!m.mass_loading_available&&!fc.features.length)$('smoke-state').textContent=status()+(layerWarning?' · '+layerWarning:'')+' · ไม่มีเส้นทางในเฟรมนี้'+(m.mass_balance.unresolved_kg>0?' · มีมวลที่ยังคำนวณไม่ได้':'');
    }catch(e){if(ticket===job){loadedKey=null;$('smoke-state').textContent='โหลดผลควันไม่สำเร็จ · '+e.message;}}
  }
  async function select(i,notify=true){if(!m||!m.frames[i])return;index=i;if(notify)onTime(m.frames[i].valid_time_utc);await draw();}
  $('smoke-range').addEventListener('input',()=>select(+$('smoke-range').value));for(const b of controls.querySelectorAll('[data-smoke-hour]'))b.addEventListener('click',()=>select(+b.dataset.smokeHour));
  for(const [id,key]of [['smoke-loading','loading'],['smoke-concentration','smoke'],['smoke-trajectories','trajectory']])$(id).addEventListener('change',()=>{preferences[key]=$(id).checked;if(preferences[key]&&key==='smoke')preferences.loading=false;if(preferences[key]&&key==='loading')preferences.smoke=false;draw();});
  for(const x of document.querySelectorAll('[data-smoke-layer]'))x.addEventListener('change',()=>{preferences[x.dataset.smokeLayer]=x.checked;if(x.checked&&x.dataset.smokeLayer==='smoke')preferences.loading=false;if(x.checked&&x.dataset.smokeLayer==='loading')preferences.smoke=false;draw();});
  $('smoke-wind').addEventListener('change',()=>onWind($('smoke-wind').checked));$('smoke-hotspots').addEventListener('change',()=>{onHotspots($('smoke-hotspots').checked);render();});
  $('smoke-opacity').addEventListener('input',()=>{$('smoke-opacity-value').textContent=$('smoke-opacity').value+'%';concentration?.setStyle({fillOpacity:opacity($('smoke-opacity').value)});loading?.setStyle({fillOpacity:opacity($('smoke-opacity').value)});});
  $('smoke-fit').addEventListener('click',()=>{if(extent()?.getLayers().length)map.fitBounds(extent().getBounds(),{paddingTopLeft:[35,50],paddingBottomRight:[75,115],maxZoom:11});});
  $('open-smoke').addEventListener('click',()=>onNavigate('smoke'));
  $('smoke-case').addEventListener('change',()=>loadCase($('smoke-case').value));
  $('smoke-history-date').addEventListener('change',()=>{const i=m?.frames.findIndex(f=>Date.parse(f.valid_time_utc)===Date.parse($('smoke-history-date').value));if(i>=0)select(i);});
  for(const id of ['smoke-latest-history','open-smoke-history'])$(id).addEventListener('click',async()=>{if(!cases.length)return;await loadCase(cases[0].id,cases[0].preferred_time_utc);onNavigate('smoke');});
  return {
    async init(){
      try{const [live,catalog]=await Promise.all([readJson('smoke/manifest.json',true),readJson('smoke/catalog.json',true).catch(()=>null)]);liveManifest=live;cases=caseCatalog(catalog);catalogControls();await loadCase(initialCase,initialTime);}
      catch(e){m=null;render();$('smoke-summary-status').textContent='ยังไม่มีชุดข้อมูลควันที่ผ่านการตรวจสอบ';}
    },
    setView(next,selected){
      const entering=next==='smoke'&&view!=='smoke';if(entering)overviewPreferences={...preferences};if(next!=='smoke'&&view==='smoke')preferences={...overviewPreferences};view=next;
      if(entering&&m){preferences.loading=!m.concentration_available&&!!m.mass_loading_available;preferences.trajectory=!m.mass_loading_available&&!m.concentration_available;preferences.smoke=!!m.concentration_available;if(selectedCase==='live'&&selected){const i=m.frames.findIndex(f=>Date.parse(f.valid_time_utc)===Date.parse(selected));if(i>=0)index=i;}}
      if(!active()){++job;layer(trajectory,false);layer(concentration,false);layer(loading,false);layer(hotspots,false);}syncHotspots();draw();
    },
    sync(){render();syncHotspots();},get time(){return m?.frames[index]?.valid_time_utc||null;},get ready(){return !!m;},get wind(){return pinnedWind;},get caseId(){return selectedCase;},get frame(){return m?.frames[index]||null;}

  };
}
const api={manifest,geojson,caseCatalog,freshness,opacity,create};if(typeof module==='object'&&module.exports)module.exports=api;else root.KKSmoke=api;
})(typeof globalThis==='undefined'?this:globalThis);
