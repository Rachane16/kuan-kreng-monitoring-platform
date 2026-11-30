"""Deterministic isolated preview. Never writes inside web/ or production state."""
import argparse
import json
from pathlib import Path
import subprocess
from smoke_pipeline import adapt_events, atomic_json, load, timestamp

p=argparse.ArgumentParser()
p.add_argument('--output',type=Path,required=True)
p.add_argument('--engine',type=Path,required=True)
a=p.parse_args()
root=Path(__file__).resolve().parents[1]
out=a.output.resolve()
if out.is_relative_to((root/'web').resolve()) or 'mock' not in str(out).lower():
    raise SystemExit('Mock output must be outside web/ in a mock-named directory')
out.mkdir(parents=True,exist_ok=True)
ref=timestamp('2026-11-30T15:00:00Z')
events=adapt_events(load(root/'web/data/fire/daily/2026-09-09.json'))
for e in events:
    e['start']=ref-6*3600
    e['id']='MOCK:'+e['id']
payload=dict(schema_version=1,reference=ref,mock=True,source_state='ok',events=events,
             winds=[dict(run='2026-11-30T00:00:00Z',latitudes=[5.,11.],longitudes=[98.,103.],
                         frames=[dict(time=ref-6*3600+h*3600,u=[3.]*4,v=[1.]*4) for h in range(79)])],
             provenance=dict(description='MOCK constant 3m/s east, 1m/s north; historical source geometries/masses shifted in time; NOT production forecast'))
atomic_json(out/'input.json',payload)
subprocess.run([str(a.engine.resolve()),'--mock','--input',str(out/'input.json'),'--state',str(out/'mock-state.bin'),'--output',str(out/'data')],check=True)
atomic_json(out/'boundary.geojson',load(root/'web/data/air/boundary.geojson'))
(out/'index.html').write_text('''<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>MOCK TEST · Smoke trajectories</title><link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"><style>body{margin:0;font:16px sans-serif;background:#112f2c;color:white}header,footer{padding:14px 22px}header{background:#933c24}h1{font-size:20px;margin:0 0 6px}#map{height:72vh}button,input{margin:10px}#valid{font-weight:600}footer{line-height:1.7}</style><header><h1>MOCK TEST ONLY — เส้นทางควันทดสอบ</h1>ลมคงที่สังเคราะห์ 3 m/s ทิศตะวันออก + 1 m/s ทิศเหนือ · ตำแหน่ง/มวลไฟย้อนหลังเลื่อนเวลาเพื่อทดสอบ · ไม่ใช่การพยากรณ์จริง</header><div id="map"></div><footer><span id="valid"></span><input aria-label="Mock forecast hour" id="hour" type="range" min="0" max="72" value="0"><br>Rust RK2 · ปล่อยมวลทุก 600s · ไม่แสดงความเข้มข้น µg/m³ · ผลทดสอบนี้ไม่รวมใน Production</footer><script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script><script>
const map=L.map('map').setView([8,100],8);L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors'}).addTo(map);let layer,job=0;
fetch('boundary.geojson').then(r=>r.json()).then(fc=>L.geoJSON(fc,{style:{color:'#284f43',fillOpacity:.05,dashArray:'6 5'}}).addTo(map));
fetch('data/manifest.json').then(r=>r.json()).then(m=>{async function draw(){const i=+document.getElementById('hour').value,j=++job,f=m.frames[i];document.getElementById('valid').textContent='MOCK +'+i+'h · '+f.valid_time_utc;const fc=await fetch('data/'+f.trajectory_path).then(r=>r.json());if(j!==job)return;if(layer)map.removeLayer(layer);layer=L.geoJSON(fc,{style:{color:'#c36e30',weight:2,dashArray:'5 4'}}).addTo(map);if(i===0&&layer.getLayers().length)map.fitBounds(layer.getBounds(),{padding:[30,30]});}document.getElementById('hour').addEventListener('input',draw);draw();});
</script></html>''',encoding='utf-8')
print(json.dumps({'mock':True,'directory':str(out),'bytes':sum(p.stat().st_size for p in out.rglob('*') if p.is_file())}))
