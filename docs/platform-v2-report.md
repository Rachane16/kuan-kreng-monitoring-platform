# รายงาน Platform V2 — 30 พฤศจิกายน 2569

## 1. Executive summary
พัฒนาบน `codex/platform-v2` ของเว็บไซต์หลักและ MAIAC/CAMS upstream พร้อม branch สำรอง `codex/baseline-20261130` รุ่นใหม่เชื่อม CAMS จาก Open-Meteo และลม NOAA จริง ปรับหน้าตาทั้งภาพรวม การประมาณค่าฝุ่น และจุดความร้อน/การปล่อยฝุ่นแล้ว ผู้ใช้อนุมัติและเผยแพร่ V2 บน production แล้วเมื่อ 30 พฤศจิกายน 2569

## 2. Existing architecture
เว็บไซต์ Leaflet อ่าน processed snapshots จาก GitHub Pages; MapLibre ใช้สำหรับแผนที่ฐาน Upstream MAIAC/CAMS ใช้โมเดล Extra Trees เดิมที่เข้ารหัส แหล่งไฟแยก acquisition/การคำนวณ อีก repository; AirThai มีข้อมูลรายนาทีและค่าเฉลี่ยชั่วโมงที่ครบแล้ว รายละเอียด audit อยู่ใน [platform-v2-audit.md](platform-v2-audit.md)

## 3. Updated architecture
เพิ่ม `cams_v2.json` และ `wind_gfs.json` เป็น atomic snapshots ที่แยกจาก ADS legacy แต่ละชุดมี valid time และ provenance เว็บไซต์เลือกเวลาเดียวกันผ่าน timeline ปัจจุบันถึง +72h ถ้าไม่มีข้อมูลชั่วโมงนั้นจะแสดงไม่มีข้อมูล ไม่ใช้ nearest hour อื่นแทน Wind ใช้ U/V จริงโดย renderer ประยุกต์แนวทางจาก RMWeather

## 4. Modified repositories and files
เว็บไซต์หลัก: `web/app.js`, `index.html`, `v2.css`, `refinements.css`, `ui-preferences.js`, `charts.js`, `model.js`, `data-utils.js`, `map-controls.js`, `forecast-model.js`, `wind.js`, `scripts/sync_data.py`, tests และ workflows
Upstream: `cams/open_meteo.py`, `gfs_wind.py`, `verify_model.py`, `prune_cache.py`, MAIAC cache/provisional refresh, tests และ workflows
RMWeather และ grid-emission ใช้ตรวจอ้างอิง ไม่มีการแก้ source ของสองโปรเจคนี้

