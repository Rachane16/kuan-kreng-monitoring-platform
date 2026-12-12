# ความคืบหน้า Unified prototype — 12 December 2026

อัปเดต13Dec2026: merge PR6 ที่70cc2f5 และเผยแพร่จริงสำเร็จแล้ว Manual integration2รอบ,Production2รอบ และpublisherเดิมหลังmergeผ่านครบ เปิดอัปเดตประเทศไทยทุก3ชั่วโมง พร้อมสำรองmainและKKcheckpointเดิม ผลทดสอบ/Actions/ภาพProduction/วิธีย้อนกลับอยู่ใน [unified-deployment.md](unified-deployment.md) รายงาน12Decด้านล่างเป็นประวัติต้นแบบก่อนเผยแพร่

Local branch `codex/unified-thailand-monitoring-v1` ต่อจาก remote main03eddcc ไม่มี push/merge/deploy. เจ้าของยืนยันล่าสุด: MAIAC เฉพาะ KK, Thailandใช้ CAMS550→ET เดิมโดยไม่แปลง469

|Phase|สถานะ|สิ่งที่ทำ/หลักฐาน|
|---|---|---|
|00 audit/baseline/ADM0|DONE|ตรวจสองcheckout,baseline Node57/Python44(1skip)/Rust46; full+simple boundaryจริง|
|01 shared wind|DONE|particle trails/fallback/controls/lifecycle; strictAOI/time selector, native GFS2runsจริง|
|02 dual mode|DONE|หน้าเลือกพื้นที่, domain controllerแยก,sharedLeaflet/basemaps/wind/equations; KK legacylinksยังเข้าเดิม|
|03 national air|DONE|CAMS368cells/97frames; AOD550,originalET,directแยก; model private ไม่มีretrain|
|04 national fire|DONE|FIRMS15,262 regional/4,401national/8Thaidates;futurefilter/point-in-polygon/dedup|
|05 trajectories|DONE|Rustmassless3,523sources,73frames,128displaypaths,sharedsame-runwind|
|06 GFAS access/adapter|DONE|actualhourly+dailyADSdownloads; flux×geodesicarea×interval,814positivecells/423,467.964kg|
|07 surface smoke|DONE|Rust73framesผ่าน mass residual2.98e−8kg,5kmgrid; surfaceexclusivegeometry/raster/ledger/2m/units gates ผ่านครบ73เฟรม แสดงจริงในbrowser|
|08 automation|PARTIAL|manual-onlyworkflow+isolatedrealdata probe+resumableGFAS/cache/budgets; ยังไม่ push/rerunGitHub/scheduleตามข้อกำหนด|
|09 integration|DONE|Node63ผ่าน; Python51tests=50pass1skip; Rust49ผ่านรวมtestกริด5km; desktop/mobile/NoData/time/products/windcontrols/KKและGFASNOW/+72hตรวจจริง มีภาพในdocs/screenshots|

ความหมาย: DONE เฉพาะ functional/software checks ไม่ได้หมายถึง scientific validation. ไม่มี external model comparison, calibration หรือ paid cloud ใหม่

การทดสอบจริง: เปิดlocal HTTP18951, mode selector, ET16.67µg/m³ vs Direct13.93µg/m³ ณ12Dec16UTC แยกถูกต้อง; PM1=12.63ตัวอย่างเวลา15UTC; AODไม่มีหน่วย/ปิดparticle-size selector; selected1Dec12Thaiทุกแหล่งเป็นNoDataไม่ยืม12Dec; มือถือ390×844ไม่มีhorizontaloverflow (client375/scroll375); canvasหนึ่งชุดต่อmode; pause/resume และ arrowfallback ผ่าน ข้อผิดพลาด lexicalrenderระหว่างปรับtimelineแก้แล้วและตรวจเปลี่ยนเวลาซ้ำผ่าน

KK browserตรวจ: MAIAC/CAMS, peat/fuels,stations/IDW,old charts/smoke UIยังอยู่ ไม่มีเปลี่ยนdataKK. Pythonregressionสร้างderivedUIระหว่างtest จึงคืนเฉพาะweb/data/ui ที่generated ไม่แตะsource/userงานเดิม

Known limitations: มี GFSarchiveสองrun/GFASหนึ่งวัน/recentFIRMS8days เท่านั้น ไม่มีbackfillสมมติทั้งประเทศ; coarseCAMS/transferETยังexperimental;5kmcellmeanไม่ใช่pointmeasurement; surfaceไม่ใช่AQIและไม่บวกambient;128representativepaths; workflowsยังไม่runบนGitHubก่อนownerreview Pythonหนึ่งskipเป็นcross-languagecontourfixtureเมื่อไม่ตั้งintegrationfixture ไม่ใช่failure

Final actual smoke: Rust130.361s + exact-native-WGS84 surface postprocessing33.063s ตรวจทุกframe ทั้งledger/rasterintegral/units/receptor/topology เก็บcolumnrasters privateไม่ส่งcolumncontoursที่ไม่ได้ใช้ ไม่มีการลดจุด/สร้างbuffer/เปลี่ยนค่าราสเตอร์เพื่อเร่งงาน NOW maximum157.73µg/m³เป็นสูงสุดในโดเมนSEA ไม่ใช่ค่าประเทศไทยทั้งประเทศหรือambienttotal ScreenshotNOWและ+72hอยู่docs/screenshots

ขนาดที่วัด: publicThailand29.84MiB รวมทุก73framesแบบlazyโหลด; raw/cache/GRIB/fullrasters/checkpoints private1446.51MiB ยังไม่ทำrollingnationalhistoryอัตโนมัติ จึงไม่เปิดschedule มีsourcepoint/puff/raster/request/responsebudgets และlocalLKG; ก่อนใช้งานต่อเนื่องต้องกำหนดretentionของprivate stagingและทดสอบCImanualจริง

ภาพหลักฐาน: `docs/screenshots/mode-selection.jpg`, `thailand-overview.jpg`, `thailand-smoke-now.jpg`, `thailand-smoke-72h.jpg`, `thailand-mobile.jpg`, `kuankreng-preserved.jpg` (local preview ไม่ใช่production)

เจ้าของไม่ต้องส่ง key ในแชตเพิ่มเติมสำหรับต้นแบบ local. ก่อนเปิดautomationจริงต้องตัดสินใจจัดเก็บmodel/ADSconfigในsecretที่อนุญาตและทดสอบmanualworkflowสองครั้ง โดยยังไม่เปิดscheduleเอง

เปิดทดสอบซ้ำใน PowerShell จากrepo: `powershell -File scripts/preview_unified.ps1` แล้วเปิด http://127.0.0.1:18951/ หยุดCtrl+C คำสั่งไม่เผยแพร่

Rollback/review: sourceKK/data/checkpointsอยู่เดิม mainไม่ได้ขยับและมีbaselinecommit03eddcc. ให้ตรวจlocalbranch/screenshotก่อน หากอนุมัติภายหลังจึงทำreviewPR/diff →manualActionsบนbranch→backupremotePages/currentstate→merge/deployที่ชัดเจน ไม่ใช้forcepush เปลี่ยนกลับbaselineได้ด้วยrevertเฉพาะintegrationcommits ไม่ลบcheckpoint
