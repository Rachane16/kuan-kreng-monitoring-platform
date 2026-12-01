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
