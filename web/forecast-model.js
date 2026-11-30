/* Backwards-compatible adapter. Legacy ADS provenance stays on legacy rows. */
(function(root){
 'use strict';
 const products={cams_et_pm25:'CAMS · PM₂.₅',cams_direct_pm25:'CAMS · Direct PM₂.₅',cams_aod550:'CAMS · AOD 550 nm'};
 const displayProducts={cams_et_pm25:products.cams_et_pm25,cams_aod550:products.cams_aod550};
 function adapt(legacy,v2,product='cams_et_pm25'){
  if(!products[product])throw Error('Invalid CAMS product');
  const selected=v2?.datasets?.[product];
  const tag=(rows,provider)=>rows.map(row=>({...row,provider,dataset_id:product}));
  const days=new Map(product==='cams_et_pm25'?(legacy.cams.days||[]).map(row=>[row.date,{...row,provider:'Copernicus ADS (legacy)',dataset_id:'cams_et_pm25'}]):[]);
  for(const day of selected?.days||[])days.set(day.date,{...day,provider:'Open-Meteo',dataset_id:product});
  const sorted=[...days.values()].sort((a,b)=>a.date.localeCompare(b.date));
  const hours=selected?tag(selected.hours,'Open-Meteo'):product==='cams_et_pm25'?tag(legacy.forecast.hours||[],'Copernicus ADS (legacy)'):[];
  return {maiac:legacy.maiac,cams:{...legacy.cams,days:sorted,start_date:sorted[0]?.date,end_date:sorted.at(-1)?.date,generated_at_utc:v2?.retrieved_at_utc||legacy.cams.generated_at_utc},
   forecast:{...(selected?{generated_at_utc:v2.retrieved_at_utc,forecast_base_time:null}:legacy.forecast),hours},product,provenance:v2||null};
 }
 function timeline(now=Date.now()){
  const anchor=Math.floor(+new Date(now)/3600000)*3600000;
  return Array.from({length:73},(_,i)=>new Date(anchor+i*3600000).toISOString());
 }
 function freshness(snapshot,time,now=Date.now()){
  if(!snapshot)return {state:'missing',ageHours:null};
  const retrieved=Date.parse(snapshot.retrieved_at_utc),ageHours=(+new Date(now)-retrieved)/3600000;
  const outside=+new Date(time)<Date.parse(snapshot.window_start_utc)||+new Date(time)>Date.parse(snapshot.window_end_utc);
  const wind=['noaa_gfs_10m_wind','onedata_gfs_10m_wind'].includes(snapshot.dataset_id),runAge=(+new Date(now)-Date.parse(snapshot.model_run_time))/3600000;
  return {state:!Number.isFinite(retrieved)||outside?'missing':ageHours>(wind?8:18)||wind&&runAge>15?'stale':'current',ageHours};
 }
 const api={adapt,timeline,freshness,products,displayProducts};if(typeof module==='object'&&module.exports)module.exports=api;else root.ForecastData=api;
})(typeof globalThis==='undefined'?this:globalThis);
