# TeaManager — پنل اختصاصی مدیریت بات و سرور TeaSpeak

**TeaManager** یک پنل تحت وب مدرن، سریع و داکرایز شده (الهام‌گرفته از TS6 Manager) است که به‌طور اختصاصی برای **TeaSpeak** طراحی شده و از هر دو پروتکل **TeaSpeak Native ServerQuery (`10101` / `10011`)** و **WebQuery API Key (`x-api-key`)** به‌صورت همزمان (Hybrid) پشتیبانی می‌کند.

## امکانات کلیدی

- **Bot Manager (مدیریت بات‌ها):** ساخت، شروع، توقف و مانیتورینگ زنده چندین بات همزمان با لاگ لحظه‌ای روی WebSocket.
- **بات ساعت و تاریخ روی نام کانال (Clock Bot):** تقویم **شمسی (Jalali)** و **میلادی (Gregorian)**، اعداد فارسی/انگلیسی، منطقه زمانی `Asia/Tehran` و مکانیزم ضد-فلاد.
- **بات شمارشگر آنلاین (Count Bot):** شمارش کاربران آنلاین، ظرفیت سرور، استاف آنلاین و کاربران کانال مشخص.
- **استودیو موزیک‌بات و Auto-DJ:** کنترل موزیک‌بات بومی TeaSpeak (`.mbot` و `musicbotcreate`)، مدیریت پلی‌لیست‌ها (YouTube / Radio / MP3)، توقف خودکار در کانال خالی و دستورات چت.
- **مدیریت چنل‌ها و کاربران + API Key:** درخت چنل‌ها، Poke/Kick، ساخت `apikeyadd` روی TeaSpeak و کلید API اختصاصی پنل.

---

## دیپلوی روی Altare (altare.gg) — دو روش

این پروژه کاملاً با محدودیت‌ها و ساختار **Altare** (تک‌پورت، بدون نیاز به `docker-compose`، پشتیبانی از پوشه دیتای دائمی و `PORT` داینامیک) هماهنگ شده است:

### روش ۱: استقرار به عنوان Docker App (پیشنهادی)
1. پروژه را در یک مخزن GitHub پوش کنید تا GitHub Actions ایمیج `ghcr.io/<USERNAME>/<REPO>:latest` (`linux/amd64`) را بسازد (یا در Altare مستقیم از `Dockerfile` روت بیلد بگیرید).
2. در پنل **Altare** یک **Docker App** بسازید و ایمیج بالا (یا مخزن GitHub) را متصل کنید.
3. پورت سرویس را **`3000`** تنظیم کنید (یا متغیر `PORT` را با پورت سرویس ست کنید).
4. برای ذخیره دائمی دیتابیس و بات‌ها، **Data Folder** را روی مسیر **`/app/data`** مونت کنید.
5. متغیرهای محیطی زیر را در Altare اضافه کنید:
   - `JWT_SECRET`: یک رشته تصادفی امن
   - `ENCRYPTION_KEY`: یک رشته ۳۲ کاراکتری امن
   - `ADMIN_USERNAME`: `admin`
   - `ADMIN_PASSWORD`: رمز عبور دلخواه شما
   - `TZ`: `Asia/Tehran`

### روش ۲: استقرار به عنوان Node.js App (مستقیم از GitHub بدون Docker)
1. در Altare یک **Node.js App** بسازید و مخزن GitHub را انتخاب کنید.
2. تنظیمات بیلد و اجرا:
   - **Build Command:** `npm run build`
   - **Start Command:** `npm start`
   - **Data Folder / DB_PATH:** مسیر `DB_PATH=/app/data/teamanager.db`
3. پس از بالا آمدن پنل، از آدرس HTTPS اختصاصی Altare وارد پنل شوید و در بخش **تنظیمات و API Key** آدرس سرور TeaSpeak (IP خارجی سرور تی‌اسپیک + پورت `10101` یا `WebQuery URL`) را وارد کنید.

---

## راه‌اندازی روی سرور شخصی با Docker Compose

```bash
cp .env.example .env
docker compose up -d --build
```
برای اجرای همزمان سرور TeaSpeak در کنار پنل:
```bash
docker compose --profile with-teaspeak up -d --build
```
