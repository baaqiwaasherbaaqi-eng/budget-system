

```markdown
# پروژه: سامانه بودجه شهرداری

## تاریخ آخرین آپدیت: 1405/10/08

## وضعیت: بخش ۷ (اشخاص) ✅ + بخش ۸ (Permission) ✅ + ایمپورت اکسل ✅ + Drag & Drop ✅ + جستجو و فیلتر سطح ✅ + Ctrl+S ✅ + نرخ‌های اقتصادی ✅ + ارتباطات طبقه‌بندی اقتصادی ✅ + **ماژول املاک ✅** + **Refactor ماژولار ✅**


## کارهای انجام شده:
- [x] فاز ۰ تا ۱۸
- [x] بازطراحی بخش ۲ (طبقه‌بندی سازمانی)
- [x] بازطراحی بخش ۴ (طبقه‌بندی اقتصادی)
- [x] بخش ۳: برنامه راهبردی
- [x] بخش ۴: طبقه‌بندی عملیاتی
- [x] بخش ۴: نوع اعتبار + نوع مصرف
- [x] بخش ۵: حسابداری
- [x] بخش ۶: کدینگ کالا و خدمات
- [x] بخش ۷: اشخاص (کارکنان، حقیقی، حقوقی، تفصیلی شناور)
- [x] بخش ۸: سیستم Permission سفارشی
- [x] جدول `base_data` + API کامل + UI درختی/جدولی
- [x] جدول `persons` + API کامل + UI + فرم هوشمند
- [x] جدول `role_permissions` و `user_permissions` (Migration 022)
- [x] APIهای Permission
- [x] صفحه `permissions.html` با UI پیشرفته
- [x] اتصال `sidebar.js` به Permission
- [x] اتصال `dashboard.html` به Permission
- [x] اتصال `users.html` به Permission
- [x] Top Bar مشترک
- [x] Dark Mode مشترک (`dark.css`)
- [x] یکدست‌سازی عرض صفحات (`max-width: 1400px`)
- [x] `tree.css` مشترک
- [x] `table.css` مشترک
- [x] `person_organizations` و `entity_relations` (آماده برای آینده)
- [x] Footer مشترک
- [x] Breadcrumb مشترک
- [x] صفحه `goods.html` با `extra_data`
- [x] صفحه `persons.html` با ۴ تب + DatePicker شمسی
- [x] دسترسی `manager` به «سال مالی» و «لاگ سیستم»
- [x] بهبود ظاهر صفحه لاگین
- [x] حذف `status` از کارت‌های `base-info.html`
- [x] تمیزکاری CSSهای تکراری
- [x] دکمه بازگشت در top-bar
- [x] **ایمپورت اکسل عملیاتی (۳ شیت) — Migration 043**
- [x] **ایمپورت اکسل فعالیت‌ها (زیر خدمت‌ها)**
- [x] **رفع باگ `Too many API requests` با `DB.batch()`**
- [x] **رفع تداخل کد طرح/خدمت با کلید `type:code`**
- [x] **رفع باگ context menu (بیرون زدن از پایین صفحه)**
- [x] **افزودن `level_name` dropdown به `organizations.html` (معاونت/سازمان)**
- [x] **Drag & Drop برای مرتب‌سازی ردیف‌ها (فقط `sort_order`):**
  - [x] `organizations.html`
  - [x] `economic-classifications.html`
  - [x] `operational-classifications.html`
  - [x] `accounting.html`
  - [x] `goods.html`
  - [x] `strategic-plan.html`
- [x] **Loading Overlay برای ایمپورت اکسل (عملیاتی + اقتصادی)**
- [x] **اصلاح ساختار اقتصادی (001 هزینه / 002 تملک سرمایه‌ای / 003 تملک مالی)**
- [x] **حذف Drag & Drop از `persons.html`**
- [x] **کامپوننت مشترک جستجو و فیلتر سطح (`base-data-search.js` + `base-data-search.css`)**
  - [x] `organizations.html` — ۵ سطح (حوزه/معاونت/سازمان/اداره/واحد) ✅
  - [x] `economic-classifications.html` — ۴/۵ سطح بر اساس تب (منابع/مصارف) ✅
  - [x] `operational-classifications.html` — ۶ سطح بر اساس `type` (مأموریت/برنامه/خدمت/طرح/فعالیت/پروژه) ✅
  - [x] `accounting.html` — ۵ سطح (گروه/سرفصل/کل/معین/تفصیلی) ✅
  - [x] `strategic-plan.html` — ۴ سطح (چشم‌انداز/راهبرد/سیاست اجرایی/زیرسیاست) ✅
  - [x] `goods.html` — ۴ سطح (گروه اصلی/گروه فرعی/زیرگروه/کالا-خدمت) ✅
  - [x] `budget-types.html` — فقط سرچ (بدون Pills) ✅
- [x] **کلید میانبر Ctrl+S / Cmd+S + Ctrl+Enter برای ذخیره فرم‌ها** (`common.js`)
  - [x] Chrome / Edge / Yandex — `Ctrl+S`
  - [x] Firefox — `Ctrl+Enter`
  - [x] `event.preventDefault()` برای جلوگیری از Save Page مرورگر
  - [x] پیدا کردن خودکار دکمه ذخیره (مدال / تب فعال / دکمه مرئی)
  - [x] Debounce 800ms برای جلوگیری از کلیک تکراری
- [x] **رفع باگ `sort_order` در `accounting.html` و `operational-classifications.html`**
  - [x] `sortRecursive` با `sort_order` (نه فقط `code`)
  - [x] جابجایی ردیف‌ها الان درست کار می‌کنه
- [x] **رفع باگ `toggleExpand` در `operational-classifications.html`**
  - [x] حفظ فیلتر فعلی بعد از باز/بسته کردن شاخه
- [x] **حذف `localStorage` از `base-data-search.js`**
  - [x] فیلتر/سرچ هر بار صفحه باز می‌شه، ری‌ست می‌شه
  - [x] `currentFilteredData` / `currentIsFiltered` برای حفظ state درون‌session
- [x] **محدودیت دسترسی کاربر عادی (viewer)**
  - [x] `base-info.html` → حذف «مشخصات شهرداری» برای viewer
  - [x] `sidebar.js` → «پرونده من» (به جای «اشخاص») برای viewer
  - [x] `persons.html` → redirect کاربر عادی به `employee-profile.html?my=1`
  - [x] `employee-profile.html` → چک دسترسی (فقط پرونده خودش)
  - [x] اطلاعات پایه → ۵ فیلد readonly (کد ملی، شماره شناسنامه، نام، نام خانوادگی، موبایل)
  - [x] اطلاعات استخدامی → فقط «شرح تجربه» قابل ویرایش
  - [x] افراد تحت تکفل → `approval_status` (pending/approved/rejected) + تایید مدیر
  - [x] احکام کارگزینی → فقط نمایش + چاپ (بدون افزودن/ویرایش/حذف/امضا)
  - [x] واحد سازمانی → فقط نمایش (بدون افزودن/ویرایش/حذف/ساخت کاربر)
- [x] **API جدید `/api/me/person`** (شخص مرتبط با کاربر فعلی)
- [x] **API جدید `PUT /api/dependents/:id/approve`** (تایید/رد توسط مدیر)
- [x] **آپدیت `POST /api/employees/:id/dependents`** (approval_status برای کاربر عادی)
- [x] **رفع باگ `persons.html` روی ریموت** (Migration 048 روی ریموت اجرا شد)
- [x] **Migration 050** — حذف `persons.view` از `viewer`
- [x] **فلوچارت سازمانی (d3-org-chart):**
  - [x] جایگزینی `vis.js` با `d3-org-chart` (کاملاً رایگان و متن‌باز)
  - [x] نمایش پوزیشن‌ها داخل باکس سازمان (با کلیک روی هدر باز/بسته می‌شه)
  - [x] ریشه مجازی (آیکون 🏛️) برای جلوگیری از خطای `multiple roots`
  - [x] فارسی‌سازی اعداد (تعداد زیرمجموعه‌ها + کدها)
  - [x] افزایش فاصله باکس‌ها (عمودی و افقی)
  - [x] پررنگ‌تر کردن خطوط اتصال (`#9ca3af` با ضخامت `2.5`)
  - [x] دکمه‌های زوم و نمایش کامل
  - [x] فایل‌های `d3.min.js`, `d3-org-chart@3.js`, `d3-flextree.js` در `public/`
