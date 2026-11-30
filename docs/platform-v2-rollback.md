# ฉบับเดิมก่อนพัฒนา Platform V2 — 30 พฤศจิกายน 2569

ผู้ใช้อนุมัติเผยแพร่ V2 แล้วเมื่อ 30 พฤศจิกายน 2569 และ V2 อยู่บน main ของทั้งสอง repository
branch `codex/platform-v2` เก็บประวัติการพัฒนา ส่วน `codex/baseline-20261130` และ ZIP เก็บฉบับเดิมก่อน migration

| Repository | Baseline commit | Branch สำรอง | ZIP |
| --- | --- | --- | --- |
| kuan-kreng-monitoring-platform | d8ecb15fef28e518ac1654a56686b3128e7f93ea | codex/baseline-20261130 | monitoring-platform-d8ecb15.zip |
| kuan-kreng-maiac-pm25 | 919e75b6dcfd732ef46bf58ee26d709c8968d136 | codex/baseline-20261130 | maiac-upstream-919e75b.zip |

ZIP เก็บ source และข้อมูลที่ติดตามด้วย Git ณ baseline รวมฟอนต์และโมเดลที่เข้ารหัส
ไม่รวม secret, โมเดลที่ถอดรหัส, cache และไฟล์ untracked; จึงต้องคง GitHub Secrets เดิมไว้
production workflow เขียนข้อมูลบน main; branch baseline และ ZIP ไม่ถูกเขียนทับโดย workflow

สำรอง branch บน GitHub สำเร็จแล้ว:

- https://github.com/Rachane16/kuan-kreng-monitoring-platform/tree/codex/baseline-20261130
- https://github.com/Rachane16/kuan-kreng-maiac-pm25/tree/codex/baseline-20261130

การสร้าง branch สำรองไม่ trigger production deployment ของ workflow ที่ตรวจไว้

## เปิดฉบับเดิมแยกจากงานใหม่

แตก ZIP ลงโฟลเดอร์ใหม่ด้วย Expand-Archive เช่น

```powershell
Expand-Archive -LiteralPath 'D:\LAB Emission\outputs\platform-v2-baseline-20261130\monitoring-platform-d8ecb15.zip' -DestinationPath 'D:\LAB Emission\platform-original-preview'
python -m http.server 8767 --directory 'D:\LAB Emission\platform-original-preview\web'
```

เปิด http://localhost:8767 และใช้พอร์ตอื่นสำหรับ V2
หากไม่ต้องการแตก ZIP สามารถดู source ผ่าน `git show <baseline>:<path>` ได้

## กลับไปพัฒนาจากฉบับเดิม

เก็บและ commit งาน V2 ก่อน แล้วสร้าง branch ใหม่จาก baseline โดยไม่ใช้ reset --hard หรือ force push:

```powershell
git -C 'D:\LAB Emission\kuan-kreng-monitoring-platform' switch -c codex/restore-original codex/baseline-20261130
git -C 'D:\LAB Emission\maiac-upstream' switch -c codex/restore-original codex/baseline-20261130
```

คำสั่งนี้ยังไม่เปลี่ยนเว็บไซต์ที่เผยแพร่ เมื่อต้องย้อนกลับจาก V2 ที่ deploy แล้ว ให้หยุด workflow เขียนข้อมูล V2 ชั่วคราว
ตรวจ commit ที่ merge แล้วใช้ revert เฉพาะ commit ของ V2 ผ่าน PR ตรวจ regression และเผยแพร่ใหม่
อย่า reset main กลับ baseline เพราะจะลบประวัติและอาจทำให้ข้อมูลที่อัปเดตภายหลังหายไป
ในกรณีต้องคืน snapshot เดิม ให้คืนทั้ง upstream และ platform ที่เข้าคู่กัน ไม่ผสม schema ต่างรุ่น

## SHA256 ของ ZIP

```text
525E91C658B9B84B1DE1F41B835C685BCFCE37A91C01A23C901ACFBE5EA7BD99  maiac-upstream-919e75b.zip
E8ED294B0770BED21F5DC7B6A482BBCE6757AE17B6C4354998E3051AFBCC2B89  monitoring-platform-d8ecb15.zip
```

ตรวจด้วย `Get-FileHash -Algorithm SHA256` ก่อนกู้คืน
