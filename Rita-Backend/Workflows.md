# خريطة تدفق العمل الكاملة لكل دوال المشروع (Rita-Backend Workflows)

هذا الدليل يشرح **كل Function في مشروع `Rita-Backend`** خطوة بخطوة مع مخططات (Mermaid Diagrams) مكتوب على كل سهم فيها إيه اللي بيحصل بالعربي، علشان تفهم المشروع بالكامل من أول لحظة تشغيل السيرفر لحد أصغر دالة مساعدة.

> **قاعدة المعمارية الذهبية في المشروع:**
> `Routers` ⬅️ `Middleware` ⬅️ `Controllers` ⬅️ `Services` ⬅️ `Core (منطق نقي)` + `Models (MongoDB)`
> طبقة `src/core/` **ممنوع** تستورد Express أو Mongoose — مجرد دوال نقية سهلة الاختبار.

---

## فهرس الأقسام

1. [تشغيل السيرفر، خط الـ Middleware، وعزل الشركات (Infrastructure & Multi-Tenancy)](#1-تشغيل-السيرفر-خط-الـ-middleware-وعزل-الشركات)
2. [المصادقة، الجلسات، المستخدمين، والـ WebSockets](#2-المصادقة-الجلسات-المستخدمين-والـ-websockets)
3. [الشركات، الأعضاء، الدعوات، وسجل النشاط](#3-الشركات-الأعضاء-الدعوات-وسجل-النشاط)
4. [البيزنس، الحقائق بالإصدارات، المنتجات، القنوات، والتكاليف](#4-البيزنس-الحقائق-بالإصدارات-المنتجات-القنوات-والتكاليف)
5. [المحرك المالي النقي وجسر التحسين الرياضي (Financial Engine & OR Bridge)](#5-المحرك-المالي-النقي-وجسر-التحسين-الرياضي)
6. [المحادثات، خط أنابيب الذكاء الاصطناعي، نظام الثقة، وحجب الـ PII](#6-المحادثات-خط-أنابيب-الذكاء-الاصطناعي-نظام-الثقة-وحجب-الـ-pii)
7. [رفع ملفات المبيعات، التحليل، الطوابير الخلفية، والكنس التلقائي](#7-رفع-ملفات-المبيعات-التحليل-الطوابير-الخلفية-والكنس-التلقائي)
8. [خطط العمل، المتابعة الأسبوعية، سجل القرارات، والـ Playbooks](#8-خطط-العمل-المتابعة-الأسبوعية-سجل-القرارات-والـ-playbooks)
9. [التقارير، بوابة منع الهلوسة، المراجعة البشرية، وأبحاث السوق](#9-التقارير-بوابة-منع-الهلوسة-المراجعة-البشرية-وأبحاث-السوق)
10. [المدفوعات والاشتراكات، طلبات الخصوصية، الإشعارات، ولوحة الأدمن](#10-المدفوعات-والاشتراكات-طلبات-الخصوصية-الإشعارات-ولوحة-الأدمن)
11. [دليل شامل لكل الدوال المساعدة (`src/utils/`) وملفات الإعداد (`src/config/`)](#11-دليل-شامل-لكل-الدوال-المساعدة-وملفات-الإعداد)

---

## 1. تشغيل السيرفر، خط الـ Middleware، وعزل الشركات

### 1.1 مخطط تشغيل وإيقاف السيرفر (`server.js`)

```mermaid
flowchart TD
    BOOT["تشغيل الملف: server.js"] -->|"قراءة وفحص متغيرات البيئة بـ Zod"| ENV["parseEnv في src/config/env.js"]
    ENV -->|"إعدادات غير صالحة"| FAIL_ENV["إيقاف فوري مع رسالة خطأ"]
    ENV -->|"إعدادات سليمة ومجمدة"| START["تشغيل الدالة: start()"]
    START -->|"الاتصال بقاعدة البيانات MongoDB"| DB["connectDB()"]
    DB -->|"فشل الاتصال"| FATAL["تسجيل خطأ Fatal والخروج exit(1)"]
    DB -->|"تم الاتصال بنجاح"| REDIS["getRedisClient() تهيئة Redis لو متاح"]
    REDIS -->|"إنشاء سيرفر HTTP فوق Express app"| HTTP["http.createServer(app)"]
    HTTP -->|"ربط Socket.IO وتفعيل Redis Adapter"| SOCK["initSocket(httpServer)"]
    SOCK -->|"الاستماع على البورت المحدد"| LISTEN["httpServer.listen(PORT)"]
    LISTEN -->|"تسجيل مستمعي إشارات الإيقاف"| SIG["SIGINT / SIGTERM"]

    SIG -->|"استلام إشارة إيقاف آمن"| SHUT["shutdown(signal)"]
    SHUT -->|"منع التكرار بمتغير shuttingDown"| S1["closeSocket() إغلاق Socket.IO وعملاء Redis"]
    S1 -->|"إغلاق طوابير BullMQ"| S2["closeQueues()"]
    S2 -->|"تصفية الطلبات الحالية وإغلاق HTTP"| S3["httpServer.close()"]
    S3 -->|"قطع اتصال Redis المشترك"| S4["closeRedis()"]
    S4 -->|"قطع اتصال MongoDB"| S5["disconnectDB()"]
    S5 -->|"تم الإغلاق بنجاح"| EXIT0["الخروج الآمن exit(0)"]
```

### 1.2 مخطط مرور أي HTTP Request داخل `src/app.js`

```mermaid
flowchart TD
    REQ["طلب HTTP قادم من المتصفح أو العميل"] -->|"1. توليد أو قراءة X-Request-Id"| M1["requestId"]
    M1 -->|"2. تسجيل الطلب والرد بـ Pino"| M2["pinoHttp"]
    M2 -->|"3. إضافة Security Headers و HSTS"| M3["helmet"]
    M3 -->|"4. إضافة Header Vary: Origin"| M4["Vary Origin Middleware"]
    M4 -->|"5. فحص الـ Origin ضد القائمة المسموحة"| M5["cors(corsOptions)"]
    M5 -->|"Origin غير مسموح"| ERR403["رفض 403 عبر errorHandler"]
    M5 -->|"Origin مسموح أو غير موجود"| SPLIT{"ما هو المسار المطلوب؟"}

    SPLIT -->|"GET /health"| HEALTH["رد فوري 200 ok قبل فحص DB والـ CSRF"]
    SPLIT -->|"POST /api/v1/webhooks/payments/:provider"| WH_DB["dbGuard فحص اتصال DB"]
    WH_DB -->|"قراءة الـ Body خام لحساب HMAC"| WH_RAW["express.raw 512kb"]
    WH_RAW -->|"معالجة الـ Webhook"| WH_CTRL["controllerBilling.handleWebhook"]

    SPLIT -->|"باقي المسارات"| M6["cookieParser قراءة الكوكيز"]
    M6 -->|"تحليل JSON حتى 1MB"| M7["express.json + urlencoded"]
    M7 -->|"فحص ومنع مفاتيح $ والنقط و __proto__"| M8["sanitize"]
    M8 -->|"رفض لو فيه مفتاح خبيث"| ERR400["رفض 400"]
    M8 -->|"البيانات آمنة"| M9["csrfGuard"]
    M9 -->|"طريقة غير آمنة بدون Origin أو X-Rita-Client"| ERR_CSRF["رفض 403 CSRF"]
    M9 -->|"GET/HEAD/OPTIONS أو Headers سليمة"| M10["apiLimiter تحديد معدل الطلبات"]
    M10 -->|"التوجيه لـ /api/v1"| M11["dbGuard التأكد إن MongoDB متصل"]
    M11 -->|"قاعدة البيانات مفصولة"| ERR503["رد 503 Database unavailable"]
    M11 -->|"متصل"| ROUTER["apiV1Router"]

    ROUTER -->|"حماية الجلسة بالـ Cookie"| AUTH["verifyToken"]
    AUTH -->|"فحص الشركة النشطة والعضوية"| TENANT["resolveTenant"]
    TENANT -->|"لو المسار يخص Business"| BIZ["resolveBusiness"]
    BIZ -->|"فحص الصلاحية RBAC"| PERM["requirePermission / requirePlatformRole"]
    PERM -->|"التحقق من المدخلات بـ Zod"| VAL["validate(schemas)"]
    VAL -->|"تنفيذ الـ Controller داخل asyncWrapper"| CTRL["Controller ثم Service ثم Core/DB"]
    CTRL -->|"نجاح"| RES["send(res, data) رد JSON موحد"]

    ROUTER -->|"مسار غير موجود"| NF["notFound -> 404"]
    NF -->|"تمرير الخطأ"| EH["errorHandler تطبيع الخطأ وإخفاء تفاصيل 500"]
    CTRL -->|"حدوث أي خطأ"| EH
```

### 1.3 مخطط عزل الشركات الإجباري في قاعدة البيانات (`tenantScope.js` + `tenantGuard.js`)

```mermaid
flowchart LR
    SVC["أي دالة داخل Service"] -->|"استعلام عادي داخل شركة"| FT["Model.forTenant(organizationId)"]
    SVC -->|"استعلام عبر الشركات مثل Login أو Sweeper"| UN["Model.unscoped(reason)"]
    SVC -->|"استعلام مباشر بدون organizationId"| RAW["Model.find(...)"]

    FT -->|"حقن organizationId إجباريًا في الفلتر أو $match"| HOOK["Pre-Query / Pre-Aggregate Hook"]
    UN -->|"إرفاق unscopedReason إلزامي"| HOOK
    RAW -->|"لا يوجد organizationId ولا سبب"| HOOK

    HOOK -->|"يوجد organizationId أو سبب صحيح"| IMMUT{"هل العملية Update تحاول تعديل organizationId؟"}
    HOOK -->|"مفقود!"| VIOL["رمي خطأ TenantScopeViolation ومنع الاستعلام"]
    IMMUT -->|"نعم"| VIOL
    IMMUT -->|"لا"| DB["تنفيذ الاستعلام في MongoDB"]
    DB -->|"تحويل Decimal128 إلى نصوص"| DEC["decimalTransformPlugin عند toJSON/toObject"]
```

### جدول دوال البنية التحتية والـ Middlewares

| الملف | الدالة | ماذا تفعل بالتفصيل؟ |
|---|---|---|
| [server.js](file:///c:/Users/elite/Downloads/Rita-Backend/server.js) | `start()` | يتصل بـ MongoDB، يجهز Redis، ينشئ HTTP Server، يربط Socket.IO، يفتح البورت، ويسجل إشارات الإيقاف. |
| [server.js](file:///c:/Users/elite/Downloads/Rita-Backend/server.js) | `shutdown(signal)` | إيقاف تدريجي آمن بدون تكرار: يغلق Sockets ثم Queues ثم HTTP ثم Redis ثم MongoDB. |
| [app.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/app.js) | `createApp()` | يبني تطبيق Express 5 ويرتب كل الـ Middlewares الأمنية والـ Webhook و`/health` و`/api/v1` ومعالج الأخطاء. |
| [asyncWrapper.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/middleware/asyncWrapper.js) | `asyncWrapper(fn)` | يغلف أي دالة `async` في Controller ويمرر أي خطأ غير ممسوك تلقائيًا لـ `next(err)`. |
| [requestId.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/middleware/requestId.js) | `requestId` | يقرأ `X-Request-Id` لو صالح أو يولّد UUID جديد ويضعه في `req.requestId` والرد لتتبع الـ Logs. |
| [sanitize.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/middleware/sanitize.js) | `hasUnsafeKey`, `sanitize` | يفحص `body/query/params` بعمق (حتى 20 مستوى) ويرفض أي مفتاح يبدأ بـ `$` أو يحتوي `.` أو `__proto__` (حماية NoSQL Injection متوافقة مع Express 5). |
| [csrfGuard.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/middleware/csrfGuard.js) | `isExemptPath`, `csrfGuard` | يستثني GET/HEAD/OPTIONS ومسارات `/webhooks` و`/internal`، ويجبر وجود `Origin` مسموح وهيدر `X-Rita-Client: web`. |
| [dbGuard.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/middleware/dbGuard.js) | `dbGuard` | يتأكد أن `mongoose.connection.readyState === 1` وإلا يرجع `503`. |
| [rateLimiters.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/middleware/rateLimiters.js) | `createLoginLimiter`, `loginLimiter`, `authLimiter`, `apiLimiter` | حدود معدل الطلبات باستخدام Redis (أو الذاكرة لو مفيش Redis، ويتعطل في الاختبارات). `loginLimiter` يربط المفتاح بـ `IP + email`. |
| [verifyToken.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/middleware/verifyToken.js) | `verifyToken` | يقرأ كوكي الـ Access JWT، يتحقق من التوقيع، يفحص الـ Session في DB (غير ملغاة وغير منتهية)، يفحص الـ User (نشط)، ويتأكد إن التوكن لم يصدر قبل `passwordChangedAt`. |
| [resolveTenant.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/middleware/resolveTenant.js) | `resolveTenant` | يمنع إرسال `organizationId` في الـ Body، يقرأ `activeOrganizationId` من الجلسة، يتحقق إن الشركة والعضوية نشطتان، ويضعهما في `req.tenant`. |
| [resolveBusiness.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/middleware/resolveBusiness.js) | `resolveBusiness` | يتحقق من ObjectId لـ `:businessId` ويحمل البيزنس غير المحذوف داخل نفس الشركة ويضعه في `req.business`. |
| [requirePermission.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/middleware/requirePermission.js) | `requirePermission(...perms)` | يتحقق إن دور المستخدم في الشركة (`req.tenant.role`) يملك واحدة على الأقل من الصلاحيات المطلوبة (OR). |
| [requirePlatformRole.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/middleware/requirePlatformRole.js) | `requirePlatformRole(...roles)` | يتحقق من دور المنصة (`reviewer` أو `platform_admin`) لمسارات الأدمن والمراجعة. |
| [validate.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/middleware/validate.js) | `validate(schemas)` | يفحص `params` و`query` و`body` بـ Zod ويخزن النتيجة في `req.validated` (ويستبدل `req.body` فقط بدون تعديل `req.query` في Express 5). |
| [upload.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/middleware/upload.js) | `sanitizeFilename`, `salesUpload`, `verifySalesFileMagicBytes` | يرفع ملف واحد حتى 10MB في الذاكرة، ينظف الاسم، ويفحص الـ Magic Bytes الحقيقية (يرفض أي ملف ثنائي متنكر كـ `.csv` ويتأكد من صيغة `.xlsx`). |
| [notFound.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/middleware/notFound.js) | `notFound` | يحول أي مسار غير معروف لخطأ `404`. |
| [errorHandler.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/middleware/errorHandler.js) | `normalizeError`, `errorHandler` | يحول أخطاء Zod / Mongoose / Mongo 11000 / JWT / JSON Syntax لردود منظمة، ويسجل أي خطأ غير متوقع ويرد بـ `500` آمن. |
| [tenantScope.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/models/plugins/tenantScope.js) | `tenantScopePlugin`, `forTenant`, `unscoped` | يفرض وجود `organizationId` في كل استعلام وAggregation ويمنع تعديله، إلا باستدعاء صريح `unscoped(reason)`. |
| [decimalTransform.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/models/plugins/decimalTransform.js) | `decimalTransformPlugin`, `convertDecimals` | يحول كل قيم `Decimal128` إلى نصوص رقمية نظيفة عند التحويل لـ JSON/Object ويفعل `timestamps` و`versionKey: "rev"`. |
| [tenantGuard.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/tenantGuard.js) | `assertSameTenant` | يتحقق أن قائمة IDs (مثل Computation أو ActionPlan) تنتمي فعليًا لنفس الشركة ونفس البيزنس وإلا يرجع `404` (لمنع تسريب وجود الموارد). |

---

## 2. المصادقة، الجلسات، المستخدمين، والـ WebSockets

### 2.1 مخطط التسجيل (`register`) وتسجيل الدخول (`login`)

```mermaid
flowchart TD
    subgraph REG["تسجيل حساب وشركة جديدة: POST /api/v1/auth/register"]
        R1["controllerAuth.register"] -->|"تطبيع الإيميل وفحص عدم تكراره"| R2{"هل الإيميل مسجل مسبقًا؟"}
        R2 -->|"نعم"| R_ERR["رفض 409 Conflict"]
        R2 -->|"لا"| R3["تشفير كلمة المرور بـ bcrypt"]
        R3 -->|"بدء Transaction في MongoDB"| R4["إنشاء User نشط تلقائيًا في MVP"]
        R4 -->|"توليد Slug فريد للشركة"| R5["إنشاء Organization"]
        R5 -->|"تعيين المستخدم كـ Owner"| R6["إنشاء Membership"]
        R6 -->|"إنشاء Session وتخزين sha256 للـ Refresh Token"| R7["إنشاء Session"]
        R7 -->|"توليد Access JWT لمدة 15 دقيقة"| R8["setAuthCookies ضبط HttpOnly Cookies"]
        R8 -->|"تسجيل AUTH_REGISTER في ActivityLog"| R9["رد 201 بالبيانات والصلاحيات"]
    end

    subgraph LOG["تسجيل الدخول: POST /api/v1/auth/login"]
        L1["controllerAuth.login"] -->|"جلب المستخدم مع passwordHash"| L2{"هل المستخدم موجود؟"}
        L2 -->|"لا"| L_FAIL["رفض 401 + تسجيل AUTH_LOGIN_FAILED"]
        L2 -->|"نعم"| L3{"هل الحساب مقفول lockedUntil؟"}
        L3 -->|"نعم"| L_LOCK["رفض 429 Too Many Requests"]
        L3 -->|"لا"| L4{"مقارنة كلمة المرور بـ bcrypt"}
        L4 -->|"خطأ"| L5["زيادة failedLoginCount وقفل الحساب عند 5 محاولات"]
        L5 -->|"إرجاع خطأ"| L_FAIL
        L4 -->|"صحيحة"| L6{"هل status === active؟"}
        L6 -->|"لا"| L_403["رفض 403 الحساب غير نشط"]
        L6 -->|"نعم"| L7["تصفير العداد وتحديث lastLoginAt"]
        L7 -->|"البحث عن أول شركة نشطة للمستخدم"| L8["إنشاء Session + Access JWT + Cookies"]
        L8 -->|"تسجيل AUTH_LOGIN"| L9["رد 200 بالمستخدم والشركة والصلاحيات"]
    end
```

### 2.2 مخطط تدوير التوكن وكشف السرقة (`refreshSession`) وتغيير كلمة المرور وتبديل الشركة

```mermaid
sequenceDiagram
    participant C as المتصفح (Client)
    participant API as controllerAuth + authService
    participant DB as MongoDB (Session/User)
    participant WS as Socket.IO

    C->>API: POST /auth/refresh (مع كوكي Refresh Token)
    API->>DB: البحث بـ sha256(refreshToken)
    alt التوكن كان مُلغى مسبقًا (Reuse Detected!)
        API->>DB: إلغاء كل جلسات نفس الـ Family فورًا
        API->>WS: disconnectSessionSockets لكل الجلسات الملغاة
        API->>C: مسح الكوكيز + رد 401 + تسجيل AUTH_REFRESH_REUSE
    else التوكن سليم وغير منتهي
        API->>DB: Transaction: إنشاء جلسة جديدة في نفس الـ Family
        API->>DB: إلغاء الجلسة القديمة بشرط revokedAt: null (منع Race Condition)
        API->>C: setAuthCookies بالتوكنات الجديدة + رد 200
    end

    Note over C,WS: تبديل الشركة النشطة: POST /auth/switch-organization
    C->>API: إرسال organizationId الجديد
    API->>DB: التحقق إن الشركة نشطة وللمستخدم عضوية نشطة بها
    API->>DB: تحديث activeOrganizationId في الـ Session
    API->>WS: disconnectSessionSockets لإجبار إعادة الربط بغرفة الشركة الجديدة
    API->>C: رد 200 بالشركة والصلاحيات الجديدة

    Note over C,WS: تغيير كلمة المرور: POST /auth/change-password
    C->>API: إرسال currentPassword و newPassword
    API->>DB: التحقق من الحالية ثم تحديث passwordHash و passwordChangedAt
    API->>DB: إلغاء كل الجلسات الأخرى للمستخدم
    API->>WS: فصل Socket.IO لكل الجلسات الأخرى
    API->>C: إصدار Access Token جديد للجلسة الحالية فقط + رد 200
```

### 2.3 مخطط عمل الـ WebSockets (`src/sockets/`)

```mermaid
flowchart TD
    CONN["عميل يحاول الاتصال عبر Socket.IO"] -->|"فحص Origin لمنع CSWSH"| ALLOW{"allowRequest: هل Origin في القائمة المسموحة؟"}
    ALLOW -->|"لا"| DENY_O["رفض الاتصال فورًا"]
    ALLOW -->|"نعم"| AUTH["socketAuthMiddleware"]
    AUTH -->|"قراءة Access Cookie والتحقق من JWT و Session و User و passwordChangedAt"| VALID{"هل المصادقة سليمة؟"}
    VALID -->|"لا"| DENY_A["رفض unauthorized"]
    VALID -->|"نعم"| BUILD["تعبئة socket.data من السيرفر فقط: userId, sessionId, organizationId, role"]
    BUILD -->|"الانضمام التلقائي للغرف الأساسية"| JOIN_AUTO["الانضمام إلى user:ID و session:ID و org:ID"]

    JOIN_AUTO -->|"حدث org:join"| EV1{"هل requestedOrgId يطابق socket.data.organizationId؟"}
    EV1 -->|"لا"| ACK_NO["رد ack: Forbidden منع اختراق الشركات"]
    EV1 -->|"نعم"| ACK_OK1["الانضمام لغرفة الشركة والرد ok: true"]

    JOIN_AUTO -->|"حدث conversation:join"| EV2{"هل المحادثة موجودة داخل نفس الشركة في DB؟"}
    EV2 -->|"لا"| ACK_404["رد ack: Conversation not found"]
    EV2 -->|"نعم"| ACK_OK2["الانضمام لغرفة org:ID:conv:CID والرد ok: true"]

    JOIN_AUTO -->|"حدث conversation:leave"| EV3["مغادرة غرفة المحادثة"]
```

### جدول دوال المصادقة والمستخدمين والـ Sockets

| الملف | الدالة | ماذا تفعل بالتفصيل؟ |
|---|---|---|
| [authService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/authService.js) | `slugify`, `buildUniqueSlug`, `buildSessionDocs` | دوال داخلية لتوليد Slug فريد للشركة وتجهيز مستند الـ Session مع تشفير الـ Refresh Token بـ SHA-256. |
| [authService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/authService.js) | `register` | تنشئ User + Organization + Owner Membership + Session داخل Transaction واحدة وتصدر JWT. |
| [authService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/authService.js) | `login` | تتحقق من القفل، تقارن كلمة المرور، تزيد العداد عند الخطأ، تتحقق من نشاط الحساب، وتفتح جلسة جديدة. |
| [authService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/authService.js) | `refreshSession` | تدوّر الـ Refresh Token داخل Transaction، وتكتشف إعادة استخدام توكن ملغى فتلغي كل الـ Family وتفصل الـ Sockets. |
| [authService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/authService.js) | `logout` | تلغي الجلسة الحالية (أو كل جلسات المستخدم لو `allSessions: true`) وتفصل اتصالات الـ Socket المرتبطة. |
| [authService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/authService.js) | `switchOrganization` | تتحقق من العضوية وتغير `activeOrganizationId` على الجلسة وتفصل الـ Socket لإعادة الربط. |
| [authService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/authService.js) | `getMe` | ترجع بيانات المستخدم وكل الشركات النشطة المتاحة له مع دوره وصلاحياته في الشركة النشطة. |
| [authService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/authService.js) | `changePassword` | تغير كلمة المرور، تحدث `passwordChangedAt`، تلغي كل الجلسات الأخرى وتفصلها، وتصدر Access Token جديد للجلسة الحالية. |
| [controllerAuth.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerAuth.js) | `register`, `login`, `refresh`, `logout`, `getMe`, `switchOrganization`, `changePassword` | تستدعي `authService`، تضبط أو تمسح الـ Cookies، وتسجل كل حدث أمني في `ActivityLog`. |
| [controllerUsers.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerUsers.js) | `getProfile`, `updateProfile` | قراءة وتحديث الملف الشخصي للمستخدم (`fullName`, `phone`, `preferredLocale`) مباشرة من `User` مع تسجيل قبل/بعد في `ActivityLog`. |
| [rooms.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/sockets/rooms.js) | `userRoom`, `sessionRoom`, `orgRoom`, `conversationRoom` | دوال تسمية الغرف القياسية لمنع تداخل الأحداث بين المستخدمين والشركات. |
| [socketAuth.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/sockets/socketAuth.js) | `parseCookies`, `socketAuthMiddleware` | مصادقة اتصال الـ WebSocket باستخدام الـ Cookie والتحقق الكامل من الـ Session والمستخدم والشركة. |
| [sockets/index.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/sockets/index.js) | `initSocket`, `getIO`, `emitToOrg`, `emitToConversation`, `disconnectSessionSockets`, `disconnectUserSockets`, `disconnectUserOrgSockets`, `closeSocket` | إدارة سيرفر Socket.IO، ربط Redis Adapter للتوسع الأفقي، بث الأحداث، والفصل الفوري عند تغيير الصلاحيات أو إلغاء الجلسات. |

---

## 3. الشركات، الأعضاء، الدعوات، وسجل النشاط

### 3.1 مخطط نقل الملكية (`transferOwnership`) وإدارة الأعضاء (`membershipService`)

```mermaid
flowchart TD
    subgraph OWN["نقل ملكية الشركة: POST /organizations/current/transfer-ownership"]
        O1["controllerOrganizations.transferOwnership"] -->|"التحقق أن الهدف ليس المالك الحالي"| O2["بدء Transaction"]
        O2 -->|"التأكد أن المرسل هو الـ Owner الفعلي"| O3["جلب عضوية المالك الحالي والعضو المستهدف"]
        O3 -->|"خفض المالك الحالي إلى Admin وحفظه أولًا"| O4["منع تعارض فهرس المالك الواحد unique_single_owner_per_org"]
        O4 -->|"ترقية الهدف إلى Owner وتحديث org.ownerId"| O5["حفظ التغييرات وإنهاء الـ Transaction"]
        O5 -->|"فصل Sockets للطرفين لتحديث الصلاحيات"| O6["disconnectUserOrgSockets"]
        O6 -->|"تسجيل ORG_OWNERSHIP_TRANSFER"| O7["رد 200"]
    end

    subgraph MEM["إدارة الأعضاء: changeRole / updateStatus / removeMember"]
        M1["التحقق من الهدف داخل نفس الشركة"] -->|"فحص الحماية الهرمية canManageRole"| M2{"هل الفاعل أعلى رتبة من العضو وليس هو نفسه؟"}
        M2 -->|"لا"| M_ERR["رفض 403 Forbidden"]
        M2 -->|"نعم"| M3{"نوع العملية"}
        M3 -->|"تغيير الدور (ممنوع تعيين Owner)"| M4["تحديث role وفصل Sockets العضو"]
        M3 -->|"تعليق / تفعيل العضوية"| M5["تحديث status وفصل Sockets عند التعليق"]
        M3 -->|"حذف العضو"| M6["حذف Membership وتصفير activeOrganizationId في جلساته وفصل Sockets"]
    end
```

### 3.2 مخطط دورة حياة الدعوات (`invitationService` + `emailService`)

```mermaid
sequenceDiagram
    participant ADM as Owner / Admin
    participant INV as invitationService
    participant DB as MongoDB
    participant MAIL as emailService (Mock/Noop)
    participant USR as المستخدم المدعو

    ADM->>INV: POST /invitations (email, role)
    INV->>INV: فحص INVITABLE_ROLES و canManageRole
    INV->>DB: فحص إن الشركة نشطة + المستخدم غير عضو + لم يتجاوز maxMembers + لا توجد دعوة معلقة
    INV->>DB: توليد Token عشوائي 32-byte وحفظ sha256 لمدة 7 أيام
    INV->>MAIL: sendInvitationEmail (يسجل في اللوج أو المصفوفة في MVP)
    INV->>ADM: رد 201 مع inviteToken و inviteUrl للمشاركة اليدوية

    USR->>INV: POST /invitations/accept (rawToken)
    INV->>DB: Invitation.unscoped البحث بـ sha256(rawToken) لاستنتاج الشركة
    alt الدعوة منتهية الصلاحية
        INV->>DB: تحديث الحالة إلى expired
        INV->>USR: رد 410 Gone
    else الإيميل لا يطابق المستخدم الحالي
        INV->>USR: رد 403 Forbidden
    else سليمة
        INV->>DB: Transaction: إعادة فحص maxMembers + إنشاء Membership
        INV->>DB: استهلاك الدعوة ذريًا (status: accepted) لمنع التكرار
        INV->>DB: تحديث Session.activeOrganizationId للشركة الجديدة
        INV->>USR: رد 200 بالشركة والعضوية والصلاحيات
    end
```

### جدول دوال الشركات والأعضاء والدعوات وسجل النشاط

| الملف | الدالة | ماذا تفعل بالتفصيل؟ |
|---|---|---|
| [organizationService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/organizationService.js) | `getOrganization`, `updateOrganization`, `transferOwnership` | جلب وتحديث بيانات الشركة (الاسم، العملة، التوقيت، بداية الأسبوع) مع حفظ `before/after`، ونقل الملكية داخل Transaction. |
| [membershipService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/membershipService.js) | `listMembers`, `changeMemberRole`, `updateMemberStatus`, `removeMember` | عرض الأعضاء وإدارة أدوارهم وحالاتهم مع تطبيق قاعدة `canManageRole` وفصل الـ Sockets فورًا عند أي تغيير أمني. |
| [invitationService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/invitationService.js) | `createInvitation`, `listInvitations`, `revokeInvitation`, `acceptInvitation` | إنشاء دعوة مشفرة التوكن، عرضها، إلغاؤها، وقبولها ذريًا داخل Transaction. |
| [emailService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/emailService.js) | `sendActivationEmail`, `sendPasswordResetEmail`, `sendInvitationEmail`, `getSentEmails`, `clearSentEmails` | طبقة تجريد للإيميلات (تعمل بوضع `mock` للاختبارات أو `noop` في MVP لحين ربط مزود SMTP/Resend). |
| [activityLogService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/activityLogService.js) | `listActivityLogs`, `getActivityLog` | البحث المفلتر والمصفح في سجل نشاط الشركة (بالفاعل، نوع الإجراء، المورد، النتيجة، والمدى الزمني). |
| [controllerActivityLogs.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerActivityLogs.js) | `getLogs`, `getActionTypes`, `getLog` | عرض السجلات وقائمة كل الـ 53 نوع من الـ `ACTIONS`. |

---

## 4. البيزنس، الحقائق بالإصدارات، المنتجات، القنوات، والتكاليف

### 4.1 مخطط إنشاء البيزنس (`businessService`) ونظام الحقائق بالإصدارات (`factService`)

```mermaid
flowchart TD
    subgraph BIZ["إدارة البيزنس: /api/v1/businesses"]
        B1["createBusiness"] -->|"جلب الشركة وعدّ البيزنس النشط"| B2{"هل activeCount >= maxBusinesses؟"}
        B2 -->|"نعم"| B_409["رفض 409 تجاوز حد الباقة"]
        B2 -->|"لا"| B3["إنشاء Business بإعدادات الشركة الافتراضية"]
        B4["updateBusiness"] -->|"حفظ لقطة before وتحديث الحقول"| B5["إرجاع business و before و after للـ Audit"]
        B6["softDeleteBusiness"] -->|"تعيين isDeleted: true و deletedAt"| B7["حذف ناعم يحفظ البيانات التاريخية"]
    end

    subgraph FACT["نظام الحقائق بالإصدارات: upsertFacts"]
        F1["استلام مصفوفة facts (يدوية أو من المحرك أو من المبيعات)"] -->|"التأكد من عدم تكرار نفس key في الدفعة"| F2["استخدام Session خارجي أو فتح Transaction جديدة"]
        F2 -->|"لكل حقيقة بالترتيب"| F3["البحث عن الإصدار الحالي isCurrent: true"]
        F3 -->|"موجود سابقًا"| F4["تعيين القديم isCurrent: false وحفظه أولًا لمنع تعارض الفهرس الفريد"]
        F3 -->|"جديد تمامًا"| F5["حساب version = 1"]
        F4 -->|"إنشاء الإصدار الجديد version + 1"| F6["حفظ Fact الجديد مع Decimal128"]
        F5 -->|"إنشاء الإصدار الأول"| F6
        F6 -->|"ربط القديم بالجديد عبر supersededBy"| F7["تحديث Fact القديم"]
        F7 -->|"بعد انتهاء كل الحقائق"| F8["زيادة Business.profileVersion ذريًا بـ 1"]
        F8 -->|"نجاح"| F9["إرجاع الحقائق الجديدة و profileVersion"]
    end
```

### 4.2 مخطط الكتالوج التجاري (المنتجات + القنوات التسويقية + بنود التكاليف)

```mermaid
flowchart LR
    PROD["productService"] -->|"create/update: تطبيع SKU للحروف الكبيرة وفحص عدم التكرار"| P_DB["حفظ في Product مع تحويل price و unitCost و inventory بـ Decimal128"]
    PROD -->|"softDeleteProduct"| P_DEL["isDeleted: true و isActive: false"]

    CHAN["marketingChannelService"] -->|"create/update: فحص تكرار key داخل البيزنس"| C_DB["حفظ MarketingChannel مع currentSpend/min/max و responseCurve بـ Decimal128"]
    CHAN -->|"deleteChannel"| C_DEL["حذف مباشر من DB"]

    COST["costItemService"] -->|"لو تم تمرير channelId"| C_GUARD["assertSameTenant التحقق إن القناة لنفس الشركة والبيزنس"]
    C_GUARD -->|"سليم"| CI_DB["حفظ CostItem مع amount بـ Decimal128 وتواريخ السريان"]
```

### جدول دوال البيزنس والملف التجاري

| الملف | الدالة | ماذا تفعل بالتفصيل؟ |
|---|---|---|
| [businessService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/businessService.js) | `createBusiness`, `listBusinesses`, `getBusiness`, `updateBusiness`, `softDeleteBusiness` | إدارة كيانات البيزنس مع فحص حد الباقة `maxBusinesses` والحذف الناعم. |
| [factService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/factService.js) | `upsertFacts`, `executeUpsertFacts`, `buildFactDoc`, `listCurrentFacts`, `getFactHistory` | تخزين الحقائق بنظام نسخ (Versioning) غير قابل للفقدان مع ربط `supersededBy` وتحديث `profileVersion`، وعرض تاريخ أي مفتاح أو فلترة الافتراضات فقط (`assumptionsOnly`). |
| [productService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/productService.js) | `createProduct`, `listProducts`, `getProduct`, `updateProduct`, `softDeleteProduct`, `mapInventoryInput` | CRUD كامل للمنتجات والـ SKU والمخزون والبحث بالاسم العربي/الإنجليزي والـ SKU. |
| [marketingChannelService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/marketingChannelService.js) | `createChannel`, `listChannels`, `getChannel`, `updateChannel`, `deleteChannel`, `mapResponseCurve` | CRUD لقنوات التسويق وميزانياتها ومنحنيات العائد الحدي (`responseCurve`) المستخدمة في التحسين الرياضي. |
| [costItemService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/costItemService.js) | `createCostItem`, `listCostItems`, `getCostItem`, `updateCostItem`, `deleteCostItem` | CRUD للتكاليف الثابتة والمتغيرة مع إمكانية ربطها بقناة تسويقية بعد فحص `assertSameTenant`. |

---

## 5. المحرك المالي النقي وجسر التحسين الرياضي

### 5.1 مخطط المحرك المالي (`computeService.runEngineComputation` + `src/core/engine/`)

```mermaid
flowchart TD
    REQ["POST /businesses/:id/computations/engine"] -->|"دمج baseCurrency الافتراضي مع المدخلات"| SVC["computeService.runEngineComputation"]
    SVC -->|"حساب inputHash عبر sha256(canonicalJson)"| CACHE{"هل useCache=true وتوجد نتيجة مكتملة بنفس inputHash؟"}
    CACHE -->|"نعم: Cache Hit"| RET_C["إرجاع النتيجة المخزنة فورًا مع cached: true (200)"]
    CACHE -->|"لا: Cache Miss"| DISPATCH["runFinancialModel(model, inputs)"]

    DISPATCH -->|"model = unit_economics_scenarios"| UE["computeUnitEconomicsScenarios"]
    UE -->|"فحص القيود وحساب السيناريو الأساسي بـ Decimal.js"| UE1["evaluateSingleScenario: صافي الإيراد، COGS بعد المرتجعات، الشحن، هامش المساهمة، نقطة التعادل"]
    UE1 -->|"تشغيل سيناريوهات conservative و optimistic"| UE2["توليد 5 حقائق مشتقة derivedFacts"]

    DISPATCH -->|"model = cashflow_runway"| CF["computeCashflowRunway"]
    CF -->|"حساب التدفق النقدي الصافي ومعدل الحرق والرصيد بعد إعادة الطلب"| CF1["حساب شهور الصمود runwayMonths وتوليد 3 حقائق مشتقة"]

    UE2 -->|"بدء Transaction"| SAVE["حفظ مستند Computation بحالة completed"]
    CF1 -->|"بدء Transaction"| SAVE
    SAVE -->|"لو persistDerivedFacts=true"| FACTS["upsertFacts بمصدر provenanceType: computed داخل نفس الـ Transaction"]
    FACTS -->|"تسجيل COMPUTE_ENGINE_RUN"| DONE["رد 201 بالنتيجة والحقائق المشتقة"]
```

### 5.2 مخطط جسر التحسين الرياضي مع خدمة Python (`computeService.runOptimization` + `orBridge` + `orClient`)

```mermaid
flowchart TD
    REQ["POST /businesses/:id/computations/optimize"] -->|"جلب Facts و Products و Channels و CostItems بالتوازي"| MAP["buildOrInputs(model, ...) إزالة أي PII أو أسماء بيزنس"]
    MAP -->|"تجهيز inputSnapshot وحساب inputHash"| CACHE{"هل النتيجة موجودة في الكاش؟"}
    CACHE -->|"نعم"| RET_C["إرجاع النتيجة المخزنة فورًا cached: true"]
    CACHE -->|"لا"| SIGN["orClient.postOptimize: فحص Zod + توقيع HMAC-SHA256 عبر buildSignedHeaders"]

    SIGN -->|"فحص Circuit Breaker (يفتح 30 ثانية بعد 3 فشل متتالي)"| CB{"هل الدائرة مغلقة؟"}
    CB -->|"مفتوحة"| ERR_CB["رفض 503 OR_CIRCUIT_OPEN وحفظ Computation failed"]
    CB -->|"مغلقة"| HTTP["POST /v1/optimize إلى خدمة Python OR أو mockOrService"]

    HTTP -->|"خطأ شبكة أو 503 أو Timeout"| RETRY["إعادة محاولة واحدة فقط (Single Retry)"]
    RETRY -->|"استمرار الفشل"| SAVE_FAIL["حفظ Computation بحالة failed بدون Facts ورمي 502/504"]

    HTTP -->|"استلام الرد JSON"| V1["Stage 1: فحص الرد بـ optimizeResponseSchema ومطابقة requestId"]
    V1 -->|"مخالفة العقد"| CV["رمي 502 CONTRACT_VIOLATION بدون حفظ أي شيء!"]
    V1 -->|"صالح شكليًا"| V2{"هل الحالة OPTIMAL أو FEASIBLE؟"}
    V2 -->|"نعم"| V2_RUN["Stage 2: إعادة فحص القيود الرياضية بـ Decimal.js (سقف الميزانية، MOQ، الحدود)"]
    V2_RUN -->|"اكتشاف مخالفة قيد"| CV
    V2_RUN -->|"كل القيود سليمة"| TX["Transaction: حفظ Computation"]
    V2 -->|"INFEASIBLE / TIMEOUT / RELAXED"| TX

    TX -->|"لو الحالة OPTIMAL/FEASIBLE/RELAXED"| OPT_F["extractOptimizedFacts ثم upsertFacts بمصدر provenanceType: optimized"]
    OPT_F -->|"تسجيل COMPUTE_OPTIMIZE_RUN"| DONE["رد 201 بالحل الأمثل و Shadow Prices"]
```

### جدول دوال المحرك المالي وجسر الـ OR

| الملف | الدالة | ماذا تفعل بالتفصيل؟ |
|---|---|---|
| [computeService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/computeService.js) | `runEngineComputation`, `runOptimization`, `listComputations`, `getComputation`, `computeInputHash`, `findCachedComputation`, `extractOptimizedFacts` | تدير الكاش بـ `inputHash`، تشغيل المحرك المالي أو استدعاء Python OR، التحقق الصارم، وحفظ النتيجة والحقائق المشتقة داخل Transaction. |
| [core/engine/index.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/engine/index.js) | `runFinancialModel` | موزع النماذج المالية النقية (`unit_economics_scenarios` و`cashflow_runway`). |
| [unitEconomics.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/engine/unitEconomics.js) | `computeUnitEconomicsScenarios`, `evaluateSingleScenario`, `clampRatio` | تحسب اقتصاديات الوحدة بدقة 28 رقم بـ `decimal.js` مع احتساب المرتجعات ونسبة الاسترداد وسيناريوهات متفائلة ومتحفظة ونقطة التعادل. |
| [cashflowRunway.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/engine/cashflowRunway.js) | `computeCashflowRunway` | تحسب صافي التدفق الشهري، معدل الحرق، الكاش المتبقي بعد إعادة طلب المخزون، وعدد شهور الصمود `runwayMonths`. |
| [mappers.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/orBridge/mappers.js) | `buildOrInputs`, `getFactNumber` | تحول بيانات البيزنس إلى مدخلات رقمية مجهولة الهوية للنماذج الأربعة: `budget_allocation`، `pricing_product_mix`، `inventory_cashflow`، `sales_capacity`. |
| [contractSchemas.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/orBridge/contractSchemas.js) | `capabilitiesResponseSchema`, `optimizeRequestSchema`, `optimizeResponseSchema` | عقود Zod الصارمة (`.strict()`) التي تحكم التواصل مع خدمة Python OR بكل الأرقام كـ Decimal Strings. |
| [signer.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/orBridge/signer.js) | `computeOrSignature`, `buildSignedHeaders`, `verifyOrSignature` | توقيع والتحقق من `X-Timestamp` و`X-Signature` (HMAC-SHA256) مع رفض أي فارق توقيت أكبر من 60 ثانية ومقارنة `timingSafeEqual`. |
| [responseValidators.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/orBridge/responseValidators.js) | `validateOrResponse` + 4 دوال فحص قيود داخلية | فحص على مرحلتين: (1) مطابقة Schema و`requestId`، (2) إعادة فحص القيود الفعلية بـ `decimal.js` (بهامش 0.01) قبل قبول أي حل. |
| [orClient.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/integrations/orClient.js) | `createOrClient`, `fetchCapabilities`, `postOptimize`, `getCircuitState` | عميل HTTP لخدمة OR مع `AbortSignal.timeout`، إعادة محاولة واحدة عند 503/الشبكة، وCircuit Breaker. |
| [mockOrService.js](file:///c:/Users/elite/Downloads/Rita-Backend/scripts/mockOrService.js) | `createMockOrServer`, `buildMockResponse` | سيرفر Node محلي يحاكي خدمة Python OR للتطوير والاختبار بدون انتظار خدمة الـ Python. |

---

## 6. المحادثات، خط أنابيب الذكاء الاصطناعي، نظام الثقة، وحجب الـ PII

### 6.1 مخطط إرسال رسالة في المحادثة (`conversationService.sendMessage`)

```mermaid
sequenceDiagram
    participant U as المستخدم (Frontend)
    participant CS as conversationService.sendMessage
    participant DB as MongoDB
    participant WS as Socket.IO (غرفة المحادثة)
    participant AI as core/ai/orchestrator (runAiTurn)

    U->>CS: POST /conversations/:id/messages (content, clientMessageId)
    CS->>DB: فحص وجود المحادثة وعدم أرشفتها
    alt رسالة مكررة بنفس clientMessageId (Idempotency)
        CS->>DB: جلب رد المساعد المقابل (seq + 1)
        CS->>U: رد 200 (duplicate: true) بدون استدعاء AI
    else رسالة جديدة
        CS->>DB: فحص حصة الرسائل الشهرية (aiMessagesPerMonth)
        CS->>DB: قفل ذري للمحادثة (processingState = processing) وحجز رقمين متتاليين (seqCounter += 2)
        Note over CS,DB: لو المحادثة مشغولة حاليًا -> رفض 409 Conflict
        CS->>DB: حفظ رسالة المستخدم (completed) وحجز رسالة المساعد (streaming)
        CS->>WS: بث حدث chat:stream.start
        CS->>DB: جلب الحقائق الحالية + آخر 5 حسابات مكتملة + آخر 12 رسالة سابقة بالتوازي
        CS->>AI: استدعاء runAiTurn مع onStreamChunk
        loop بث الجمل الموثقة فقط
            AI->>WS: بث حدث chat:stream.chunk لكل جملة مرت من StreamGate
        end
        alt نجح خط الأنابيب
            CS->>DB: حفظ محتوى الرد، bindings، trust، و usage على رسالة المساعد
            CS->>DB: تحرير القفل (processingState = idle) وتوليد عنوان تلقائي لو فارغ
            CS->>WS: بث حدث chat:stream.done بالرسالة النهائية
            CS->>U: رد 201 بالرسالتين ونتائج الثقة
        else حدث خطأ
            CS->>DB: تعليم رسالة المساعد والمحادثة بحالة failed
            CS->>WS: بث حدث chat:stream.error
            CS->>U: تمرير الخطأ لـ errorHandler
        end
    end
```

### 6.2 مخطط خط أنابيب الذكاء الاصطناعي ونظام منع الهلوسة الرقمية (`runAiTurn` + `core/trust/` + `core/pii/`)

```mermaid
flowchart TD
    IN["دخول رسالة المستخدم + آخر 12 رسالة + الحقائق + الحسابات"] -->|"الخطوة 1: تنظيف البيانات الشخصية"| PII["filterPii: حجب الإيميلات، IBAN، البطاقات/الرقم القومي، الهواتف، والأسماء المعروفة"]
    PII -->|"الخطوة 2: بناء سجل الأرقام الموثقة"| REG["buildNumberRegistry: تسجيل أرقام Facts + Computations + أرقام رسالة المستخدم بصيغة [[n:id]]"]
    REG -->|"الخطوة 3: تجهيز الـ Prompt الصارم"| PROMPT["buildSystemPrompt (عربي/إنجليزي): إلزام النموذج باستخدام [[n:id]] فقط ومنع اختراع أي رقم"]
    PROMPT -->|"الخطوة 4: استدعاء مزود الـ LLM المختار من .env"| GW["createLlmGateway: OpenAI / Anthropic / Gemini / Mock"]
    GW -->|"النص الأولي + التوصية المهيكلة"| TRUST["verifyAndEnforceTrust (repairPolicy.js)"]

    TRUST -->|"استبدال [[n:id]] وفحص أي رقم خام غير مستثنى"| BV["bindAndVerifyText: التحقق من كل رقم (مع استثناء التواريخ والسنوات وترقيم الخطوات)"]
    BV -->|"هل يوجد أرقام غير موثقة أو Placeholders مجهولة؟"| CHK{"totalUnverified === 0 والتوصية سليمة؟"}

    CHK -->|"نعم: 100% موثق"| VER["الحالة: verified (اعتماد النص المربوط بـ Intl)"]
    CHK -->|"لا"| REP{"هل repairAttempts < maxRepairs (بحد أقصى 2)؟"}

    REP -->|"نعم: محاولة إصلاح محدودة"| FIX["buildRepairPrompt: إرسال الأرقام المرفوضة للـ LLM لإزالتها وإعادة الصياغة"]
    FIX -->|"إعادة الفحص"| BV

    REP -->|"استنفاد محاولات الإصلاح"| REC{"هل التوصية المهيكلة نفسها فيها رقم غير موثق؟"}
    REC -->|"نعم: حجب كامل للتوصية"| BLK["الحالة: unverified + إرجاع missingDataPrompt وطلب بيانات ناقصة"]
    REC -->|"لا: المشكلة في النص السردي فقط"| MASK["maskUnverifiedInText: استبدال الأرقام غير الموثقة بـ [غير موثق] -> الحالة: partial"]

    VER -->|"الخطوة 6: بوابة البث الآمن"| GATE["createStreamingTrustGate: بث الجمل بدون أرقام فورًا، وحجز الجمل المحتوية أرقام لحين التحقق/الحجب"]
    MASK -->|"الخطوة 6: بوابة البث الآمن"| GATE
    BLK -->|"الخطوة 6: بوابة البث الآمن"| GATE
    GATE -->|"إخراج آمن بدون أي رقم غير موثق"| OUT["النتيجة النهائية + إحصائيات التوكنز والوقت"]
```

### جدول دوال المحادثات والذكاء الاصطناعي والثقة والـ PII

| الملف | الدالة | ماذا تفعل بالتفصيل؟ |
|---|---|---|
| [conversationService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/conversationService.js) | `createConversation`, `listConversations`, `getConversationWithMessages`, `deleteConversation`, `sendMessage`, `buildDefaultGateway` | إدارة المحادثات، فحص صلاحية الحذف (`own` أو Admin/Owner)، منع التكرار بـ `clientMessageId`، قفل التزامن، حصة الشهر، وربط Socket.IO بـ `runAiTurn`. |
| [pipeline.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/ai/orchestrator/pipeline.js) | `runAiTurn` | المنسق الحتمي ذو الـ 6 خطوات (PII ⬅️ Registry ⬅️ Prompt ⬅️ Gateway ⬅️ Trust/Repair ⬅️ StreamGate). |
| [gateway/index.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/ai/gateway/index.js) | `createLlmGateway` | مصنع يختار محول المزود (`openai`, `anthropic`, `gemini`, `mock`) حسب `.env`. |
| [openaiAdapter.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/ai/gateway/openaiAdapter.js) | `createOpenAiAdapter` -> `generate` | يستدعي `POST /chat/completions` بـ `AbortSignal.timeout` ويرجع النص واستهلاك التوكنز والزمن. |
| [anthropicAdapter.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/ai/gateway/anthropicAdapter.js) | `createAnthropicAdapter` -> `generate` | يستدعي Anthropic `POST /messages` ويجمع مقاطع النص ويرجع الاستهلاك. |
| [geminiAdapter.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/ai/gateway/geminiAdapter.js) | `createGeminiAdapter` -> `generate` | يستدعي Gemini `:generateContent` مع `systemInstruction` ويرجع النص و`usageMetadata`. |
| [mockAdapter.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/ai/gateway/mockAdapter.js) | `createMockLlmAdapter` -> `generate` | محول محاكاة للاختبار والتطوير يدعم `customGenerator` أو يولد ردًا مرتبطًا بأول `bindingId` بالعربي/الإنجليزي. |
| [systemPrompts.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/ai/prompts/systemPrompts.js) | `buildSystemPrompt`, `buildRepairPrompt` | تبني تعليمات النظام الملزمة باللغة المطلوبة مع سجل الأرقام، وتبني رسالة الإصلاح عند رفض أرقام غير موثقة. |
| [numberRegistry.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/trust/numberRegistry.js) | `normalizeDigits`, `buildNumberRegistry` | تطبع الأرقام العربية/الهندية (`٠-٩`) وتجمع كل الأرقام المسموحة من الحقائق والحسابات ورسالة المستخدم مع تقريبها بدقات العرض المختلفة. |
| [binderAndVerifier.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/trust/binderAndVerifier.js) | `formatBoundValue`, `bindAndVerifyText`, `maskUnverifiedInText` | تربط `[[n:id]]` بقيم منسقة بـ `Intl` (عملة/نسبة)، وتفحص أي أرقام خام وتستثني التواريخ والترقيم، وتحجب أي رقم غير موثق بـ `[غير موثق]`. |
| [repairPolicy.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/trust/repairPolicy.js) | `verifyAndEnforceTrust`, `checkRecommendationNumbers` | تطبق سياسة الإصلاح المحدود (سقف 1–2 محاولة) وتحدد النتيجة النهائية: `verified` أو `partial` أو حجب كامل `unverified`. |
| [streamGate.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/trust/streamGate.js) | `createStreamingTrustGate` (`push`, `flush`) | تبث النص الخالي من الأرقام فورًا، وتحجز أي جملة تحتوي رقمًا أو `[[n:` لحين اكتمال الجملة والتحقق منها قبل إرسالها للعميل. |
| [piiFilter.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/pii/piiFilter.js) | `filterPii`, `looksLikePhone` | تحجب الإيميلات وIBAN وأرقام البطاقات والرقم القومي وأرقام الهواتف والأسماء المعروفة قبل خروج أي نص للـ LLM. |

---

## 7. رفع ملفات المبيعات، التحليل، الطوابير الخلفية، والكنس التلقائي

### 7.1 مخطط رفع وتحليل ملف مبيعات CSV/XLSX (`upload.js` ⬅️ `uploadService.js` ⬅️ `analysisWorker.js` ⬅️ `salesAnalyzer.js`)

```mermaid
flowchart TD
    UP["POST /businesses/:id/uploads/sales (ملف file)"] -->|"1. تحميل في الذاكرة حتى 10MB"| MUL["salesUpload.single('file')"]
    MUL -->|"2. فحص الامتداد والـ Magic Bytes الحقيقية"| MAG["verifySalesFileMagicBytes: منع أي ملف Binary متنكر كـ CSV"]
    MAG -->|"تجهيز req.verifiedFile"| SVC["uploadService.uploadAndAnalyzeSales"]
    SVC -->|"حساب checksumSha256 ورفع الملف"| ST["storageService.uploadBuffer (Cloudinary أو Memory)"]
    ST -->|"إنشاء FileRecord مع retentionUntil = +30 يوم"| FDB["حفظ FileRecord (ولو فشل DB يُحذف الملف فورًا من التخزين!)"]
    FDB -->|"إنشاء Job (queued) و DatasetAnalysis (queued)"| QCHK{"هل Redis/BullMQ مفعل؟ (isBullMqEnabled)"}

    QCHK -->|"نعم: الإنتاج مع Redis"| ENQ["إضافة المهمة لطابور dataset-analysis (3 محاولات + Backoff)"]
    QCHK -->|"لا: التطوير والاختبارات بدون Redis"| RUN["تنفيذ فوري: processDatasetAnalysisJob"]
    ENQ -->|"عامل الخلفية يلتقط المهمة"| RUN

    subgraph WORKER["عامل التحليل: src/jobs/workers/analysisWorker.js"]
        RUN -->|"تحديث Job = running و Analysis = processing"| DL["تحميل الملف من storageService.downloadBuffer"]
        DL -->|"توجيه حسب mimeType إلى CSV Stream أو ExcelJS"| AN["analyzeSalesDataset (src/core/data/salesAnalyzer.js)"]
        AN -->|"كشف أعمدة PII + فحص أول 50 صف بـ filterPii + تجميع الإيرادات والمرتجعات والـ SKUs بدون حفظ صفوف خام"| DF["استخراج derivedFacts: avg_order_value, return_rate, analyzed_total_orders"]
        DF -->|"حفظ الحقائق المشتقة"| UPS["upsertFacts (provenanceType: user_data, confidence: 0.95)"]
        UPS -->|"تحديث File = ready و Analysis = completed و Job = succeeded"| EV_OK["emitToOrg: بث حدث job:completed عبر Socket.IO"]
        RUN -.->|"عند أي خطأ"| EV_FAIL["تعليم Analysis و Job كـ failed + بث job:failed"]
    end
```

### 7.2 مخطط الكنس التلقائي للملفات المنتهية (`retentionSweeper.js`) والحذف الآمن (`deleteUpload`)

```mermaid
flowchart LR
    SWEEP["runRetentionSweep(now, batchSize=100)"] -->|"استعلام عبر كل الشركات: FileRecord.unscoped"| FIND["جلب حتى 100 ملف حيث retentionUntil <= now ولم يُحذف"]
    FIND -->|"لكل ملف بالترتيب"| STEP1["الخطوة 1 (إلزامي أولًا): storage.deleteFile حذف الملف الفعلي من التخزين"]
    STEP1 -->|"نجح الحذف الفعلي"| STEP2["الخطوة 2: تحديث FileRecord في DB إلى status: deleted و deletedAt"]
    STEP1 -.->|"فشل الحذف الفعلي"| RETRY_NEXT["تسجيل الخطأ وزيادة عداد failed وإعادة المحاولة في الكنس القادم (منع الملفات اليتيمة)"]
    STEP2 -->|"زيادة عداد swept"| SUM["إرجاع الملخص: { scanned, swept, failed }"]
```

### جدول دوال الرفع والتحليل والطوابير والتخزين

| الملف | الدالة | ماذا تفعل بالتفصيل؟ |
|---|---|---|
| [uploadService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/uploadService.js) | `uploadAndAnalyzeSales`, `listUploads`, `getUploadWithAnalysis`, `getSignedDownload`, `deleteUpload`, `listJobs`, `getJob` | رفع الملف مع تعويض الحذف لو فشلت DB، تشغيل/جدولة التحليل، إصدار روابط تحميل موقعة لمدة 5 دقائق، وحذف الملف الفعلي قبل تحديث DB مع فحص الملكية (`own`). |
| [queues.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/jobs/queues.js) | `QUEUE_NAMES`, `isBullMqEnabled`, `getQueue`, `closeQueues` | إدارة 5 طوابير BullMQ (`dataset-analysis`, `report-render`, `market-research`, `data-requests`, `retention-sweeper`) وإغلاقها بأمان. |
| [analysisWorker.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/jobs/workers/analysisWorker.js) | `processDatasetAnalysisJob` | ينزل الملف، يحلله عبر `salesAnalyzer`، يحفظ الحقائق المشتقة، يحدث حالة `Job/Analysis/File`، ويبث `job:completed` أو `job:failed`. |
| [retentionSweeper.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/jobs/workers/retentionSweeper.js) | `runRetentionSweep` | يمسح الملفات المنتهية الصلاحية على دفعات بحذف الملف الفعلي أولًا ثم تحديث قاعدة البيانات. |
| [salesAnalyzer.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/data/salesAnalyzer.js) | `analyzeSalesDataset`, `analyzeCsvBuffer`, `analyzeXlsxBuffer`, `createAccumulator` | قراءة CSV بالـ Streaming وXLSX بـ ExcelJS، تطابق الأعمدة بالعربي والإنجليزي، كشف الـ PII، حساب AOV ونسبة المرتجعات والسلسلة الشهرية وأعلى 20 SKU بدون تخزين الصفوف الخام. |
| [storageService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/integrations/storageService.js) | `uploadBuffer`, `downloadBuffer`, `getSignedUrl`, `deleteFile`, `hasMemoryObject`, `clearMemoryStore` | طبقة تخزين موحدة تدعم `cloudinary` (authenticated) و`memory` (للاختبارات/التطوير) مع روابط موقعة مؤقتة. |

---

## 8. خطط العمل، المتابعة الأسبوعية، سجل القرارات، والـ Playbooks

### 8.1 مخطط خطط العمل (`actionPlanService`) والمتابعة الأسبوعية (`checkInService`)

```mermaid
flowchart TD
    subgraph AP["خطط العمل: /businesses/:id/plans"]
        P1["createActionPlan"] -->|"فحص assertSameTenant لـ sourceComputationIds و conversationId"| P2["بدء Transaction: حساب version = latest + 1"]
        P2 -->|"لو activate === true"| P3["تحويل أي خطة نشطة سابقة إلى superseded وإلغاء isActive"]
        P3 -->|"إنشاء ActionPlan الجديدة"| P4["حفظ الخطوات مع Decimal128 لـ baseline/target"]

        ACT["activateActionPlan"] -->|"رفض لو الخطة completed"| ACT2["Transaction: تحويل الخطط النشطة الأخرى إلى superseded وتفعيل الهدف"]

        STEP["updatePlanStep"] -->|"تحديث حالة الخطوة: todo / in_progress / done / skipped"| ST2["ضبط startedAt و completedAt تلقائيًا"]
        ST2 -->|"هل كل الخطوات أصبحت done أو skipped؟"| AUTO{"إكمال تلقائي للخطة؟"}
        AUTO -->|"نعم والخطة active"| COMP["تغيير حالة الخطة إلى completed و isActive = false"]
        AUTO -->|"لا"| SAVE_P["حفظ الخطة"]
    end

    subgraph CI["المتابعة الأسبوعية: POST /businesses/:id/check-ins"]
        C1["createCheckIn"] -->|"فحص assertSameTenant لـ planId"| C2["حساب بداية الأسبوع getWeekStart حسب timezone و weekStartsOn للشركة"]
        C2 -->|"فحص عدم وجود CheckIn مكرر لنفس الأسبوع"| C3{"هل يوجد CheckIn لهذا الأسبوع؟"}
        C3 -->|"نعم"| C409["رفض 409 Conflict"]
        C3 -->|"لا"| C4["إنشاء مستند CheckIn مع reportedMetrics بـ Decimal128"]
        C4 -->|"لو فيه stepUpdates"| C5["تحديث حالات الخطوات المرتبطة في ActionPlan"]
        C5 -->|"تحويل reportedMetrics إلى حقائق جديدة"| C6["استدعاء upsertFacts (sourceRef: weekly_checkin:YYYY-MM-DD)"]
    end
```

### 8.2 مخطط مزامنة واختيار الـ Playbooks (`playbookService` + `core/playbooks/`) وسجل القرارات

```mermaid
flowchart LR
    subgraph SYNC["مزامنة ملفات YAML: scripts/syncPlaybooks.js"]
        Y1["قراءة كل ملفات .yaml في content/playbooks"] -->|"parsePlaybookYaml بـ JSON_SCHEMA الآمن + Zod"| Y2["validatePlaybookData: فحص الحقول واللغتين en/ar"]
        Y2 -->|"Upsert في MongoDB بمفتاح {playbookId, version}"| Y3["مجموعة Playbooks العامة"]
    end

    subgraph REC["توصية الـ Playbooks للبيزنس: GET /businesses/:id/playbooks/recommended"]
        R1["recommendPlaybooksForBusiness"] -->|"جلب Business + مفاتيح الحقائق الحالية + كل الـ Playbooks النشطة"| R2["selectPlaybooks (playbookSelector.js)"]
        R2 -->|"فلترة صارمة على الـ niche ثم حساب النقاط"| R3["نقاط: niche +30 • bottleneck +40 • stage +20 • channels حتى +20 • facts_ready +10 • evidence +15/+8/+2"]
        R3 -->|"ترتيب تنازلي بالنقاط ثم أبجدي بـ playbookId"| R4["إرجاع أفضل N Playbooks مع matchedCriteria و missingFacts"]
    end

    subgraph DEC["سجل القرارات: decisionLogService"]
        D1["createDecision"] -->|"فحص assertSameTenant لـ linkedComputationId و linkedMessageId"| D2["حفظ DecisionLog مع madeBy و decidedAt"]
    end
```

### جدول دوال خطط العمل والمتابعة والقرارات والـ Playbooks

| الملف | الدالة | ماذا تفعل بالتفصيل؟ |
|---|---|---|
| [actionPlanService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/actionPlanService.js) | `createActionPlan`, `activateActionPlan`, `updatePlanStep`, `listActionPlans`, `getActionPlan`, `mapSteps` | إدارة إصدارات خطط العمل وضمان وجود خطة واحدة نشطة فقط لكل بيزنس (داخل Transaction) والإكمال التلقائي عند إنهاء كل الخطوات. |
| [checkInService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/checkInService.js) | `createCheckIn`, `listCheckIns` | تسجيل متابعة أسبوعية واحدة لكل أسبوع (حسب المنطقة الزمنية وبداية الأسبوع للشركة)، وتحديث خطوات الخطة وحقائق البيزنس تلقائيًا. |
| [decisionLogService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/decisionLogService.js) | `createDecision`, `listDecisions`, `deleteDecision` | توثيق القرارات الإدارية وربطها اختياريًا بنتائج الحسابات أو رسائل المحادثة بعد التحقق من عزل الشركة. |
| [playbookService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/playbookService.js) | `syncPlaybooksFromDir`, `listPlaybooks`, `getPlaybook`, `recommendPlaybooksForBusiness` | مزامنة الكتالوج من ملفات YAML وعرضه وترشيح أفضل خطط عمل للبيزنس. |
| [playbookValidator.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/playbooks/playbookValidator.js) | `parsePlaybookYaml`, `validatePlaybookData`, `playbookYamlSchema` | تحليل YAML الآمن وفحصه بـ Zod مع إلزام وجود النصين الإنجليزي والعربي. |
| [playbookSelector.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/playbooks/playbookSelector.js) | `selectPlaybooks` | محرك ترشيح حتمي بنظام نقاط يرجع المعايير المتطابقة والحقائق الناقصة لتطبيق كل Playbook. |
| [syncPlaybooks.js](file:///c:/Users/elite/Downloads/Rita-Backend/scripts/syncPlaybooks.js) | `run()` | سكريبت CLI يتصل بقاعدة البيانات ويزامن ملفات `content/playbooks/*.yaml`. |

---

## 9. التقارير، بوابة منع الهلوسة، المراجعة البشرية، وأبحاث السوق

### 9.1 مخطط تصدير التقارير ومشاركتها (`reportService` + `core/reports/`)

```mermaid
flowchart TD
    EXP["POST /businesses/:id/reports"] -->|"1. فحص حصة التقارير الشهرية (reportsPerMonth)"| Q{"هل تم تجاوز الحد؟"}
    Q -->|"نعم"| E429["رفض 429 Too Many Requests"]
    Q -->|"لا"| TG["2. assertSameTenant على includedComputationIds و includedPlanId"]
    TG -->|"3. بناء حمولة التقرير وفحص بوابة منع الهلوسة"| GATE["buildReportPayload (core/reports/payloadBuilder.js)"]
    GATE -->|"حساب payloadHash و trustSummary (verified / unverified)"| PASS{"هل passedGate === true؟ (صفر غير موثق + يوجد موثق)"}
    PASS -->|"لا: توجد حسابات فاشلة أو غير موثقة"| E422["حجب التصدير فورًا: 422 Unprocessable Entity"]
    PASS -->|"نعم: كل الأرقام موثقة"| JOB["إنشاء Job بحالة running وتوليد الملف"]

    JOB -->|"format = pdf"| PDF["renderPdfBuffer (HTML + Playwright أو Minimal PDF Fallback)"]
    JOB -->|"format = docx"| DOCX["buildDocxBuffer (مكتبة docx بجداول RTL/LTR أصلية)"]

    PDF -->|"رفع الملف للتخزين"| UP["storageService.uploadBuffer ثم حفظ FileRecord و Report"]
    DOCX -->|"رفع الملف للتخزين"| UP
    UP -->|"لو requireReview === true"| REV["إنشاء ReviewQueueItem للمراجعة البشرية"]
    UP -->|"إكمال Job وإرسال إشعار"| NOTIF["createNotification(report_ready) + رد 201"]

    subgraph SHARE["المشاركة الخارجية: createShareLink و accessSharedReport"]
        SH1["POST /reports/:id/share"] -->|"توليد Token عشوائي وحفظ sha256 وتاريخ الانتهاء"| SH2["إرجاع رابط /shared/reports/:token"]
        SH3["GET /api/v1/shared/reports/:token (بدون Auth)"] -->|"Report.unscoped البحث بالهاش وفحص عدم الإلغاء أو الانتهاء"| SH4["زيادة downloadCount وإرجاع signedUrl مؤقت 180 ثانية"]
    end
```

### 9.2 مخطط طابور المراجعة البشرية (`reviewQueueService`) وأبحاث السوق (`marketResearchService`)

```mermaid
flowchart LR
    subgraph RQ["طابور المراجعة: /api/v1/admin/review-queue (reviewer / platform_admin)"]
        Q1["listReviewQueue"] -->|"reviewer يرى المسند له أو pending غير المسند؛ admin يرى الكل"| Q2["ترتيب بالأولوية ثم الأقدم"]
        Q3["getReviewItemReportFile"] -->|"تقليل البيانات Data Minimization: ملف التقرير فقط بدون بيانات الشركة"| Q4["إرجاع signedUrl مؤقت 180 ثانية"]
        Q5["resolveReviewItem"] -->|"تحديث حالة ReviewQueueItem + مزامنة القرار على Report.review"| Q6["تسجيل REVIEW_RESOLVE في سجل الشركة"]
    end

    subgraph MR["أبحاث السوق: /businesses/:id/research"]
        M1["recordMarketSignal"] -->|"لو source === google_trends"| M_400["رفض 400 (مؤجل في MVP - قرار Q4)"]
        M1 -->|"لو google_places والمنافسون فارغون"| M2["placesClient.searchPlacesCompetitors (Google Places API v1)"]
        M2 -->|"حساب مؤشر التشبع من 0 إلى 1 بـ Decimal.js"| M3["computeSaturationIndex: الكثافة 50% + التقييم 20% + المراجعات 30%"]
        M1 -->|"إدخال يدوي للمنافسين"| M3
        M3 -->|"حفظ MarketSignal بصلاحية 7 أيام (expiresAt)"| M4["رد 201 بالمؤشر والبيانات"]
    end
```

### جدول دوال التقارير والمراجعة البشرية وأبحاث السوق

| الملف | الدالة | ماذا تفعل بالتفصيل؟ |
|---|---|---|
| [reportService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/reportService.js) | `exportReport`, `listReports`, `downloadReport`, `createShareLink`, `accessSharedReport`, `deleteReport` | تصدير PDF/DOCX بعد بوابة منع الهلوسة، إصدار روابط تحميل ومشاركة مؤقتة، وحذف التقرير ناعمًا مع إلغاء كل روابط مشاركته فورًا. |
| [payloadBuilder.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/reports/payloadBuilder.js) | `buildReportPayload` | يجمع الأرقام الموثقة فقط من الحسابات المكتملة، يبني `payloadHash` حتمي، ويفعّل بوابة `passedGate`. |
| [pdfRenderer.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/reports/pdfRenderer.js) | `renderReportHtml`, `renderPdfBuffer` | يبني HTML عربي RTL أو إنجليزي LTR، ويدعم Playwright أو مولد PDF 1.4 مدمج كـ Fallback. |
| [docxBuilder.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/reports/docxBuilder.js) | `buildDocxBuffer` | يولد ملف Word `.docx` بجداول ثنائية الاتجاه RTL/LTR أصلية. |
| [reviewQueueService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/reviewQueueService.js) | `listReviewQueue`, `getReviewItemReportFile`, `resolveReviewItem` | إدارة مراجعة التقارير البشرية مع تطبيق مبدأ تقليل البيانات للمراجع ومزامنة القرار مع التقرير. |
| [marketResearchService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/marketResearchService.js) | `recordMarketSignal`, `listMarketSignals` | جلب بيانات المنافسين من Google Places أو إدخال يدوي، حساب مؤشر التشبع، وتخزينها بـ TTL أسبوع. |
| [placesClient.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/integrations/placesClient.js) | `searchPlacesCompetitors` | عميل HTTP لـ Google Places API (`places:searchText`) بـ Timeout 15 ثانية. |
| [saturationScorer.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/core/research/saturationScorer.js) | `computeSaturationIndex` | يحسب مؤشر تشبع السوق بين `0.0000` و`1.0000` بدقة `Decimal.js`. |

---

## 10. المدفوعات والاشتراكات، طلبات الخصوصية، الإشعارات، ولوحة الأدمن

### 10.1 مخطط المدفوعات والاشتراكات والـ Webhooks (`paymentService` + `adapters/`)

```mermaid
flowchart TD
    subgraph CHK["بدء الدفع وإلغاء الاشتراك"]
        C1["POST /billing/checkout"] -->|"فحص الباقة في PLAN_CATALOG وجلب المحول عبر getPaymentAdapter"| C2["adapter.createCheckout(org, plan) -> مرجع أو رابط دفع"]
        CAN["POST /billing/subscriptions/:id/cancel"] -->|"استدعاء adapter.cancel ثم تعيين status: cancelled و isLive: false"| CAN2["حفظ الاشتراك الملغي"]
    end

    subgraph PAY["تأكيد الدفع: Webhook أو تسجيل يدوي من الأدمن"]
        WH["POST /webhooks/payments/:provider (Raw Body)"] -->|"1. فحص توقيع HMAC بـ timingSafeEqual"| VER{"adapter.verifyWebhook صالح؟"}
        VER -->|"لا"| E401["رفض 401 Unauthorized"]
        VER -->|"نعم"| PARSE["2. adapter.parseEvent استخراج الحدث والميتاداتا"]
        MAN["POST /admin/billing/manual-payment (platform_admin)"] -->|"بناء حدث manual:reference"| APPLY

        PARSE -->|"استدعاء الدالة الموحدة"| APPLY["applyConfirmedPayment"]
        APPLY -->|"فحص منع التكرار Idempotency بـ (provider, providerEventId)"| DUP{"هل الدفعة مسجلة من قبل؟"}
        DUP -->|"نعم"| RET_DUP["رد 200 مع duplicate: true بدون تعديل أي رصيد"]
        DUP -->|"لا"| TX["Transaction: تحديث/إنشاء Subscription نشط + مزامنة Organization.planLimits + حفظ Payment"]
        TX -->|"تسجيل BILLING_PAYMENT_RECORDED"| RET201["رد 201"]
    end
```

### 10.2 مخطط طلبات تصدير ومسح البيانات (`dataRequestService`)

```mermaid
flowchart TD
    REQ["POST /api/v1/data-requests"] -->|"لو scope = business: فحص assertSameTenant"| JOB["إنشاء Job مبدئي وتحديد نوع الطلب"]
    JOB -->|"type = export"| EXP["executeExportDataRequest (فوري)"]
    EXP -->|"تجميع كل بيانات الشركة/البيزنس في JSON ورفعه للتخزين"| EXP2["حفظ FileRecord بصلاحية 7 أيام (RETENTION_EXPORT_FILE_DAYS)"]
    EXP2 -->|"تحديث DataRequest = completed و Job = succeeded"| DL["GET /data-requests/:id/download -> رابط موقع 180 ثانية (أو 410 لو انتهى)"]

    JOB -->|"type = deletion"| OBL["checkLegalFinancialObligations: فحص اشتراك نشط أو مدفوعات مدفوعة"]
    OBL -->|"توجد التزامات تمنع المسح"| REJ["حفظ DataRequest بحالة rejected وإلغاء Job"]
    OBL -->|"لا توجد موانع"| TOK["توليد confirmationToken (صالح 24 ساعة) وحفظ sha256 -> حالة awaiting_confirmation"]
    TOK -->|"المالك يؤكد الطلب: POST /:id/confirm"| CONF["confirmDeletionRequest: فحص الانتهاء ومطابقة التوكن بـ timingSafeEqualHex"]
    CONF -->|"تطابق صحيح"| CASC["executeSafeCascadeDeletion (على دفعات خارج Transaction ضخم)"]
    CASC -->|"1. حذف الملفات الفعلية أولًا من التخزين (R-06)"| C1["2. حذف الرسائل، المحادثات، الحقائق، المنتجات، القنوات، التكاليف، الخطط، التحليلات"]
    C1 -->|"3. حذف ناعم للتقارير والبيزنس (والشركة لو org scope) + إبقاء Computations للنزاهة"| C2["تحديث DataRequest = completed و Job = succeeded"]
```

### 10.3 مخطط الإشعارات (`notificationService`) وصلاحيات أدمن المنصة والـ Break-Glass (`platformAdminService`)

```mermaid
flowchart LR
    subgraph NOTIF["الإشعارات: /api/v1/notifications"]
        N1["createNotification"] -->|"حفظ في DB + لو scope = org"| N2["emitToOrg بث حدث notification:new"]
        N3["listMyNotifications / markNotificationRead"] -->|"استعلام مقيد بالمستخدم: إشعارات الشركة النشطة أو global فقط (R-15)"| N4["إرجاع أو تعليم مقروء readAt"]
    end

    subgraph ADM["أدمن المنصة: /api/v1/admin (platform_admin فقط)"]
        A1["getPlatformOverview"] -->|"أعداد مجمعة فقط (مستخدمون، شركات، رسائل AI) بدون أي محتوى خاص"| A1_R["رد 200"]
        A2["setOrganizationStatus"] -->|"تحديث حالة الشركة؛ ولو suspended"| A2_WS["فصل Sockets كل أعضاء الشركة فورًا!"]
        A3["grantBreakGlassAccess"] -->|"فحص المدة 1..60 دقيقة وتوليد grantId"| A3_N["إرسال إشعار إلزامي فوري لمالك الشركة + تسجيل Audit من نوع admin"]
    end
```

### جدول دوال المدفوعات والخصوصية والإشعارات والأدمن

| الملف | الدالة | ماذا تفعل بالتفصيل؟ |
|---|---|---|
| [paymentService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/payments/paymentService.js) | `PLAN_CATALOG`, `getPlanDefinition`, `createCheckout`, `getBillingSummary`, `handlePaymentWebhook`, `recordManualPayment`, `applyConfirmedPayment`, `cancelSubscription` | منطق الاشتراكات والفوترة المستقل عن أي مزود، مع منع تكرار الـ Webhooks ومزامنة `planLimits` داخل Transaction. |
| [adapterBase.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/payments/adapters/adapterBase.js) | `assertValidPaymentAdapter` | يتحقق إن أي Payment Adapter ينفذ الدوال الخمسة المطلوبة (`createCheckout`, `verifyWebhook`, `parseEvent`, `cancel`, `refund`). |
| [adapterManual.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/payments/adapters/adapterManual.js) | `adapterManual` | المحول الافتراضي للـ MVP للدفع اليدوي مع توقيع HMAC-SHA256 للـ Webhooks. |
| [adapters/index.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/payments/adapters/index.js) | `registerPaymentAdapter`, `getPaymentAdapter`, `listPaymentProviders` | سجل محولات الدفع لتسهيل إضافة Paymob أو Stripe لاحقًا بملف واحد فقط. |
| [dataRequestService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/dataRequestService.js) | `createDataRequest`, `executeExportDataRequest`, `confirmDeletionRequest`, `cancelDataRequest`, `listDataRequests`, `getExportDownloadUrl` | إدارة تصدير البيانات ومسحها الآمن المتدرج مع فحص الالتزامات المالية والقانونية وتأكيد المالك بالتوكن. |
| [notificationService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/notificationService.js) | `createNotification`, `listMyNotifications`, `markNotificationRead` | إنشاء وبث وقراءة إشعارات المستخدم المعزولة بين الشركة النشطة والإشعارات العامة. |
| [platformAdminService.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/services/platformAdminService.js) | `getPlatformOverview`, `setOrganizationStatus`, `grantBreakGlassAccess` | إحصائيات المنصة المجمعة، تعليق/تفعيل الشركات مع قطع الـ Sockets، والوصول الاستثنائي `break-glass` (بحد أقصى 60 دقيقة وإشعار المالك). |

---

## 11. دليل شامل لكل الدوال المساعدة (`src/utils/`) وملفات الإعداد (`src/config/`)

### 11.1 كل دوال `src/utils/`

| الملف | الدوال المُصدّرة | الوظيفة بالعربي |
|---|---|---|
| [AppError.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/utils/AppError.js) | `AppError`, `AppError.create` | كلاس الأخطاء التشغيلية المتوقعة مع `statusCode` و`details` لتمييزها عن أخطاء الكود غير المتوقعة. |
| [fail.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/utils/fail.js) | `fail(message, code, details)` | اختصار سريع لإنشاء `AppError` في كل الـ Services والـ Middlewares. |
| [respond.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/utils/respond.js) | `send(res, data, code, message)` | توحيد شكل الرد الناجح: `{ status: "success", message?, data }`. |
| [httpStatusText.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/utils/httpStatusText.js) | `httpStatusText` | ثوابت حالات الرد (`success`, `fail`, `error`). |
| [generateJwt.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/utils/generateJwt.js) | `generateAccessToken`, `verifyAccessToken` | توقيع وفحص Access JWT الذي يحمل `{ sub, sid }` فقط. |
| [hash.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/utils/hash.js) | `sha256`, `generateRandomToken`, `generateUuid`, `timingSafeEqualHex` | دوال التشفير والتجزئة، توليد توكنات آمنة، والمقارنة ذات الزمن الثابت لمنع Timing Attacks. |
| [canonicalJson.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/utils/canonicalJson.js) | `canonicalJson(value)` | تحويل أي كائن لنص JSON حتمي بترتيب أبجدي ثابت للمفاتيح لضمان ثبات `inputHash` و`payloadHash`. |
| [money.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/utils/money.js) | `Decimal`, `toDecimal`, `toDecimalString`, `round2/3/4`, `toDecimal128`, `fromDecimal128` | التعامل المالي الدقيق (دقة 28 رقم بدون أخطاء الفاصلة العائمة في JS) والتحويل من وإلى Mongoose `Decimal128`. |
| [queryHelpers.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/utils/queryHelpers.js) | `getPagination`, `pageMeta`, `escapeRegex`, `assertId`, `pick`, `parseDateRange` | التصفح (Pagination)، فحص ObjectId، الهروب من رموز Regex، واستخراج المدى الزمني بأمان. |
| [timezone.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/utils/timezone.js) | `isValidTimezone`, `zonedDayRange`, `getWeekStart` | التحقق من المنطقة الزمنية وحساب بداية اليوم والأسبوع (افتراضي `Africa/Cairo` وبداية الأسبوع السبت) لنظام الـ Check-Ins. |
| [userRoles.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/utils/userRoles.js) | `ORG_ROLES`, `PLATFORM_ROLES`, `ROLE_LEVEL`, `getPermissions`, `hasPermission`, `canManageRole` | تعريف الأدوار ومستوياتها (`owner:100 > admin:70 > analyst:40 > viewer:10`) ودوال فحص الصلاحيات والتسلسل الهرمي. |
| [withTransaction.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/utils/withTransaction.js) | `runInTransaction(fn)` | فتح Mongoose Session وتنفيذ الدالة داخل Transaction وإغلاق الجلسة تلقائيًا في `finally`. |
| [logActivity.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/utils/logActivity.js) | `ACTIONS`, `logActivity` | تسجيل كل الأحداث في `ActivityLog` مع حجب تلقائي لأي كلمات سر أو توكنات داخل `changes`، ومنع تعطل الطلب لو فشل التسجيل. |
| [logger.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/utils/logger.js) | `logger` | مسجل `pino` منظم يحجب تلقائيًا الـ Cookies وAuthorization وأي حقل حساس، ويصمت أثناء الاختبارات. |

### 11.2 كل ملفات الإعداد `src/config/`

| الملف | الدوال / الثوابت | الوظيفة بالعربي |
|---|---|---|
| [env.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/config/env.js) | `parseEnv`, `env`, `isProd`, `isTest` | فحص وتجميد كل متغيرات البيئة بـ Zod عند بدء التشغيل. |
| [cookies.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/config/cookies.js) | `getCookieNames`, `getAccessCookieOptions`, `getRefreshCookieOptions`, `setAuthCookies`, `clearAuthCookies` | إدارة كوكيز الجلسة (`__Host-rita_at` / `__Secure-rita_rt` في الإنتاج) مع `HttpOnly` و`SameSite=Lax`. |
| [cors.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/config/cors.js) | `isOriginAllowed`, `corsOptions` | القائمة البيضاء لـ CORS مع `credentials: true` ورفض أي Origin غير مسموح بـ 403. |
| [db.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/config/db.js) | `connectDB`, `disconnectDB` | إدارة اتصال MongoDB عبر Mongoose وتسجيل أحداث الاتصال والانقطاع. |
| [redis.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/config/redis.js) | `createRedisClient`, `getRedisClient`, `closeRedis` | إنشاء وإدارة اتصال `ioredis` المشترك للـ Rate Limit وBullMQ وSocket.IO Adapter. |
| [permissions.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/config/permissions.js) | `PERMISSIONS`, `ROLE_PERMISSIONS` | خريطة الـ 45 صلاحية موزعة على الأدوار الأربعة (`viewer` ⬅️ `analyst` ⬅️ `admin` ⬅️ `owner`). |
| [taxonomy.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/config/taxonomy.js) | ثوابت النطاق + `DEFAULT_PLAN_LIMITS` | القوائم المعتمدة للعملات، اللغات، الحالات، الـ Niches، المراحل، وحدود الباقة الافتراضية. |

### 11.3 خريطة كل الـ Routers والـ Controllers (تحت `/api/v1`)

| المسار الأساسي | ملف الـ Router | ملف الـ Controller | أبرز الـ Middlewares قبل التنفيذ |
|---|---|---|---|
| `/auth` | [routerAuth.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerAuth.js) | [controllerAuth.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerAuth.js) | `authLimiter` / `loginLimiter`، و`verifyToken` للمسارات المحمية |
| `/users` | [routerUsers.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerUsers.js) | [controllerUsers.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerUsers.js) | `verifyToken` |
| `/organizations` | [routerOrganizations.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerOrganizations.js) | [controllerOrganizations.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerOrganizations.js) | `verifyToken` + `resolveTenant` + `requirePermission` |
| `/members` | [routerMemberships.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerMemberships.js) | [controllerMemberships.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerMemberships.js) | `verifyToken` + `resolveTenant` + `requirePermission` |
| `/invitations` | [routerInvitations.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerInvitations.js) | [controllerInvitations.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerInvitations.js) | `verifyToken` (+ `resolveTenant` ما عدا `/accept`) |
| `/activity-logs` | [routerActivityLogs.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerActivityLogs.js) | [controllerActivityLogs.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerActivityLogs.js) | `verifyToken` + `resolveTenant` + `AUDIT_READ` |
| `/playbooks` | [routerPlaybooks.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerPlaybooks.js) | [controllerPlaybooks.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerPlaybooks.js) | `verifyToken` + `resolveTenant` + `PROFILE_READ` |
| `/notifications` | [routerNotifications.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerNotifications.js) | [controllerNotifications.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerNotifications.js) | `verifyToken` + `resolveTenant` + `NOTIFICATIONS_*` |
| `/billing` | [routerBilling.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerBilling.js) | [controllerBilling.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerBilling.js) | `verifyToken` + `resolveTenant` + `BILLING_*` (والـ Webhook في `app.js` بـ `express.raw`) |
| `/data-requests` | [routerDataRequests.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerDataRequests.js) | [controllerDataRequests.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerDataRequests.js) | `verifyToken` + `resolveTenant` + `DATA_REQUEST_*` |
| `/shared/reports/:token` | [routers/index.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/index.js) | [controllerReports.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerReports.js) | مسار عام بدون Auth يتحقق بالتوكن المجزأ |
| `/admin/review-queue` | [routerReviewQueue.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerReviewQueue.js) | [controllerReviewQueue.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerReviewQueue.js) | `verifyToken` + `requirePlatformRole(reviewer, platform_admin)` |
| `/admin` | [routerAdmin.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerAdmin.js) | [controllerAdmin.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerAdmin.js) | `verifyToken` + `requirePlatformRole(platform_admin)` |
| `/businesses` | [routerBusinesses.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerBusinesses.js) | [controllerBusinesses.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerBusinesses.js) | `verifyToken` + `resolveTenant` (+ `resolveBusiness` للفرعية) |
| `/businesses/:businessId/facts` | [routerFacts.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerFacts.js) | [controllerFacts.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerFacts.js) | `verifyToken` + `resolveTenant` + `resolveBusiness` + `PROFILE_*` |
| `/businesses/:businessId/products` | [routerProducts.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerProducts.js) | [controllerProducts.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerProducts.js) | `verifyToken` + `resolveTenant` + `resolveBusiness` + `PROFILE_*` |
| `/businesses/:businessId/channels` | [routerMarketingChannels.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerMarketingChannels.js) | [controllerMarketingChannels.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerMarketingChannels.js) | `verifyToken` + `resolveTenant` + `resolveBusiness` + `PROFILE_*` |
| `/businesses/:businessId/cost-items` | [routerCostItems.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerCostItems.js) | [controllerCostItems.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerCostItems.js) | `verifyToken` + `resolveTenant` + `resolveBusiness` + `PROFILE_*` |
| `/businesses/:businessId/computations` | [routerComputations.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerComputations.js) | [controllerComputations.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerComputations.js) | `verifyToken` + `resolveTenant` + `resolveBusiness` + `COMPUTE_*/OPTIMIZE_*` |
| `/businesses/:businessId/conversations` | [routerConversations.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerConversations.js) | [controllerConversations.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerConversations.js) | `verifyToken` + `resolveTenant` + `resolveBusiness` + `CONVERSATION_*` |
| `/businesses/:businessId/uploads` | [routerUploads.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerUploads.js) | [controllerUploads.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerUploads.js) | `+ salesUpload.single("file") + verifySalesFileMagicBytes` |
| `/businesses/:businessId/jobs` | [routerJobs.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerJobs.js) | [controllerJobs.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerJobs.js) | `verifyToken` + `resolveTenant` + `resolveBusiness` + `UPLOAD_READ / REPORT_READ` |
| `/businesses/:businessId/plans` | [routerActionPlans.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerActionPlans.js) | [controllerActionPlans.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerActionPlans.js) | `verifyToken` + `resolveTenant` + `resolveBusiness` + `PLAN_*` |
| `/businesses/:businessId/check-ins` | [routerCheckIns.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerCheckIns.js) | [controllerCheckIns.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerCheckIns.js) | `verifyToken` + `resolveTenant` + `resolveBusiness` + `CHECKIN_*` |
| `/businesses/:businessId/decisions` | [routerDecisionLogs.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerDecisionLogs.js) | [controllerDecisionLogs.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerDecisionLogs.js) | `verifyToken` + `resolveTenant` + `resolveBusiness` + `DECISION_*` |
| `/businesses/:businessId/reports` | [routerReports.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerReports.js) | [controllerReports.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerReports.js) | `verifyToken` + `resolveTenant` + `resolveBusiness` + `REPORT_*` |
| `/businesses/:businessId/research` | [routerMarketResearch.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/routers/routerMarketResearch.js) | [controllerMarketResearch.js](file:///c:/Users/elite/Downloads/Rita-Backend/src/controllers/controllerMarketResearch.js) | `verifyToken` + `resolveTenant` + `resolveBusiness` + `RESEARCH_*` |