- [x] **Migration 051** — اصلاح `level` در goods بر اساس طول code
- [x] **Migration 052** — واحدهای اندازه‌گیری (`section='goods_unit'`)
- [x] **Migration 053** — Seed واحدهای اندازه‌گیری (`section='unit'`) — ⚠️ نیاز به یکدست‌سازی با 052
- [x] **Migration 054 — نرخ‌های کلان اقتصادی** ✅
  - [x] جدول `economic_rates` (۶ نرخ)
  - [x] نرخ تورم
  - [x] قیمت بنزین + درصد رشد سالانه
  - [x] قیمت گازوئیل + درصد رشد سالانه
  - [x] درصد رشد حقوق
  - [x] `fiscal_year_id` اختیاری (NULL = نرخ جاری)
  - [x] API: `GET /api/economic-rates` + `POST /api/economic-rates` (bulk)
  - [x] صفحه `economic-rates.html` با ۶ کارت + انتخاب سال مالی
  - [x] کارت جدید در `base-info.html`
  - [x] آیتم منو در `sidebar.js` + breadcrumb + top-bar title
  - [x] دسترسی `admin`, `manager` (مشاهده + ویرایش)
  - [x] آماده برای اتصال به محاسبات بودجه (فاز بعد)
- [x] **Migration 057 — ارتباط طبقه‌بندی اقتصادی (`economic_links`)** ✅
  - [x] جدول `economic_links` (economic_id, link_type, target_id)
  - [x] `link_type`: goods / organization / decree_type
  - [x] API: `GET/POST/DELETE /api/economic-links` + `GET /api/economic-links/summary`
  - [x] Denormalized: `target_code`, `target_title`
- [x] **Migration 055 — جزئیات کالا (`goods_details`)** ✅
  - [x] جدول `goods_details` (asset_number, purchase_date, storage, price, is_vehicle, service standards, fuel standard, custom_fields, ...)
  - [x] جدول `goods_persons` (اشخاص مربوط به کالا)
- [x] **Migration 058 — عمر مستقل لاستیک‌ها و باتری‌ها** ✅
  - [x] جدول `goods_tires` (عمر مستقل هر لاستیک)
  - [x] جدول `goods_batteries` (عمر مستقل هر باتری)
  - [x] `ALTER TABLE goods_details` → افزودن `current_km` + `current_km_updated_at_shamsi`
  - [x] محاسبه وضعیت سایش بر اساس کیلومتر و تاریخ
  - [x] هشدار 🟢 سالم / 🟡 نزدیک تعویض / 🔴 نیاز به تعویض
  - [x] دکمه «🔁 تعویض شد» → انتقال به تاریخچه (`is_active=0`)
  - [x] حفظ تاریخچه تعویض‌شده‌ها (برای حسابرسی و ردیابی هزینه)
  - [x] API: `GET/POST /api/goods/:id/tires`
  - [x] API: `GET/POST /api/goods/:id/batteries`
  - [x] `GET /api/goods/:id/details` حالا `tires` و `batteries` را هم برمی‌گرداند
  - [x] UI: تب «مشخصات خودرو» → بخش لاستیک‌ها + باتری‌ها + کیلومتر فعلی
  - [x] `goods-details.js` → توابع کامل رندر/ویرایش/ذخیره لاستیک و باتری
- [x] **ارتباطات طبقه‌بندی اقتصادی (economic_links) — Migration 059** ✅
  - [x] جدول `economic_links` با `person` + `inherit` + `is_excluded`
  - [x] ۴ نوع ارتباط: `goods`، `organization`، `decree_type`، `person`
  - [x] منطق inherit (اعمال روی همه زیرمجموعه‌ها) برای person
  - [x] منطق is_excluded (override منفی) برای person
  - [x] API جدید `GET /api/economic-links/effective/:id`
  - [x] مدال ارتباطات با ۴ تب + درخت checkbox + باز/بست شاخه
  - [x] badgeهای batch روی درخت و جدول (📦 🏢 📜 👤)
  - [x] دکمه 🔗 در هر دو نما (درخت + جدول)
  - [x] کلیک روی badge → مدال باز می‌شه روی همون تب
