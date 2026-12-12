# การเผยแพร่และอัปเดต Thailand Mode

เจ้าของอนุมัติ 13 December 2026 ให้ทดสอบ Actions, ตั้งค่าอัปเดต, merge main และเผยแพร่ โดยต้องรักษาเวอร์ชันเดิมให้ย้อนกลับได้ การอนุมัตินี้แทนเงื่อนไข local-only ของต้นแบบรอบก่อน ไม่มีการสร้างบริการ Cloud ใหม่หรือเพิ่มเพดาน billing/cache

## สำรองเวอร์ชันเดิมก่อนเปลี่ยน main

- `codex/main-before-release-20261213`: d52c80751c50e075707b0c7a1ca9b04dc46a726b — main ล่าสุดก่อน merge รวม station history ที่อัปเดตระหว่างทดสอบ
- `codex/before-unified-thailand-20261213`: 03eddcc2017728b2b6d88c1e53385dac1edf16a4 — code/data เว็บไซต์เดิมครบ
- `codex/smoke-state-before-unified-20261213`: 47cec4c64ae9d22ed887ad9408bdfeb20ae6c9d7 — durable KK checkpoint เดิม
- Branch/ประวัติ Phase2C และห้า historical episodes เดิมยังอยู่ ไม่มี force push

## Data automation

`unified-data.yml` รับจริง CAMS550/Direct,original ET,FIRMS,GFASdaily และnativeGFS U10/V10/HPBL โดยใช้ Rust เดิม ทุก3ชั่วโมง (UTC `23 */3 * * *`) มี gate `THAILAND_REFRESH_ENABLED` เปิดหลัง manual integration สองรอบผ่านเท่านั้น เรียก manual ได้ด้วย

Secrets: `UNIFIED_MODEL_DECRYPT_KEY_B64` ถอดรหัส original encrypted model ที่ตรวจSHAทั้ง ciphertext/plaintext; `UNIFIED_ADS_CONFIG` ใช้ ADS account/licence เดิม ตั้งค่าใน GitHub Secrets แบบ sealed-box ไม่มี plain model/config ใน Git,Pages,artifacts หรือcache ลบ ephemeral files เมื่อjobจบ

แต่ละ source ตรวจครบก่อนเปลี่ยน snapshot ล้มเหลวคง last-good; quantitative smoke ต้องผ่านทุก raster/mass/geometry/receptor/unit gate ไม่ใช้ FIRMS เป็นมวล ไม่สร้าง future flux ไม่บวกกับ ambient smoke เป็น latest observed GFAS24h source window เท่านั้น ไม่ใช่ cumulative smoke จากทุกวันก่อนหน้า มี checkpoint แยกตาม source-window SHA ไม่ทับ KK ledger

National live wind กับ smoke pinned weather แยก pointers: เปลี่ยน live run ไม่เปลี่ยนลมของผลควันเก่า JSON axes canonicalization รองรับการต่อ cached hours กับ fresh GRIB โดยไม่เปลี่ยนค่าหรือ row order

## LKG และ retention

ไม่ commit changing GRIB/raster/publication ทุก3ชั่วโมงลง Git National public/checkpoint ใช้ checksummed independent Actions artifacts ผลใหม่+ผลสำเร็จก่อนหน้าเป็นrollback pair cacheเก็บเฉพาะweather4runs/GFAS3dates ไม่เก็บplaintext model/config. Publicnamespace90MiB/responseartifact110MiB/expanded180MiB; source5000/puff150000/raster1.5million software budgets คง explicit fail/LKG เมื่อเกิน

ทุก publisher เดิม (platform,stations,smoke,hindcast) hydrate national artifactล่าสุดที่ main run สำเร็จและตรวจ SHA ก่อนส่ง Pages จึงไม่เผย national snapshot เก่าทับผลใหม่ ทุก publisher ใช้ publication lock เดิมร่วมกัน ไม่ทำข้อมูล KK หาย

หลัง Pages deploy สำเร็จลบเฉพาะ consumed transport artifacts ชื่อ github-pages ที่มาจาก workflows ที่กำหนด งานที่ยังเผยแพร่ค้างไม่ถูกลบ ไม่ลบ Git backups, historical datasets,scientific evidence หรือ checkpoints ของ KK เก็บ small evidence/logs ตามเดิม

## ทดสอบและคืนเวอร์ชัน

Manual integration ใช้ existing validate_v2 workflow บน branch พร้อม reusable national job ไม่ deployจากbranch. ตรวจซอฟต์แวร์,ดึงข้อมูลจริง,build/run Rust,surface gates,checkpoint/public artifact. เมื่อสองรอบล่าสุดผ่านจึง mark PRพร้อม,merge,publish main และเปิด schedule

กรณีต้องคืนเว็บเดิม: ปิดตัวแปร THAILAND_REFRESH_ENABLED แล้ว revert integration merge commit (git revert -m1 <merge SHA>) ผ่าน review/commitปกติและรัน platform publisher สำรอง code/data ชี้ branchด้านบน ไม่ reset/forcepush และไม่เขียนทับ live KK checkpoint อัตโนมัติ หากต้องคืน KK checkpoint ให้เลือก backup branchแยกแล้วตรวจ SHA ก่อนใช้งาน

ข้อจำกัดคงเดิม: ETเป็นspatial/wavelengthtransferที่เจ้าของยอมรับ ไม่มีretraining/calibration; PM1/PM0.1ใช้สมการเดิม; MAIACเฉพาะควนเคร็ง; national source histories มีเท่าที่รับจริง ไม่มีfakebackfill; smoke instantaneous5km/2m ไม่ใช่ AQI หรือ ambienttotal. Scheduled Actions อาจเริ่มช้าตาม GitHub queue จึงรายงาน valid/retrieval/source-window timestamps จริง

