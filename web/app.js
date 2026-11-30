/* Kuan Kreng Monitoring Platform — processed public snapshots, no API credentials. */
(() => {
'use strict';
const $=id=>document.getElementById(id),D=KKData,M=PlatformModel;
const SOURCE_NAMES={ALL:'ทุกดาวเทียม',MODIS_NRT:'MODIS Terra / Aqua',VIIRS_SNPP_NRT:'VIIRS S-NPP',VIIRS_NOAA20_NRT:'VIIRS NOAA-20',VIIRS_NOAA21_NRT:'VIIRS NOAA-21'};
const FUELS={GRASS:['หญ้า','#a3ae63'],LEPIRONIA:['กระจูด','#56a894'],M_CAJU_SURFACE_LOWLAND:['litter','#4b7955'],M_CAJU_LEAVES_BARK_LOWLAND:['Stand biomass','#9abc8e'],M_CAJU:['เสม็ดขาว','#608a5e'],PADDY:['ข้าว','#d0b05b'],PEAT:['ดินพรุ 0–10 ซม.','#ab8565']};
const VIEWS={smoke:['FOREST FIRE SMOKE','ติดตามควันไฟป่า','เส้นทางควันไฟป่าเชิงทดลองจากข้อมูลจริง'],overview:['OVERVIEW','KUAN KRENG MONITORING PLATFORM','เชื่อมข้อมูลฝุ่นในอากาศ จุดความร้อน และการปล่อยฝุ่นไว้ในพื้นที่เดียว'],air:['AIR CONCENTRATION','การประมาณค่าฝุ่น','ค่าประเมินจาก MAIAC และ CAMS พร้อมผืนสีต่อเนื่องและพยากรณ์ล่วงหน้า'],fire:['FIRE & EMISSIONS','จุดความร้อนและการปล่อยฝุ่น','จุดความร้อนจากดาวเทียมและสถานการณ์การปล่อย PM₂.₅ จากเชื้อเพลิง']};
const safe=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(value,d=2)=>Number.isFinite(value)?new Intl.NumberFormat('en-US',{maximumFractionDigits:d,minimumFractionDigits:0}).format(value):'—';
const dateText=date=>new Date(date+'T00:00:00Z').toLocaleDateString('th-TH',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'});
const timeText=time=>time?new Date(time).toLocaleString('th-TH',{timeZone:'Asia/Bangkok',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'—';
const shift=(date,n)=>new Date(Date.parse(date+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const query=new URLSearchParams(location.search),initialView=location.hash.slice(1);
const state={view:VIEWS[initialView]?initialView:'overview',date:query.get('date')||D.thaiDay(),airChoice:['maiac','cams'].includes(query.get('source'))?query.get('source'):'auto',pollutant:['pm1','pm01'].includes(query.get('pollutant'))?query.get('pollutant'):'pm25',airView:query.get('display')==='source'?'source':'idw',period:['daily','hourly'].includes(query.get('period'))?query.get('period'):'auto',validTime:query.get('at')||((query.get('date')||D.thaiDay())===D.thaiDay()?ForecastData.timeline()[0]:null),fireSources:query.has('satellite')?(query.get('satellite')==='ALL'?[...M.satellites]:query.get('satellite').split('|').filter(id=>M.satellites.includes(id))):[...M.satellites],peat:query.get('peat')!=='0',followNow:!query.has('at'),airChartSource:['maiac','cams'].includes(query.get('air_chart'))?query.get('air_chart'):null,fireMetric:query.get('fire_metric')==='emission'?'emission':'hotspots',camsProduct:ForecastData.displayProducts[query.get('dataset')]?query.get('dataset'):'cams_et_pm25',fuelTypes:query.has('fuels')?query.get('fuels').split('|').filter(id=>['GRASS','LEPIRONIA','M_CAJU','PADDY','PEAT'].includes(id)):['GRASS','LEPIRONIA','M_CAJU','PADDY']};
let data,gridBundle,airSelection,airSummary,fireDay,fireSummary,airSeries=[],fireSeries=[];
let map,referenceLayer,camsLayer,fireLayer,hotspotLayer,fuelLayer,surfaceLayer,projection;
let dates=[],gridById,crossByAir,crossByFire,fireCells=new Map(),dayCache=new Map(),surfaceCache=new Map();
let dayJob=0,surfaceJob=0,fuelJob=0,fuelDataPromise=null,toastTimer=null,calendarMonth=null;
const fuelImageCache=new Map();
let smokeController=null,smokeSavedLayers=null,smokeTime=query.get('smoke_at'),smokeCase=query.get('smoke_case')||'live';
let aodLegendDismissed=false;let windChoice='auto',windTimeWasChosen=false,windField=null;
let mapPoint=null,stationMap=null,windLayer=null,timelineTimes=ForecastData.timeline(),playTimer=null;
const airLabel=()=>airSelection?.source==='maiac'?'MAIAC · Extra Trees':ForecastData.products[state.camsProduct];
const airUnit=()=>state.pollutant==='aod550'?'ไม่มีหน่วย':'µg/m³';

async function readJson(path,optional=false){
  const response=await fetch('./data/'+path,{cache:'no-store'});
  if(!response.ok){if(optional&&response.status===404)return null;throw Error('โหลดข้อมูล '+path+' ไม่สำเร็จ ('+response.status+')');}
  if(path.endsWith('.gz')){
    if(!window.DecompressionStream)throw Error('โปรดใช้เบราว์เซอร์รุ่นใหม่เพื่อเปิดชั้นเชื้อเพลิง');
    return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
  }
  return response.json();
}
function toast(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{$('toast').hidden=true;},4200);}
function color(pm25){return D.color(D.concentration(pm25,state.pollutant),state.pollutant)||'#c6d1c6';}
function showLayer(layer,visible){if(!layer)return;if(visible&&!map.hasLayer(layer))layer.addTo(map);else if(!visible&&map.hasLayer(layer))map.removeLayer(layer);}
function withinRing(point,ring){let inside=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>point[1])!==(b[1]>point[1])&&point[0]<(b[0]-a[0])*(point[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return inside;}
function withinGeometry(point,geometry){const polygons=geometry.type==='MultiPolygon'?geometry.coordinates:[geometry.coordinates];return polygons.some(rings=>withinRing(point,rings[0])&&!rings.slice(1).some(r=>withinRing(point,r)));}
function rawValueAt(airId,latlng){
  if(!airSummary)return null;
  if(airSelection.source==='maiac'){
    if(airSummary.sampler&&latlng){const [x,y]=projection.forward([latlng.lng,latlng.lat]);return airSummary.sampler(x,y)?.value??null;}
    return airSummary.values.get(airId)??null;
  }
  let point;
  if(latlng)point=[latlng.lng,latlng.lat];else{const p=gridById.get(airId)?.properties;if(!p)return null;point=projection.inverse([p.sample_x,p.sample_y]);}
  const feature=data.camsGrid.features.find(f=>withinGeometry(point,f.geometry));
  return feature?airSummary.values.get(feature.properties.grid_id)??null:null;
}
function popup(airId,latlng,providedFire=null,cluster=false){
  const cross=crossByAir.get(airId),p=providedFire||fireCells.get(cross?.fire_id);
  const fromStation=stationMap?.active,raw=fromStation?stationMap.sample(airId,latlng):rawValueAt(airId,latlng),value=fromStation?raw:D.concentration(raw,state.pollutant);
  const fireValue=p?(state.peat?p.emission_kg:p.emission_without_peat_kg):fireSummary?.available?0:null;
  const source=fromStation?'AIRTHAI':airLabel(),airTime=fromStation?stationMap.timeLabel:airSelection.period==='hourly'?timeText(airSelection.selectedTime)+' น.':dateText(state.date)+(airSelection.source==='maiac'?' · วันผลิตภัณฑ์ UTC':' · วันไทย');
  if(state.view!=='fire'&&!providedFire)return `<div class="popup-heading">ค่าฝุ่น ณ ตำแหน่งที่เลือก</div><div class="popup-grid">${safe(airId||'')}</div><div class="popup-stat"><span>${fromStation?'PM₂.₅':D.labels[state.pollutant]} · ${safe(source)}</span><strong>${fmt(value,2)}<small>${fromStation?'µg/m³':airUnit()}</small></strong><div class="popup-meta">${safe(airTime)}</div></div>`;
  const w=latlng?windLayer?.sample(latlng.lng,latlng.lat):null;
  const windDetails=$('show-wind').checked?`<div class="popup-stat"><span>NOAA GFS · ลม 10 เมตร</span><strong>${w?fmt(w.speed,2):'—'}<small>m/s</small></strong><div class="popup-meta">${w?(w.direction===null?'ลมสงบ':'พัดจาก '+fmt(w.direction,0)+'°'):'ไม่มีข้อมูล ณ จุด/เวลานี้'} · ${safe(timeText(windTime()))} น.</div></div>`:'';
  const rows=(p?.fuels||[]).filter(f=>f.area_ha>0&&(state.peat||!f.peat_scenario)).map(f=>`<tr><td>${safe(FUELS[f.code]?.[0]||f.code)}</td><td>${fmt(f.emission_kg,2)} kg</td></tr>`).join('');
  return `<div class="popup-heading">${cluster?'กลุ่มกริดไฟและตำแหน่งที่เลือก':'ข้อมูล ณ ตำแหน่งที่เลือก'}</div><div class="popup-grid">${safe(airId||'')}${p?.grid_id?' / '+safe(p.grid_id):''}${cluster?' / '+safe(p.cluster_id):''}</div>`+
    `<div class="popup-stat"><span>${fromStation?'PM₂.₅':D.labels[state.pollutant]} ประเมิน · ${source}${fromStation||airSummary.mode==='idw'?' / IDW':''}</span><strong>${fmt(value,2)}<small>${fromStation?'µg/m³':airUnit()}</small></strong><div class="popup-meta">${safe(airTime)}</div></div>`+
    `<div class="popup-stat"><span>PM₂.₅ ที่คาดว่าปล่อย · ${cluster?'กลุ่มกริด':'กริด'}นี้</span><strong>${fmt(fireValue,2)}<small>kg</small></strong><div class="popup-meta">วันไทย ${dateText(state.date)} · ${p?.observation_count??(fireSummary?.available?0:'—')} รายการตรวจพบ${fireSummary?.partial?' · ข้อมูลบางส่วน':''}</div></div>`+
    windDetails+(rows?`<table class="popup-table"><tbody>${rows}</tbody></table>`:'')+
    `<div class="popup-warning">การปล่อยเป็นสถานการณ์สมมติเผาเต็มกริด${state.peat?' รวมดินพรุ 0–10 ซม.':''} ไม่ใช่ค่าฝุ่นในอากาศที่เกิดจากกริดนี้โดยตรง${source==='MAIAC'?' · วัน UTC และวันไทยต่างช่วงเวลา':''}</div>`;
}
function openGrid(airId,event,fire=null,cluster=false){if(event.originalEvent)event.originalEvent.kkPopupHandled=true;mapPoint={airId,latlng:event.latlng};renderMapAirValue();L.popup({maxWidth:360,minWidth:250,maxHeight:420}).setLatLng(event.latlng).setContent(popup(airId,event.latlng,fire,cluster)).openOn(map);}
function configureMap(){
  map=L.map('map',{zoomControl:false,preferCanvas:true,scrollWheelZoom:true,minZoom:2,maxZoom:19});
  L.control.zoom({position:'bottomright'}).addTo(map);
  L.control.scale({position:'bottomleft',imperial:false,maxWidth:100}).addTo(map);
  for(const [name,z]of [['air',400],['fuels',410],['grid',430],['fire',480],['hotspots',550],['boundary',590],['stations',630]]){map.createPane(name);map.getPane(name).style.zIndex=z;}
  map.getPane('boundary').style.pointerEvents='none';map.getPane('fuels').style.pointerEvents='none';
  PlatformMapControls.attach(map,{fitBounds:()=>referenceLayer.getBounds(),toast});
  referenceLayer=L.geoJSON(data.airGrid,{pane:'grid',renderer:L.svg({pane:'grid'}),style:{weight:0,fillOpacity:0},onEachFeature(f,layer){
    layer.on('click',e=>openGrid(f.properties.grid_id,e));
    layer.on('add',()=>{const element=layer.getElement();if(!element)return;element.setAttribute('role','button');element.setAttribute('tabindex','0');element.setAttribute('aria-label','กริด '+f.properties.grid_id);
      element.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();const [lng,lat]=projection.inverse([f.properties.sample_x,f.properties.sample_y]);openGrid(f.properties.grid_id,{latlng:L.latLng(lat,lng)});}});
    });
  }}).addTo(map);
  camsLayer=L.geoJSON(data.camsGrid,{pane:'air',interactive:false,style:{weight:.5,color:'#688a77',fillOpacity:.62}});
  const line={fill:false,dashArray:'8 6',pane:'boundary',interactive:false,lineCap:'round',lineJoin:'round'};
  L.geoJSON(data.boundary,{pane:'boundary',interactive:false,style:{...line,color:'#fff',weight:4.5,opacity:.9}}).addTo(map);
  L.geoJSON(data.boundary,{pane:'boundary',interactive:false,style:{...line,color:'#315d45',weight:2,opacity:1}}).addTo(map);
  map.fitBounds(referenceLayer.getBounds(),{padding:[25,25]});
}
async function drawSurface(){
  const job=++surfaceJob;if(surfaceLayer){map.removeLayer(surfaceLayer);surfaceLayer=null;}
  if(!$('show-air').checked||stationMap?.active||airSummary.mode!=='idw')return;
  const key=state.date+':'+state.pollutant,chosen=state.pollutant;
  let rendered=surfaceCache.get(key);
  if(!rendered){
    try{rendered=await KKSurface.render(data.airGrid,referenceLayer.getBounds(),airSummary.sampler,projection,()=>job!==surfaceJob,pm25=>{const hex=D.color(D.concentration(pm25,chosen),chosen);return hex?[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)):null;});}
    catch(error){if(job===surfaceJob)toast('สร้างผืนสี IDW ไม่สำเร็จ กรุณาลองเลือกวันที่อีกครั้ง');return;}
    if(!rendered||job!==surfaceJob)return;surfaceCache.set(key,rendered);if(surfaceCache.size>4)surfaceCache.delete(surfaceCache.keys().next().value);
  }
  if(job!==surfaceJob)return;
  surfaceLayer=L.imageOverlay(rendered.url,referenceLayer.getBounds(),{pane:'air',opacity:.64,interactive:false,className:'idw-surface'}).addTo(map);
}
function drawMap(){
  if(!map)return;map.closePopup();
  const airOn=$('show-air').checked,gridOn=$('show-grid').checked,maiac=airSelection.source==='maiac',fromStation=!!stationMap?.active,shownAvailable=fromStation?!!stationMap.summary?.available:airSummary.available;
  referenceLayer.eachLayer(layer=>{
    const raw=airSummary.values.get(layer.feature.properties.grid_id),valid=D.concentration(raw,state.pollutant)!==null;
    const fill=airOn&&!fromStation&&maiac&&airSummary.mode==='source';
    layer.setStyle({color:'#6e8b70',weight:gridOn?.65:fill?.45:0,opacity:gridOn?.55:.35,fillColor:color(raw),fillOpacity:fill?(valid?.73:.16):0});
  });
  camsLayer.eachLayer(layer=>{const raw=airSummary.values.get(layer.feature.properties.grid_id);layer.setStyle({fillColor:color(raw),fillOpacity:D.concentration(raw,state.pollutant)!==null?.62:.15});});
  showLayer(camsLayer,airOn&&!maiac&&!fromStation);drawSurface();stationMap?.render(airOn);
  if(fireLayer)map.removeLayer(fireLayer);if(hotspotLayer)map.removeLayer(hotspotLayer);fireLayer=null;hotspotLayer=null;
  fireCells=new Map((fireSummary?.cells?.features||[]).map(f=>[f.properties.grid_id,f.properties]));
  if(fireSummary?.available){
    const clusters=$('fire-view').value==='clusters',collection=clusters?fireSummary.clusters:fireSummary.cells;
    fireLayer=L.geoJSON(collection,{pane:'fire',style:{color:clusters?'#a36530':'#c97c3e',weight:clusters?2.1:1.3,fillColor:'#e6a562',fillOpacity:.34},onEachFeature(f,layer){layer.on('click',event=>{
      let airId=crossByFire.get(f.properties.grid_id)?.air_id;
      if(!airId){const hit=data.airGrid.features.find(g=>withinGeometry([event.latlng.lng,event.latlng.lat],g.geometry));airId=hit?.properties.grid_id;}
      openGrid(airId,event,f.properties,clusters);
    });}});
    hotspotLayer=L.geoJSON(fireSummary.hotspots,{pane:'hotspots',pointToLayer:(f,ll)=>L.circleMarker(ll,{pane:'hotspots',radius:4,color:'#b24d2e',weight:1,fillColor:'#ee6c3d',fillOpacity:.95}),onEachFeature(f,layer){layer.on('click',event=>{
      const airId=crossByFire.get(f.properties.grid_id)?.air_id;
      if(event.originalEvent)event.originalEvent.kkPopupHandled=true;mapPoint={airId,latlng:event.latlng};renderMapAirValue();
      const content=`<div class="popup-heading">จุดความร้อน · ${safe(SOURCE_NAMES[f.properties.source])}</div><div class="popup-meta">${safe(timeText(f.properties.acquired_utc))} น. · จุดศูนย์กลางดาวเทียม</div>`+popup(airId,event.latlng);
      L.popup({maxWidth:360,maxHeight:440}).setLatLng(event.latlng).setContent(content).openOn(map);
    });}});
  }
  showLayer(fireLayer,$('show-fire').checked);showLayer(hotspotLayer,$('show-hotspots').checked&&state.view!=='smoke');
  showLayer(fuelLayer,$('show-fuels').checked);
  $('air-legend').hidden=!airOn||state.pollutant==='aod550'||airSelection.period==='hourly';$('aod-map-legend').hidden=!airOn||state.pollutant!=='aod550'||aodLegendDismissed;$('fire-legend').hidden=false;
  for(const entry of document.querySelectorAll('[data-legend-layer]'))entry.hidden=!$(entry.dataset.legendLayer).checked;
  const showEmpty=(!airOn||!shownAvailable)&&(!$('show-fire').checked&&!$('show-hotspots').checked||!fireSummary?.available||!fireSummary.gridCount);
  $('map-empty').hidden=!showEmpty;
  $('map-empty').textContent=fromStation&&!shownAvailable?'IDW สถานีต้องมีอย่างน้อย 3 จุดในขอบเขตที่ใช้ได้ในชั่วโมงเดียวกัน':dayJobLoading?'กำลังโหลดข้อมูลไฟของวันที่เลือก…':!airSummary.available&&!fireSummary?.available?'ไม่มีข้อมูลที่ใช้ได้สำหรับวันที่เลือก':fireSummary?.available&&!fireSummary.gridCount?'ไม่พบจุดความร้อนในข้อมูลที่ได้รับ'+(fireSummary.partial?' · บางแหล่งข้อมูลยังไม่ครบ':''):'เปิดชั้นข้อมูลเพื่อดูแผนที่';
  $('map-source-badge').textContent=[airOn?(fromStation?'AIRTHAI / IDW · PM₂.₅':airLabel()+(airSummary.mode==='idw'?' / IDW':'')):'',$('show-fire').checked?'FIRMS / EMISSION':''].filter(Boolean).join(' · ');
  syncMapTools();renderMapAirValue();
  $('map-date-label').textContent=fromStation?stationMap.timeLabel:airOn&&airSelection.period==='hourly'&&airSelection.selectedTime?timeText(airSelection.selectedTime)+' น.':dateText(state.date);
}
function closeMapPanels(restore=false){const focused=['air','layers','stations','controls','wind'].find(kind=>$('map-'+kind+'-panel').contains(document.activeElement));for(const kind of ['air','layers','stations','controls','wind']){$('map-'+kind+'-panel').hidden=true;$('map-'+kind+'-toggle').setAttribute('aria-expanded','false');}if(restore&&focused)$('map-'+focused+'-toggle').focus({preventScroll:true});}
function syncMapTools(){
  $('map-air-source').value=airSelection.source;$('station-satellite-choice').hidden=!stationMap?.active;
  for(const input of document.querySelectorAll('input[name="map-pollutant"]'))input.checked=input.value===state.pollutant;
  for(const input of document.querySelectorAll('[data-map-layer]'))input.checked=$(input.dataset.mapLayer).checked;
}
function renderMapAirValue(){
  if(!airSummary)return;
  $('map-air-value').hidden=!$('show-air').checked||!!stationMap?.popupOpen;
  const fromStation=!!stationMap?.active,pollutant=fromStation?'pm25':state.pollutant;
  const value=fromStation?(mapPoint?stationMap.sample(mapPoint.airId,mapPoint.latlng):stationMap.summary?.mean??null):mapPoint?D.concentration(rawValueAt(mapPoint.airId,mapPoint.latlng),pollutant):airSummary.mean;
  const known=Number.isFinite(value),limits=D.breaks[pollutant],rank=known?limits.filter(limit=>value>limit).length:null;
  const hex=known?D.color(value,pollutant):'#e1e8df';
  $('map-air-value').style.setProperty('--value-color',hex);
  $('map-value-title').textContent=mapPoint?'ค่าประมาณ ณ จุดที่เลือก':!fromStation&&airSummary.partial?'เฉลี่ยเฉพาะช่องที่มีข้อมูล':'ค่าประมาณเฉลี่ยพื้นที่';
  $('map-value-reset').hidden=!mapPoint;$('map-value-pollutant').textContent=D.labels[pollutant];$('map-value-number').textContent=fmt(value,2);
  $('map-value-status').hidden=airSelection.period==='hourly'||pollutant==='aod550';
  $('map-value-status').textContent=!known?'ไม่มีข้อมูลที่ใช้ได้':pollutant==='pm25'&&airSelection.period!=='hourly'?['ดีมาก','ดี','ปานกลาง','เริ่มมีผลต่อสุขภาพ','มีผลต่อสุขภาพ'][rank]:'สีเบื้องต้น ระดับ '+(rank+1);
  $('map-value-support').textContent=fromStation?'AirThai · IDW '+(stationMap.summary?.pointCount||0)+' สถานีในขอบเขต':airLabel()+(airSummary.mode==='idw'?' / IDW':'')+' · '+(state.pollutant==='pm25'?'ค่าประมาณจากแบบจำลอง':'ยังไม่เชื่อมโยงผลต่อสุขภาพ');
  const mouths=['M13 23Q20 32 27 23','M14 24Q20 29 26 24','M14 25H26','M14 27Q20 21 26 27','M13 28Q20 18 27 28'];
  $('map-value-icon').innerHTML=known?`<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="${hex}"/><g fill="#254c3c"><circle cx="14" cy="16" r="1.8"/><circle cx="26" cy="16" r="1.8"/></g><path d="${pollutant==='pm25'?mouths[rank]:mouths[2]}" fill="none" stroke="#254c3c" stroke-width="2" stroke-linecap="round"/></svg>`:'<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="#e1e8df"/><path d="M14 20h12" stroke="#70826b" stroke-width="2" stroke-linecap="round"/></svg>';
}
function renderLegend(){
  const pollutant=stationMap?.active?'pm25':state.pollutant,limits=D.breaks[pollutant],label=D.labels[pollutant],health=['ดีมาก','ดี','ปานกลาง','เริ่มมีผลต่อสุขภาพ','มีผลต่อสุขภาพ'];
  $('legend-title').textContent=`${pollutant==='aod550'?'ความลึกเชิงแสง':'ความเข้มข้น'} ${label} · ${pollutant==='aod550'?'ไม่มีหน่วย':'µg/m³'}`;
  $('legend-bands').innerHTML=D.palette.map((hex,i)=>{const range=i===0?'0–'+limits[0]:i===4?'>'+limits[3]:'>'+limits[i-1]+'–'+limits[i];return `<div class="legend-band" role="listitem" style="--legend-color:${hex}"><svg class="legend-face" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="14" fill="${hex}"/><circle cx="11" cy="12" r="1.3" fill="#395a47"/><circle cx="21" cy="12" r="1.3" fill="#395a47"/><path d="${pollutant!=='pm25'?'M11 20h10':['M10 19Q16 27 22 19','M11 20Q16 24 21 20','M11 20h10','M11 23Q16 18 21 23','M10 24Q16 15 22 24'][i]}" stroke="#395a47" fill="none" stroke-width="1.6" stroke-linecap="round"/></svg><span class="legend-level">${pollutant==='pm25'?health[i]:pollutant==='aod550'?'ระดับ AOD':'ความเข้มข้น'}</span><strong class="legend-range">${range}</strong></div>`;}).join('');
  $('legend-note').textContent=pollutant==='aod550'?'AOD 550 nm ไม่มีหน่วย · ไม่ใช่ความเข้มข้นฝุ่นหรือดัชนีสุขภาพ':pollutant==='pm25'?(airSelection.period==='hourly'?'สีเทียบช่วง PM₂.₅ รายวันเพื่ออ่านความเข้มข้น · ค่ารายชั่วโมงไม่ใช่ AQI หรือระดับความเสี่ยงรายวัน':'สีเทียบช่วง PM₂.₅ อ้างอิงกรมควบคุมมลพิษ · ไม่ใช่ AQI จากสถานี'):'PM₁ และ PM₀.₁ เป็นค่าประมาณจาก PM₂.₅ · สีเบื้องต้น ยังไม่เชื่อมโยงผลต่อสุขภาพ';
}
function renderControls(){
  $('date-input').value=state.date;$('prev-day').disabled=state.date===dates[0];$('next-day').disabled=state.date===dates.at(-1);
  $('selected-day').textContent=dateText(state.date);
  $('time-context').textContent=airSelection.source==='maiac'?'MAIAC: วันผลิตภัณฑ์ UTC · ข้อมูลไฟ: วันไทย':'CAMS และข้อมูลไฟ: วันไทย (UTC+7)';
  $('air-source').value=airSelection.source;
  const dustLabel=D.labels[state.pollutant];
  $('air-view').innerHTML=airSelection.source==='cams'?`<option value="cams">${dustLabel} · CAMS</option>`:`<option value="idw">การประมาณค่าฝุ่น ${dustLabel}</option><option value="source">${dustLabel} ณ ตำแหน่งที่มีข้อมูล</option>`;
  if(airSelection.source!=='cams')$('air-view').value=state.airView;
  $('air-view').disabled=airSelection.source==='cams';
  $('air-controls').hidden=state.view==='fire'||!!stationMap?.active;
  $('forecast-controls').hidden=airSelection.source!=='cams'||state.view==='fire'||!!stationMap?.active;$('cams-period').value=airSelection.period;$('forecast-label').hidden=airSelection.period!=='hourly';
  const select=$('forecast-time');select.replaceChildren();
  for(const hour of airSelection.availableHours){const option=document.createElement('option');option.value=hour.valid_time;option.textContent=timeText(hour.valid_time);select.appendChild(option);}
  if(!airSelection.availableHours.length){const option=document.createElement('option');option.textContent='ไม่มีพยากรณ์ในวันที่เลือก';select.appendChild(option);}else select.value=airSelection.selectedTime;
  select.disabled=!airSelection.availableHours.length;
  $('nearest-now').disabled=!data.air.forecast.hours.some(h=>h.status==='Available');
  $('forecast-reference').textContent=airSelection.day.forecast_base_time?'รอบพยากรณ์ '+timeText(airSelection.day.forecast_base_time)+' น. · ล่วงหน้า '+(airSelection.day.lead_time_hours||[]).join('–')+' ชม. · อัปเดตชุด '+timeText(airSelection.period==='hourly'?data.air.forecast.generated_at_utc:data.air.cams.generated_at_utc)+' น.':'ยังไม่มีช่วงข้อมูล CAMS ที่ใช้ได้ของวันที่เลือก';
  for(const input of document.querySelectorAll('[data-satellite]'))input.checked=state.fireSources.includes(input.dataset.satellite);
  $('satellite-summary').textContent=state.fireSources.length===M.satellites.length?'ทุกดาวเทียม':state.fireSources.length===0?'ยังไม่ได้เลือกดาวเทียม':state.fireSources.length===1?SOURCE_NAMES[state.fireSources[0]]:`เลือก ${state.fireSources.length} ดาวเทียม`;
  for(const input of document.querySelectorAll('[data-fuel]'))input.checked=state.fuelTypes.includes(input.dataset.fuel);
  $('fuel-selection-summary').textContent=state.fuelTypes.length?`${state.fuelTypes.length} ชนิดเชื้อเพลิง`:'ยังไม่ได้เลือกเชื้อเพลิง';
  $('include-peat').checked=state.peat;
  $('date-availability-status').textContent=state.view==='fire'?(fireSummary.available?`${fmt(fireSummary.observations,0)} รายการตรวจพบ${fireSummary.partial?' · ข้อมูลบางส่วน':''}`:state.fireSources.length?'ไม่มีข้อมูลไฟของวันที่เลือก':'ยังไม่ได้เลือกดาวเทียม'):
    airSummary.available?`${airLabel()} · ${airSelection.period==='hourly'?'ค่าพยากรณ์รายชั่วโมง':airSummary.mode==='idw'?'IDW ทั้งพื้นที่':'มีข้อมูล '+airSummary.sourceCount+' ช่อง'}`:'ไม่มีค่าฝุ่นที่ใช้ได้ของวันที่เลือก';
  renderCalendar();
  for(const input of document.querySelectorAll('input[name="pollutant"]'))input.checked=input.value===state.pollutant;
}
function renderMetrics(){
  $('air-metric-title').textContent=`ค่าประมาณ ${D.labels[state.pollutant]} ${airSummary.partial?'ของช่องที่มีข้อมูล':'เฉลี่ยพื้นที่'}`;
  $('metric-pm').textContent=fmt(airSummary.mean,2);
  $('metric-pm-note').textContent=airLabel()+' · '+(airSelection.period==='hourly'?(timeText(airSelection.selectedTime)+' น.'):
    airSummary.mode==='idw'?'IDW ทั้งพื้นที่':airSummary.mode==='source'?'เฉพาะกริดที่มี AOD':'AOD เฉลี่ย 24 ชม.')+(['pm1','pm01'].includes(state.pollutant)?' · CALLAB':'');
  $('metric-hotspots').textContent=fmt(fireSummary.observations,0);$('metric-emission').textContent=fmt(fireSummary.emissionKg,2);$('metric-grids').textContent=fmt(fireSummary.gridCount,0);
  $('metric-hotspots-note').textContent=!state.fireSources.length?'ยังไม่ได้เลือกดาวเทียม':dayJobLoading?'กำลังโหลดข้อมูลวันที่เลือก':!fireSummary.available?'ยังไม่มีข้อมูลของวันที่เลือก':(fireSummary.partial?'บางแหล่งข้อมูลยังไม่ครบ':'ข้อมูลตามดาวเทียมที่เลือก')+' · อาจซ้ำรอบผ่าน';
  $('metric-hotspots-note').classList.toggle('warning',fireSummary.partial);
  $('metric-emission-note').textContent='สมมติเผาเต็มกริด · '+(state.peat?'รวมดินพรุ 0–10 ซม.':'ไม่รวมดินพรุ');
  $('metric-grids-note').textContent=fireSummary.available?`${fmt(fireSummary.areaHa,2)} ha · ${fmt(fireSummary.clusterCount,0)} กลุ่มกริด`:'กริด 1 กม. ภายในขอบเขตศึกษา';
}
function renderStatus(){
  const manifest=data.manifest,air=manifest.sources.air,fire=manifest.sources.fire,selectedFire=fireDay||data.fireStatus,fireState=fireDay?.data_state||data.fireStatus.state;
  $('sync-time').textContent='รวมข้อมูลล่าสุด '+timeText(manifest.generated_at_utc)+' น.';
  const rows=[['MAIAC / CAMS',air.state,air.upstream_updated_at_utc,'ข้อมูลต้นทาง'],['FIRMS / EMISSION',fire.state==='ok'?(fireState==='ok'?'ok':'partial'):fire.state,fire.upstream_updated_at_utc,'ข้อมูลต้นทาง']];
  $('source-status').innerHTML=rows.map(([name,status,time,label])=>`<div class="source-status-row"><div><b>${name}</b><span class="status-pill ${status==='ok'?'':status==='partial'?'partial':'stale'}">${status==='ok'?'รับข้อมูลแล้ว':status==='partial'?'ข้อมูลบางส่วน':'ใช้ชุดเดิม'}</span></div><small>${label} ${safe(timeText(time))} น.</small></div>`).join('')+
    Object.entries(selectedFire.source_status||selectedFire.sources||{}).map(([source,q])=>`<div class="source-status-row"><div><b>${safe(SOURCE_NAMES[source]||source)}</b><span class="status-pill ${q.state==='ok'?'':'partial'}">${q.state==='ok'?'โหลดแล้ว':q.state==='partial'?'ข้อมูลบางส่วน':q.state==='error'?'ขัดข้อง':'ยังไม่มีข้อมูล'}</span></div>${q.max_date?'<small>ผลิตภัณฑ์ล่าสุด '+safe(q.max_date)+'</small>':''}</div>`).join('');
  $('source-status-tag').textContent=manifest.state==='ok'?'SYNCED':'PARTIAL SYNC';
  $('grid-join-status').textContent=`ตรวจจับคู่ตำแหน่งกริด ${fmt(manifest.grid_validation.matching_cells,0)} / ${fmt(manifest.grid_validation.air_count,0)} ช่องแล้ว · เวลาอัปเดตแยกตามแหล่งข้อมูล`;
  const stale=manifest.state!=='ok';
  $('load-banner').hidden=!stale;
  $('load-banner').classList.toggle('error',stale);
  $('load-banner').textContent=stale?'การรับข้อมูลบางชุดขัดข้อง กำลังแสดงข้อมูลล่าสุดที่ตรวจสอบแล้ว โปรดดูเวลาอัปเดตแยกแหล่ง':
    '';
}
function chartSource(){return state.airChartSource||airSelection.source;}
function renderCharts(rebuild=false){
  const airSource=chartSource(),airDataset=airSource==='maiac'?data.air.maiac:data.air.cams,airLast=[D.thaiDay(),airDataset.end_date||D.thaiDay()].sort()[0],airFirst=[shift(airLast,-91),airDataset.start_date||airLast].sort().at(-1),fireUnit=state.fireMetric==='hotspots'?'รายการ':'kg';
  if(rebuild){
    airSeries=M.airDailySeries(data.air,gridBundle,airFirst,airLast,state.pollutant,airSource);
    const last=[D.thaiDay(),data.fireIndex.dates.at(-1)].sort()[0],first=[shift(last,-Number($('chart-days').value)+1),data.fireIndex.dates[0]].sort().at(-1);
    fireSeries=first<=last?DropLineChart.fireRows(M.fireTimeSeries(data.fireIndex,first,last,state.fireSources,state.peat,state.fireMetric)):[];
    DropLineChart.render($('air-chart'),airSeries,{unit:airUnit(),selectedDate:state.date,color:'#5e9360',onSelect:chooseDate,onInspect:text=>{$('air-chart-readout').textContent=text;},dateText,format:value=>fmt(value,2)});
    DropLineChart.render($('fire-chart'),fireSeries,{emptyMessage:'ไม่พบวันที่มีไฟในช่วงนี้ · เลือกช่วงเวลาที่กว้างขึ้น',unit:fireUnit,selectedDate:state.date,color:'#c48a4d',onSelect:chooseDate,onInspect:text=>{$('fire-chart-readout').textContent=text;},dateText,format:value=>fmt(value,state.fireMetric==='hotspots'?0:2)});
    $('air-chart-start').textContent=dateText(airFirst);$('air-chart-end').textContent=dateText(airLast);
    $('fire-chart-start').textContent=fireSeries.length?dateText(fireSeries[0].date):'—';$('fire-chart-end').textContent=fireSeries.length?dateText(fireSeries.at(-1).date):'—';
  }
  DropLineChart.select($('air-chart'),state.date);DropLineChart.select($('fire-chart'),state.date);
  const a=airSeries.find(row=>row.date===state.date),f=fireSeries.find(row=>row.date===state.date);
  $('air-chart-source').value=airSource;$('fire-chart-metric').value=state.fireMetric;
  $('air-chart-title').textContent=`${D.labels[state.pollutant]} เฉลี่ยทั้งพื้นที่ย้อนหลัง`;
  $('air-chart-note').textContent=(airSource==='maiac'?'MAIAC ที่มีจุดเพียงพอสำหรับ IDW ทั้งพื้นที่':state.camsProduct==='cams_et_pm25'?'CAMS · PM₂.₅ รายวันจาก AOD':'CAMS AOD550 · ค่าเฉลี่ยครบ 24 ชม.')+' · '+airUnit();
  $('fire-chart-title').textContent=state.fireMetric==='hotspots'?'จำนวนจุดความร้อนรายวัน':'การปล่อย PM₂.₅ รายวัน';
  $('fire-chart-note').textContent=state.fireMetric==='hotspots'?'รายการตรวจพบ · แกนเพิ่มครั้งละ 2 ถึง 15; ค่าสูงกว่าอยู่ในกลุ่ม >15 · แสดงเฉพาะวันที่พบไฟ · ชี้จุดเพื่อดูค่า':`หน่วย kg · สถานการณ์รายวัน ${state.peat?'รวม':'ไม่รวม'}ดินพรุ · กริดซ้ำรวมครั้งเดียว`;
  $('air-chart-readout').textContent=a?`${dateText(a.date)} · ${fmt(a.value,2)} ${airUnit()} · ${a.source.toUpperCase()}${a.mode==='idw'?' / IDW':''}`:`ย้อนหลังถึง ${dateText(airLast)} · เลือกจุดเพื่อดูค่าเฉลี่ยรายวัน`;
  $('fire-chart-readout').textContent=f?`${dateText(f.date)} · ${fmt(f.value,state.fireMetric==='hotspots'?0:2)} ${fireUnit}${f.state==='partial'?' · ข้อมูลบางส่วน':''}`:fireSummary?.available?(fireSummary.observations===0?'วันที่เลือกไม่พบไฟ · กราฟแสดงเฉพาะวันที่พบไฟ':'วันที่เลือกมีไฟ · อยู่นอกช่วงกราฟที่เลือก'):'ไม่มีข้อมูลไฟของวันที่เลือก';
}
function calendarInfo(date){return M.calendarAvailability({date,view:state.view,airSource:airSelection.source,airPeriod:state.period,air:data.air,fireIndex:data.fireIndex,fireSources:state.fireSources});}
function renderCalendar(){
  if(!calendarMonth)calendarMonth=state.date.slice(0,7);
  const first=calendarMonth+'-01',offset=(new Date(first+'T00:00:00Z').getUTCDay()+6)%7,start=shift(first,-offset),holder=$('calendar-days');holder.replaceChildren();
  $('calendar-month').textContent=new Date(first+'T00:00:00Z').toLocaleDateString('th-TH',{timeZone:'UTC',month:'long',year:'numeric'});
  $('prev-month').disabled=calendarMonth<=dates[0].slice(0,7);$('next-month').disabled=calendarMonth>=dates.at(-1).slice(0,7);
  for(let i=0;i<42;i++){
    const date=shift(start,i),info=calendarInfo(date),button=document.createElement('button');button.type='button';button.className='calendar-day'+(date===state.date?' selected':'')+(date===D.thaiDay()?' today':'');button.dataset.date=date;
    button.disabled=!dates.includes(date);button.setAttribute('aria-pressed',String(date===state.date));
    const statuses=[];if(state.view!=='fire'&&info.air)statuses.push('มีค่า '+airLabel()+(info.forecast?' พยากรณ์':''));if(state.view!=='air'&&info.fire)statuses.push('พบจุดความร้อน');if(state.view!=='air'&&info.fireZero)statuses.push('มีข้อมูลไฟแต่ไม่พบจุด');if(info.partial)statuses.push('ข้อมูลบางส่วน');
    button.setAttribute('aria-label',dateText(date)+' · '+(statuses.join(' · ')||'ไม่มีข้อมูลในโหมดนี้'));button.title=button.getAttribute('aria-label');
    const number=document.createElement('span');number.textContent=String(Number(date.slice(-2)));if(date.slice(0,7)!==calendarMonth)number.style.opacity='.45';button.append(number);
    const dots=document.createElement('span');dots.className='calendar-dots';
    for(const [show,kind]of [[state.view!=='fire'&&info.air,'air-dot'],[state.view!=='air'&&info.fire,'fire-dot'],[state.view!=='air'&&info.fireZero,'zero-dot']])if(show){const dot=document.createElement('i');dot.className='day-dot '+kind;dot.setAttribute('aria-hidden','true');dots.append(dot);}
    button.append(dots);button.addEventListener('click',()=>{chooseDate(date);$('availability-calendar').hidden=true;$('calendar-toggle').setAttribute('aria-expanded','false');});holder.append(button);
  }
  $('calendar-context').textContent=state.view==='fire'?'อิงดาวเทียมที่เลือก · วันตรวจแล้วไม่พบจะแสดงวงกลมโปร่ง':state.view==='air'?`อิงแหล่งข้อมูล ${airLabel()} และช่วงเวลาที่เลือก`:`ค่าฝุ่น ${airLabel()} และข้อมูลไฟตามดาวเทียมที่เลือก`;
  const latest=sourceDates().filter(day=>day<=D.thaiDay()).at(-1);$('latest-data').disabled=!latest;
}
function moveMonth(offset){const [year,month]=calendarMonth.split('-').map(Number);calendarMonth=new Date(Date.UTC(year,month-1+offset,1)).toISOString().slice(0,7);renderCalendar();}
function renderFuels(){
  const fuels=fireSummary.fuels||[],total=fireSummary.emissionKg;
  $('emission-dialog-total').textContent=fmt(total,2)+' kg';
  $('emission-dialog-context').textContent=dateText(state.date)+' · '+(state.fireSources.length===M.satellites.length?'ทุกดาวเทียม':state.fireSources.map(id=>SOURCE_NAMES[id]).join(', ')||'ยังไม่ได้เลือกดาวเทียม')+' · '+(state.peat?'รวม':'ไม่รวม')+'ดินพรุ'+(fireSummary.partial?' · ข้อมูลบางส่วน':!fireSummary.available?' · ไม่มีข้อมูล':'');
  $('fuel-table').innerHTML=data.parameters.fuels.map(parameter=>{const fuel=fuels.find(f=>f.code===parameter.code),excluded=parameter.code==='PEAT'&&!state.peat,label=FUELS[parameter.code]||[parameter.code,'#9cad8c'];
    const width=total>0&&fuel?100*fuel.emission_kg/total:0;
    return `<tr class="${excluded?'excluded':''}"><td><i class="fuel-bullet" style="background:${label[1]}"></i>${safe(label[0])}</td><td>${fmt(fuel?.area_ha,2)}</td><td>${excluded?'ไม่รวม':fmt(fuel?.emission_kg,2)}</td><td><span class="fuel-track"><i style="width:${width}%;background:${label[1]}"></i></span></td></tr>`;
  }).join('');
}
function writeUrl(){const url=new URL(location.href);url.hash=state.view;for(const [name,value]of Object.entries({date:state.date,source:state.airChoice,pollutant:state.pollutant,display:state.airView,period:state.period,satellite:state.fireSources.join('|'),peat:state.peat?'1':'0',fuels:state.fuelTypes.join('|'),air_chart:chartSource(),fire_metric:state.fireMetric,dataset:state.camsProduct,wind:$('show-wind').checked?'1':'0',wind_source:windChoice,...(stationMap?.query()||{})}))url.searchParams.set(name,value);if(airSelection.selectedTime)url.searchParams.set('at',airSelection.selectedTime);else url.searchParams.delete('at');if(smokeTime)url.searchParams.set('smoke_at',smokeTime);else url.searchParams.delete('smoke_at');if(smokeCase!=='live')url.searchParams.set('smoke_case',smokeCase);else url.searchParams.delete('smoke_case');window.history.replaceState(null,'',url);}
function refresh(charts=false){
  if(!data)return;
  data.air=ForecastData.adapt(data.legacyAir,data.camsV2,state.camsProduct);
  if(state.airChoice==='cams'&&state.camsProduct==='cams_aod550'&&!stationMap?.active){state.pollutant='aod550';state.airChartSource='cams';}
  if(state.airChoice==='cams'&&state.camsProduct==='cams_aod550'&&!stationMap?.active){state.pollutant='aod550';state.airChartSource='cams';}
  airSelection=M.selectAir(data.air,{date:state.date,source:state.airChoice,period:state.period,validTime:state.validTime});
  if(!state.airChartSource)state.airChartSource=airSelection.source;
  airSummary=M.airSummary(airSelection,gridBundle,state.pollutant,state.airView);
  fireSummary=M.fireSummary(fireDay,state.fireSources,state.peat);
  renderControls();renderMetrics();renderLegend();renderStatus();renderV2Controls();renderCharts(charts);renderFuels();drawMap();smokeController?.sync();writeUrl();
  document.querySelector('.air-metric .metric-number>span').textContent=airUnit();document.querySelector('.map-value-unit').textContent=stationMap?.active?'µg/m³':airUnit();
}
let dayJobLoading=false;
async function loadDay(){
  const job=++dayJob,date=state.date;fireDay=null;dayJobLoading=true;const stationLoad=stationMap?.loadDate(date);refresh(true);
  if(!data.fireIndex.dates.includes(date)){await stationLoad;if(job===dayJob){dayJobLoading=false;refresh();}return;}
  try{let day=dayCache.get(date);if(!day){const [original,derived]=await Promise.all([readJson('fire/daily/'+date+'.json'),readJson('ui/fire/'+date+'.json.gz')]);day={...original,selections:derived.selections};dayCache.set(date,day);}if(job!==dayJob)return;fireDay=day;}
  catch(error){if(job!==dayJob)return;toast('โหลดข้อมูลไฟวันที่เลือกไม่สำเร็จ กรุณาลองใหม่');}
  await stationLoad;if(job===dayJob){dayJobLoading=false;refresh();}
}
async function chooseDate(date){if(!dates.includes(date))return;windTimeWasChosen=true;state.date=date;calendarMonth=date.slice(0,7);state.validTime=null;if(date<D.thaiDay())state.period='daily';state.followNow=date===D.thaiDay();await loadDay();}
function setView(view,initial=false){
  if(!VIEWS[view])view='overview';
  const previous=state.view;document.body.dataset.view=view;
  if(view==='smoke'&&!smokeSavedLayers){smokeSavedLayers={};for(const id of ['show-air','show-fire','show-hotspots','show-wind'])smokeSavedLayers[id]=$(id).checked;}
  if(previous==='smoke'&&view!=='smoke'&&smokeSavedLayers){for(const [id,value]of Object.entries(smokeSavedLayers))$(id).checked=value;smokeSavedLayers=null;}
  state.view=view;
  const summary=document.querySelector('.monitor-summary'),fireOptions=document.querySelector('.fire-options');summary.dataset.view=view;
  if(view==='fire')document.querySelector('.selection-panel').append(fireOptions);
  else document.querySelector('.insight-column').insertBefore(fireOptions,$('context-note'));
  const [eyebrow,title]=VIEWS[view];$('view-eyebrow').textContent=eyebrow;$('page-title').textContent=title;
  document.title=view==='overview'?'Kuan Kreng Monitoring Platform':title+' | Kuan Kreng Monitoring Platform';
  for(const button of document.querySelectorAll('button[data-view]')){const active=button.dataset.view===view;button.classList.toggle('active',active);if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');}
  $('workspace').hidden=false;$('date-toolbar').hidden=false;$('air-controls').hidden=view==='fire';
  if(!initial&&previous!=='smoke'&&view!=='smoke'){stationMap?.deactivate();$('show-air').checked=view!=='fire';$('show-fire').checked=view!=='air';$('show-hotspots').checked=view!=='air';}
  if(view==='smoke'){$('show-air').checked=false;$('show-fire').checked=false;$('show-wind').checked=true;stationMap?.deactivate();stopPlayback();}
  smokeController?.setView(view,smokeTime||state.validTime);
  $('map-title').textContent={smoke:'พยากรณ์ควันไฟป่า',overview:'แผนที่สถานการณ์',air:'ค่าประมาณฝุ่นในอากาศ',fire:'จุดความร้อนและการปล่อยฝุ่น',about:'แผนที่สถานการณ์'}[view];
  if(data){refresh(true);requestAnimationFrame(()=>map.invalidateSize());}
}
async function fuelImage(geo,types,cancelled){
  // Paint the display-only fuel shapes once; Leaflet then moves a lightweight image.
  // The numerical emission model and its full-precision geometries stay upstream.
  const bounds=referenceLayer.getBounds(),crs=L.CRS.EPSG3857,sw=crs.project(bounds.getSouthWest()),ne=crs.project(bounds.getNorthEast());
  const width=640,height=Math.ceil(width*(ne.y-sw.y)/(ne.x-sw.x));
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d'),mask=document.createElement('canvas');mask.width=width;mask.height=height;const mc=mask.getContext('2d');
  const point=([lng,lat])=>{const p=crs.project(L.latLng(lat,lng));return [(p.x-sw.x)/(ne.x-sw.x)*width,(ne.y-p.y)/(ne.y-sw.y)*height];};
  function polygon(context,rings){context.beginPath();for(const ring of rings){ring.forEach((coordinate,i)=>{const [x,y]=point(coordinate);i?context.lineTo(x,y):context.moveTo(x,y);});context.closePath();}context.fill('evenodd');}
  let count=0;
  for(const feature of geo.features.filter(feature=>types.includes(feature.properties.landuse_code))){ctx.fillStyle=FUELS[feature.properties.landuse_code]?.[1]||'#97a979';
    const polygons=feature.geometry.type==='MultiPolygon'?feature.geometry.coordinates:[feature.geometry.coordinates];
    for(const rings of polygons){polygon(ctx,rings);if(++count%32===0){await new Promise(requestAnimationFrame);if(cancelled())return null;}}
  }
  mc.fillStyle='#fff';for(const feature of data.boundary.features){const polygons=feature.geometry.type==='MultiPolygon'?feature.geometry.coordinates:[feature.geometry.coordinates];for(const rings of polygons)polygon(mc,rings);}
  ctx.globalCompositeOperation='destination-in';ctx.drawImage(mask,0,0);
  return L.imageOverlay(canvas.toDataURL('image/png'),bounds,{pane:'fuels',interactive:false,opacity:.35});
}
async function loadFuel(){
  const job=++fuelJob,key=[...state.fuelTypes].sort().join('|');if(fuelLayer){map.removeLayer(fuelLayer);fuelLayer=null;}
  if(!key||!$('show-fuels').checked){$('layer-note').textContent=!key?'ยังไม่ได้เลือกชั้นเชื้อเพลิง':'ข้อมูลแสดงเฉพาะขอบเขตจริงของพื้นที่ศึกษา';return;}
  try{
    $('layer-note').textContent='กำลังเตรียมชั้นเชื้อเพลิงที่เลือก…';
    let layer=fuelImageCache.get(key);
    if(!layer){if(!fuelDataPromise)fuelDataPromise=readJson('fire/landuse_layers.geojson.gz');const geo=await fuelDataPromise;if(job!==fuelJob)return;layer=await fuelImage(geo,[...state.fuelTypes],()=>job!==fuelJob);if(!layer||job!==fuelJob)return;fuelImageCache.set(key,layer);if(fuelImageCache.size>6)fuelImageCache.delete(fuelImageCache.keys().next().value);}
    if(job!==fuelJob)return;fuelLayer=layer;showLayer(fuelLayer,$('show-fuels').checked);$('layer-note').textContent=`แสดงเชื้อเพลิง ${state.fuelTypes.length} ชนิด · เป็นชั้นแสดงผล ไม่เปลี่ยนการคำนวณ`;
    for(const entry of $('fuel-legend').querySelectorAll('span'))entry.hidden=!state.fuelTypes.includes(entry.dataset.fuelLegend);
  }catch(error){if(job!==fuelJob)return;fuelDataPromise=null;$('show-fuels').checked=false;$('fuel-legend').hidden=true;$('layer-note').textContent='ชั้นเชื้อเพลิงโหลดไม่สำเร็จ';toast(error.message);}
}
function changeSatellites(){state.fireSources=[...document.querySelectorAll('[data-satellite]:checked')].map(input=>input.dataset.satellite);refresh(true);}
function changeFuels(){state.fuelTypes=[...document.querySelectorAll('[data-fuel]:checked')].map(input=>input.dataset.fuel);$('show-fuels').checked=state.fuelTypes.length>0;$('fuel-legend').hidden=!$('show-fuels').checked;refresh();loadFuel();}
async function init(){
  try{
    const paths=['manifest.json','air/history.json','air/cams_history.json','air/cams_forecast.json','air/grid.geojson','air/cams_grid.geojson','air/boundary.geojson','fire/index.json','fire/status.json','fire/project.json','fire/parameters.json','grid_crosswalk.json','ui/fire_index.json'];
    const r=await Promise.all(paths.map(p=>readJson(p)));
    data={manifest:r[0],air:{maiac:r[1],cams:r[2],forecast:r[3]},airGrid:r[4],camsGrid:r[5],boundary:r[6],fireIndex:r[7],fireStatus:r[8],project:r[9],parameters:r[10],crosswalk:r[11]};
    data.legacyAir=data.air;[data.camsV2,data.wind,data.oneDataWind]=await Promise.all([readJson('air/cams_v2.json',true),readJson('air/wind_gfs.json',true),readJson('onedata/wind.json',true)]);
    data.air=ForecastData.adapt(data.legacyAir,data.camsV2,state.camsProduct);if(data.camsV2)data.camsGrid=data.camsV2.grid;
    if(state.camsProduct==='cams_aod550'){state.pollutant='aod550';state.airChoice='cams';state.airChartSource='cams';}
    const derivedIndex=new Map(r[12].daily.map(row=>[row.date,row]));data.fireIndex.daily=data.fireIndex.daily.map(row=>({...row,selections:derivedIndex.get(row.date)?.selections}));
    gridBundle={maiac:data.airGrid,cams:data.camsGrid};gridById=new Map(data.airGrid.features.map(f=>[f.properties.grid_id,f]));crossByAir=new Map(data.crosswalk.cells.map(c=>[c.air_id,c]));crossByFire=new Map(data.crosswalk.cells.map(c=>[c.fire_id,c]));
    if(data.manifest.grid_validation.state!=='matched'||crossByAir.size!==data.airGrid.features.length)throw Error('กริดสองแหล่งไม่ตรงกัน กรุณาตรวจชุดข้อมูลก่อนแสดงร่วมกัน');
    const first=[data.air.maiac.start_date,data.fireIndex.dates[0]].sort()[0],last=[D.thaiDay(),data.fireIndex.dates.at(-1),...data.air.forecast.hours.map(h=>D.thaiDay(h.valid_time))].sort().at(-1);
    dates=M.dates(first,last);if(!dates.includes(state.date))state.date=D.thaiDay();$('date-input').min=dates[0];$('date-input').max=dates.at(-1);calendarMonth=state.date.slice(0,7);
    projection=proj4('EPSG:4326','+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs');configureMap();windLayer=GFSWind.attach(map,activeWind());initV2Controls();
    setView(state.view,true);if(state.view==='air'){$('show-fire').checked=false;$('show-hotspots').checked=false;}if(state.view==='fire')$('show-air').checked=false;
    stationMap=KKStationMap.create({map,grid:data.airGrid,boundary:data.boundary,bounds:referenceLayer.getBounds(),projection,readJson,insideGeometry:withinGeometry,dateText,timeText,format:fmt,onChange:event=>{if(event?.popupOnly){renderMapAirValue();return;}if(event?.stationActivated){state.pollutant='pm25';$('show-air').checked=true;mapPoint=null;}refresh(!!event?.stationActivated);}});
    await stationMap.init();
    smokeController=KKSmoke.create({map,readJson,initialCase:smokeCase,initialTime:smokeTime,onCase:id=>{smokeCase=id;},onTime:time=>{smokeTime=time;refresh();},onWind:on=>{$('show-wind').checked=on;renderV2Controls();writeUrl();},onHotspots:on=>{$('show-hotspots').checked=on;drawMap();},onNavigate:view=>{location.hash=view;setView(view);}});
    await smokeController.init();smokeController.setView(state.view,smokeTime||state.validTime);await loadDay();
    document.querySelectorAll('button[data-view]').forEach(b=>b.addEventListener('click',()=>{location.hash=b.dataset.view;setView(b.dataset.view);}));
    window.addEventListener('hashchange',()=>{const view=location.hash.slice(1);if(view==='about'){openAbout();writeUrl();return;}if(VIEWS[view]&&view!==state.view)setView(view);});
    $('date-input').addEventListener('change',()=>{stopPlayback();chooseDate($('date-input').value);});$('prev-day').addEventListener('click',()=>chooseDate(shift(state.date,-1)));$('next-day').addEventListener('click',()=>chooseDate(shift(state.date,1)));$('today-button').addEventListener('click',()=>chooseDate(D.thaiDay()));
    $('air-source').addEventListener('change',()=>{stationMap?.deactivate();state.airChoice=$('air-source').value;if(state.airChoice==='maiac'&&state.pollutant==='aod550'){state.pollutant='pm25';state.camsProduct='cams_et_pm25';}refresh(true);});$('air-view').addEventListener('change',()=>{state.airView=$('air-view').value;refresh();});
    document.querySelectorAll('input[name="pollutant"]').forEach(input=>input.addEventListener('change',()=>{stationMap?.deactivate();state.pollutant=input.value;refresh(true);}));
    $('cams-period').addEventListener('change',()=>{windTimeWasChosen=true;state.period=$('cams-period').value;state.validTime=null;state.followNow=false;refresh();});$('forecast-time').addEventListener('change',()=>{windTimeWasChosen=true;state.validTime=$('forecast-time').value;state.followNow=false;refresh();});
    $('nearest-now').addEventListener('click',()=>{timelineTimes=ForecastData.timeline();chooseForecast(0);});
    for(const input of document.querySelectorAll('[data-satellite]'))input.addEventListener('change',changeSatellites);
    $('all-satellites').addEventListener('click',()=>{for(const input of document.querySelectorAll('[data-satellite]'))input.checked=true;changeSatellites();});$('no-satellites').addEventListener('click',()=>{for(const input of document.querySelectorAll('[data-satellite]'))input.checked=false;changeSatellites();});
    for(const input of document.querySelectorAll('[data-fuel]'))input.addEventListener('change',changeFuels);
    $('all-fuels').addEventListener('click',()=>{for(const input of document.querySelectorAll('[data-fuel]'))input.checked=true;changeFuels();});$('no-fuels').addEventListener('click',()=>{for(const input of document.querySelectorAll('[data-fuel]'))input.checked=false;changeFuels();});
$('include-peat').addEventListener('change',()=>{state.peat=$('include-peat').checked;refresh(true);});$('fire-view').addEventListener('change',drawMap);
    for(const id of ['show-air','show-fire','show-hotspots','show-grid'])$(id).addEventListener('change',drawMap);
    $('show-fuels').addEventListener('change',()=>{$('fuel-legend').hidden=!$('show-fuels').checked;syncMapTools();loadFuel();});
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!$('about-dialog').open&&!$('emission-dialog').open&&$('map-card').classList.contains('expanded'))$('expand-map').click();});
    $('air-chart-source').addEventListener('change',()=>{state.airChartSource=$('air-chart-source').value;renderCharts(true);writeUrl();});$('fire-chart-metric').addEventListener('change',()=>{state.fireMetric=$('fire-chart-metric').value;renderCharts(true);writeUrl();});
    $('calendar-toggle').addEventListener('click',()=>{const open=$('availability-calendar').hidden;$('availability-calendar').hidden=!open;$('calendar-toggle').setAttribute('aria-expanded',String(open));if(open)renderCalendar();});
    $('prev-month').addEventListener('click',()=>moveMonth(-1));$('next-month').addEventListener('click',()=>moveMonth(1));
    $('latest-data').addEventListener('click',()=>{const date=sourceDates().filter(day=>day<=D.thaiDay()).at(-1);if(date){stopPlayback();if(state.view==='fire'){const days=Math.ceil((Date.parse(D.thaiDay())-Date.parse(date))/86400000)+1;const span=[7,30,60,92].find(n=>n>=days)||92;if(+$('chart-days').value<days)$('chart-days').value=span;}state.period='auto';chooseDate(date);}});
    $('chart-days').addEventListener('change',()=>renderCharts(true));
    $('open-emission-details').addEventListener('click',()=>{$('emission-dialog').showModal();});
    $('close-emission-details').addEventListener('click',()=>{$('emission-dialog').close();});
    $('emission-dialog').addEventListener('click',event=>{if(event.target===$('emission-dialog')){const r=$('emission-dialog').getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)$('emission-dialog').close();}});
    $('emission-dialog').addEventListener('close',()=>{$('open-emission-details').focus({preventScroll:true});});
    for(const kind of ['air','layers','stations','controls','wind'])$('map-'+kind+'-toggle').addEventListener('click',()=>{const open=$('map-'+kind+'-panel').hidden;closeMapPanels();$('map-'+kind+'-panel').hidden=!open;$('map-'+kind+'-toggle').setAttribute('aria-expanded',String(open));if(open&&kind==='stations')stationMap?.refresh();});
    for(const button of document.querySelectorAll('[data-close-map-panel]'))button.addEventListener('click',()=>closeMapPanels(true));
    document.addEventListener('click',event=>{if(!event.target.closest('.map-tool-panel,.map-floating-tools,.map-navigation-dock'))closeMapPanels();});
    document.addEventListener('keydown',event=>{if(event.key==='Escape')closeMapPanels(true);});
    $('map-air-source').addEventListener('change',()=>{stationMap?.deactivate();state.airChoice=$('map-air-source').value;if(state.airChoice==='maiac'&&state.pollutant==='aod550'){state.pollutant='pm25';state.camsProduct='cams_et_pm25';}refresh(true);});
    for(const input of document.querySelectorAll('input[name="map-pollutant"]'))input.addEventListener('change',()=>{stationMap?.deactivate();state.pollutant=input.value;refresh(true);});
    for(const input of document.querySelectorAll('[data-map-layer]'))input.addEventListener('change',()=>{const target=$(input.dataset.mapLayer);target.checked=input.checked;target.dispatchEvent(new Event('change'));syncMapTools();});
    $('station-satellite-return').addEventListener('click',()=>{stationMap.deactivate();refresh();});
    $('map-value-reset').addEventListener('click',()=>{mapPoint=null;renderMapAirValue();});
    $('date-input').disabled=false;if(initialView==='about')openAbout();
    setInterval(()=>{if(state.followNow&&airSelection.source==='cams'&&airSelection.period==='hourly'&&!document.hidden){const exact=ForecastData.timeline()[0];if(exact!==airSelection.selectedTime){timelineTimes=ForecastData.timeline();state.validTime=exact;state.date=D.thaiDay(exact);loadDay();}}},60000);
  }catch(error){$('load-banner').hidden=false;$('load-banner').classList.add('error');$('load-banner').textContent=error.message+' · โปรดลองโหลดหน้าใหม่';console.error(error);}
}