- [x] **ایمپورت اشخاص از اکسل (شاخه سطح ۳ → ۴) + فایل نمونه داینامیک (۲ شیت) + گزارش دقیق خطاها** ✅
- [x] **پاک‌سازی خودکار `economic_links` هنگام حذف موجودیت‌ها (Cascade Delete)** ✅
- [x] **Refactor ماژولار `index.js`** ✅
  - [x] `index.js` از ۱۴۱۰۰ خط به ~۲۵۰ خط کاهش یافت
  - [x] ~۵۰ فایل ماژولار: `routes/`, `middleware/`, `utils/`, `services/`, `config/`
  - [x] باگ‌های رفع‌شده: `toPersianNumbers`, `exec_check`, `employees/:id`, `organization_id=1`, `organization=position`, `organizations-chart O(n×m)→O(n)`, `economic-rates DELETE`, کد مرده در `persons`/`organizations`/`revisions`
  - [x] `requireAuth` helper (کاهش ~۲۰۰۰ خط تکرار)
  - [x] ترتیب route ها برای sub-routes (decrees, dependents, loans, deductions, organizations, create-user, user-status, fix-user)
- [x] **Migration 067 — محله‌ها (`neighborhoods`)** ✅
- [x] **Migration 068 — ماژول املاک (`real-estate`)** ✅ (جدید)

---

## 🔥 بخش جدید: ماژول املاک (Real Estate) — Migration 068

### جدول جدید: `properties`
| ستون | توضیح |
|---|---|
| `id` | شناسه |
| `base_data_id` | FK اختیاری به `base_data` (اگه از کالا اومده) |
| `property_type` | نوع دارایی: land/building/hall/highway/street/passage/sidewalk/other |
| `title` | عنوان ملک |
| `address` | آدرس |
| `utm_x1..y4` | مختصات UTM (۴ نقطه) |
| `has_document` | سند ثبتی دارد؟ (0/1) |
| `document_district`, `document_main_no`, `document_sub_no` | مشخصات ثبتی |
| `previous_owner_name`, `previous_owner_phone` | مالک قبل |
| `previous_usage_type`, `current_usage_type` | نوع کاربری قبل/فعلی |
| `total_area`, `land_area`, `building_area` | متراژ (متر مربع) |
| `structure_type` | نوع ساخت: concrete/steel/brick/adobe/other |
| `acquisition_date_shamsi` | تاریخ تملک |
| `structure_age_at_acquisition` | عمر سازه در زمان تملک (سال) |
| `expert_price`, `agreed_price`, `price_difference` | اطلاعات مالی (ریال) |
| `operation_date_shamsi` | تاریخ بهره‌برداری |
| `documents_archive` | آرشیو مدارک |
| `area_in_project`, `project_title`, `area_outside_project` | طرح عمرانی |
| `notes` | یادداشت |
| `extra_data`, `created_at_shamsi`, `updated_at_shamsi`, `created_by`, `updated_by` | متادیتا |

### ستون‌های جدید `base_data`
- `is_property` (INTEGER 0/1) — چک‌باکس «جزو املاک»
- `property_type` (TEXT) — نوع ملک

### Permission ها
- `real_estate.view` — مشاهده
- `real_estate.add` — افزودن
- `real_estate.edit` — ویرایش
- `real_estate.delete` — حذف
- `real_estate.export` — خروجی

### نقش‌ها
- `admin`, `manager`: همه
- `expert`: view + add + edit
- `viewer`: view

### Backend
- `src/routes/real-estate.js` — CRUD کامل + `/constants` + `/summary`
- `src/routes/goods.js` — `POST /details` → خودکار ساخت/آپدیت پرونده ملک + برگرداندن `property_id`
- `src/routes/goods.js` — `GET /details` → برگرداندن `property_id`
- `src/index.js` — `handleRealEstate` + `/api/real-estate` + `staticPaths`

### Frontend
- `public/real-estate.html` — صفحه‌ی کامل (فرم ۳۵+ فیلد + جدول + فیلتر + Excel)
- `public/goods.html` — چک‌باکس «جزو املاک» + dropdown نوع + دکمه «مشاهده در سامانه املاک»
- `public/goods-details.js` — `is_property` و `property_type` در `body`
- `public/sidebar.js` — آیتم منو + breadcrumb + top-bar
- `public/base-info.html` — کارت «سامانه املاک»
- `public/dashboard.html` — کارت «سامانه املاک»

### API ها
- `GET /api/real-estate` — لیست املاک (فیلتر: `property_type`, `has_document`, `q`, `neighborhood_id`)
- `GET /api/real-estate/:id` — یک ملک
- `POST /api/real-estate` — افزودن
- `PUT /api/real-estate/:id` — ویرایش
- `DELETE /api/real-estate/:id` — حذف
- `GET /api/real-estate/constants` — `property_types`, `structure_types` (بدون auth)
- `GET /api/real-estate/summary` — خلاصه آماری
- `POST /api/goods/:id/property-flag` — تنظیم سریع `is_property`

### منطق خودکار
- **چک‌باکس املاک در `goods`** → `base_data.is_property = 1` + `property_type`
- **اگه `is_property = 1`** → خودکار پرونده ملک در `properties` بساز (ناقص: `base_data_id`, `property_type`, `title`)
- **اگه پرونده از قبل هست** → فقط `property_type` رو آپدیت کن
- **دکمه «مشاهده در سامانه املاک»** توی `goods` → لینک به `/real-estate.html?id=XXX`

### فایل‌ها:
- `migrations/068_real_estate.sql`
- `src/routes/real-estate.js` (جدید)
- `src/routes/goods.js` (update)
- `src/index.js` (update)
- `public/real-estate.html` (جدید)
- `public/goods.html` (update)
- `public/goods-details.js` (update)
- `public/sidebar.js` (update)
- `public/base-info.html` (update)
- `public/dashboard.html` (update)

---

## 🔥 بخش جدید: نرخ‌های اقتصادی (economic_rates)

### جدول: `economic_rates`
| ستون | توضیح |
|---|---|
| `fiscal_year_id` | اختیاری — NULL = نرخ جاری |
| `rate_key` | inflation, gasoline_price, gasoline_growth, diesel_price, diesel_growth, salary_growth |
| `rate_value` | مقدار (عدد) |
| `rate_type` | percent / amount |
| `unit` | ٪ / ریال/لیتر |
| `title`, `description` | عنوان و توضیح نمایشی |
| `sort_order`, `is_active` | ترتیب و وضعیت |

