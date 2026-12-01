# Phase 2C — Quasi-3D surface smoke

พัฒนาต่อจากเว็บไซต์และ Rust engine เดิม เพิ่มควันไฟที่ระดับ2เมตร หน่วยµg/m³ โดยยังเก็บมวลรวมแนวดิ่งkg/km² เส้นทางควัน ข้อมูลไฟ เชื้อเพลิง และ ledger เดิมไว้ สามารถสลับชั้นบนหน้าติดตามควันและหน้าภาพรวมได้ ไม่เพิ่มบริการ Cloud ที่มีค่าใช้จ่าย

## สถานะทางวิทยาศาสตร์

| ส่วนงาน | สถานะ |
| --- | --- |
| Gaussian แนวดิ่งสะท้อนพื้น ใช้ทุกpuff และ exact horizontal cell means | พัฒนาและผ่าน numerical/raster/geometry gates |
| H30m / sigma-z0 10m / Kz1m²/s / receptor2m | เปิดเป็นสมมติฐานทดลองที่ยังไม่สอบเทียบ ไม่ใช่ค่าตรวจวัด |
| NOAA GFS HPBL จริง / run-time-unit provenance / ข้อมูลย้อนหลัง5เหตุการณ์ | พัฒนาและทดสอบด้วยข้อมูลจริง |
| ลมหลายระดับ / dry-wet removal | ทดสอบความไวจริง; ปิดในค่าเริ่มต้น Production |
| ลมหลายระดับ H500m | บางตำแหน่งข้อมูลไม่ครอบคลุม จึงปฏิเสธและไม่เผยแพร่กรณีนั้น |
| HPBL สร้าง dynamic lid / entrainment / stability-dependent Kz | ยังไม่เปิดใช้; HPBL เป็น diagnostic ในรุ่นนี้ |
| การตรวจสอบกับสถานีและภาพควัน / HYSPLIT / forecast skill | จัดเตรียมข้อมูลคู่สถานีจริง; ยังไม่ผ่าน observational validation |

ผลเป็นควันเฉพาะไฟที่แบบจำลองรับเข้า ไม่ใช่PM2.5รวม ไม่ใช่AQI และไม่บวกกับCAMS/MAIAC/AirThaiอัตโนมัติ ข้อมูลไฟที่ไม่ครบยังแสดงpartial ไม่แปลงเป็นอากาศสะอาด

## หลักฐานและผลทดสอบ

รายละเอียดสมการและข้อจำกัดอยู่ใน [SMOKE_MODEL.md](SMOKE_MODEL.md), โครงสร้างข้อมูลใน [SMOKE_DATA_CONTRACT.md](SMOKE_DATA_CONTRACT.md), วิธีตรวจสอบใน [SMOKE_VALIDATION.md](SMOKE_VALIDATION.md), automation/สำรอง/กู้คืนใน [SMOKE_OPERATIONS.md](SMOKE_OPERATIONS.md)

กรณี8กันยายน2569 เวลา19:00น. ใช้GFSเดิม5กันยายน00UTC ให้1346puffs และมวลปล่อย16854.8460596kg มวลในอากาศ16558.2319698kg ออกนอกโดเมน296.6140898kg ตรงPhase2B รันซ้ำโดยcheckpointไม่เปลี่ยน การคำนวณแนวดิ่งไม่แก้ไขมวลต้นทาง ค่าพื้นสูงสุด489.1726176µg/m³ เป็นผลของสมมติฐานทดลอง ไม่ใช่ผลตรวจวัด

ชุดทดสอบความไว20กรณีผ่าน19กรณีและปฏิเสธH500หลายระดับอย่างชัดเจน รวมการพยากรณ์24/72ชั่วโมงโดยตัดแหล่งไฟที่ได้มาหลังเวลาเริ่มพยากรณ์ออก ผลย้อนหลังสาธารณะ5เหตุการณ์ยังระบุว่าเป็นretrospective reconstruction ไม่ใช่คะแนนความแม่นยำพยากรณ์

