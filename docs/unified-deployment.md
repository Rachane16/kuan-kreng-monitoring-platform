# การเผยแพร่และอัปเดต Thailand Mode

เจ้าของอนุมัติ 13 December 2026 ให้ทดสอบ Actions, ตั้งค่าอัปเดต, merge main และเผยแพร่ โดยต้องรักษาเวอร์ชันเดิมให้ย้อนกลับได้ การอนุมัตินี้แทนเงื่อนไข local-only ของต้นแบบรอบก่อน ไม่มีการสร้างบริการ Cloud ใหม่หรือเพิ่มเพดาน billing/cache

## สำรองเวอร์ชันเดิมก่อนเปลี่ยน main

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