**کلید یکتا:** `(fiscal_year_id, rate_key)`

### ۶ نرخ تعریف‌شده:
1. `inflation` — نرخ تورم سالانه (٪)
2. `gasoline_price` — قیمت بنزین (ریال/لیتر)
3. `gasoline_growth` — درصد رشد سالانه بنزین (٪)
4. `diesel_price` — قیمت گازوئیل (ریال/لیتر)
5. `diesel_growth` — درصد رشد سالانه گازوئیل (٪)
6. `salary_growth` — درصد رشد حقوق (٪)

### APIها:
- `GET /api/economic-rates?fiscal_year_id=X` — لیست نرخ‌ها
- `POST /api/economic-rates` — ذخیره bulk
  - Body: `{ fiscal_year_id, rates: [...] }`
  - دسترسی: `admin`, `manager`

### فایل‌ها:
- `migrations/054_economic_rates.sql`
- `public/economic-rates.html`
- `public/base-info.html` (کارت جدید)
- `public/sidebar.js` (منو + breadcrumb + top-bar)

### اتصال به محاسبات (فاز بعد):
- **تورم** → پیش‌بینی افزایش قیمت کالا/خدمات در بودجه سنوات بعد
- **قیمت سوخت** → محاسبه هزینه سوخت وسایل نقلیه
- **رشد حقوق** → پیش‌بینی هزینه حقوق و دستمزد

---

## 🔥 بخش جدید: ارتباطات طبقه‌بندی اقتصادی (economic_links)

### جدول: `economic_links`
| ستون | توضیح |
|---|---|
| `economic_id` | ردیف اقتصادی (مرکز) — FK به `base_data(id)` |
| `link_type` | `goods` / `organization` / `decree_type` / `person` |
| `target_id` | شناسه مقصد |
| `target_code`, `target_title` | denormalized برای نمایش سریع |
| `inherit` | 0 = فقط خودش، 1 = خودش + همه زیرمجموعه‌ها (فقط person) |
| `is_excluded` | 0 = عادی، 1 = از inherit بالاتر حذف شده (فقط person) |
| `sort_order`, `is_active` | ترتیب و وضعیت |

**کلید یکتا:** `(economic_id, link_type, target_id)`

### منطق inherit (ارثی)
- کاربر یه شاخه (سطح ۱-۳) تیک می‌زنه + inherit فعال می‌کنه
- فقط همون ردیف با `inherit=1` ذخیره می‌شه
- موقع محاسبه (`effective`)، همه سطح ۴های زیردرخت به‌صورت dynamic اضافه می‌شن
- مزیت: اگه بعداً شخص جدیدی به اون شاخه اضافه بشه، خودکار شامل می‌شه

### منطق is_excluded (override منفی)
- اگه یه شخص از inherit بالاتر اومده باشه، کاربر می‌تونه تیکش رو برداره
- یه ردیف با `is_excluded=1` ذخیره می‌شه
- موقع محاسبه، از نتیجه حذف می‌شه

### APIها:
- `GET /api/economic-links?economic_id=X&link_type=Y` — لیست خام
- `POST /api/economic-links` — bulk insert/update
- `DELETE /api/economic-links/:id` — حذف
- `GET /api/economic-links/summary` — شمارش برای badgeها
- `GET /api/economic-links/effective/:economic_id` — لیست نهایی شخص‌ها

### فایل‌ها:
- `migrations/059_economic_links_person.sql`
- `src/routes/economic.js`
- `public/economic-classifications.html`

---

## 🔥 بخش جدید: جزئیات کالا (goods_details) + اشخاص مربوط (goods_persons)

### جدول: `goods_details`
| ستون | توضیح |
|---|---|
| `base_data_id` | FK به `base_data` (سطح ۴ کالا) |
| `asset_number` | شماره اموال |
| `purchase_date_shamsi`, `operation_date_shamsi` | تاریخ خرید / بهره‌برداری |
| `storage_location` | محل نگهداری |
| `purchase_price` | قیمت خرید (ریال) |
| `is_vehicle` | خودرو است؟ |
| `current_km`, `current_km_updated_at_shamsi` | کیلومتر فعلی خودرو |
| `service_*_standard` | استانداردهای سرویس (JSON) |
| `fuel_standard` | استاندارد سوخت‌گیری (JSON) |
| `custom_fields`, `vehicle_custom_fields` | فیلدهای سفارشی (JSON array) |
| `notes` | یادداشت |

### جدول: `goods_persons`
| ستون | توضیح |
|---|---|
| `base_data_id` | FK به `base_data` (کالا) |
| `person_id` | FK به `persons` |
| `relation_type` | owner / user / responsible / custodian / other |
| `notes` | یادداشت |

### APIها:
- `GET /api/goods/:id/details` — جزئیات + اشخاص + لاستیک‌ها + باتری‌ها
- `POST /api/goods/:id/details` — ذخیره جزئیات (upsert)
- `POST /api/goods/:id/persons` — افزودن شخص

### فایل‌ها:
- `migrations/055_goods_details.sql`
- `src/routes/goods.js`
- `public/goods.html`
- `public/goods-details.js`
- `public/goods-details.css`

---

## 🔥 بخش جدید: عمر مستقل لاستیک‌ها و باتری‌ها (goods_tires + goods_batteries)

### منطق:
- هر لاستیک و هر باتری **ردیف عمر مستقل** دارد
- هر ردیف می‌تونه بر اساس **کیلومتر** یا **تاریخ** (یا هر دو) عمر مفید داشته باشه
- هر کدوم زودتر به آستانه برسه، هشدار می‌ده
- لاستیک/باتری تعویض‌شده از لیست فعال حذف نمی‌شه، بلکه به **تاریخچه** می‌ره (`is_active=0`)
- تاریخچه برای **حسابرسی و ردیابی هزینه** حفظ می‌شه

### جدول: `goods_tires`
| ستون | توضیح |
|---|---|
| `base_data_id` | FK به `base_data` (کالا) |
| `tire_number` | شماره لاستیک (۱، ۲، ۳...) |
| `position` | front_left / front_right / rear_left / rear_right / spare |
| `brand`, `size` | برند و سایز |
| `install_date_shamsi`, `install_km` | تاریخ و کیلومتر نصب |
| `expected_life_km`, `expected_life_months` | عمر مفید |
| `tolerance_km`, `tolerance_months` | تلرانس |
| `removed_date_shamsi`, `removed_km`, `removal_reason` | اطلاعات تعویض |
| `is_active` | 1 = در حال استفاده، 0 = تعویض شده |
| `notes`, `sort_order` | یادداشت و ترتیب |

