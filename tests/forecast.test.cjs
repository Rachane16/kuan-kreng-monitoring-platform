const {test}=require('node:test');
const assert=require('node:assert/strict');
const F=require('../web/forecast-model.js'),W=require('../web/wind.js'),M=require('../web/model.js'),C=require('../web/charts.js');
const fs=require('node:fs'),path=require('node:path');

test('unified timeline contains current UTC hour and all 72 leads including Thai midnight',()=>{
 const times=F.timeline('2026-11-30T16:45:01Z');assert.equal(times.length,73);assert.equal(times[0],'2026-11-30T16:00:00.000Z');assert.equal(times.at(-1),'2026-12-03T16:00:00.000Z');assert.equal(Date.parse(times[1])-Date.parse(times[0]),3600000);
});
test('an explicit missing CAMS time cannot silently select the nearest forecast',()=>{
 const air={maiac:{days:[]},cams:{days:[]},forecast:{hours:[{valid_time:'2026-11-30T08:00:00Z',status:'Available',cells:[['x',.1,8]]}]}};
 const selected=M.selectAir(air,{date:'2026-11-30',source:'cams',period:'hourly',validTime:'2026-11-30T09:00:00Z'});
 assert.equal(selected.day.cells.length,0);assert.equal(selected.selectedTime,'2026-11-30T09:00:00Z');
});
test('direct CAMS does not fall back to ET; ADS history retains original provenance',()=>{
 const old={maiac:{days:[]},cams:{days:[{date:'2026-11-10',cells:[['x',.1,20]]}]},forecast:{hours:[]}};
 assert.equal(F.adapt(old,null,'cams_direct_pm25').cams.days.length,0);
 assert.equal(F.adapt(old,null).cams.days[0].provider,'Copernicus ADS (legacy)');assert.equal(old.cams.days[0].provider,undefined);
});
test('wind interpolation respects south-to-north row order, edge coordinates, speed and FROM direction',()=>{
 const d={latitudes:[7.75,8],longitudes:[100,100.25]},f={u:[1,3,5,7],v:[2,4,6,8]};
 const middle=W.sample(f,d,100.125,7.875);assert.equal(middle.u,4);assert.equal(middle.v,5);
 assert.equal(W.sample(f,d,100.25,8).u,7);assert.equal(W.sample(f,d,99.9,8),null);
 assert.equal(W.vector(0,-4).direction,0);assert.equal(W.vector(-4,0).direction,90);assert.equal(W.vector(0,4).direction,180);assert.equal(W.vector(4,0).direction,270);assert.equal(W.vector(0,0).direction,null);
 assert.equal(W.vector(3,4).speed,5);assert.equal(W.sample({...f,u:[null,3,5,7]},d,100.125,7.875),null);
});
test('wind time interpolation mixes U/V only within adjacent frames and never extrapolates',()=>{
 const d={frames:[{valid_time:'2026-11-30T08:00:00Z',model_run_time:'run',u:[0],v:[4]},{valid_time:'2026-11-30T09:00:00Z',model_run_time:'run',u:[4],v:[0]}]};
 assert.equal(W.frameAt(d,'2026-11-30T08:30:00Z').u[0],2);assert.equal(W.frameAt(d,'2026-11-30T10:00:00Z'),null);d.frames[1].model_run_time='other';assert.equal(W.frameAt(d,'2026-11-30T08:30:00Z'),null);
});
test('hotspot ticks increase by two and overflow preserves true values without extending the numeric scale',()=>{
 const l=C.layout([{value:0},{value:2},{value:15},{value:16},{value:300}],720,240,true);
 assert.deepEqual(l.ticks,[0,2,4,6,8,10,12,14,15,18]);assert.equal(l.points[3].y,l.points[4].y);assert.equal(l.points[4].row.value,300);assert.equal(l.points[3].overflow,true);
});
test('verified NOAA snapshot has a single run and exact 73-hour time contract',()=>{
 const d=JSON.parse(fs.readFileSync(path.join(__dirname,'../web/data/air/wind_gfs.json'),'utf8'));
 W.validate(d);assert.equal(d.frames.length,73);const f=W.frameAt(d,d.window_start_utc),v=W.sample(f,d,100.125,8);assert.ok(Number.isFinite(v.speed));assert.equal(W.frameAt(d,new Date(Date.parse(d.window_end_utc)+3600000).toISOString()),null);
 const bad=structuredClone(d);bad.row_order='north_to_south';assert.throws(()=>W.validate(bad));
});
test('stale and out-of-window snapshots keep original timestamps',()=>{
 const d={retrieved_at_utc:'2026-11-29T08:00:00Z',window_start_utc:'2026-11-29T08:00:00Z',window_end_utc:'2026-12-01T08:00:00Z'};
 assert.equal(F.freshness(d,'2026-11-30T08:00:00Z','2026-11-30T08:00:00Z').state,'stale');assert.equal(F.freshness(d,'2026-12-03T08:00:00Z').state,'missing');assert.equal(d.retrieved_at_utc,'2026-11-29T08:00:00Z');
});