## 5. CAMS API verification
ทดสอบ endpoint จริงด้วย multi-location, `domains=cams_global`, `cell_selection=nearest`, UTC, AOD และ PM₂.₅ ยืนยัน HTTP/units/coordinates/97 timestamps ผลผ่าน CI ที่ใช้โมเดลเดิม: [46381114987](https://github.com/Rachane16/kuan-kreng-maiac-pm25/actions/runs/46381114987), [46384017998](https://github.com/Rachane16/kuan-kreng-maiac-pm25/actions/runs/46384017998) และรอบเทียบโมเดลกับ legacy [46386058840](https://github.com/Rachane16/kuan-kreng-maiac-pm25/actions/runs/46386058840)
ตัวอย่าง snapshot ณ 30 พ.ย. 2569 15:00 น.: PM₂.₅ เฉลี่ยพื้นที่ CAMS–ET 8.71393 µg/m³, CAMS Direct 1.18953 µg/m³, AOD550 0.0720409 ตัวเลขทั้งสามเป็นคนละผลิตภัณฑ์ ความแตกต่างนี้ไม่ได้เป็นผลประเมินความถูกต้องเทียบสถานี

## 6. Native spatial resolution
CAMS native 0.4° ประมาณ 45 กม. ทับพื้นที่ศึกษา 5 ช่อง ตรวจ requested/returned coordinates แล้ว พื้นที่ตัดขอบเขตคำนวณ EPSG:32647 และใช้ถ่วงน้ำหนักสถิติ กริดรายงานยังเป็น 1 กม. 1,052 ช่อง พื้นที่ประมาณ 931.05 ตร.กม. การแสดงกริดไม่เพิ่มความละเอียดต้นทาง

## 7. Native and output temporal resolution
CAMS Global ต้นทางทุก 3 ชั่วโมง; Open-Meteo ส่งรายชั่วโมง จึงไม่อ้างว่าเป็น native hourly ทุกค่า วันที่ CAMS รายวันใช้วันไทย 00:00–24:00 MAIAC ยังใช้วันผลิตภัณฑ์ UTC ข้อมูลไฟใช้วันไทย การเลือกวันเดียวกันไม่ได้ทำให้ช่วงเวลาของทุกผลิตภัณฑ์เหมือนกันโดยอัตโนมัติ

## 8. Extra Trees integration
ใช้ `models/Extra_Trees_model.pkl.aesgcm` และ secret เดิม ถอดรหัสเฉพาะ CI ไม่เผยแพร่โมเดล/กุญแจ Feature คง `AOD 0.47` ไม่มีการฝึกใหม่ มีการเทียบเส้นทาง inference กับ legacy ด้วย input เดียวกัน การใช้ AOD550 แทน AOD470 เป็นการถ่ายโอน wavelength ที่ได้รับอนุมัติ แต่ยังไม่มีการประเมินความคลาดเคลื่อนเชิงวิทยาศาสตร์ใหม่
Daily ET = ET(mean AOD ครบ 24 ชั่วโมง) ต่างจาก mean(ET รายชั่วโมง) ค่า PM₁/PM₀.₁ คงสมการเดิมและค่าลบเป็น NoData

## 9. Direct CAMS PM₂.₅ integration
Direct อ่าน `pm2_5` µg/m³ จาก API โดยไม่ผ่าน Extra Trees และยังคงข้อมูลต้นทางไว้ใน backend เพื่อรักษาประวัติ ตามคำขอล่าสุดนำตัวเลือก Direct ออกจากเว็บไซต์แล้ว เหลือ PM₂.₅ (โมเดลเดิม เป็นค่าเริ่มต้น) กับ AOD 550 nm เท่านั้น ลิงก์เก่าที่ระบุ Direct จะกลับไปชุดเริ่มต้น AOD ไม่มีหน่วยและไม่ใช้คำอธิบายสุขภาพของ PM₂.₅

## 10. NOAA GFS wind integration
ดึง GRIB subset จริงเฉพาะ 98–103°E, 5–11°N ระดับ 10 เมตร UGRD/VGRD, 0.25°, 25×21 native points ตรวจ units/level/run/lead/grid orientation จาก GRIB ก่อนเขียน snapshot ตรวจว่า lead สุดท้ายเผยแพร่แล้วก่อนเลือกรอบล่าสุด ใช้หนึ่งรอบต่อ snapshot
Bilinear บน U/V; เวลา interpolate เฉพาะชั่วโมงที่ติดกันในรอบเดียว ไม่ extrapolate ทิศลมเป็นทิศที่พัดมา (FROM); ลมสงบไม่สร้างทิศสมมติ อนุภาคเร่งเวลาเพื่ออ่านภาพ แต่ความเร็วใน popup เป็น m/s จริง
Browser popup จริงที่กริด E604000_N0908000 ณ 15:00 น. แสดง 0.61 m/s จาก 299°

## 11. Forecast coverage and timestamps
ตัวอย่างหลักฐาน: CAMS 29 พ.ย. 2569 08:00 UTC ถึง 3 ธ.ค. 2569 08:00 UTC รวม 97 ชั่วโมง ทุกผลิตภัณฑ์มีข้อมูลครบ 5 ช่อง/ชั่วโมง
GFS รอบ 30 พ.ย. 2569 00:00 UTC, lead 8–80, valid 30 พ.ย. 08:00 ถึง 3 ธ.ค. 08:00 UTC รวม 73 ชั่วโมง การรันถัดไปเลื่อนหน้าต่างตาม UTC ปัจจุบัน ค่าเริ่มต้นเลือกชั่วโมงปัจจุบัน ไม่ปัดไปชั่วโมงอนาคตใกล้ที่สุด

## 12. Data freshness and latency
Open-Meteo ไม่เปิดเผย model run time จึงเก็บ null และแสดงเวลารับข้อมูลแยก GFS เก็บ run/lead/valid/retrieval เองอย่างชัดเจน เมื่อรับข้อมูลล้มเหลวจะคงไฟล์เดิมและ timestamp เดิม CAMS รับมานานเกิน 18 ชม. แสดงล่าช้า; GFS ใช้อายุ retrieval 8 ชม. หรือ run 15 ชม. เป็นสัญญาณล่าช้า เวลาอยู่นอก window แสดงไม่มีข้อมูล
API availability และ GitHub schedule อาจมี latency ไม่รับประกันว่าจะเริ่มตรงนาที ข้อมูล MAIAC/AirThai/FIRMS ไม่ถูกสร้างเป็น forecast

## 13. GitHub Actions configuration
เตรียม production workflow ให้ตรวจ CAMS/GFS ทุก 30 นาที และ MAIAC Standard/NRT ทุกชั่วโมง พร้อม cache Granule เดิมไม่ประมวลผลซ้ำเมื่อชื่อ input ไม่เปลี่ยน NRT ที่ provisional จะตรวจซ้ำและยอมให้ Standard มาแทน เก็บ raw NASA ช่วง 4 วันและ GFS 2 วันเพื่อลดขนาด cache; ประวัติที่เผยแพร่ไม่ถูกลบโดย cache cleanup
Main platform คง sync ทุก 30 นาที พร้อม pin source commit/ตรวจ Git blob hash และตรวจทั้ง batch ก่อนสลับข้อมูล Workflow production จำกัด main; branch validation ไม่มี Pages deploy และ artifact อยู่ 7 วัน ตารางใหม่อยู่บน main แล้ว หลังผู้ใช้อนุมัติการเผยแพร่

## 14. Actual test results
- Main platform: Python 22 tests ผ่าน; JavaScript 42 tests ผ่าน รวม exact-time/missing, Direct ไม่ fallback, wind U/V/direction/interpolation/orientation, native snapshot, hotspot cap และ stale timestamps
- CI รอบปรับหน้าตาล่าสุดผ่านทั้ง regression/syntax และการสร้าง preview artifact: [46396048923](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46396048923) บน commit `72d6677`
- CI ของเว็บไซต์หลังรวม main และโลโก้ใหม่ผ่าน: [46387419993](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46387419993) และรอบแก้ playback สุดท้าย [46388199097](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46388199097)
- Upstream local: Python 27 tests ผ่าน โดย 1 รายการข้ามเพราะไม่มี HDF dependency; JavaScript 10 tests ผ่าน CI ติดตั้ง dependency จริงและตรวจ inference/API แยกต่างหาก
- Browser รอบล่าสุด: ทั้งสามโหมด, เมนู PM₂.₅/AOD, โหมดมืดจำค่าหลังรีโหลด, นาฬิกาไทยเดินจริง, ปุ่มสถานะข้อมูล และมือถือ 390×844 ไม่ล้นแนวนอน ไม่มี console error
- คลิกผืนสี CAMS จริง: กริด E622000_N0886000 ณ 30 พ.ย. 2569 16:00 น. แสดง PM₂.₅ 10.65 µg/m³ และลม 0.84 m/s จาก 61° กล่องค่าเฉลี่ยหลบเมื่อ popup เปิด
- กราฟไฟตัดวัน missing ออก เก็บศูนย์ที่ตรวจแล้วและข้อมูลบางส่วนไว้ มี regression ครอบคลุม zero/null/NaN/missing
- นำปุ่มและโค้ดส่งออก CSV ออกจากเว็บไซต์ตามคำขอล่าสุด

## 15. Screenshots and preview
เปิดรุ่นทดลองบนเครื่อง: http://127.0.0.1:18943/
- [Desktop light](previews/desktop-light-r2.jpg)
- [Desktop dark](previews/desktop-dark-r2.jpg)
- [Charts dark](previews/desktop-charts-r2.jpg)
- [Map popup](previews/map-popup-r2.jpg)
- [Mobile light](previews/mobile-light-r2.jpg)
- [Mobile dark](previews/mobile-dark-r2.jpg)
เปลี่ยนโลโก้ sidebar เป็นไฟล์ PNG โปร่งใสที่ผู้ใช้ให้มา โดยเก็บต้นฉบับภาพเหมือนเดิมและปรับขนาดตามหน้าจอ ใช้ Sarabun ที่โฮสต์ในโปรเจค น้ำหนัก 400/500/600/700 หัวข้อและตัวเลขมีลำดับชัดเจน ปุ่ม/คำอธิบายใช้ขนาดเหมาะกับหน้าจอ กราฟเตี้ยลง แสดงค่ากำกับ จุดความร้อนเป็นค่าเริ่มต้น แกนเพิ่มทีละ 2 จนถึง 15 และแยกกลุ่ม >15 โดยยังแสดงค่าจริง

## 16. API usage and estimated cost
Open-Meteo: 5 native locations × 48 checks/day ≈ 240 location-call equivalents/day หรือ 7,200 ต่อ 30 วัน (ไม่นับ retry/การทดสอบเพิ่มเติม) หนึ่ง HTTP multi-location request ไม่ได้หมายถึงหนึ่งหน่วยคิดโควตาเสมอ โควตาฟรีสำหรับ non-commercial ที่ประกาศคือ 10,000/day และ 300,000/month; free tier ไม่รับประกัน uptime ตาม [pricing](https://open-meteo.com/en/pricing) และ [คำอธิบาย multi-location ของผู้ให้บริการ](https://github.com/open-meteo/open-meteo/issues/1295)
NOAA: เริ่มต้น 73 subset files; รอบใหม่ประมาณ 4 รอบ/วัน พร้อมชั่วโมงปลายทางเพิ่มและ index checks มี cache และเว้นแต่ละ request อย่างน้อย 1.1 วินาที ปริมาณจริงขึ้นกับรอบที่เผยแพร่และ retry
GitHub: ใช้ public repositories และ standard Linux runners ซึ่ง [GitHub ระบุว่าไม่คิดค่า compute](https://docs.github.com/en/actions/concepts/billing-and-usage) เก็บ artifact 7 วันและ cache มีการจำกัด raw data ไม่ได้เพิ่มบริการ/แพ็กเกจเสียเงินหรือขยาย billing/cache allowance ต้องติดตามปริมาณ cache/ประวัติ Git เมื่อเปิดตารางจริง โดยเฉพาะ NASA HDF ที่ใหญ่
เบราว์เซอร์ผู้ชมอ่าน shared snapshots จึงไม่เพิ่มการเรียก Open-Meteo/NOAA ต่อผู้เข้าชม

## 17. Remaining issues and limitations
Implemented and verified: CAMS ingestion/ET/Direct/AOD, NOAA 73 ชั่วโมง, schema validation, regression tests และ browser UI ตามรายการด้านบน
Verified in production: merge upstream ก่อน platform, CAMS/GFS refresh และ deploy รอบแรกสำเร็จ, รอบเต็ม MAIAC/CAMS/GFS สำเร็จ, ใช้ cache เดิมและมี scheduled platform sync สำเร็จหลัง merge
ข้อจำกัดที่ต้องสังเกตในการใช้งานระยะยาว: cache retention หลังหลายวันและเวลาเริ่มของ GitHub schedule ไม่มี SLA; ไม่ใช่งานที่ต้องรออนุมัติ migration อีกต่อไป
ไม่มีการประเมินความแม่นยำ AOD550→ET ใหม่, ไม่ใช่ AQI จากสถานี, ไม่ใช่ smoke dispersion หาก provider ไม่มีข้อมูล ระบบไม่สร้างค่าทดแทน
ข้อมูล ADS เดิมยังอยู่ ส่วนประวัติ Open-Meteo Direct/AOD ค่อยสะสมวันครบ 24 ชั่วโมง ไม่ได้อ้างว่า backfill Direct ย้อนหลัง 92 วันครบแล้ว

## 18. Commits and deployment status
Baseline platform `d8ecb15fef28e518ac1654a56686b3128e7f93ea`, upstream `919e75b6dcfd732ef46bf58ee26d709c8968d136`
Platform implementation `f0a738f`, รวมข้อมูล main ล่าสุดใน `a02fa96b33733a8d8264813438df1838e0a8e789`, แก้ playback ใน `590c560`; upstream model/API validation code `edc565c` และ snapshot provenance `5626d7b`
Merged PR: [เว็บไซต์หลัก #1](https://github.com/Rachane16/kuan-kreng-monitoring-platform/pull/1), [upstream #1](https://github.com/Rachane16/kuan-kreng-maiac-pm25/pull/1)
การเปลี่ยนอยู่บน `codex/platform-v2`; ตรวจ SHA ล่าสุดและ CI ได้จาก PR รุ่นทดลอง Production main ยังทำงานต่อโดยไม่ถูกแทน V2

## 19. Rollback
สำรองทั้งสอง repo ไว้บน GitHub branch `codex/baseline-20261130` และ ZIP ในเครื่องที่ตรวจ CRC/SHA256 แล้ว ดู [platform-v2-rollback.md](platform-v2-rollback.md)
ถ้าจะกลับฉบับเดิม ให้สร้าง restore branch จาก baseline โดยไม่ reset/force-push main หาก deploy V2 แล้วให้หยุด workflow เขียนข้อมูล V2 ชั่วคราวและ revert commit migration ผ่าน PR โดยรักษาข้อมูลใหม่ที่ไม่เกี่ยวกับ migration ไว้ ต้องคืน schema upstream/platform ที่เข้าคู่กัน

## 20. Readiness for Rust smoke dispersion
พร้อมส่ง native hourly U/V, grid axes/orientation, run/lead/valid times, units, clipped area และ source provenance ให้ engine อื่น ยังต้องออกแบบ emission rates/injection height/vertical wind/turbulence/deposition และตรวจแบบจำลองเพิ่มเติม การปล่อยฝุ่นรายวันแบบสมมติเผาเต็มกริดไม่ใช่ emission rate จริงสำหรับการพยากรณ์ควัน

## 21. Latest UI review — nine requested refinements
ขยาย sidebar เป็น 292px บน desktop จัดปุ่มเวลาลัด 3 คอลัมน์สองแถว ตัดแถบย้อนหลังออก แต่คงปฏิทิน/ก่อนหน้า/ถัดไป/วันล่าสุด/กลับวันนี้ ลดขนาดบัตรสรุป ตัวเลข และคำอธิบายให้ได้สัดส่วน ใช้ Sarabun 400/500/600/700 ตามหน้าที่

กราฟไฟแสดงเฉพาะวันที่มีค่าจริง เปิดลมเป็นค่าเริ่มต้น (ยังเคารพ wind=0 ที่ผู้ใช้ปิดไว้) เมนู CAMS เริ่ม PM₂.₅ และไม่มี Direct/CSV บนเว็บไซต์ คลิกผืนสีเพื่อดูข้อมูลได้ และไม่ให้กล่องค่าเฉลี่ยบัง popup

ลบคำโปรยใต้ชื่อหน้าทั้งสามโหมด แสดงนาฬิกาปัจจุบันประเทศไทยแทนเวลาซิงก์ด้านบน โดยย้ายเวลาซิงก์จริงไปสถานะข้อมูล เพิ่มปุ่ม light/dark ที่บันทึกเฉพาะความชอบในเครื่อง ปรับสีแผนที่ฐานที่สว่างในโหมดมืดโดยไม่เปลี่ยนชุดข้อมูลหรือแผนที่ที่เลือก

ออกแบบแผงชั้นข้อมูลและไฟ/เชื้อเพลิงใหม่ด้วยไอคอน แถวเลือกที่ชัดเจน และจำนวนชั้นข้อมูลที่เปิด ทดสอบบน desktop 1440×1000 และ mobile 390×844 แล้ว

## 22. Production publication — completed 30 November 2026
ผู้ใช้อนุมัติให้เผยแพร่ผ่านเว็บไซต์แล้ว รวม upstream PR #1 ที่ `da31df807d472c27390a20b3e76908de429338ab` ก่อน platform PR #1 ที่ `e926cd9f7d872b904d02cd258ef2fb671c3fe89b` โดยคง branch สำรองและ ZIP เดิมไว้

- เว็บไซต์จริง: https://rachane16.github.io/kuan-kreng-monitoring-platform/
- [First upstream CAMS/GFS production refresh](https://github.com/Rachane16/kuan-kreng-maiac-pm25/actions/runs/46400990255): สำเร็จ
- [Full MAIAC/CAMS/GFS production refresh](https://github.com/Rachane16/kuan-kreng-maiac-pm25/actions/runs/46424835043): สำเร็จ รวม cache และ native GRIB 73 frames
- MAIAC รอบเต็มตรวจ 28–30 พ.ย.; สองวันแรกไม่มีเซลล์ผ่านเกณฑ์ และวันที่ 30 ยังไม่มีไฟล์ NASA ที่ตรงเงื่อนไข จึงคงสถานะไม่มีข้อมูลจริง
- [Initial platform publication](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46401117058), [subsequent scheduled sync](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46413364627) และ [final fresh-data publication](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46425352996): สำเร็จ
- รอบ 46425047303 เคยติด eventual consistency ของ Pages artifact metadata เพิ่มเวลารอ 15 วินาทีก่อน deploy ใน workflow platform และสถานี (commit `47b6fca`) แล้วรอบถัดมาผ่าน ไม่ได้เปลี่ยนโค้ดหน้าเว็บหรือผลคำนวณ
- ตรวจ HTTP 200 และ bytes ของ HTML, app.js, CSS, preference script และโลโก้บน Pages ตรงกับ Git blobs; snapshot CAMS/GFS บนเว็บไซต์ผ่าน schema validation
- Browser production: ทั้งสามโหมด, โหมดมืด, นาฬิกาไทย, desktop และ mobile 390×844; ไม่พบ console error และไม่ล้นแนวนอน
- ทดสอบปุ่ม +72 ชม. บนเว็บไซต์จริง: 3 ธ.ค. 2569 20:00 น. CAMS และลมมีข้อมูลตรงเวลาที่เลือก; แสดง PM₂.₅ เฉลี่ย 14.04 µg/m³ โดยไม่สร้างข้อมูลไฟอนาคต
- [Station publication after metadata fix](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46425353249): สำเร็จเช่นกัน
- [Production desktop](previews/production-desktop.jpg), [production mobile](previews/production-mobile.jpg)

สำเนาฉบับเดิมยังอยู่บน `codex/baseline-20261130` ทั้งสอง repository และ ZIP ที่ตรวจ SHA256 แล้ว ดูขั้นตอนกู้คืนใน [platform-v2-rollback.md](platform-v2-rollback.md)