### جدول: `goods_batteries`
مشابه `goods_tires` با فیلدهای اضافی:
- `brand`, `model`, `capacity_amp` (آمپر)
- `warranty_until_shamsi` (پایان گارانتی)

### محاسبه وضعیت سایش (مشترک):
```javascript
calcWearStatus(item, currentKm):
  - چک کیلومتر: used = currentKm - install_km
  - چک تاریخ: used = monthsSince(install_date_shamsi)
  - اگر هر کدام >= limit + tolerance → 🔴 نیاز به تعویض
  - اگر هر کدام >= limit - tolerance → 🟡 نزدیک تعویض
  - در غیر این صورت → 🟢 سالم
```

### فایل‌ها:
- `migrations/058_goods_tires_batteries.sql`
- `src/routes/goods.js`
- `public/goods-details.js`
- `public/goods.html`

---

## 🔥 بخش جدید: ایمپورت اشخاص از اکسل (persons_import)

### منطق:
- کاربر یک شاخه **سطح ۳** انتخاب می‌کند (فقط سطح ۳ مجاز است)
- فایل اکسل شامل اطلاعات اشخاص است (بدون ستون سطح)
- همه ردیف‌ها به صورت **سطح ۴** زیر شاخه انتخاب‌شده درج می‌شوند
- برای هر شخص، یک **کاربر خودکار** با نقش `viewer` ساخته می‌شود (`password_hash='OTP_ONLY'`)

### فایل اکسل نمونه (داینامیک):
- **API:** `GET /api/persons/import-template` (تولید داینامیک با `XLSX`)
- **شیت ۱:** `اشخاص` — ۲۴ ستون + ۱ ردیف نمونه واقعی
- **شیت ۲:** `راهنما` — جدول کامل مقادیر مجاز و نکات
- ستون‌های اجباری: `full_name`, `national_id`, `mobile`, `person_type`
- ستون‌های اختیاری: اطلاعات شخصی، تماس، بانکی، ...

### نگاشت مقادیر (نرمال‌سازی):
- `person_type`: `employee/citizen/legal/foreigner` + فارسی (`کارمند/شهروند/حقوقی/اتباع`)
- `gender`: `male/female` + فارسی (`مرد/زن`) → ذخیره به صورت **`male`/`female`**

### اعتبارسنجی و اصلاح خودکار:
- **کد ملی:** حذف کاراکتر غیر عددی + `padStart(10, "0")`
- **موبایل:** حذف کاراکتر غیر عددی + اگه ۱۰ رقم و با `9` شروع شد → `"0" + mobile`
- **تاریخ تولد:** چک فرمت `YYYY/MM/DD` + بازه معتبر
- **ایمیل/کد پستی/شبا:** چک فرمت
- **کد ملی تکراری:** چک در دیتابیس + داخل فایل → ردیف رد می‌شود
- **گزارش دقیق خطاها:** نام شخص + دلیل دقیق برای هر ردیف ناموفق

### APIها:
- `GET /api/persons/import-template` — دانلود فایل نمونه
- `POST /api/persons/import-excel` — ایمپورت گروهی
  - Body: `{ parent_id, rows: [...] }`
  - Response: `{ success, total, imported, failed, errors: [{row, name, reason}] }`
  - دسترسی: `admin`, `manager`

### فایل‌ها:
- `src/routes/person-import.js`
- `public/persons.html`

---

## 🔥 بخش جدید: پاک‌سازی خودکار `economic_links` هنگام حذف موجودیت‌ها (Cascade Delete)

### مشکل:
وقتی یک موجودیت (شخص / کالا / سازمان / نوع حکم) که به یک ردیف اقتصادی لینک شده بود حذف می‌شد، ردیف‌های جدول `economic_links` مرتبط باقی می‌ماندند و badge مربوطه (📦 🏢 📜 👤) همچنان روی ردیف اقتصادی در `economic-classifications.html` نمایش داده می‌شد — در حالی که موجودیت مقصد دیگر وجود نداشت (لینک یتیم).

### راه‌حل:
پاک‌سازی آبشاری (cascade) `economic_links` در همان endpointهایی که موجودیت اصلی را حذف می‌کنند، **قبل از** حذف موجودیت اصلی.

### ۱. `POST /api/persons/bulk-delete` (در `src/routes/persons.js`)

**قبل از** `DELETE FROM persons WHERE id IN (...)`:

```javascript
// ✅ پاک‌سازی ارتباطات اقتصادی این اشخاص (و زیرمجموعه‌هایشان)
const collectAllPersonIds = async (rootIds) => {
  const allIds = new Set(rootIds);
  const queue = [...rootIds];
  while (queue.length > 0) {
    const current = queue.shift();
    const children = await env.DB.prepare(
      `SELECT id FROM persons WHERE parent_id = ?`
    ).bind(current).all();
    for (const c of (children.results || [])) {
      if (!allIds.has(c.id)) {
        allIds.add(c.id);
        queue.push(c.id);
      }
    }
  }
  return Array.from(allIds);
};

const allIdsToClean = await collectAllPersonIds(ids);
if (allIdsToClean.length > 0) {
  const CLEAN_CHUNK = 500;
  for (let i = 0; i < allIdsToClean.length; i += CLEAN_CHUNK) {
    const chunk = allIdsToClean.slice(i, i + CLEAN_CHUNK);
    const ph = chunk.map(() => '?').join(',');
    await env.DB.prepare(
      `DELETE FROM economic_links WHERE link_type = 'person' AND target_id IN (${ph})`
    ).bind(...chunk).run();
  }
}
```

### ۲. `DELETE /api/base-data/:id` (در `src/routes/base-data/crud.js`)

**قبل از** حذف `base_data`، `economic_links` مرتبط پاک می‌شه (بر اساس `section`/`type`).

---

## 🔥 Refactor ماژولار (1405/08/30)

