# تشغيل خادم إشعارات وصالك في الخلفية (Web Push / VAPID)

هذا المجلد يحتوي على **خادم إشعارات حقيقي جاهز** يرسل إشعارات الصلاة والأذكار لهاتفك **حتى لو التطبيق مغلق تماماً**.

## أسرع طريقة للنشر المجاني (Render أو Railway)

### 1. عبر Render.com (مجاني وسهل)
1. ارفع مجلد `push-server` على حسابك في GitHub (أو ارفع المشروع كامل واختر `Root Directory: push-server`).
2. في **Render** اضغط **New → Web Service** واختر المستودع.
3. الإعدادات:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
4. (موصى به) أضف متغيرات البيئة التالية من أمر `npm run gen-keys`:
   - `VAPID_PUBLIC_KEY`
   - `VAPID_PRIVATE_KEY`
   - `VAPID_SUBJECT` (مثال: `mailto:you@example.com`)
5. بعد النشر، انسخ رابط السيرفر مثل:
   `https://wesalak-push.onrender.com`

### 2. الربط داخل تطبيق وصالك
1. افتح تطبيق **وصالك** → **الإعدادات**.
2. انزل لقسم **«خادم إشعارات الخلفية (Web Push)»**.
3. الصق رابط السيرفر واضغط **«ربط وتفعيل الإشعارات»**.
4. اضغط **«اختبار إشعار حقيقي»** للتأكد من وصول الإشعار فورياً بشعار وصالك.

### ملاحظة التشغيل المحلي للتجربة
```bash
cd push-server
npm install
npm start
```
سيعمل الخادم على `http://localhost:3000`.
