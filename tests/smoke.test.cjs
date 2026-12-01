const test=require('node:test'),assert=require('node:assert/strict');
const S=require('../web/smoke.js');
const frame={forecast_hour:0,valid_time_utc:'2026-11-30T15:00:00Z',trajectory_path:'runs/1796050800-abcdef123456/trajectories/f000.geojson',concentration_path:'runs/1796050800-abcdef123456/forecast/f000.geojson'};
const manifest=()=>({schema_version:1,mock:false,scientific_mode:'trajectory_only',active_run_id:'1796050800-abcdef123456',reference_time_utc:frame.valid_time_utc,concentration_available:false,frames:[{...frame}],status:'partial'});
test('smoke rejects mock production, mixed runs and invented times',()=>{
 assert.equal(S.manifest(manifest()).status,'partial');for(const mutate of [m=>m.mock=true,m=>m.frames[0].trajectory_path='runs/other/trajectories/f000.geojson',m=>m.frames[0].valid_time_utc='2026-11-30T16:00:00Z',m=>m.concentration_available=true]){const m=manifest();mutate(m);assert.throws(()=>S.manifest(m));}
});
test('trajectory requires actual vertex times and matching frame',()=>{
 const fc={type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'LineString',coordinates:[[100,8],[100.1,8.1]]},properties:{valid_time_utc:frame.valid_time_utc,forecast_hour:0,point_times_utc:['2026-11-30T14:00:00Z',frame.valid_time_utc]}}]};
 assert.equal(S.geojson(fc,frame,'trajectory'),fc);fc.features[0].properties.point_times_utc[1]='2026-12-01T00:00:00Z';assert.throws(()=>S.geojson(fc,frame,'trajectory'));
});
test('concentration bands reject arbitrary point values and nonfinite geometry',()=>{
 const fc={type:'FeatureCollection',features:[{geometry:{type:'Polygon',coordinates:[[[100,8],[100.1,8],[100,8.1],[100,8]]]},properties:{valid_time_utc:frame.valid_time_utc,forecast_hour:0,concentration_band:1,concentration_lower_ugm3:1,concentration_upper_ugm3:5,unit:'ug/m3',quantity:'source_specific_surface_smoke_pm25',receptor_height_agl_m:2}}]};
 S.geojson(fc,frame,'concentration');fc.features[0].geometry.coordinates[0][0][0]=NaN;assert.throws(()=>S.geojson(fc,frame,'concentration'));
});

