# Phase 2 — Forest Fire Smoke

บันทึกนี้เป็นผล Phase 2 รุ่นเดิม ดูรุ่นที่เผยแพร่ต่อพร้อม Gaussian mass-loading footprint และหลักฐานล่าสุดใน [Phase 2B report](phase2b-gaussian-report.md)

สถานะ: **เผยแพร่แล้ว — Experimental trajectory-only**; ยังไม่เปิด Gaussian concentration release

## ตรวจความเป็นไปได้และ baseline

- `.moc` เป็นข้อความเดียวกับ `.md` ทุก byte: SHA-256 `354521e924a47c354b6d9189eba461c2aa4017e4cbdc981182189480176df464` อ่านข้อกำหนดและภาพจริงครบแล้ว
- ตรวจ git status/remotes/latest main/workflows ของ platform, maiac upstream, grid-emission และ RMWeather ก่อนแก้ ไม่พบ Rust/Phase 2 เดิม ไม่พบ AGENTS.md ที่เพิ่มข้อกำหนด
- Platform baseline `1be445f7d65a11afaea46727a4cad6baf9b0c371`; backup branch `codex/before-smoke-phase2` อยู่บน GitHub
- Upstream ที่ตรวจแรก: air `a6786386c0c0efa7d4677180f6151e05e9268558`; fire remote `50e80d8589e6a5a913d83baee4b8bf7003cdbfc8`; RMWeather `36ff07c824a668586ef9bf6b4ea6f36686bfa29d` ไม่แก้ source ของทั้งสาม repo
- Development branch `codex/smoke-phase2`; คง GitHub Pages เดิม ไม่สร้าง cloud/API subscription เพิ่ม

## Implemented & verified

- เมนูติดตามควันไฟป่าเป็นหมวดที่ 4; About เดิมยังอยู่ รองรับ hash/direct link/reload/back/forward/keyboard
- ใช้ Leaflet instance, basemap, Sarabun และ theme เดิม; เพิ่ม shared smoke module, Overview summary และ optional layers
- Hourly slider และ NOW/+24/+48/+72 ใช้ valid times จริง; ปุ่มเกิน coverage disabled ไม่มีการ extrapolate
- Lazy loading, bounded cache, immutable run paths, race guard, actual empty/partial/stale/error states
- ตัวเลือก wind/trajectory/FIRMS แยกกัน; opacity และ concentration toggle ปิดพร้อมเหตุผลเมื่อไม่มี validated concentration
- ลมในหมวด Smoke ตรึงกับ snapshot ของ smoke run แยกจาก OneData ที่ใช้ดูสถานการณ์ปัจจุบันในหมวดเดิม
- Rust 2021 CLI: WGS84 metric differential transport + RK2 midpoint, native-grid bilinear U/V และ temporal interpolation ใน model run เดียวกัน
- ใช้มวล `by_source.ALL` deduplicated, ตรวจผลรวมเชื้อเพลิงเดิม และใช้ centroid จาก EPSG:32647; ไม่แก้ EF/loading/combustion/peat depth
- Uniform release 24h, ปล่อยกลุ่มมวลทุก 600s, integration 300s, hourly output; ไม่ใช่ burning duration ที่ตรวจวัด
- Ledger ผูก Thai day/grid/scenario; sealed idle history ยังคง stable IDs และ mass baseline ไม่ขัดขวางไฟวันใหม่; replay revision/late event เมื่อ wind archive ครอบคลุม; ไม่มี archive จะคง checkpoint เดิมสำหรับ revision หรือบันทึก unresolved สำหรับ late arrival
- เก็บทุกมวลแยก released/airborne/exported/pending/unresolved; ไม่มี deposition หรือ age-based mass pruning
- NOW checkpoint แยก forecast clone; checksum/schema/config validation และ staged writes ก่อน publish manifest
- Checkpoint schema v2 ย้าย legacy v1 ได้เฉพาะ empty state ที่ตรวจ hash แล้ว; nonempty legacy ต้อง explicit replay/migration ไม่ตีความ binary ข้าม schema
- Durable state branches `codex/smoke-state` และ `codex/smoke-state-preview`; Actions cache ใช้เฉพาะ compilation
- Workflow `smoke.yml` ใช้ shared publishing lock เดิม เป้าหมายทุก 30 นาที `:25/:55`; smoke failure ไม่ขัดขวาง platform/station pipelines
- gzip แยกชั่วโมง, จำกัด cache 6 assets, เก็บ 3 public runs, จำกัด decoded output 20 MiB/run, archive เป็น gzip แยก model run เก็บ history 96h พร้อม bracketing hour และ latest forecast; ไม่เขียน historical packs ที่ไม่เปลี่ยนซ้ำ

