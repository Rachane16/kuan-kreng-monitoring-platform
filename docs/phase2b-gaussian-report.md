# Phase 2B — Gaussian Smoke Footprint

## ขอบเขตที่พัฒนา

ต่อยอด Rust engine, persistent ledger และเว็บไซต์เดิม เพิ่ม **Horizontal Gaussian Puff** สำหรับมวล PM₂.₅ รวมแนวดิ่งต่อพื้นที่ หน่วย **kg/km²** พร้อม raster และ filled isobands รายชั่วโมง ไม่สร้างเว็บไซต์หรือบริการ Cloud ใหม่ และไม่เปลี่ยน EF, fuel loading, combustion factor หรือ peat depth

รองรับ `trajectory_only` เดิม และ `horizontal_gaussian_puff` ส่วน `quasi_3d_gaussian_puff` ยังปิด publication gate อย่างชัดเจน มี reflected vertical kernel และทดสอบ normalization เป็นส่วนประกอบ แต่ยังไม่ใช่ระบบความเข้มข้นที่พร้อมใช้งานจริง

ไฟล์หลักที่เปลี่ยน:

- `wildfire_smoke_engine/src/dispersion.rs`: Gaussian kernel, exact cell-area integration, ndarray/Rayon raster, marching-squares superlevel candidates และ diagnostics
- `state.rs`, `ingest.rs`, `export.rs`, `geo.rs`, `lib.rs`, `Cargo.toml`, `Cargo.lock`: puff properties, schema v3, compatibility gate, พารามิเตอร์ หน่วย และพิกัด
- `scripts/smoke_gaussian.py`: independent raster mass/units gate, GEOS isobands, topology และ simplification gate
- `scripts/smoke_pipeline.py`, `scripts/smoke_hindcast.py`, `scripts/smoke_acceptance.py`: live operation, historical replay และ benchmark จากข้อมูลจริง
- `web/smoke.js`, `web/smoke.css`, `web/index.html`: polygon layer, legend แยกหน่วย, slider เดิม, fit polygon extent, opacity, trajectory fallback และ mobile
- `tests/test_smoke_gaussian.py`, `tests/smoke.test.cjs`, `wildfire_smoke_engine/tests/gaussian.rs`, `tests/numerics.rs`: numerical, topology, migration, protocol และ regression
- `.github/workflows/smoke.yml`, `smoke-hindcast.yml`, `smoke-verify.yml`: automation เดิมและ real nonempty acceptance

## สมการและสมมติฐาน

ใช้ทุก active puff ใน engine state ไม่ใช่เส้นทางตัวแทนที่จำกัด 128 เส้น:

\[
L(x,y)=\sum_i\frac{M_i}{2\pi\sigma_{xi}\sigma_{yi}}
\exp\left[-\frac12\left(\frac{(x-x_i)^2}{\sigma_{xi}^2}+\frac{(y-y_i)^2}{\sigma_{yi}^2}\right)\right].
\]

เมื่อมวลเป็น kg และระยะทางเป็น m ผลคือ kg/m² คูณ \(10^6\) เป็น kg/km² ไม่หารด้วย BLH เพื่อสร้างค่าระดับพื้นดิน

\[
\sigma_x^2=\sigma_0^2+2K_x t,\qquad \sigma_y^2=\sigma_0^2+2K_y t.
\]

- `sigma0 = 1000 / sqrt(12) = 288.675 m` อิงความแปรปรวนของแหล่งสี่เหลี่ยมสม่ำเสมอ 1 กม. การแทนรูปร่างด้วย Gaussian ยังคงเป็นสมมติฐาน
- `Kx = Ky = 25 m²/s` เป็น **experimental constant scenario** ไม่ใช่ค่าตรวจวัด ไม่ได้อ้างว่า NOAA รับรองหรือสอบเทียบแล้ว ทดสอบความไวที่ 10/25/100 m²/s
- แกนการแพร่เป็น x/y คงที่ในระนาบ output ไม่ใช่แกนตามลม ไม่หมุน covariance ตามทิศลม
- Puff เก็บ sigma x/y, initial sigma, age, travel distance และ mass ใน checkpoint; sigma z เป็น null ในโหมดแนวราบ
- Transport ยังคง WGS84 RK2, bilinear U/V, temporal interpolation ในรอบโมเดลเดียวกัน, integration 300 s, ปล่อย puff ทุก 600 s และ uniform 24 h ตามสมมติฐานเดิม
- ไม่มี deposition หรือ chemistry ใน baseline นี้ มวลออกนอกโดเมนบันทึก exported และไม่ตีความว่าเป็นมวลที่ตกลงพื้นจริง

