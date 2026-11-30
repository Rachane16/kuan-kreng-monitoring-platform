const {test}=require('node:test'),assert=require('node:assert/strict');
const W=require('../web/wind.js'),D=require('../web/data-utils.js');
test('OneData single field is sampled at its true time without inventing extra hours',()=>{
 const d={dataset_id:'onedata_gfs_10m_wind',native_resolution_degrees:.25,height_m:10,unit:'m/s',row_order:'south_to_north',column_order:'west_to_east',flattening:'row_major',latitudes:[7.75,8],longitudes:[100,100.25],model_run_time:'2026-11-30T06:00:00Z',frames:[{valid_time:'2026-11-30T14:00:00Z',model_run_time:'2026-11-30T06:00:00Z',forecast_hour:8,u:[1,1,1,1],v:[2,2,2,2]}]};
 W.validate(d);assert.equal(W.frameAt(d,'2026-11-30T14:00:00Z'),d.frames[0]);
 assert.equal(W.frameAt(d,'2026-11-30T15:00:00Z'),null);
 assert.equal(W.sample(d.frames[0],d,100.125,7.875).u,1);
});
test('dimensionless AOD colors use the supplied lavender to red scale',()=>{
 assert.equal(D.color(.05,'aod550'),D.aodPalette[0]);
 assert.equal(D.color(3,'aod550'),D.aodPalette.at(-1));
 assert.equal(D.color(null,'aod550'),null);
 assert.notEqual(D.color(.7,'aod550'),D.color(.05,'aod550'));
});