- `index.js` از ۱۴۱۰۰ خط به ~۲۵۰ خط کاهش یافت
- ~۵۰ فایل ماژولار: `routes/`, `middleware/`, `utils/`, `services/`, `config/`
- باگ‌های رفع‌شده:
  - `toPersianNumbers` تعریف نشده
  - `exec_check` بی‌معنی
  - `employees/:id` INSERT/UPDATE گم شده
  - `organization_id=1` هاردکد
  - `organization = position` باگ
  - `organizations-chart` O(n×m) → O(n)
  - `economic-rates` DELETE all rates
  - کد مرده در `persons`, `organizations`, `revisions`
  - `decrees/:id` چک changes
  - `signatures/:type/:id` whitelist
- `requireAuth` helper (کاهش ~۲۰۰۰ خط تکرار)
- ترتیب route ها برای sub-routes (decrees, dependents, loans, deductions, organizations, create-user, user-status, fix-user)

### ساختار ماژولار جدید:
```
src/
├── index.js (~250 خط)
├── auth.js, date.js, base-data.js
├── config/constants.js
├── middleware/
│   ├── cors.js, logger.js, rate-limit.js, permission.js
├── utils/
│   ├── numbers.js, password.js, role.js, excel.js, auth-guard.js
├── services/
│   ├── budget-line.service.js, effective-links.js
└── routes/
    ├── auth.js, fiscal-years.js, persons.js, person-import.js, person-types.js
    ├── person-organizations.js, person-users.js, budget-lines.js, economic.js
    ├── organizations.js, budget-proposals.js, allocations.js, reports.js
    ├── neighborhoods.js, goods.js, permissions.js, employees.js, dependents.js
    ├── decrees.js, signatures.js, council-members.js, users.js, revisions.js
    ├── audit-log.js, operational.js, real-estate.js
    ├── payroll/ (settings, items, calculations, loans, deductions, attendance)
    └── base-data/ (crud, tree, next-code, import-excel, import-operational, import-activities, reorder, move)
```

---

## 📊 آمار نهایی

| مورد | قبل | بعد |
|---|---|---|
| `index.js` | ۱۴۱۰۰ خط | ~۲۵۰ خط |
| تعداد فایل | ۴ | ~۵۰ |
| Migration | ۶۷ | ۶۸ |
| ماژول‌ها | ۶ | ۷ (املاک) |
| باگ‌های رفع‌شده | — | ~۱۲ |

---

## 🎯 فازهای بعدی (پیشنهادی)

### ۱. ماژول املاک — فاز ۲
- [ ] آپلود فایل (سند، قباله، نقشه، ...)
- [ ] اتصال به `persons` (مالک/مستأجر واقعی)
- [ ] نقشه (نمایش UTM روی Leaflet/Mapbox)
- [ ] گزارشات (آمار املاک بر اساس نوع/طرح)
- [ ] ایمپورت اکسل
- [ ] نقش `real_estate_manager` (دسترسی فقط به املاک)

### ۲. اتصال نرخ‌های اقتصادی به محاسبات
- [ ] محاسبه تورم در بودجه سنوات بعد
- [ ] محاسبه هزینه سوخت وسایل نقلیه
- [ ] پیش‌بینی هزینه حقوق و دستمزد

### ۳. تست و CI/CD
- [ ] تست واحد (vitest)
- [ ] ESLint
- [ ] GitHub Actions

