/* Shared smoke adapter/layer for Overview and Forest Fire Smoke. No production fixtures. */
(function(root){
'use strict';
const bands=[['#8ecfc0',1,15],['#b1d47b',15,25],['#ead06d',25,37.5],['#e6a055',37.5,75],['#d86452',75,null]];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=t=>new Date(t).toLocaleString('th-TH',{timeZone:'Asia/Bangkok',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
const opacity=n=>Math.max(0,Math.min(1,Number(n)/100));
function manifest(m){
  if(!m||m.schema_version!==1||m.mock!==false||!['trajectory_only','gaussian_puff'].includes(m.scientific_mode)||!Array.isArray(m.frames)||!m.frames.length||m.frames.length>73)throw Error('Smoke manifest ไม่ผ่านการตรวจสอบ');
  if(!/^[0-9]+-[a-f0-9]{12}$/.test(m.active_run_id))throw Error('Smoke run ID ไม่ถูกต้อง');
  const base=Date.parse(m.reference_time_utc);if(!Number.isFinite(base))throw Error('Smoke ไม่มีเวลาอ้างอิง');
  m.frames.forEach((f,i)=>{if(f.forecast_hour!==i||Date.parse(f.valid_time_utc)!==base+i*3600000)throw Error('Smoke frame เวลาไม่ต่อเนื่อง');for(const k of ['trajectory_path','concentration_path'])if(f[k]?.replace(/\.gz$/,'')!==`runs/${m.active_run_id}/${k==='trajectory_path'?'trajectories':'forecast'}/f${String(i).padStart(3,'0')}.geojson`)throw Error('Smoke frame ข้าม run');});
  if(m.scientific_mode==='trajectory_only'&&m.concentration_available)throw Error('Trajectory ไม่ใช่ความเข้มข้น');
  return m;
}
function geojson(fc,frame,kind){
  if(!fc||fc.type!=='FeatureCollection'||!Array.isArray(fc.features)||fc.features.length>20000)throw Error('Smoke GeoJSON ไม่ถูกต้อง');
  function coords(c){if(!Array.isArray(c))throw Error('Smoke geometry ไม่ถูกต้อง');if(typeof c[0]==='number'){if(c.length!==2||!c.every(Number.isFinite)||Math.abs(c[0])>180||Math.abs(c[1])>90)throw Error('Smoke coordinates ไม่ถูกต้อง');}else c.forEach(coords);}
  for(const f of fc.features){const p=f.properties;if(!p||p.valid_time_utc!==frame.valid_time_utc||p.forecast_hour!==frame.forecast_hour)throw Error('Smoke geometry คนละเวลา');coords(f.geometry?.coordinates);
    if(kind==='trajectory'){if(f.geometry.type!=='LineString'||f.geometry.coordinates.length<2||p.point_times_utc?.length!==f.geometry.coordinates.length||p.point_times_utc.some((t,i,a)=>!Number.isFinite(Date.parse(t))||Date.parse(t)>Date.parse(frame.valid_time_utc)||(i&&Date.parse(t)<Date.parse(a[i-1]))))throw Error('Smoke trajectory ไม่ผ่านการตรวจสอบ');}
    else if(!['Polygon','MultiPolygon'].includes(f.geometry.type)||!Number.isInteger(p.concentration_band)||!bands[p.concentration_band-1]||p.concentration_lower_ugm3!==bands[p.concentration_band-1][1]||p.concentration_upper_ugm3!==bands[p.concentration_band-1][2])throw Error('Smoke concentration band ไม่ผ่านการตรวจสอบ');
  }return fc;
}
function freshness(m,now=Date.now()){return !m?'unavailable':now-Date.parse(m.reference_time_utc)>3*3600000?'stale':m.status;}
function create({map,readJson,onTime,onWind,onHotspots,onNavigate}){
  const $=id=>document.getElementById(id);let m=null,pinnedWind=null,index=0,view='overview',job=0,trajectory=null,concentration=null,hotspots=null,loadedKey=null,preferences={smoke:false,trajectory:false};let overviewPreferences={...preferences};const cache=new Map();
  const controls=document.createElement('section');controls.id='smoke-controls';controls.className='smoke-controls';controls.hidden=true;
  controls.innerHTML=`<header class="smoke-heading"><div><p class="eyebrow">SMOKE PM₂.₅ FORECAST</p><h2>พยากรณ์ควันไฟป่า <span class="smoke-pill">ทดลอง · เส้นทางควัน</span></h2></div><button type="button" id="smoke-fit">ดูขอบเขตเส้นทาง</button></header><p id="smoke-state" class="smoke-state" role="status" aria-live="polite">กำลังตรวจข้อมูลควัน</p><div class="smoke-time"><div class="smoke-time-heading"><label for="smoke-range">เวลาพยากรณ์ · ไทย</label><output id="smoke-valid">—</output></div><input id="smoke-range" type="range" min="0" max="0" value="0" step="1" disabled><div class="smoke-presets" role="group" aria-label="เวลาพยากรณ์ควัน"><button type="button" data-smoke-hour="0">NOW</button><button type="button" data-smoke-hour="24">+24h</button><button type="button" data-smoke-hour="48">+48h</button><button type="button" data-smoke-hour="72">+72h</button></div></div><div class="smoke-layer-options"><label><input type="checkbox" id="smoke-concentration" disabled>Smoke PM₂.₅ <small id="smoke-concentration-note">ยังไม่ผ่านการยืนยันความเข้มข้น</small></label><label><input type="checkbox" id="smoke-wind">GFS Wind</label><label><input type="checkbox" id="smoke-trajectories">Smoke Trajectories</label><label><input type="checkbox" id="smoke-hotspots">FIRMS Hotspots</label></div><label class="smoke-opacity" for="smoke-opacity">ความทึบชั้นควัน <output id="smoke-opacity-value">75%</output><input type="range" id="smoke-opacity" min="0" max="100" value="75" disabled></label><div id="smoke-legend" class="smoke-legend"></div><details class="smoke-model"><summary>ข้อมูลแบบจำลองและข้อจำกัด</summary><dl id="smoke-details"></dl><p>ผลจำลองการแพร่กระจายของควันไฟป่าเชิงทดลอง แสดงค่าประมาณจากแหล่งไฟที่นำมาจำลอง ไม่ใช่ค่าตรวจวัดจริงหรือประกาศเตือนคุณภาพอากาศอย่างเป็นทางการ</p><p lang="en">Experimental wildfire smoke simulation. Modeled fire-source contribution, not an observed concentration or official air quality warning. Trajectory-only mode does not estimate PM₂.₅ concentration.</p></details>`;
  document.querySelector('.map-wrap').after(controls);
  const card=document.createElement('section');card.className='panel smoke-summary';card.id='smoke-summary';card.innerHTML=`<div class="smoke-summary-icon" aria-hidden="true">≋</div><div><p class="eyebrow">FOREST FIRE SMOKE</p><h2>ติดตามควันไฟป่า</h2><p id="smoke-summary-status" role="status">กำลังตรวจชุดข้อมูล</p><small id="smoke-summary-time"></small></div><button type="button" id="open-smoke">ดูการพยากรณ์ควันไฟป่า</button>`;
  document.querySelector('.monitor-summary').after(card);
  for(const parent of [document.querySelector('.layer-panel'),$('map-layers-panel')]){const div=document.createElement('div');div.className='smoke-overview-layers';div.innerHTML=`<label><input type="checkbox" data-smoke-layer="smoke" disabled>Smoke PM₂.₅ <small>ยังไม่มีค่าความเข้มข้นที่ยืนยันแล้ว</small></label><label><input type="checkbox" data-smoke-layer="trajectory">Smoke Trajectories</label>`;parent.append(div);}
  map.createPane('smoke');map.getPane('smoke').style.zIndex=445;
  map.createPane('smokeTrajectories');map.getPane('smokeTrajectories').style.zIndex=450;
  const stamp=document.createElement('div');stamp.id='smoke-map-stamp';stamp.className='smoke-map-stamp';stamp.hidden=true;document.querySelector('.map-wrap').append(stamp);
  const layer=(obj,on)=>{if(obj){if(on&&!map.hasLayer(obj))obj.addTo(map);else if(!on&&map.hasLayer(obj))map.removeLayer(obj);}};
  function active(){return view==='smoke'||view==='overview'&&(preferences.smoke||preferences.trajectory);}
  function status(){const s=freshness(m);return {unavailable:'ยังไม่มีผลคำนวณควันที่ผ่านการตรวจสอบ',stale:'ข้อมูลควันล่าช้า · คงเวลาเดิมของผลคำนวณ',partial:'ข้อมูลไฟบางแหล่งไม่ครบ · โหมดเส้นทางควัน',no_fire_detected:'ไม่พบจุดความร้อนในข้อมูลที่รับสำเร็จ',no_active_smoke:'ไม่มีมวลควันที่กำลังติดตามในโดเมน',experimental:'โหมดทดลอง · เส้นทางตามลมผิวพื้น'}[s]||s;}
  function render(){
    document.querySelector('#map-card').dataset.smokeActive=String(active());controls.hidden=!active();card.hidden=view!=='overview';stamp.hidden=!active();
    $('smoke-state').textContent=status()+(m&&m.frames[index].active_puffs===0?' · ยังไม่มีเส้นทางควันที่คำนวณได้ในเฟรมนี้':'');$('smoke-summary-status').textContent=status();
    if(!m){$('smoke-fit').disabled=true;$('smoke-range').disabled=true;for(const b of controls.querySelectorAll('[data-smoke-hour]'))b.disabled=true;return;}
    const f=m.frames[index];$('smoke-range').max=m.frames.length-1;$('smoke-range').value=index;$('smoke-range').disabled=false;
    $('smoke-valid').textContent=`${time(f.valid_time_utc)} น. · ${index?'+'+index+'h':'NOW ของรอบนี้'}`;
    $('smoke-summary-time').textContent=`${time(f.valid_time_utc)} น. · ${m.available_hours}h / เป้าหมาย 72h · ${m.source_count} แหล่ง · ${f.active_puffs} กลุ่มมวลควัน`;
    stamp.textContent=`เส้นทางควัน · ${time(f.valid_time_utc)} น.${freshness(m)==='stale'?' · ข้อมูลล่าช้า':''}`;
    for(const b of controls.querySelectorAll('[data-smoke-hour]')){b.disabled=+b.dataset.smokeHour>=m.frames.length;b.setAttribute('aria-pressed',String(+b.dataset.smokeHour===index));}
    $('smoke-concentration').disabled=!m.concentration_available;$('smoke-opacity').disabled=!m.concentration_available;
    $('smoke-concentration').checked=preferences.smoke;$('smoke-trajectories').checked=preferences.trajectory;
    $('smoke-concentration-note').hidden=m.concentration_available;
    for(const x of document.querySelectorAll('[data-smoke-layer]')){x.checked=preferences[x.dataset.smokeLayer];if(x.dataset.smokeLayer==='smoke')x.disabled=!m.concentration_available;}
    $('smoke-wind').checked=$('show-wind').checked;$('smoke-hotspots').checked=$('show-hotspots').checked;
    $('smoke-legend').innerHTML=m.concentration_available?`<strong>PM₂.₅ จากควันไฟที่จำลอง (µg/m³)</strong><div class="smoke-bands">${bands.map(([c,a,b])=>`<span style="--band:${c}">${b===null?'≥'+a:a+'–<'+b}</span>`).join('')}</div><small>&lt;1 ต่ำกว่า threshold การแสดงผล · แยกจาก NoData</small>`:`<span class="smoke-line-key"></span> เส้นทางมวลควันตามลม 10 เมตร · ไม่มีค่า µg/m³`;
    const detail={'แบบจำลองมวลปล่อย':m.emission_model,'Engine':m.engine,'ข้อมูลลม':m.meteorological_model,'Coverage':`${m.available_hours}h / 72h target`,'อัปเดตอัตโนมัติ':`เป้าหมาย 30 นาที · สำเร็จ ${time(m.published_at_utc)} น.`,'เวลาของรอบ (UTC)':m.reference_time_utc,'Run ID':m.active_run_id,'สถานการณ์':`${m.scenario_id} · uniform 24h ไม่ใช่ระยะเผาจริง`,'Air / Fire commit':`${m.provenance?.air_commit} / ${m.provenance?.fire_commit}`,'มวลนอกโดเมน':`${m.mass_balance.exported_kg} kg`,'มวลยังแก้ไม่ได้':`${m.mass_balance.unresolved_kg} kg`,'BLH / receptor / output grid':'ไม่มีการคำนวณความเข้มข้นในโหมดนี้'};
    $('smoke-details').innerHTML=Object.entries(detail).map(([k,v])=>`<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
    layer(trajectory,active()&&preferences.trajectory&&loadedKey===m.active_run_id+':'+index);layer(concentration,active()&&preferences.smoke&&loadedKey===m.active_run_id+':'+index);layer(hotspots,view==='smoke'&&$('show-hotspots').checked);
    $('smoke-fit').disabled=!trajectory?.getLayers().length;
  }
  async function read(path){if(!cache.has(path)){const promise=readJson('smoke/'+path).catch(e=>{cache.delete(path);throw e;});cache.set(path,promise);if(cache.size>6)cache.delete(cache.keys().next().value);}return cache.get(path);}
  async function draw(){
    render();if(!m||!active())return;
    const f=m.frames[index],key=m.active_run_id+':'+index;
    if(loadedKey===key)return;
    const ticket=++job;layer(trajectory,false);layer(concentration,false);trajectory=null;concentration=null;
    $('smoke-state').textContent='กำลังโหลดเส้นทางควัน '+time(f.valid_time_utc)+' น.';
    try{
      const [fc,smoke]=await Promise.all([read(f.trajectory_path),m.concentration_available?read(f.concentration_path):null]);if(ticket!==job)return;
      geojson(fc,f,'trajectory');
      trajectory=L.geoJSON(fc,{pane:'smokeTrajectories',bubblingMouseEvents:false,style:{color:'#237b72',weight:2,dashArray:'5 5',opacity:.85},onEachFeature(feature,l){const p=feature.properties;l.bindPopup(`<strong>เส้นทางมวลควัน · ทดลอง</strong><p>${esc(time(p.point_times_utc[0]))} – ${esc(time(p.point_times_utc.at(-1)))} น.</p><p>GFS 0.25° · ลม 10 m · RK2<br>${esc(p.event_id)}</p><small>ไม่ใช่ขอบเขตควันหรือค่าความเข้มข้น</small>`);}});
      if(smoke){geojson(smoke,f,'concentration');concentration=L.geoJSON(smoke,{pane:'smoke',bubblingMouseEvents:false,style:feature=>({color:bands[feature.properties.concentration_band-1][0],weight:0,fillOpacity:opacity($('smoke-opacity').value)}),onEachFeature(feature,l){const p=feature.properties;l.bindPopup(`${p.concentration_lower_ugm3}–${p.concentration_upper_ugm3??'∞'} µg/m³ · ${esc(time(f.valid_time_utc))}`);}});}
      loadedKey=key;render();if(!fc.features.length)$('smoke-state').textContent=status()+' · ไม่มีเส้นทางในเฟรมนี้'+(m.mass_balance.unresolved_kg>0?' · มีมวลที่ยังคำนวณไม่ได้':'');
    }catch(e){if(ticket===job){loadedKey=null;$('smoke-state').textContent='โหลดผลควันไม่สำเร็จ · '+e.message;}}
  }
  async function select(i,notify=true){if(!m||!m.frames[i])return;index=i;if(notify)onTime(m.frames[i].valid_time_utc);await draw();}
  $('smoke-range').addEventListener('input',()=>select(+$('smoke-range').value));for(const b of controls.querySelectorAll('[data-smoke-hour]'))b.addEventListener('click',()=>select(+b.dataset.smokeHour));
  for(const [id,key]of [['smoke-concentration','smoke'],['smoke-trajectories','trajectory']])$(id).addEventListener('change',()=>{preferences[key]=$(id).checked;draw();});
  for(const x of document.querySelectorAll('[data-smoke-layer]'))x.addEventListener('change',()=>{preferences[x.dataset.smokeLayer]=x.checked;draw();});
  $('smoke-wind').addEventListener('change',()=>onWind($('smoke-wind').checked));$('smoke-hotspots').addEventListener('change',()=>{onHotspots($('smoke-hotspots').checked);render();});
  $('smoke-opacity').addEventListener('input',()=>{$('smoke-opacity-value').textContent=$('smoke-opacity').value+'%';concentration?.setStyle({fillOpacity:opacity($('smoke-opacity').value)});});
  $('smoke-fit').addEventListener('click',()=>{if(trajectory?.getLayers().length)map.fitBounds(trajectory.getBounds(),{padding:[35,35],maxZoom:11});});
  $('open-smoke').addEventListener('click',()=>onNavigate('smoke'));
  return {
    async init(){try{m=manifest(await readJson('smoke/manifest.json',true));if(m.wind_path?.replace(/\.gz$/,'')!==`runs/${m.active_run_id}/wind.json`)throw Error('Smoke wind path ไม่ตรง run');pinnedWind=await read(m.wind_path);GFSWind.validate(pinnedWind);render();await draw();}catch(e){m=null;render();$('smoke-summary-status').textContent='ยังไม่มีชุดข้อมูลควันที่ผ่านการตรวจสอบ';}},
    setView(next,selected){const entering=next==='smoke'&&view!=='smoke';if(entering)overviewPreferences={...preferences};if(next!=='smoke'&&view==='smoke')preferences={...overviewPreferences};view=next;if(entering&&m){preferences.trajectory=true;preferences.smoke=m.concentration_available;const i=m.frames.findIndex(f=>Date.parse(f.valid_time_utc)===Date.parse(selected));index=i<0?0:i;}if(!active()){++job;layer(trajectory,false);layer(concentration,false);layer(hotspots,false);}if(view==='smoke'&&m&&!hotspots){const run=m.active_run_id;read(`runs/${run}/hotspots.geojson`).then(fc=>{if(m.active_run_id!==run)return;hotspots=L.geoJSON(fc,{pane:'hotspots',pointToLayer:(f,ll)=>L.circleMarker(ll,{radius:4,color:'#ad4e2d',fillColor:'#ed7944',fillOpacity:.9}),onEachFeature(f,l){l.bindPopup(`<strong>FIRMS · ${esc(f.properties.source)}</strong><p>${esc(time(f.properties.acquired_utc))} น.</p>`);}});render();}).catch(()=>{$('smoke-state').textContent='โหลดจุดความร้อนไม่สำเร็จ';});}draw();},
    sync(){render();},get time(){return m?.frames[index]?.valid_time_utc||null;},get ready(){return !!m;},get wind(){return pinnedWind;},get frame(){return m?.frames[index]||null;}
  };
}
const api={manifest,geojson,freshness,opacity,create};if(typeof module==='object'&&module.exports)module.exports=api;else root.KKSmoke=api;
})(typeof globalThis==='undefined'?this:globalThis);