test('horizontal Gaussian requires independently validated loading units and all-puff count',()=>{
 const m=manifest();m.scientific_mode='horizontal_gaussian_puff';m.mass_loading_available=true;m.scientific_validation_status='numerically_verified_experimental_not_observationally_validated';m.units={mass_loading:'kg/km2'};Object.assign(m.frames[0],{active_puffs:257,mass_loading_stats:{puffs_used:257},mass_loading_path:'runs/'+m.active_run_id+'/mass_loading/f000.geojson.gz'});assert.equal(S.manifest(m),m);
 m.units.mass_loading='µg/m3';assert.throws(()=>S.manifest(m));m.units.mass_loading='kg/km2';m.frames[0].mass_loading_stats.puffs_used=128;assert.throws(()=>S.manifest(m));
});
test('mass loading cannot be confused with concentration or an open ring',()=>{
 const fc={type:'FeatureCollection',features:[{geometry:{type:'Polygon',coordinates:[[[100,8],[100.1,8],[100,8.1],[100,8]]]},properties:{valid_time_utc:frame.valid_time_utc,forecast_hour:0,mass_loading_band:1,mass_loading_lower_kg_km2:.01,mass_loading_upper_kg_km2:.1,unit:'kg/km2',quantity:'vertically_integrated_pm25_mass_loading'}}]};
 S.geojson(fc,frame,'mass_loading');assert.throws(()=>S.geojson(fc,frame,'concentration'));fc.features[0].geometry.coordinates[0].pop();assert.throws(()=>S.geojson(fc,frame,'mass_loading'));
});
test('partial, unavailable and stale remain distinct; opacity clamps',()=>{
 assert.equal(S.freshness(null),'unavailable');assert.equal(S.freshness(manifest(),Date.parse(frame.valid_time_utc)+3600000),'partial');assert.equal(S.freshness(manifest(),Date.parse(frame.valid_time_utc)+4*3600000),'stale');assert.equal(S.opacity(0),0);assert.equal(S.opacity(75),.75);assert.equal(S.opacity(100),1);
});
test('historical reconstruction is not marked stale merely for an old valid date',()=>{
 const m=manifest();m.historical=true;m.reference_time_utc='2026-09-09T12:00:00Z';m.status='experimental';
 assert.equal(S.freshness(m,Date.parse('2026-11-30T15:00:00Z')),'historical');m.status='partial';assert.equal(S.freshness(m),'historical_partial');
});
test('historical catalog accepts only isolated manifests and actual fire dates',()=>{
 const c={schema_version:1,cases:[{id:'september-6-9',manifest_path:'history/september-6-9/manifest.json',preferred_time_utc:'2026-09-09T12:00:00Z',fire_dates:[{date:'2026-09-09',valid_time_utc:'2026-09-09T12:00:00Z',observations:8}]}]};
 assert.equal(S.caseCatalog(c).length,1);c.cases[0].manifest_path='../manifest.json';assert.throws(()=>S.caseCatalog(c));assert.deepEqual(S.caseCatalog(null),[]);
});
test('quasi3D cannot open surface layer by flipping a flag or mixing quantities',()=>{
 const m=manifest();Object.assign(m,{scientific_mode:'quasi_3d_gaussian_puff',mass_loading_available:true,concentration_available:true,physics_configuration_complete:true,units:{mass_loading:'kg/km2',concentration:'ug/m3'},receptor_height_agl_m:2,averaging_period:'instantaneous',scientific_validation_status:'numerically_verified_experimental_not_observationally_validated',concentration_gate:{status:'numerical_raster_geometry_gates_passed_pending_observations'},vertical_parameterization:{declaration:'experimental_sensitivity_not_calibrated'}});
 Object.assign(m.frames[0],{active_puffs:1346,mass_loading_stats:{puffs_used:1346},concentration_stats:{puffs_used:1346},mass_loading_path:`runs/${m.active_run_id}/mass_loading/f000.geojson.gz`,surface_raster_path:`runs/${m.active_run_id}/surface_raster/f000.json.gz`});assert.equal(S.manifest(m),m);
 for(const change of [m=>m.units.concentration='kg/km2',m=>m.physics_configuration_complete=false,m=>m.receptor_height_agl_m=100,m=>m.averaging_period='24h',m=>m.frames[0].concentration_stats.puffs_used=128,m=>m.concentration_gate.status='pending']){const bad=structuredClone(m);change(bad);assert.throws(()=>S.manifest(bad));}
});
test('surface smoke rejects AQI classification and wrong receptor or units',()=>{
 const fc={type:'FeatureCollection',features:[{geometry:{type:'Polygon',coordinates:[[[100,8],[100.1,8],[100,8.1],[100,8]]]},properties:{valid_time_utc:frame.valid_time_utc,forecast_hour:0,concentration_band:1,concentration_lower_ugm3:1,concentration_upper_ugm3:5,unit:'ug/m3',quantity:'source_specific_surface_smoke_pm25',receptor_height_agl_m:2}}]};assert.equal(S.geojson(fc,frame,'concentration'),fc);
 for(const change of [p=>p.aqi_level=1,p=>p.unit='kg/km2',p=>p.receptor_height_agl_m=0,p=>p.quantity='total_ambient_pm25']){const bad=structuredClone(fc);change(bad.features[0].properties);assert.throws(()=>S.geojson(bad,frame,'concentration'));}
});