### ۴. گزارشات پیشرفته
- [ ] گزارش تفریغ بودجه
- [ ] نمودارهای تعاملی
- [ ] خروجی PDF
```

---

## 🔥 بخش جدید: فرآیند تملک املاک (Acquisition Workflow) — Migration 069

### جدول جدید: `acquisition_cases` (پرونده تملک)
| ستون | توضیح |
|---|---|
| `id` | شناسه |
| `property_id` | FK اختیاری به `properties` |
| `property_title` | عنوان ملک |
| `property_address` | آدرس |
| `property_type` | نوع دارایی |
| `total_area`, `land_area`, `building_area` | متراژ (متر مربع) |
| `has_document`, `document_district`, `document_main_no`, `document_sub_no` | اطلاعات ثبتی |
| `previous_owner_name`, `previous_owner_phone` | مالک قبل |
| `previous_usage_type`, `current_usage_type` | نوع کاربری |
| `structure_type`, `acquisition_date_shamsi`, `structure_age_at_acquisition` | مشخصات فنی |
| `expert_price`, `agreed_price`, `price_difference` | اطلاعات مالی |
| `area_in_project`, `project_title`, `area_outside_project` | طرح عمرانی |
| `notes` | یادداشت |
| `current_stage` | مرحله (۱ تا ۱۱) |
| `current_status` | وضعیت: draft, pending, approved, rejected, completed, objection, auto_approved |
| `current_assignee_user_id`, `current_assignee_role` | مسئول فعلی |
| `expert_id` | کارشناس انتخاب‌شده (Migration 070) |
| `final_price` | قیمت نهایی |
| `deadline_shamsi` | مهلت (مثلاً ۱۵ روز هیئت تطبیق) |
| `created_at_shamsi`, `updated_at_shamsi`, `completed_at_shamsi` | تاریخ‌ها |
| `created_by`, `updated_by`, `extra_data` | متادیتا |

### جدول جدید: `acquisition_workflow` (تاریخچه گردش کار)
| ستون | توضیح |
|---|---|
| `case_id` | FK به `acquisition_cases` |
| `stage` | مرحله |
| `action` | عمل (created, expert_selected, owner_invited, ...) |
| `actor_user_id`, `actor_role`, `actor_name` | انجام‌دهنده |
| `details` | JSON (جزئیات) |
| `created_at_shamsi` | تاریخ |

### جدول جدید: `acquisition_signatures` (امضاها)
| ستون | توضیح |
|---|---|
| `case_id` | FK |
| `stage` | مرحله |
| `signer_type` | committee, mayor, council_member, governor, ... |
| `signer_user_id`, `signer_name`, `signer_national_id` | امضاکننده |
| `signature_data` | JSON (امضا، IP، ...) |
| `is_approved` | 1 = امضا، 0 = رد |
| `signed_at_shamsi` | تاریخ |

### جدول جدید: `council_votes` (رأی‌گیری شورا)
| ستون | توضیح |
|---|---|
| `case_id` | FK |
| `council_member_id`, `member_name` | عضو شورا |
| `vote` | approve / reject / abstain |
| `comment` | توضیح |
| `voted_at_shamsi` | تاریخ |

### جدول جدید: `official_experts` (کارشناسان رسمی دادگستری)
| ستون | توضیح |
|---|---|
| `id` | شناسه |
| `full_name` | نام و نام خانوادگی |
| `national_id`, `mobile`, `phone` | اطلاعات تماس |
| `address` | آدرس |
| `specialty` | تخصص (ارزیاب املاک، ...) |
| `license_number` | شماره پروانه |
| `is_active` | فعال/غیرفعال |
| `notes` | یادداشت |

### مراحل گردش کار (۱۱ مرحله)
| # | مرحله | نقش مسئول |
|---|---|---|
| ۱ | اطلاعات ملک | property_officer |
| ۲ | انتخاب کارشناس | property_officer |
| ۳ | دعوت مالک | property_officer |
| ۴ | توافق و صورتجلسه | property_officer |
| ۵ | امضای شهردار | mayor |
| ۶ | دبیرخانه شورا | council_secretary |
| ۷ | رأی‌گیری شورا | council_member |
| ۸ | هیئت تطبیق | governor |
| ۹ | تصویب شد | mayor |
| ۱۰ | در حال اجرا | property_officer |
| ۱۱ | تکمیل شد | property_officer |

### Permission ها
- `acquisition.view` — مشاهده
- `acquisition.add` — افزودن
- `acquisition.edit` — ویرایش
- `acquisition.delete` — حذف
- `acquisition.approve` — تأیید
- `acquisition.sign` — امضا
- `acquisition.manage_experts` — مدیریت کارشناسان

### نقش‌ها
- `admin`, `manager`: همه
- `expert`: view + add + edit
- `viewer`: view

### Backend
- `src/routes/acquisition.js` — CRUD + advance + inbox + summary + expert
- `src/routes/official-experts.js` — CRUD کارشناسان
- `src/services/workflow.service.js` — STAGES + STATUSES + logWorkflow + updateCaseStatus + getCouncilQuorum
- `src/date.js` — `addDaysToShamsi` (واقعی)
- `src/index.js` — `handleAcquisition` + `handleOfficialExperts` + routes + staticPaths

### Frontend
- `public/acquisition.html` — لیست + ایجاد پرونده
- `public/acquisition-detail.html` — جزئیات + Stepper + Timeline + مدال انتخاب کارشناس
- `public/inbox.html` — کارتابل من
- `public/official-experts.html` — CRUD کارشناسان
- `public/real-estate.html` — دکمه‌های دسترسی سریع به زیرمنوها
- `public/sidebar.js` — «سامانه املاک» با children (۴ زیرمنو)
- `public/dashboard.html` — «سامانه املاک» با children
- `public/base-info.html` — «سامانه املاک» با children

### API ها
- `GET /api/acquisition` — لیست پرونده‌ها
- `GET /api/acquisition/:id` — یک پرونده + workflow + signatures + votes
- `POST /api/acquisition` — ایجاد
- `PUT /api/acquisition/:id` — ویرایش
- `DELETE /api/acquisition/:id` — حذف (فقط draft)
- `POST /api/acquisition/:id/advance` — انتقال به مرحله بعد
- `POST /api/acquisition/:id/expert` — انتخاب کارشناس (مرحله ۲)
- `GET /api/acquisition/inbox` — کارتابل من
- `GET /api/acquisition/summary` — آمار
- `GET /api/official-experts` — لیست کارشناسان
- `GET /api/official-experts/:id` — یک کارشناس
- `POST /api/official-experts` — افزودن
- `PUT /api/official-experts/:id` — ویرایش
- `DELETE /api/official-experts/:id` — حذف

### منطق خودکار
- **`advance`** — `current_stage` +1، `current_assignee_role` = `STAGES[nextStage].role`
- **`deadline_shamsi`** — در مرحله ۸ (هیئت تطبیق) = `today + 15 روز`
- **`inbox`** — `admin` همه‌چیز، بقیه فقط `current_assignee_user_id` یا `current_assignee_role`

### فایل‌ها
- `migrations/069_acquisition_workflow.sql`
- `migrations/070_acquisition_expert.sql`
- `src/routes/acquisition.js`
- `src/routes/official-experts.js`
- `src/services/workflow.service.js`
- `public/acquisition.html`
- `public/acquisition-detail.html`
- `public/inbox.html`
- `public/official-experts.html`

### فازهای بعدی (فاز ۳-۴)
- [ ] مرحله ۳: دعوت مالک (Mock SMS)
- [ ] مرحله ۴: توافق + صورتجلسه + امضای کمیته
- [ ] مرحله ۵: امضای شهردار
- [ ] مرحله ۶: دبیرخانه شورا
- [ ] مرحله ۷: رأی‌گیری شورا (نصف + ۱)
- [ ] مرحله ۸: امضای فرماندار
- [ ] مرحله ۹: تصویب خودکار (Cron Job — ۱۵ روز)
- [ ] مرحله ۱۰: اجرا (صورتجلسه تحویل، اقرارنامه، ثبت، مالی)
- [ ] مرحله ۱۱: تکمیل

---

markdown

### 🔧 رفع باگ‌ها و تغییرات (1405/10/10)

#### ۱. `auth.js` + `routes/auth.js` — جداسازی
- **`src/auth.js`**: `hashPassword`, `verifyPassword`, `generateToken`, `verifyToken` (helpers)
  - توکن ۲ بخشی: `encodedPayload.signature`
  - `verifyToken`: `token.split('.')` → `[encodedPayload, signature]`
- **`src/routes/auth.js`**: `handleAuth` (route handler — login + OTP)
  - **⚠️ مهم:** `src/routes/auth.js` اشتباهاً با `src/auth.js` جایگزین شده بود — رفع شد.

#### ۲. `inbox` — `admin` همه‌چیز
- `src/routes/acquisition.js` → `inbox`:
  ```js
  const isAdmin = auth.userData.role === "admin";
  if (isAdmin) {
    query = "SELECT * FROM acquisition_cases ORDER BY id DESC";
    params = [];
  } else {
    query = "SELECT * FROM acquisition_cases WHERE current_assignee_user_id = ? OR current_assignee_role = ? ORDER BY id DESC";
    params = [auth.userData.userId, auth.userData.role];
  }

۳. base-info.html — «سامانه املاک» با children

    allSections → «سامانه املاک» → children (۴ زیرمنو)

    renderSections → openCardMenu (مثل dashboard.html)

    CSS: .info-card.has-children, .card-menu