function selectedWindTime(){
  if(airSelection?.selectedTime||state.validTime)return airSelection?.selectedTime||state.validTime;
  const hour=new Date(Date.now()+7*3600000).toISOString().slice(11,13);
  return state.date+'T'+hour+':00:00+07:00';
}
function windSource(){if(state.view==='smoke')return 'forecast';return GFSWind.selectSource({choice:windChoice,time:selectedWindTime(),interacted:windTimeWasChosen});}
function activeWind(){if(state.view==='smoke')return smokeController?.wind||null;return windSource()==='onedata'?data.oneDataWind:data.wind;}
function windTime(){if(state.view==='smoke')return smokeController?.time||null;return windSource()==='onedata'?data.oneDataWind?.frames[0]?.valid_time||null:selectedWindTime();}
function renderV2Controls(){
  const isCams=airSelection.source==='cams',aod=state.pollutant==='aod550';
  $('cams-product-label').hidden=!isCams;$('cams-product').value=state.camsProduct;
  for(const input of document.querySelectorAll('input[name="pollutant"],input[name="map-pollutant"]'))input.disabled=aod;
  $('air-chart-source').querySelector('[value="maiac"]').disabled=aod;
  for(const button of document.querySelectorAll('[data-source-shortcut]'))button.setAttribute('aria-pressed',String(button.dataset.sourceShortcut===(state.view==='fire'?'fire':airSelection.source)));
  const time=airSelection.selectedTime||state.validTime,index=timelineTimes.findIndex(t=>Date.parse(t)===Date.parse(time));
  $('unified-timeline').dataset.source=state.view==='fire'?'fire':airSelection.source;
  $('unified-timeline').hidden=false;$('timeline-source').textContent=state.view==='fire'?'จุดความร้อน':isCams?(aod?'CAMS · AOD 550 nm':'CAMS · PM₂.₅'):'MAIAC';
  $('timeline-label').textContent=state.view==='fire'||!isCams||airSelection.period==='daily'?dateText(state.date):time?timeText(time)+' น.':dateText(state.date);$('forecast-range').value=Math.max(0,index);
  $('forecast-range').hidden=true;$('timeline-play').hidden=false;document.querySelector('#unified-timeline .timeline-ends').hidden=true;document.querySelector('#unified-timeline .timeline-presets').hidden=!isCams||state.view==='fire';
  for(const button of document.querySelectorAll('[data-forecast-hour]'))button.setAttribute('aria-pressed',String(+button.dataset.forecastHour===index));
  const chosenField=activeWind();if(windField!==chosenField){windField=chosenField;windLayer?.setData(chosenField);}
  const windFrame=windLayer?.setTime(windTime()),airHour=data.air.forecast.hours.find(h=>Date.parse(h.valid_time)===Date.parse(time)&&h.cells.length);
  const windFresh=ForecastData.freshness(activeWind(),windTime()),airFresh=ForecastData.freshness(data.camsV2,time);
  $('timeline-coverage').textContent=state.view==='fire'?'ข้อมูลจุดความร้อนรายวัน':!isCams?'ข้อมูล MAIAC รายวัน':airSelection.period==='daily'?'ค่าเฉลี่ยรายวัน':airHour?'มีข้อมูล ณ เวลาที่เลือก':'ไม่มีข้อมูล ณ เวลาที่เลือก';
  windLayer?.toggle($('show-wind').checked);windLayer?.setOpacity(+$('wind-opacity').value);
  const field=activeWind(),one=windSource()==='onedata',windLabel=one?'OneData · NOAA GFS':'NOAA GFS';
  $('wind-source').value=windChoice;
  $('wind-time-status').textContent=field?`${windLabel} · ${timeText(windTime())} น.\n${windFrame?'มีข้อมูล':'ไม่มีข้อมูล ณ เวลาที่เลือก'}${field.provider_stale||windFresh.state==='stale'?' · ชุดข้อมูลล่าช้า':''}\nรอบโมเดล ${timeText(field.model_run_time)} น. · รับข้อมูล ${timeText(field.retrieved_at_utc)} น.${one?'\nชุดล่าสุดจาก OneData แสดงตามเวลาลมที่ระบุ แยกจากเวลาฝุ่นบนแผนที่':''}`:'ยังไม่มีชุดข้อมูลลมที่ผ่านการตรวจสอบ';
  $('wind-source-caption').hidden=!$('show-wind').checked;
  $('wind-source-caption').textContent=windLabel+' · ลม '+(windFrame?timeText(windTime())+' น.':'ไม่มีข้อมูล');
  if(isCams&&data.camsV2){$('forecast-reference').textContent=`Open-Meteo · CAMS 0.4° · รับข้อมูล ${timeText(data.camsV2.retrieved_at_utc)} น.${airFresh.state==='stale'?' · ชุดข้อมูลล่าช้า':''} · รอบโมเดล: API ไม่ระบุ`;
    if(airSelection.day.provider?.includes('legacy'))$('forecast-reference').textContent='Copernicus ADS · ประวัติเดิม · '+(airSelection.day.forecast_base_time?'รอบ '+timeText(airSelection.day.forecast_base_time)+' น.':'ไม่ระบุรอบ');
  }
  if(isCams&&!data.camsV2)$('forecast-reference').textContent=state.camsProduct==='cams_et_pm25'?'Copernicus ADS · ชุดเดิม (ยังไม่มีข้อมูล Open-Meteo)':'ยังไม่มีชุดข้อมูลนี้ · ไม่ใช้ชุดอื่นแทน';
  const updateTimes=[data.manifest.generated_at_utc,data.camsV2?.retrieved_at_utc,data.wind?.retrieved_at_utc,data.oneDataWind?.retrieved_at_utc].filter(Boolean).sort((a,b)=>Date.parse(a)-Date.parse(b));
  $('sync-time').textContent='รวมข้อมูลล่าสุด '+timeText(updateTimes.at(-1))+' น.';
  document.querySelectorAll('[data-v2-status]').forEach(el=>el.remove());
  if(data.oneDataWind)$('source-status').insertAdjacentHTML('beforeend',`<div class="source-status-row" data-v2-status><b>OneData · NOAA GFS · ลม 10 ม.</b><small>เวลา ${safe(timeText(data.oneDataWind.frames[0].valid_time))} น. · รับ ${safe(timeText(data.oneDataWind.retrieved_at_utc))} น. · ชุดล่าสุดจาก OneData</small></div>`);
  if(data.camsV2)$('source-status').insertAdjacentHTML('beforeend',`<div class="source-status-row" data-v2-status><b>CAMS · Open-Meteo</b><small>${data.camsV2.grid_count} ช่อง native · 0.4° · รับ ${safe(timeText(data.camsV2.retrieved_at_utc))} น. · ${airFresh.state==='stale'?'ชุดข้อมูลล่าช้า':'ตรวจช่วงเวลาแล้ว'}</small></div>`);
  if(data.wind)$('source-status').insertAdjacentHTML('beforeend',`<div class="source-status-row" data-v2-status><b>NOAA GFS · ลม 10 ม.</b><small>รอบ ${safe(timeText(data.wind.model_run_time))} น. · ${windFresh.state==='stale'?'ชุดข้อมูลล่าช้า':'0.25° · 73 ชั่วโมง'}</small></div>`);
  const active=document.querySelectorAll('.layer-panel input[type=checkbox]:checked').length;$('layer-active-count').textContent='เปิด '+active;$('layer-active-count').title=active+' จาก 5 ชั้นข้อมูล';
  $('map-air-value').dataset.temporal=airSelection.period;
}
async function chooseForecast(index){
  windTimeWasChosen=true;const time=timelineTimes[Math.max(0,Math.min(72,+index))];
  state.validTime=time;state.date=D.thaiDay(time);calendarMonth=state.date.slice(0,7);state.period='hourly';state.airChoice='cams';state.followNow=+index===0;stationMap?.deactivate();await loadDay();
}
function sourceDates(){
  const source=state.view==='fire'?'fire':airSelection.source;
  if(source==='fire')return DropLineChart.fireRows(M.fireTimeSeries(data.fireIndex,data.fireIndex.dates[0],D.thaiDay(),state.fireSources,state.peat,'hotspots')).map(row=>row.date);
  return dates.filter(date=>M.calendarAvailability({date,view:source==='fire'?'fire':'air',airSource:source==='fire'?'auto':source,airPeriod:'auto',air:data.air,fireIndex:data.fireIndex,fireSources:state.fireSources}).available);
}
function stepTimeline(direction){
  if(airSelection.source==='cams'&&state.view!=='fire'&&airSelection.period==='hourly'){
    const current=timelineTimes.findIndex(t=>Date.parse(t)===Date.parse(airSelection.selectedTime));
    const next=current+direction;if(next<0||next>=timelineTimes.length)return false;chooseForecast(next);return true;
  }
  const available=sourceDates(),next=direction>0?available.find(d=>d>state.date):available.findLast(d=>d<state.date);
  if(!next)return false;chooseDate(next);return true;
}
function stopPlayback(){clearInterval(playTimer);playTimer=null;$('timeline-play').textContent='▶';$('timeline-play').setAttribute('aria-pressed','false');}
function initV2Controls(){
  document.querySelector('.aod-scale-labels').innerHTML=[...D.breaks.aod550,3].map(v=>`<span>${v}</span>`).join('');
  $('show-wind').checked=query.get('wind')!=='0';
  $('show-wind').addEventListener('change',()=>{renderV2Controls();writeUrl();});$('wind-opacity').addEventListener('input',()=>windLayer.setOpacity(+$('wind-opacity').value));
  $('forecast-range').addEventListener('input',()=>{stopPlayback();chooseForecast($('forecast-range').value);});
  document.querySelectorAll('[data-forecast-hour]').forEach(b=>b.addEventListener('click',()=>{stopPlayback();if(+b.dataset.forecastHour===0)timelineTimes=ForecastData.timeline();chooseForecast(b.dataset.forecastHour);}));
  $('timeline-prev').addEventListener('click',()=>{stopPlayback();stepTimeline(-1);});$('timeline-next').addEventListener('click',()=>{stopPlayback();stepTimeline(1);});
  $('timeline-play').addEventListener('click',()=>{if(playTimer){stopPlayback();return;}$('timeline-play').textContent='Ⅱ';$('timeline-play').setAttribute('aria-pressed','true');playTimer=setInterval(()=>{if(document.hidden){stopPlayback();return;}if(!stepTimeline(1))stopPlayback();},1600);});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopPlayback();});
  document.querySelectorAll('[data-source-shortcut]').forEach(b=>b.addEventListener('click',()=>{stopPlayback();const source=b.dataset.sourceShortcut;if(source==='fire'){setView('fire');return;}if(state.view==='fire')setView('air');stationMap?.deactivate();state.airChoice=source;if(source==='maiac'&&state.pollutant==='aod550'){state.pollutant='pm25';state.camsProduct='cams_et_pm25';}refresh(true);}));
  $('cams-product').addEventListener('change',()=>{aodLegendDismissed=false;state.camsProduct=$('cams-product').value;state.airChoice='cams';if(state.camsProduct==='cams_aod550'){state.pollutant='aod550';state.airChartSource='cams';}else if(state.pollutant==='aod550')state.pollutant='pm25';stationMap?.deactivate();refresh(true);});
  map.on('click',event=>{
    const point=[event.latlng.lng,event.latlng.lat],v=windLayer.sample(...point);
    $('wind-point-reading').textContent=v?`จุดที่เลือก: ${fmt(v.speed,2)} m/s · ${v.direction===null?'ลมสงบ':'พัดจาก '+fmt(v.direction,0)+'°'}`:'จุดที่เลือก: ไม่มีข้อมูลลม';
    if(event.originalEvent?.kkPopupHandled||state.view==='smoke')return;
    const hit=data.airGrid.features.find(feature=>withinGeometry(point,feature.geometry));
    if(hit)openGrid(hit.properties.grid_id,event);
  });
  $('open-data-status').addEventListener('click',()=>{$('data-status-dialog').showModal();});$('close-data-status').addEventListener('click',()=>{$('data-status-dialog').close();});
  $('wind-source').addEventListener('change',()=>{windChoice=$('wind-source').value;windLayer.setData(activeWind());renderV2Controls();writeUrl();});
  $('aod-legend-close').addEventListener('click',()=>{aodLegendDismissed=true;$('aod-map-legend').hidden=true;});


}


function openAbout(){closeMapPanels();if(!$('about-dialog').open)$('about-dialog').showModal();$('open-about').setAttribute('aria-expanded','true');}
$('open-about').addEventListener('click',openAbout);
for(const button of document.querySelectorAll('[data-close-about]'))button.addEventListener('click',()=>{$('about-dialog').close();});
$('about-dialog').addEventListener('close',()=>{$('open-about').setAttribute('aria-expanded','false');$('open-about').focus({preventScroll:true});});
$('about-dialog').addEventListener('click',event=>{if(event.target===$('about-dialog')){const r=$('about-dialog').getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)$('about-dialog').close();}});
setView(state.view,true);init();
})();
