/* Basemap drawer; Leaflet remains the camera for all monitoring overlays. */
(() => {
'use strict';
const bases=[
 {id:'natural',name:'ELEMNT Natural Terrain',art:'natural',style:'./styles/natural.json',credit:'<a href="https://elemnt.earth" target="_blank" rel="noopener">Powered by ELEMNT</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> · Protomaps · <a href="https://mapterhorn.com/attribution">© Mapterhorn</a> · GEBCO_2026'},
 {id:'positron',name:'One Data · Positron',art:'positron',style:'https://tiles.openfreemap.org/styles/positron',credit:'<a href="https://openfreemap.org">OpenFreeMap</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> · OpenMapTiles'},
 {id:'osm',name:'OpenStreetMap',art:'osm',url:'https://tile.openstreetmap.org/{z}/{x}/{y}.png',credit:'<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> contributors'},
 {id:'imagery',name:'World Imagery',art:'imagery',url:'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',credit:'Tiles © Esri — Esri, Maxar, Earthstar Geographics, GIS User Community'},
 {id:'topo',name:'World Topo Map',art:'topo',url:'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',credit:'Tiles © Esri — Esri, USGS, NOAA, GIS User Community'},
 {id:'opentopo',name:'OpenTopoMap',art:'topo',url:'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',maxZoom:17,credit:'© OpenStreetMap, SRTM · <a href="https://opentopomap.org">© OpenTopoMap (CC-BY-SA)</a>'}
];
function attach(map,{fitBounds,toast,onBasemapChange,placeFloatingPanels=true}){
 const $=id=>document.getElementById(id),grid=$('basemap-grid'),status=$('basemap-status');
 for(const panel of document.querySelectorAll('.map-tool-panel')){
  L.DomEvent.disableClickPropagation(panel);
  L.DomEvent.disableScrollPropagation(panel);
 }
 function placePanels(){
  const box=map.getContainer().getBoundingClientRect();
  for(const panel of document.querySelectorAll('.map-tool-panel:not([hidden])')){
   panel.style.maxHeight=Math.min(box.height-24,innerHeight-32)+'px';
   panel.style.bottom='auto';
   panel.style.top=Math.max(12,Math.min(box.height-panel.offsetHeight-12,Math.max(12,16-box.top)))+'px';
  }
 }
 if(placeFloatingPanels){
  document.querySelectorAll('[aria-controls^="map-"][aria-controls$="-panel"]').forEach(button=>button.addEventListener('click',()=>requestAnimationFrame(placePanels)));
  window.addEventListener('scroll',placePanels,{passive:true});window.addEventListener('resize',placePanels);
 }
 let current=L.tileLayer(bases[2].url,{maxZoom:19,attribution:bases[2].credit}).addTo(map),selected='osm',pending=null,job=0,protocolReady=false;
 grid.innerHTML=bases.map(b=>`<button type="button" class="basemap-option" data-base="${b.id}" aria-pressed="false"><span class="basemap-preview base-${b.art}" aria-hidden="true"></span><span>${b.name}</span></button>`).join('');
 function reflect(){grid.querySelectorAll('[data-base]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.base===selected));});}
 async function select(id){
  const base=bases.find(b=>b.id===id);if(!base)return;
  const ticket=++job;
  if(pending){map.removeLayer(pending);pending=null;}
  grid.setAttribute('aria-busy','true');status.textContent='กำลังโหลด '+base.name+'…';
  let next;
  try{
   if(base.style){
    if(!window.maplibregl||!window.pmtiles||!L.maplibreGL)throw Error('vector renderer unavailable');
    if(!protocolReady){maplibregl.addProtocol('pmtiles',new pmtiles.Protocol().tile);protocolReady=true;}
    const response=await fetch(base.style,{signal:AbortSignal.timeout(18000)});
    if(!response.ok)throw Error('Style HTTP '+response.status);
    const style=await response.json();if(ticket!==job)return;
    next=L.maplibreGL({style,pane:'tilePane',interactive:false,attributionControl:{customAttribution:base.credit}});
    pending=next;next.addTo(map);
    const gl=next.getMaplibreMap();
    await new Promise((resolve,reject)=>{
     const timer=setTimeout(()=>{cleanup();reject(Error('style timeout'));},18000);
     const ready=()=>{cleanup();resolve();};
     const fail=e=>{if(!e.sourceId){cleanup();reject(e.error||Error('style unavailable'));}};
     function cleanup(){clearTimeout(timer);gl.off('style.load',ready);gl.off('error',fail);}
     gl.once('style.load',ready);gl.on('error',fail);
     if(gl.isStyleLoaded())ready();
    });
   }else next=L.tileLayer(base.url,{maxZoom:19,maxNativeZoom:base.maxZoom||19,attribution:base.credit}).addTo(map);
   if(ticket!==job){if(map.hasLayer(next))map.removeLayer(next);return;}
   if(current)map.removeLayer(current);
   current=next;pending=null;selected=id;reflect();
   $('map').dataset.basemap=id;
   status.textContent='กำลังใช้ '+base.name;
  }catch(error){
   if(ticket!==job)return;
   if(next&&map.hasLayer(next))map.removeLayer(next);pending=null;
   status.textContent=base.name+' ยังโหลดไม่ได้'+(selected?' · ใช้ '+bases.find(b=>b.id===selected).name+' ต่อ':'');
   toast('แผนที่ฐานนี้ยังไม่พร้อม กรุณาเลือกอีกแบบ');reflect();
  }finally{if(ticket===job)grid.setAttribute('aria-busy','false');}
  if(ticket===job)onBasemapChange?.(current?.getMaplibreMap?.(),selected);
 }
 grid.querySelectorAll('[data-base]').forEach(b=>b.addEventListener('click',()=>select(b.dataset.base)));
 $('fit-map').addEventListener('click',()=>map.fitBounds(fitBounds(),{padding:[25,25]}));
 $('expand-map').addEventListener('click',()=>{
  const expanded=$('map-card').classList.toggle('expanded');
  $('expand-map').setAttribute('aria-pressed',String(expanded));
  $('expand-map').querySelector('span').textContent=expanded?'ย่อแผนที่':'ขยายแผนที่';
  document.body.style.overflow=expanded?'hidden':'';map.invalidateSize();
 });
 select('positron');
 return {select};
}
window.PlatformMapControls={attach};
})();