ผลตรวจทุกเฟรม แหล่งข้อมูลเดิม ขนาดเว็บไซต์ benchmarkแต่ละระบบปฏิบัติการ ลิงก์CI Commit/Deployment และภาพหน้าจอจริงบันทึกใน [phase2c-evidence.json](phase2c-evidence.json) และ [phase2c-data-audit.json](phase2c-data-audit.json) ค่าใน [phase2c-station-pairing.csv](phase2c-station-pairing.csv) ใช้เตรียมตรวจสอบเท่านั้น เพราะ model instantaneous กับสถานีเฉลี่ยรายชั่วโมงยังมีช่วงเวลาต่างกันและยังไม่ได้แยกฝุ่นพื้นหลัง จึงไม่รายงานRMSEปลอม

รอบทดสอบปัจจุบันจริงจากNOMADS (ไม่มีไฟรับเข้าและsource partial) ให้72ชั่วโมง: cold141.02วินาที warm4.35วินาที โดยcheckpointเหมือนเดิม ไม่ถือเป็นหลักฐานความแม่นยำหรือการรับรองเวลาสำเร็จทุกครั้ง รายละเอียดเวลาของRust, Python, downloaded bytes และRSSอยู่ในbenchmark โดยแยกเวลาnetwork/setup/deploymentออกจากcomputeอย่างชัดเจน

สำรองเว็บไซต์ก่อนPhase2Cและสถานะเครื่องคำนวณไว้บนสองbranchใน [คู่มือกู้คืน](SMOKE_OPERATIONS.md) และเก็บผลPhase2Bเดิมแต่ละเหตุการณ์ไว้ครบ

## เผยแพร่และตรวจบนเว็บไซต์จริง

รวม [PR #5](https://github.com/Rachane16/kuan-kreng-monitoring-platform/pull/5) เข้า main ด้วย merge commit `1d0f2784438c40288f3a09afbc22f7342f958413` หลัง [CI รุ่นสุดท้าย](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46582074273) ผ่านทั้ง Windows/Linux (147 tests ต่อระบบ พร้อม20กรณีข้อมูลจริง:19ผ่านและH500ถูกปฏิเสธอย่างปลอดภัย)

[เปิดผล8กันยายน เวลา19:00น.](https://rachane16.github.io/kuan-kreng-monitoring-platform/?smoke_case=september-6-9&smoke_at=2026-09-08T12%3A00%3A00Z#smoke) — ชั้นพื้น2เมตรเปิดได้จริง สลับkg/km²ได้ popupเป็นช่วง37.5–75µg/m³ ไม่อ้างเป็นค่าตรวจวัดจุด ตรวจหน้าภาพรวม โทรศัพท์390×844 โหมดสว่าง/มืด และตัวเลือกเวลา24/48/72ชั่วโมงแล้ว ไม่มีconsole errorที่พบ

[เผยแพร่ smoke รอบแรก](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46583022152), [เผยแพร่ platform](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46583022153), และ [ทดสอบเริ่มต่อบนproduction](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46583652406) สำเร็จทั้งหมด ยืนยันv3→v4ของโหมดแนวราบและstateQuasi3Dแยกกัน รันซ้ำในชั่วโมงเดิมแล้วcheckpointQuasi3Dเหมือนเดิม (`85aaf1af621aa06bc066b7e9552a5ab6366df3d5565b7a6a79c721e5ce18e644`) สถานการณ์ปัจจุบันมีsource partialและไม่มีpuff จึงไม่ตีความเป็นอากาศสะอาด

ตรวจHTTPของmanifestและvector0/48/72hทุกเหตุการณ์ (current0/24/72h) และเทียบchecksumข้อมูลย้อนหลังกับGit ผลตรวจ365เฟรมเต็มอยู่ในdata audit เอกสารรายงานและการลดartifactเป็นการเก็บหลักฐานหลังเผยแพร่ ไม่เปลี่ยนสมการหรือผลวิทยาศาสตร์

เก็บผลPhase2BเดิมและQuasi3Dล่าสุดไว้บนPages ขนาดเว็บก่อนlive update440,956,237bytes ลดartifactสำเนาชั่วคราวที่สร้างในงานนี้3,438,736,617bytesหลังเก็บข้อมูลและbenchmarkในGitแล้ว รายละเอียดขีดจำกัดยังใช้ตามGitHub ไม่มีการสร้างบริการCloudแบบเสียเงินเพิ่ม

![หน้าติดตามควันบนproduction](previews/phase2c-production-desktop.jpg)

![โทรศัพท์](previews/phase2c-production-mobile.jpg)