## ผลทดสอบ release จริง — 13 ธันวาคม 2569

[PR #6](https://github.com/Rachane16/kuan-kreng-monitoring-platform/pull/6) merge แล้วที่ `70cc2f55f9259e6e432b2aa8ceafd853d0fc28de` โดย feature head ที่ทดสอบคือ `b0b2705c6eaa97db5740197278f635ce1ae863e0` ไม่มี force push

Manual integration สองรอบบน head เดียวกันผ่านครบ: [รอบแรก](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/49005527407), [รอบยืนยัน](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/49005530368). CAMS,FIRMS,GFAS,GFS และ smoke อัปเดตจากข้อมูลจริงครบทั้งสองรอบ รวมการถอดรหัส original model, สร้าง public snapshot และ checkpoint. Python 57 tests: 56 ผ่าน,1 optional fixture skip; Node 63 ผ่าน; Rust 49 ผ่าน

ผล smoke ทั้งสองรอบมี 814 GFAS source events,73 frames,110189 active puffs และผ่าน surface/raster/mass gates ทุก frame. มวลปล่อย 423467.96424864116 kg, residual 3.1961462809704244e-8 kg. ผลเท่ากันเมื่อใช้แหล่งข้อมูลและเวลาเดียวกัน Public artifact 53.39 MiB / checkpoint 54.66 MiB

ระหว่างทดสอบพบและแก้สองปัญหาจริง: cached JSON axes เป็น list แต่ GRIB ใหม่เป็น tuple ทำให้ต่อชั่วโมงลมไม่ได้; inventory ตรวจ absolute parent `.private` ของ staging แทน relative publication path. เพิ่ม regression tests และรันทดสอบใหม่จนสองรอบผ่าน ไม่ลด surface gates หรือสร้างข้อมูลทดแทน

## Production และตารางอัปเดต — ตรวจเสร็จแล้ว

- [Production รอบแรก](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/49007056063): refresh + Pages deploy สำเร็จ ทุก source `updated`
- [Production รอบต่อเนื่อง](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/49008320823): restore public artifact และ checkpoint จากรอบแรกสำเร็จ แล้ว refresh + deploy สำเร็จ ทุก source `updated` อีกครั้ง
- NOW ทั้งสอง production runs ตรง 13 ธันวาคม 2569 01:00 น. ไทย: 109881 active puffs, released423467.96424864116 kg, residual3.255627234466374e-8 kg เท่ากัน ไม่มีการเพิ่มมวลซ้ำจากการ restore
- [ตัวเผยแพร่เดิม](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/49008661892) ผ่าน Python/Node tests และ hydrate national artifact `16631272341` ก่อน Pages deploy สำเร็จ ยืนยันว่า publisher เดิมไม่เผยแพร่ข้อมูลประเทศไทยเก่าทับชุดล่าสุด
- เปิด `THAILAND_REFRESH_ENABLED=true` และตรวจ readback แล้ว Workflow state `active`; cron UTC `23 */3 * * *` ตรงเวลาไทย 01:23,04:23,07:23,10:23,13:23,16:23,19:23,22:23 เป้าหมายทุก3ชั่วโมง ไม่อ้างว่าได้รอ scheduled trigger รอบอนาคตแล้ว
- [เว็บไซต์จริง](https://rachane16.github.io/kuan-kreng-monitoring-platform/) ตรวจหลัง publisher เดิมจบ: national publication run `49008320823`,ทั้ง5 source `updated`,concentration available,315 files/53.34MiB ตรวจ SHA/ขนาดไฟล์สถานะ,CAMS,fire index,wind index,smoke manifest และ surface ตัวอย่างรวมf072ตรงกับ inventory ที่ประกาศ
- เว็บจริงทดสอบหน้าเลือกพื้นที่,KKเดิม,smoke NOW/+72h,provenance และไม่มี console error ในหน้าที่ตรวจ ผล NOW138.83µg/m³ และ+72h77.96µg/m³ เป็น **maximum ในโดเมน SEA** ไม่ใช่ค่าเฉลี่ยประเทศไทยหรือambienttotal
- แก้และเผยแพร่ UI commit `1f289e668d4c3991070ab646a0cff8db31ecd43c` ให้เมนูและsliderตรงกับเวลาที่เลือก ตรวจจริง `+72 → ชุดล่าสุด → +1ชั่วโมง` พร้อม Node63 tests ผ่านอีกครั้ง ไม่เปลี่ยนข้อมูลหรือฟิสิกส์
- เก็บ national public/checkpoint อย่างละ2 artifacts (current+predecessor); ลบเฉพาะ temporary previews4ชิ้นและ consumed Pages transports ไม่มีการลบ Git rollback,KK checkpoint หรือ historical/science evidence

ภาพ Production: `docs/screenshots/production-mode-selection.jpg`, `production-kuankreng.jpg`, `production-thailand-page.jpg`, `production-thailand-smoke-now.jpg`, `production-thailand-smoke-72h.jpg`. ภาพเหล่านี้มาจากเว็บไซต์จริง Mobile375pxไม่มีhorizontaloverflowเป็นผล local prototype ที่บันทึกก่อนหน้า; production capture รอบนี้วัดจริง1112px จึงไม่อ้างว่าเป็นการทดสอบมือถือใหม่