ค่าของ raster เป็นค่าเฉลี่ย Gaussian ในเซลล์ คำนวณจาก CDF โดยตรง:

\[
\bar L_{cell}=\frac{M_i}{A}
\left[\Phi\left(\frac{x_b-x_i}{\sigma_x}\right)-\Phi\left(\frac{x_a-x_i}{\sigma_x}\right)\right]
\left[\Phi\left(\frac{y_b-y_i}{\sigma_y}\right)-\Phi\left(\frac{y_a-y_i}{\sigma_y}\right)\right].
\]

จึงไม่สูญเสียมวลของ puff ที่เล็กกว่าเซลล์เพียงเพราะจุดศูนย์กลางกริดไม่ตัดผ่าน puff ไม่ renormalize มวลที่ถูกตัดกลับเข้า raster

อ้างอิงหลักการและข้อจำกัด: [NOAA concentration equations](https://hysplit2.arl.noaa.gov/documents/Tutorial/html/conc_eqns.html), [NOAA puff distributions](https://www.ready.noaa.gov/documents/Tutorial/html/conc_puff.html), [NOAA puff/particle modes](https://www.ready.noaa.gov/hysplitusersguide/S622.htm) Engine นี้ไม่ใช่ HYSPLIT

## Raster, isobands และมวลที่ถูกตัด

- ค่าเริ่มต้น 1,000 m; เลือก 500/1,000/2,000 m ใน scientific configuration ได้ หาก bounding grid ใหญ่กว่า 1 ล้านเซลล์จะใช้ 2,000 m และระบุความละเอียดจริงในทุกเฟรม จำกัด 1.5 ล้านเซลล์เพื่อรักษา snapshot เดิมเมื่อเกินงบ
- ระนาบ output เป็น spherical Lambert azimuthal equal-area ศูนย์กลาง 100°E, 8°N, R=6,371,008.8 m เป็นการประมาณ regional planar diffusion ไม่เปลี่ยนระบบพิกัดของ transport; polygons ส่งออก EPSG:4326
- ค่าเริ่มต้น rectangular ±4σ เก็บสัดส่วน `erf(4/sqrt(2))² = 0.9998733190` ตัด 0.0126681%; ±3σ เก็บ 0.9946076968 ตัด 0.5392303% ตัวเลขนี้เป็น **rectangular** cutoff ไม่ใช่ radial cutoff
- เก็บ Gaussian truncation, crop ที่ขอบ output/NoData, มวลต่ำกว่าเกณฑ์แสดง และ physical center-exit exported mass แยกกัน ไม่ลบจาก persistent puff state เพราะการแสดงผล
- Raster `.json.gz` เก็บค่า kg/km² และ null สำหรับ NoData; geometry เป็น `.geojson.gz` แยก valid time มี `mass_loading_path` และ `raster_path` ใน manifest
- ใช้ `contour` 0.13.1 marching squares สร้าง cumulative superlevel rings พร้อม linear edge interpolation, deterministic saddle connectivity, holes และ disconnected regions จากนั้นใช้ GEOS difference สร้างช่วง isoband ที่ไม่ซ้อนกัน ไม่ใช้ buffer หรือ convex hull รอบเส้นทาง
- ตรวจครบ 16 configurations ข้าม Rust → GEOS; ไม่ใช้ `isobands` shortcut ของไลบรารีโดยตรง เนื่องจาก regression test พบ geometry ผิด topology ในกรณีเล็ก
- Simplify แบบรักษา topology เริ่ม 0.05 เท่าของขนาดเซลล์ ถ้าพื้นที่/ขอบเปลี่ยนมากเกินเกณฑ์จะลด tolerance เป็น 0.01, 0.001 หรือ 0 เท่าตามลำดับ ตรวจการเปลี่ยนขอบและพื้นที่จริงทุกระดับ หากยังผิดให้หยุด publish
- แก้ความคลาดเคลื่อนจิ๋วจาก inverse projection ได้เฉพาะภายใต้ area/extent gate ที่กำหนด และบันทึกใน properties ไม่ใช้การซ่อม geometry เพื่อสร้าง plume ใหม่
- เกณฑ์แสดงแบบ logarithmic `[0.01, 0.1, 1, 10, 100, 1000] kg/km²` เป็นระดับทดลองสำหรับสำรวจ mass loading และ sensitivity analysis ไม่ใช่เกณฑ์สุขภาพหรือเกณฑ์ µg/m³

## โดเมนและข้อมูลย้อนหลัง

Source AOI ยังคงพรุควนเคร็งตามขอบเขตเดิม ขยาย **historical** meteorological domain จาก 98–103°E / 5–11°N เป็น **95–108°E / 3–14°N** ด้วย U/V 10 m จาก NOAA GFS 0.25° ที่เก็บไว้ในวันเหตุการณ์จริง ไม่ extrapolate ลมนอกขอบเขต

กรณี 8 กันยายน 19:00 น. ในโดเมนเดิมมี exported/released ประมาณ 62.4% จึงจำเป็นต้องตรวจผลเมื่อขยายขอบเขต ลม current forecast ยังคงใช้ verified Phase 1 source เดิม; ทุกเฟรมมี exported fraction และป้าย domain truncation บนเว็บเมื่อเกี่ยวข้อง

ประมวลผล 5 กรณีเดิมใหม่โดยคง timestamp/มวลเชื้อเพลิงเดิม เก็บ archived wind, URL, byte range และ SHA-256 ของ subset ไว้ตรวจสอบ แสดงว่าเป็นย้อนหลังที่ใช้ข้อมูลไฟซึ่งทราบภายหลัง ไม่ใช่ original forecast skill

## Quasi-3D gate

ตรวจ inventory จริงของ [NOAA GFS 5 ก.ย. 2026 00Z f000](https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.20260905/00/atmos/gfs.t00z.pgrb2.0p25.f000.idx) และ [f048](https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.20260905/00/atmos/gfs.t00z.pgrb2.0p25.f048.idx) พบ HPBL, TMP 2 m, PRATE, TCDC และลม 100 m/925/850 mb; f048 มี DSWRF และ APCP ด้วย จึงไม่อ้างว่าไม่มีตัวแปรต้นทาง

ยังไม่เปิด surface concentration เพราะการ ingest และความหมายช่วงเวลาของตัวแปร รวมถึง stability/Kz, injection height และ vertical transport ยังไม่ได้ตรวจสอบครบ โดย PRATE/APCP มีทั้ง instantaneous/average/accumulated หลายช่วง ต้องเลือกตาม stepType/start/end ไม่เลือกจากชื่อตัวแปรแรกที่พบ ไม่ใช้ BLH/ฝนปัจจุบันแทนอดีต และไม่ถือว่าลม 10 m เป็น full 3D transport

ผลทุกชุดจึงมี `mass_loading_available=true`, `concentration_available=false` และ `scientific_validation_status=numerically_verified_experimental_not_observationally_validated` เมื่อผ่าน numerical/geometry gates แล้วเท่านั้น

## Persistent state และ operation

- Schema v3 เพิ่ม dispersion configuration และ puff sigma/age/distance; ตรวจ checksum และ config ก่อน restore
- ย้าย v2 ที่ไม่มี active puffs ได้โดยคง ledger/sealed ledger และ mass baseline; v2 ที่มี puff ต้อง replay จาก archived wind ไม่เดา sigma หรือ distance และไม่เขียนทับ checkpoint เดิมเมื่อปฏิเสธ
- Historical state แยกจาก live NOW state; future forecast เป็น clone ไม่สะสม emission จากอนาคตใน NOW
- Durable branch และ shared publishing lock เดิมยังอยู่ workflow เป้าหมายทุก 30 นาที :25/:55; GitHub schedule อาจล่าช้าได้
- คำนวณ/validate ใน staging ก่อนเปลี่ยน pointer; failure คง last-known-good state/output; เว็บแสดง stale ตามเวลาเดิม และเลือกเส้นทางสำรองพร้อมเหตุผลได้เมื่อ polygon โหลดไม่ได้
- Browser โหลดเฉพาะ vector ของเฟรมที่เลือก ไม่โหลด raster เต็มทุกชั่วโมง; cache จำกัด 6 assets, opacity และชั้นข้อมูลแยกกัน

## หลักฐานทดสอบและ deployment

CI บน Linux และ Windows ผ่านทั้งสองระบบ: Python 37, Node 55, Rust 30 รวม **122 รายการต่อระบบ** พร้อม fmt/clippy, 16 marching-squares configurations ข้าม Rust → GEOS, checkpoint restart ทั้งข้อมูลจริงปัจจุบันและกรณีที่มี puff และ sensitivity 6 configurations

- [CI ของโค้ดและข้อมูลสุดท้าย 8cf6261](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46545239523)
- [Reconstruction ทั้ง 5 เหตุการณ์](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46483380288)
- [PR #4](https://github.com/Rachane16/kuan-kreng-monitoring-platform/pull/4)
- Engine implementation: `f756771338bc18906d0acab20e9564250e432a30`
- Historical data: `8cf6261cacbaf501d21b4970d62df16d4ed58b85`
- Merge เข้า main: `163ace6ffa31dec1360d01da7cddadacaed7359c`

ตรวจข้อมูลที่ได้จริงอีกครั้งแบบอิสระครบ **365 เฟรม**: 362 เฟรมมี polygon และ 3 เฟรมไม่มี plume ที่แสดงได้ โดยไม่สร้าง polygon ปลอม ทุกเฟรมใช้กริด 1,000 m ผ่าน units/topology/exclusive bands/raster integral/all-puff/mass gates ตรวจ emission-file SHA และเวลาจุดไฟเทียบ backup เดิมตรงกัน พร้อม native wind 545 hourly fields จากรอบโมเดลเดิม ไม่ใช้ลมปัจจุบันแทนอดีต

| เหตุการณ์ 2026 | เฟรมมี polygon / ทั้งหมด | active puffs สูงสุด | Engine s | RSS ที่สุ่มพบสูงสุด MiB | ขนาด run ใหม่ MiB | exported ตอนท้าย: เดิม → ใหม่ |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 13–16 ส.ค. | 73 / 73 | 1,915 | 1.960 | 55.51 | 28.12 | 87.34% → 38.04% |
| 15–18 ส.ค. | 73 / 73 | 1,624 | 1.766 | 39.10 | 26.26 | 100% → 97.23% |
| 27–30 ส.ค. | 70 / 73 | 711 | 1.463 | 35.31 | 15.02 | 22.41% → 22.41% |
| 31 ส.ค.–3 ก.ย. | 73 / 73 | 713 | 1.716 | 47.08 | 23.28 | 99.78% → 99.37% |
| 6–9 ก.ย. | 73 / 73 | 1,528 | 3.066 | 45.70 | 30.58 | 83.10% → 10.31% |

Runtime และ RSS ในตารางวัดเฉพาะ Rust process โดย psutil sampling ทุก 50 ms จึงเป็น **ค่าสูงสุดที่สุ่มพบ ไม่ใช่ exact OS peak** และ runtime รวม process launch/polling ไม่รวม Python GEOS/postprocessing/download/CI setup ไม่ใช้ตัวเลขนี้อ้างเวลาของ pipeline ทั้งหมด ขนาด run รวม raster, geometry, wind และ diagnostics แบบบีบอัด ขนาด polygon ต่อเฟรมสูงสุดทุกกรณี 264,276 bytes; mass-balance residual สูงสุด 3.15×10⁻⁹ kg

การขยายโดเมนลด export ได้มากในกรณีเดือนกันยายน แต่บางกรณียังออกนอกโดเมนกว่า 97% เมื่อสิ้นช่วง 72 h จึงคงป้าย domain truncation ไว้ ไม่อ้างว่าเห็นมวลทั้งหมดในทุกเหตุการณ์ กรณีข้อมูลเชื้อเพลิงไม่ครบยังเป็น partial ตามเดิม

### Acceptance 8 กันยายน 2026 เวลา 19:00 น. ไทย

- Valid time `2026-09-08T12:00:00Z`, GFS run `2026-09-05T00:00:00Z`, raster 377 × 809 เซลล์, ความละเอียด 1 km
- ใช้ **1,346 active puffs** แม้เส้นทางตัวแทนจำกัด 128 เส้น ได้ 4 isobands ไม่ซ้อนกัน
- Released 16,854.8460596 kg = airborne 16,558.2319698 kg + exported 296.6140898 kg ภายใต้ round-off; mass residual 8.42×10⁻¹¹ kg
- Raster integral 16,556.1343572 kg; Gaussian cutoff 2.0976126 kg; output crop 0 kg; peak cell mean 33.8843173 kg/km²
- exported fraction ลดจากประมาณ 62.4% ในโดเมนเดิมเป็น **1.76%** ในโดเมนขยาย ณ ชั่วโมงนี้ ไม่เท่ากับ export ตอนจบช่วง 72 h
- Actual published-frame polygon gzip 118,229 bytes; simplification tolerance 50 m, measured maximum shift 79.22 m ผ่าน gate 100 m

### Sensitivity จากข้อมูลจริง ณ acceptance time

| K m²/s | กริดร้องขอ → ใช้จริง m | cutoff | peak kg/km² | integral kg | Linux s / sampled RSS MiB | Windows s / sampled RSS MiB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 25 | 1,000 → 1,000 | 4σ | 33.8843 | 16,556.1344 | 0.251 / 24.54 | 0.355 / 25.87 |
| 25 | 1,000 → 1,000 | 3σ | 33.8761 | 16,468.9450 | 0.251 / 24.37 | 0.355 / 25.79 |
| 25 | 500 → 2,000 | 4σ | 27.5175 | 16,556.1344 | 0.201 / 12.52 | 0.305 / 22.25 |
| 25 | 2,000 → 2,000 | 4σ | 27.5175 | 16,556.1344 | 0.201 / 12.54 | 0.305 / 20.13 |
| 10 | 1,000 → 1,000 | 4σ | 51.8183 | 16,556.1344 | 0.251 / 24.32 | 0.355 / 35.06 |
| 100 | 1,000 → 1,000 | 4σ | 24.7932 | 16,556.1344 | 0.252 / 24.87 | 0.356 / 37.90 |

กรณีร้องขอ 500 m บนโดเมนขยายเกิน 1 ล้านเซลล์ ระบบจึงใช้ budget fallback เป็น 2 km และบันทึก resolution จริง ไม่อ้างว่าเป็นผล 500 m การทดสอบเดิมบนโดเมนเล็กได้กริด 500 m จริง เก็บหลักฐานแยก `*-original-domain.json` ตัวเลข peak เปลี่ยนตาม cell averaging และ K จึงไม่ใช่ค่า ณ จุดหรือค่าตรวจวัด ผล integral Linux/Windows ตรงกันภายใน floating-point round-off

หลักฐาน machine-readable อยู่ใน `phase2b-evidence.json`, `phase2b-benchmark-linux.json`, `phase2b-benchmark-windows.json`; benchmark ZIP ตรวจ SHA-256 ตรงกับ GitHub artifact digest ก่อนอ่าน

### Production deployment และ browser QA

เผยแพร่บน [เว็บไซต์เดิม](https://rachane16.github.io/kuan-kreng-monitoring-platform/) แล้ว ไม่มีการย้าย hosting หรือสร้างบริการ Cloud เพิ่ม

- [Platform publish สำเร็จ](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46545851176)
- [Smoke production / schema migration สำเร็จ](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46545851089)
- [Smoke restart และ deploy รอบที่สองสำเร็จ](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46546476239)
- Published snapshot ที่ตรวจ HTTP: `4d50d2d92dda2503ee9fd3d6e2bc387ad96d8f9a`
- Durable checkpoint SHA-256 ทั้งสองรอบตรงกัน: `b83da7aba04c13a266868991106793ee3beed5816fc57076bb7d8e06c4649944`; reference `2026-12-01T00:00:00Z` (07:00 น. ไทย) ไม่ปล่อย emission ซ้ำ
- ตรวจผ่าน HTTP ว่า index/app/smoke assets/catalog และ manifests ของทั้ง 5 กรณีตรงกับ commit รวมถึง polygon ของ preferred frame และ acceptance 8 ก.ย. 19:00 น.; ยืนยัน concentration FC ยังว่างและไม่ได้เปิด gate ผิดหน่วย
- Live NOW แยกจาก historical, ไม่มี active puff และยังคงป้ายข้อมูลไฟบางแหล่งไม่ครบ ไม่ย้ายไฟเดือนสิงหาคม/กันยายนมาแสดงปัจจุบัน ช่วงลมที่มีจริงให้ผล 71 h จากเป้าหมาย 72 h จึงแสดงระยะที่ได้จริง ไม่เติมเฟรมจำลอง
- ตรวจ production ด้วย browser จริง: polygon เป็นค่าเริ่มต้น, เส้นทางปิด, +24h/+48h, opacity 75→74→75%, partial episode label, กลับ live NOW, overview summary/optional layer, air/fire routes, light/dark themes และมือถือ 390×844 ไม่มี overflow แนวนอน ไม่พบ console error/warning ระหว่างการตรวจ
- ทดสอบ controlled HTTP 503 เฉพาะ local preview ยืนยัน fallback ไปยังเส้นทางจริงพร้อมข้อความเหตุผล; ไม่ได้ทำให้ production ขัดข้องเพื่อทดสอบ
- เก็บไฟล์ immutable run เดิม **755 ไฟล์** ไว้ครบและ Git blob ตรงกับ backup รุ่นก่อน

[เปิด acceptance 8 กันยายน 19:00 น. โดยตรง](https://rachane16.github.io/kuan-kreng-monitoring-platform/?smoke_case=september-6-9&smoke_at=2026-09-08T12%3A00%3A00Z#smoke)

ภาพต่อไปนี้จับจากเว็บไซต์ production หลังเผยแพร่ ไม่ใช่ UI mockup:

![Gaussian footprint บน production](previews/phase2b-production-desktop.jpg)

![เครื่องมือและ timeline](previews/phase2b-production-controls.jpg)

![มือถือ 390×844](previews/phase2b-production-mobile.jpg)

![เครื่องมือบนมือถือ](previews/phase2b-production-mobile-controls.jpg)

![ธีมมืด](previews/phase2b-production-dark.jpg)

![ภาพรวมสถานการณ์](previews/phase2b-production-overview.jpg)

### ข้อจำกัดที่ยังเหลือ

ผลนี้เป็น **numerically verified experimental horizontal mass loading** ยังไม่ observationally validated, ไม่ใช่ค่าระดับพื้นดิน µg/m³/AQI การเปิด quasi-3D ต้องพัฒนาและตรวจ vertical fields, injection height, stability/Kz และ removal ต่อ โดยไม่ได้อ้างว่า NOAA ไม่มีข้อมูลต้นทาง

K คงที่, การแทนแหล่งไฟ 1 km ด้วย Gaussian และการปล่อย uniform 24 h ยังคงเป็นสมมติฐานเดิม ไม่ใช่ burned-area observation; ไม่มี deposition/chemistry/vertical motion จึงไม่ใช้ footprint นี้เป็นการประเมินผลกระทบสุขภาพ Historical domain ขยายแล้วแต่บางเหตุการณ์ยังมี export สูง; current live ใช้โดเมนลม Phase 1 เดิม; resolution fallback 2 km ต้องพิจารณาขณะเปรียบเทียบ peak ค่า memory เป็น sampled RSS เฉพาะ Rust ไม่รวม Python GEOS ส่วนรอบ 30 นาทีเป็น GitHub Actions scheduling target ที่อาจล่าช้าได้

## Rollback

- Code/ข้อมูลก่อน Phase 2B: `codex/before-smoke-gaussian` ที่ `fb2c99d` บน GitHub
- Durable state ก่อนเปลี่ยน schema: `codex/smoke-state-before-gaussian` ที่ `23fb2692908cfeb1aac8662462bcc0d5bc6256d9`
- หากต้องย้อนกลับ ให้พัก workflow smoke ระหว่าง restore, revert PR ของ Phase 2B ผ่าน commit/PR ปกติ และคืน `web/data/smoke` รวม live pointer จาก backup จากนั้นคืนไฟล์ runtime ของ durable state จาก backup ผ่าน commit ปกติ แล้วรัน publisher/เปิด workflow อีกครั้ง
- ต้องคืน code และ state schema ที่เข้าคู่กัน ไม่ให้ engine v2 อ่าน state v3 และไม่ใช้ force push/reset main ไม่แตะ EF หรือข้อมูล CAMS/MAIAC/AirThai/FIRMS นอกส่วน smoke
