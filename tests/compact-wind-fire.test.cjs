const {test}=require('node:test'),assert=require('node:assert/strict');
const W=require('../web/wind.js'),C=require('../web/charts.js');
test('initial wind is current OneData even when the saved dust date is historical',()=>{
 const now='2026-11-30T14:00:00Z';
 assert.equal(W.selectSource({time:'2026-09-09T14:00:00Z',now}), 'onedata');
 assert.equal(W.selectSource({time:'2026-11-29T14:00:00Z',now,interacted:true}), 'onedata');
 for(const time of ['2026-11-29T13:00:00Z','2026-12-01T15:00:00Z'])assert.equal(W.selectSource({time,now,interacted:true}), 'forecast');
 assert.equal(W.selectSource({time:'2026-12-01T13:00:00Z',now,interacted:true}),'onedata');
});
test('wind arrows have short bodies, proportional heads and point along the flow',()=>{
 for(const speed of [.1,3,30,100]){
  const g=W.arrowShape(1,0,speed);assert.ok(g.tip[0]>g.tail[0]);assert.ok(g.tip[0]-g.tail[0]<=11);
  assert.ok(g.tip[0]-g.left[0]<=2.8+1e-9);assert.ok(g.left[1]>0&&g.right[1]<0);
 }
 assert.ok(W.arrowShape(0,-1,3).tip[1]<0);assert.equal(W.arrowShape(0,0,3),null);
});
test('fire presentation keeps only observed fire days, preserving zero emissions on an actual fire day',()=>{
 const rows=[{date:'2026-09-09',value:8,observations:8,state:'ok'},{date:'2026-09-10',value:0,observations:0,state:'ok'},
  {date:'2026-09-11',value:0,observations:2,state:'partial'},{date:'2026-09-12',value:null,observations:null,state:'missing'}];
 assert.deepEqual(C.fireRows(rows).map(r=>r.date),['2026-09-09','2026-09-11']);
 assert.equal(rows[1].value,0);
});