۴. acquisition-detail.html — رفع مدال

    CSS .modal-overlay.open { display: flex; } + .modal { ... } اضافه شد

    مدال «انتخاب کارشناس» درست باز می‌شه

۵. acquisition-detail.html — تاریخ‌ها

    toPersianNumbers روی created_at_shamsi, signed_at_shamsi, voted_at_shamsi

    details توی Timeline — ترجمه کلیدها (property_title → عنوان ملک, ...)

۶. acquisition.js — expert_id (Migration 070)

    POST /api/acquisition/:id/expert — انتخاب کارشناس

    expert_id توی acquisition_cases

۷. date.js — addDaysToShamsi (واقعی)

    src/date.js — addDaysToShamsi(shamsiDate, days) (پیاده‌سازی کامل)

    src/services/workflow.service.js — حذف placeholder

    src/routes/acquisition.js — import { toShamsi, addDaysToShamsi } from "../date.js"


### 🔧 تغییرات و رفع باگ‌ها (1405/10/10)

#### ۱. `auth.js` + `routes/auth.js` — جداسازی
- **`src/auth.js`**: `hashPassword`, `verifyPassword`, `generateToken`, `verifyToken` (helpers)
  - توکن ۲ بخشی: `encodedPayload.signature`
  - `verifyToken`: `token.split('.')` → `[encodedPayload, signature]`
- **`src/routes/auth.js`**: `handleAuth` (route handler — login + OTP)

#### ۲. `inbox` — `admin` همه‌چیز
- `src/routes/acquisition.js` → `inbox`:
  - `admin` → همه‌ی پرونده‌ها
  - بقیه → `current_assignee_user_id` یا `current_assignee_role`

#### ۳. `base-info.html` — «سامانه املاک» با children
- `allSections` → «سامانه املاک» → `children` (۴ زیرمنو)
- `renderSections` → `openCardMenu` (مثل `dashboard.html`)

#### ۴. `acquisition-detail.html` — رفع مدال
- CSS `.modal-overlay.open { display: flex; }` + `.modal { ... }` اضافه شد

#### ۵. `acquisition-detail.html` — تاریخ‌ها و متن‌ها
- `toPersianNumbers` روی `created_at_shamsi`, `signed_at_shamsi`, `voted_at_shamsi`
- `LABELS` توی `renderTimeline` — کلیدها ترجمه شدن (`expert_id` → کد کارشناس, `license_number` → شماره پروانه, ...)
- `ACTION_LABELS` — کامل شد (`expert_selected` → انتخاب کارشناس, ...)
- `.timeline-details` — `direction: rtl`, `text-align: right`, `font-family: Vazirmatn`
- `actor_name` — `full_name` از `users` (به جای `username`)
- `details` توی Timeline — `null` → `—`

#### ۶. `date.js` — `addDaysToShamsi` (واقعی)
- `src/date.js` — `addDaysToShamsi(shamsiDate, days)` (پیاده‌سازی کامل)
- `src/services/workflow.service.js` — حذف placeholder
- `src/routes/acquisition.js` — `import { toShamsi, addDaysToShamsi } from "../date.js"`

#### ۷. مراحل ۴ تا ۹ — کامل شد
- **مرحله ۴ (توافق و صورتجلسه)**:
  - `POST /api/acquisition/:id/negotiation`
  - `acquisition-detail-negotiation.js`
  - مدال صورتجلسه + اعضای کمیته + امضا
- **مرحله ۵ (امضای شهردار)**:
  - `POST /api/acquisition/:id/send-to-mayor`
  - `POST /api/acquisition/:id/mayor-approve`
  - `acquisition-detail-mayor.js`
- **مرحله ۶ (دبیرخانه شورا)**:
  - `POST /api/acquisition/:id/send-to-council`
  - `acquisition-detail-council.js`
- **مرحله ۷ (رأی‌گیری شورا)**:
  - `GET /api/acquisition/:id/council-members`
  - `POST /api/acquisition/:id/council-vote`
  - `acquisition-detail-council-vote.js`
  - حد نصاب: نصف + ۱
  - تصویب → مرحله ۸ | رد → `current_status = 'rejected'`
- **مرحله ۸ (هیئت تطبیق)**:
  - `POST /api/acquisition/:id/governor-approve`
  - `POST /api/acquisition/:id/governor-objection`
  - `acquisition-detail-governor.js`
  - تأیید → مرحله ۹ | ایراد → برگشت به دبیرخانه (مرحله ۶)
- **مرحله ۹ (تصویب خودکار — Cron)**:
  - `scheduled` handler توی `src/index.js`
  - `wrangler.toml`: `[triggers] crons = ["30 20 * * *"]`
  - `acquisition-detail-auto-approve.js` — بنر «تصویب خودکار»
  - شرط: `current_stage = 8 AND current_status = 'pending' AND deadline_shamsi < today`
  - → `current_stage = 9`, `current_status = 'auto_approved'`

#### ۸. API جدید: `GET /api/sms-log`
- `src/routes/acquisition.js` — تاریخچه پیامک‌های یک پرونده

#### ۹. فایل‌های جدید Frontend
- `public/acquisition-detail-negotiation.js`
- `public/acquisition-detail-mayor.js`
- `public/acquisition-detail-council.js`
- `public/acquisition-detail-council-vote.js`
- `public/acquisition-detail-governor.js`
- `public/acquisition-detail-auto-approve.js`

## ✅ خلاصه

**`context.md` کامل و به‌روز شد:**
- ✅ تاریخ آپدیت: `1405/10/08`
- ✅ وضعیت: اضافه شد «ماژول املاک» + «Refactor ماژولار»
- ✅ کارهای انجام شده: اضافه شد Refactor + Migration 068
- ✅ بخش جدید: ماژول املاک (کامل)
- ✅ بخش جدید: نرخ‌های اقتصادی
- ✅ بخش جدید: ارتباطات اقتصادی
- ✅ بخش جدید: جزئیات کالا
- ✅ بخش جدید: لاستیک/باتری
- ✅ بخش جدید: ایمپورت اشخاص
- ✅ بخش جدید: Cascade Delete
- ✅ بخش جدید: Refactor ماژولار + ساختار
- ✅ آمار نهایی
- ✅ فازهای بعدی

---