## ข้อมูลจริงและ scientific gate

NOAA NOMADS GFS 0.25°, 10m U/V, 25×21 native points, m/s, หนึ่ง verified model run ต่อ snapshot (73 hourly frames ใน Phase 1) ข้อมูลไฟเป็น full-grid daily scenario ไม่ใช่พื้นที่ไหม้หรือ emission rate ที่วัดจริง

**ยังไม่เปิด µg/m³, Gaussian Puff, concentration raster หรือ isobands ใน production.** มีเพียงลม 10m ไม่มี mixing height, vertical profiles, plume rise และ turbulence/stability ที่ผ่าน validation ระบบจึงเผยแพร่ mode ที่ acceptance criteria อนุญาต: trajectory-only ไม่มี AQI/health classification และไม่บวกค่าควันกับ CAMS/ET/MAIAC/AirThai

อ้างอิงข้อจำกัดและการแยก trajectory/dispersion: [NOAA HYSPLIT introduction](https://hysplit2.arl.noaa.gov/documents/Tutorial/html/intro.html), [NOAA limitations](https://www.ready.noaa.gov/hypub/limitations.html). Engine นี้เป็น RK2 ที่พัฒนาเอง **ไม่ใช่ HYSPLIT**

- ตั้งต้นมีข้อมูลไฟ `partial` และไม่มี source ใน 96h ล่าสุด จึงมี empty FeatureCollection จริง ไม่สร้างควันตกแต่ง
- ไฟจริงล่าสุดใน retained history 9 ก.ย. 2569 ไม่ถูกย้ายมาใช้กับลมเดือนพฤศจิกายน
- ช่วงพยากรณ์จำกัดตาม wind coverage จริง; 72h เป็น target ไม่รับประกันครบทุก run
- ณ การเผยแพร่ Phase 2 ครั้งแรกยังไม่มีลมย้อนหลังเดือนกันยายน ต่อมาเพิ่ม archived NOAA GFS และผลคำนวณย้อนหลังจริงแล้ว ดู [รายงาน historical reconstruction](smoke-history-report.md)
- กริดเดิมที่เกิดไฟหลายวันยังเป็น independent daily emission scenarios ตามต้นทาง

## วิธี build/run/replay/mock

```sh
cd wildfire_smoke_engine
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo build --release --locked
cd ..
python -m pip install shapely==2.1.2 pyproj==3.7.2
python scripts/smoke_pipeline.py --durable .smoke-state
```

Windows ใช้ `--engine path/to/wildfire_smoke_engine.exe` ในเครื่องนี้มี Rust แต่ไม่มี MSVC linker จึงตรวจ build/test บน GitHub Windows/Linux runners และดาวน์โหลด binary ที่ตรวจ artifact digest แล้วมาทดสอบในเครื่อง

Replay ทำอัตโนมัติเมื่อ scientific event revision เปลี่ยนและ historical wind ครบ; หากไม่ครบ workflow ไม่แทนอดีตด้วยลมปัจจุบัน การรันซ้ำที่ reference เดิมต้องคง state checksum และไม่มี duplicate release

```sh
python scripts/smoke_mock.py --output /absolute/path/smoke-mock-preview --engine /absolute/path/engine
```

Mock deterministic ลม 3m/s east + 1m/s north ใช้ตำแหน่ง/มวล historical sources 5 แห่งที่เลื่อนเวลาเพื่อทดสอบเท่านั้น อยู่ **นอก web/** มีป้าย MOCK ชัดเจนและไม่เผยแพร่บน Pages production; production adapter ปฏิเสธ mock manifest

Output: `web/data/smoke/manifest.json`, `runs/<id>/metadata.json`, hourly forecast/trajectory `.geojson.gz`, pinned `wind.json.gz`, hotspots, summary และ mass diagnostics. Concentration collections ระบุ unavailable ไม่ได้แทนด้วยศูนย์

## Actual tests และหลักฐาน

- Python 29 tests และ Node 51 tests ผ่าน local; Rust 17 numerical/CLI tests ผ่าน Linux/Windows CI รวม 97 tests (รายละเอียด workflow ใน release evidence)
- ทดสอบ constant/rotating/calm wind, RK2 convergence, WGS84 conversion, bilinear/time interpolation, no extrapolation, mass release/conservation, restart/idempotency, late/revised events, domain exit, checksum corruption และ CLI failure recovery
- Durable runners รอบ 1 [46451716871](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46451716871) และรอบ 2 [46452132709](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46452132709) สำเร็จ; NOW checkpoint SHA-256 ตรงกัน `e4e0567e09805f9de25ba8ee4c6f24983c554247fb0ad85756c223bebd80bc42`
- Real initial run: Rust ~0.004–0.005s, whole adapter ~0.14–0.19s; 71 actual frames (NOW ถึง +70h), state/source partial, 0 active puffs; ช่วงนี้ยังใช้ wind ก่อน refresh
- Mock benchmark: 5 sources, 73 frames, 0.312s wall, sampled peak RSS 8,450,048 bytes, raw output 8,133,172 bytes, independently gzipped GeoJSON 652,261 bytes; mass residual 2.27e-13 kg. ดู `smoke-benchmark.json`; ไม่ใช่ benchmark ของ full-grid Gaussian concentration
- Browser ตรวจ mobile 390×844 ไม่มี horizontal overflow, desktop, light/dark, direct route, history, +24/+48, unavailable +72, keyboard slider, independent toggles และ no console errors
- อัปเดต upstream จริงด้วย [air/GFS 46453688485](https://github.com/Rachane16/kuan-kreng-maiac-pm25/actions/runs/46453688485) และ [FIRMS 46453694376](https://github.com/Rachane16/kuan-kreng-grid-emission/actions/runs/46453694376) สำเร็จ ก่อน deployment

## Implemented but unverified end-to-end

- Concentration band adapter, legend และ opacity UI เตรียมไว้และตรวจเงื่อนไขตัวเลขแล้ว แต่ยังไม่มี validated Gaussian/isoband outputs สำหรับทดสอบ end-to-end ใน production
- Benchmark ครอบคลุม empty real run และ 5-source mock เท่านั้น; ไม่ได้ยืนยัน full-AOI extreme-load performance หรือความแม่นยำภาคสนาม

## Pending / Blocked scientific release

- Gaussian concentration physics, stability/BLH/plume-height model, normalization verification, raster/contour topology, holes/saddles, receptor 2m และ concentration opacity rendering กับผลจำลองจริง ยังไม่ผ่าน gate และยังไม่ใช่ implementation ที่เปิดใช้งาน
- ไม่มี Open-Meteo wind adapter ที่ทดสอบใน Phase 2 นี้: production ใช้ verified NOAA adapter เดิมเท่านั้น
- Scientific accuracy ยังไม่ได้ validate กับ observed tracer/smoke concentrations; numerical transport tests ไม่ใช่หลักฐานความแม่นยำภาคสนาม
- Free GitHub cron อาจล่าช้า; ไม่ใช่ SLA 30 นาที ไม่มีการซื้อบริการใหม่
- Retention จำกัด working snapshots แต่ Git history ยังเติบโต ต้องตรวจ storage เป็นระยะ; ไม่ force-push ลบประวัติเพื่อประหยัดพื้นที่

## Rollback

ปิด schedule smoke.yml ก่อน แล้ว revert merge/Phase 2 commits ผ่าน commit ใหม่ หรือ deploy tree ของ `codex/before-smoke-phase2` ผ่าน pipeline เดิม ห้าม force-push main. เก็บ state branches ไว้เพื่อกู้คืนและตรวจสอบ ไม่แก้ผลคำนวณเดิมให้ดูเป็นข้อมูลใหม่

## Production release — 30 พ.ย. 2569

- [เว็บไซต์หมวด Smoke](https://rachane16.github.io/kuan-kreng-monitoring-platform/#smoke) และ [Overview](https://rachane16.github.io/kuan-kreng-monitoring-platform/#overview) ตรวจผ่านบน URL จริง
- [PR #2](https://github.com/Rachane16/kuan-kreng-monitoring-platform/pull/2) merged; merge SHA `bee3d9f268fe7538509a30a9b8fdae471feaa519`
- Implementation follow-up SHA `c660229f9b6edd1c610304844df7ec7710daf81d` แก้ retention ให้เก็บ active + สองรอบล่าสุดจริง และตรวจ absolute path ก่อนลบ snapshot
- Published data/tree SHA `51edf0206f950992b42ce60198c782ae438ec1bc`; last successful smoke publication **30 พ.ย. 2569 23:26:31 น.** (`2026-11-30T16:26:31Z`)
- Validation [46460335756](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46460335756): Python 29 + Node 51 + Rust 17 = **97 tests**, Rust fmt/clippy/build --locked ผ่านทั้ง Linux/Windows
- Production smoke รอบ 1 [46460861108](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46460861108), รอบ 2 [46461172132](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46461172132), และรอบล่าสุด [46461830535](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46461830535) **success**
- ทั้งสามรอบ NOW checkpoint schema v2 มี SHA-256 ตรงกัน `5cbeca697bbcb7d8eb90fac6576651afeca9c295b82c08cd4f24eaf13c735c1e`; zero-source production run ไม่ปล่อยมวลซ้ำ และ positive-source idempotency/revision/closed-history cases ตรวจผ่าน numerical tests
- Publisher ข้อมูลล่าสุด [46461509393](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46461509393) **success**; ทดสอบ Python/Node regression ผ่านอีกครั้งหลังรับ upstream ใหม่
- ระหว่าง release เคยมี publisher run `46460861431` push ถูกปฏิเสธเพราะ source commit ใหม่เข้ามาระหว่างทำงาน ไม่มี force push; รันใหม่สำเร็จตามลิงก์ด้านบน ส่วน pending run เก่าบางรอบถูกยกเลิกโดย shared concurrency policy
- Current run `1796054400-322971d9a96a`: reference 23:00 น., **72 actual frames / +71h available**, ถึง 3 ธ.ค. 2569 22:00 น.; +72h ปิดตามข้อมูลจริง
- Actual inputs: air commit `996e5f6780cff167a3825099b9a84bd099cf8b8a`, fire commit `27866cbbba537f48b23e4dd12990f8837fbe1554`
- สถานะ `partial` เพราะ FIRMS บางแหล่งไม่ครบ, 0 modeled sources/active puffs ในช่วงที่ใช้; ไม่ใช่การยืนยันว่าไม่มีไฟหรือไม่มีมลพิษ
- ตรวจ HTTP assets `index.html`, `app.js`, `smoke.js`, `smoke.css` เทียบ Git blobs ตรงกัน และอ่าน GeoJSON gzip จริงที่ 0/24/48/71h สำเร็จ ไม่มี mock production
- Public smoke snapshot ทั้งสามรอบรวม ~652 KB, durable state/archive ~164 KB ในรอบล่าสุด; เป้าหมาย polling 30 นาที ไม่มีบริการ cloud แบบชำระเงินใหม่
- รายละเอียดตัวเลขและ provenance: [phase2-release-evidence.json](phase2-release-evidence.json)

## ไฟล์หลักที่เปลี่ยน

- Frontend: `web/index.html`, `web/app.js`, `web/smoke.js`, `web/smoke.css`
- Backend/data integration: `scripts/smoke_pipeline.py`, `scripts/smoke_mock.py`, versioned `web/data/smoke/`
- Rust: `wildfire_smoke_engine/Cargo.toml`, `Cargo.lock`, `src/{lib,main,ingest,geo,interpolation,state,forecast,export}.rs`, `tests/numerics.rs`
- Tests: `tests/test_smoke_pipeline.py`, `tests/smoke.test.cjs`
- Automation: `.github/workflows/smoke.yml`, `smoke-verify.yml`, `platform.yml`, `validate_v2.yml`; `.gitignore` แยก state/build artifacts จาก Pages
- [Review source diff](https://github.com/Rachane16/kuan-kreng-monitoring-platform/pull/2/files), [retention follow-up](https://github.com/Rachane16/kuan-kreng-monitoring-platform/commit/c660229f9b6edd1c610304844df7ec7710daf81d)

## Screenshot จาก production

![Forest Fire Smoke desktop](previews/smoke-production-desktop.jpg)
![Forecast controls](previews/smoke-production-controls.jpg)
![Mobile 390x844](previews/smoke-production-mobile.jpg)
![Overview smoke summary](previews/smoke-production-overview.jpg)

ภาพ mock ที่ใช้ทดสอบมีป้ายชัดเจนและอยู่ในรายงานเท่านั้น:

![MOCK TEST ONLY](previews/smoke-mock-only.jpg)
