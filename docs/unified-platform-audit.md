# Phase00 audit

ตรวจสอง checkout ที่อ้างถึง: `D:\LAB website\kuan-kreng-monitoring-platform` มี main เก่า17f608c ขาด wind/forecast/smoke/Rust จึงไม่ใช้แทน Phase2C ที่พัฒนาต่อใน `D:\LAB Emission\kuan-kreng-monitoring-platform` ทั้งคู่ remoteเดียวกัน ดึง remote main ล่าสุด03eddcc(12Dec2026) และตรวจว่า c25bedf Phase2C เป็น ancestor ก่อนสร้าง branchทดลองใหม่ ไม่มีงานเดิมค้างก่อน baseline

Baseline: Node57ผ่าน; Python44ผ่าน(1integrationfixture skipเมื่อไม่ตั้ง cross-language fixture); Rust46ผ่าน ไม่มี existing failure ของชุดที่รัน Logจริง `.private/unified/baseline-{node,python,rust}.txt` ชุด Python สร้าง UI derived files ระหว่างทดสอบ จึงคืนเฉพาะไฟล์ generated เหล่านั้นก่อน implementation ไม่มีการคืน source/user edits

Existing: Leaflet/MapLibre basemap drawer, validated U/V/hourly interpolation, phase2C Rust Gaussian/ledger, pinned upstream snapshots, AirThai/IDW, original equations, five historical smoke episodes, current/manual/scheduled workflows. Reuse ไม่ดาวน์โหลดข้อมูล KK หรือลมย้อนหลังเดิมซ้ำเพื่อ national

Restore: CAMS direct PM2.5 อยู่ใน upstream `cams/open_meteo.py` แต่ถูกซ่อนจากเมนู ไม่ใช้ ET กับ direct. ET artifactเดิม `Extra_Trees_model.pkl.aesgcm` featureเดียว `AOD 0.47`, sklearn1.4.x; พบสำเนาเจ้าของที่ `D:\LAB AODPM2.5\models` และใช้ DPAPI-protected config เดิมถอดรหัสไว้เฉพาะ ignored private directory ไม่เผย key/plain model

Extend: upstream CAMS จำกัด30native cellsและพื้นที่UTM47 จึงต้องมี national batching/geodesic area. MAIAC เดิม NASA HDF4 รักษาเฉพาะควนเคร็งตามการแก้ scope ล่าสุด ไม่มี national MAIAC adapter/output ในต้นแบบที่ส่งมอบ การลอง Earth Engine ระหว่าง audit สำเร็จแต่เก็บผลทดลองไว้ private ไม่เผยแพร่. FIRMS ใช้ regional official CSV catalogแบบไม่ใช้key และเก็บเวลา/FRP/confidenceก่อน clip ADM0; ไม่เรียก fuel model สำหรับไทย

Boundary: SHP/SHX/DBF/PRJ ครบ, WGS84 geographic, MultiPolygon1feature valid, bounds97.3438072,5.612851,105.636812,20.4648337. เก็บ original unmodified และ full/simplified WGS84 outputs ห้ามสร้างจังหวัด

GFAS: ADS configมีอยู่และเชื่อมต่อ catalogueได้จริง licence CC-BY revision1 ยอมรับไว้แล้ว ตาม formปัจจุบันมี hourly/daily ตั้งแต่2026(version1.4.2),0.1°; ส่ง small request PM2.5หนึ่งชั่วโมงด้วย fieldชื่อจริงและไม่ใส่ area ที่ form ไม่รองรับ ต้องตรวจ GRIB units/intervalก่อนใช้ ไม่ถือว่า submission=downloadสำเร็จ
