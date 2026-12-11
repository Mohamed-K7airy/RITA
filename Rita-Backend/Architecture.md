# Rita Backend — Architecture v2 (Express-first)

> **الحالة:** معتمدة (v2.1). تحل محل `phase1-analysis.md` في أي نقطة تعارض. كل قرارات `Q1–Q15` حُسمت في §10.

## 1) القرارات المعتمدة من عندك

| # | القرار | الأثر |
|---|---|---|
| D-01 | Node.js + Express 5 + MongoDB/Mongoose + Socket.IO + JavaScript ESM. **ممنوع TypeScript وممنوع Python داخل هذا المستودع** | مسؤولية الـ Backend بالكامل داخل Node.js |
| D-02 | Express هو الـ Backend الأساسي: APIs، Auth/Authz، Multi-Tenancy، DB Models، Business Logic، Financial Engine، AI Orchestration، Trust/PII، Data/Reports/Research/Playbooks | كل الـ Cores تُنفذ بـ Node.js |
| D-03 | **Python خارج نطاق مسؤوليتك بالكامل** (مُسنَد للزميل لمحرك الـ OR فقط) | في هذا المستودع نُعرّف عقد HTTP API (`contracts/optimization/v1`) وNode Mock (`scripts/mockOrService.js`) فقط |
| D-04 | مفيش رقم غير موثق يتعرض كحقيقة، ومفيش إعادة توليد بلا حدود | سياسة §4 معتمدة (Q1) |
| D-05 | الأدوار: owner/admin/analyst/viewer + user/reviewer/platform_admin | الصلاحيات التفصيلية §6 معتمدة (Q2) |
| D-06 | Generic Payment Adapter + **Paymob** كمزود أساسي (مع الإبقاء على `adapterManual` للعمليات اليدوية) | §7 (`adapterPaymob` + `adapterManual`) |
| D-07 | `app.example.com` + `api.example.com` + Client-side Guard عبر `GET /api/v1/auth/me` | Cookies Host-only + CORS + CSRF (§5) معتمدة (Q6) |
| D-08 | التنفيذ المرحلي المعتمد وفق `MY_PROJECT_CODING_STANDARDS.md` | المدخل `server.js` في الـ root وتسمية `modelX.js` |

## 2) خريطة المسؤوليات

| القدرة | في الـ Blueprint | في v2 | ملاحظة |
|---|---|---|---|
| `apps/api`, `core/profile` | FastAPI + Postgres | **Express + Mongo** | |
| `core/orchestrator`, `core/diagnostic` | Python (LangGraph) | **Node** — `core/ai/` | Pipeline حتمي خطوة بخطوة (مش Agent حر) بدل LangGraph |
| `core/gateway` + `pii_filter` | Python (LiteLLM) | **Node** — `core/ai/gateway`, `core/pii` | Adapter فوق SDKs المزودين |
| `core/engine` (المالي) | Python | **Node** — `core/engine/` | دوال نقية + `decimal.js`، Property Tests بـ `fast-check` |
| `core/trust` + Critic | Python | **Node** — `core/trust/` | §4 |
| `core/data` (CSV/Excel) | Python/Polars | **Node** — `core/data/` | `csv-parse` (Streaming) + `exceljs` داخل BullMQ Worker |
| `core/reports` | Playwright + docxtpl | **Node** — `core/reports/` | `playwright` (PDF) + `docx` (Word، يدعم `bidirectional` وRTL للجداول) — **اختيار أدوات [مقترح]** |
| `core/research` | Python | **Node** — `core/research/` | Google Places عبر HTTP. **Google Trends مالوش API رسمي** → مصدر البيانات قرار مفتوح (Q4) |
| `core/playbooks` | Python | **Node** — `core/playbooks/` + YAML في `content/` | بتتزامن لـ `playbooks` collection |
| **`core/optimization`** | Python | **Python (زميلك)** | الرياضيات هناك؛ في Express بس الـ Bridge (§3) |

**حدود Python:** Python خارج نطاق هذا المستودع ومسؤوليتك بالكامل. أي خدمة OR تُنفذ وتُدار بشكل مستقل عند الزميل، ويكون التواصل معها عبر عقد HTTP API موثق فقط (§3).

**⚠ ملاحظة نطاق:** الـ Blueprint وزّع الأجزاء دي على فريق من 10. نقلها كلها لـ Express كود واحد معناه إن حجم شغل الـ Backend أكبر بوضوح من اللي خطة الـ Blueprint بتفترضه. مقترحي (من غير ما نحذف أي حاجة) إن الترتيب يبقى: Foundation ← Auth/Tenancy ← Profile/Catalog ← Engine ← OR Bridge ← AI/Trust ← Uploads/Data ← Reports ← Check-ins/Research/Billing، وكل مرحلة بتتراجع قبل اللي بعدها.

## 3) حدود المسؤولية: Express ↔ Python Optimization Service

| Express يملك | Python OR يملك | ممنوع على الطرفين |
|---|---|---|
| تحقق الصلاحيات والـ Tenant | صياغة النماذج الرياضية الأربعة (`budget_allocation`, `pricing_product_mix`, `inventory_cashflow`, `sales_capacity`) | Express يعيد كتابة أي نموذج أو Solver |
| تجميع المدخلات من `facts/products/channels/costItems` (`core/orBridge/mappers/`) | تشغيل OR-Tools / HiGHS / CVXPY | Python يقرأ MongoDB أو يعرف Tenant/User |
| تجميد `inputSnapshot` وحساب `inputHash` وCache | حساب الحل الأمثل، Shadow Prices، Infeasibility Relaxation | Python يتواصل مع LLM |
| حفظ `computations` وتحويل النتيجة لـ Facts (`optimized`) | `modelVersion` وإصدار العقد | Express يعتمد نتيجة فشلت في التحقق من العقد |
| شرح النتيجة لغويًا (LLM + Trust) | قيم Decimal Strings بدقة متفق عليها | إرسال بيانات شخصية أو أسماء بيزنس لـ Python |

**العقد [مقترح — لازم يتوافق عليه زميلك]**
- `GET /v1/capabilities` → `{contractVersion, models:[{name, modelVersion}]}` (Express بيفحصه عند الإقلاع ويعطّل أي نموذج غير مدعوم).
- `POST /v1/optimize` → Body: `{contractVersion, requestId, model, inputs:{...}, options:{timeLimitMs, returnShadowPrices:true, relaxIfInfeasible:true}}`. كل المبالغ/النسب **Decimal Strings** ومفاتيح قياسية (`channel_key`, `sku`...) من غير أسماء عرض.
- Response: `{contractVersion, requestId, modelVersion, status:'OPTIMAL|FEASIBLE|INFEASIBLE|UNBOUNDED|TIMEOUT|ERROR|RELAXED', objective:{current, optimal, upliftPct}, solution:{...}, shadowPrices:[{constraint, value}], bindingConstraints:[...], relaxation:null|{...}, diagnostics:{solver, solveTimeMs}, errors:[{code, message}]}`.
- ملفات العقد (JSON Schema + أمثلة) في `src/contracts/optimization/v1/` وتتشارك بين المستودعين.

**سياسة الاستدعاء:** Inline (الحل أقل من 100ms حسب الـ Blueprint) بـ Timeout 5s قابل للضبط لكل نموذج **[افتراض A-12]**، Retry مرة واحدة على أخطاء الشبكة/503 فقط، Circuit Breaker بسيط. `INFEASIBLE/TIMEOUT` نتيجة عمل صالحة وبتتحفظ بـ `solverStatus`؛ فشل الشبكة = `computations.status:'failed'` من غير Facts ناتجة.
**الأمان:** شبكة خاصة + `X-Timestamp` + `X-Signature` (HMAC-SHA256 على `timestamp.body`، رفض فرق > 60s) + Service token. Python مفيهوش أي بيانات اعتماد DB.
**التحقق بعد الرد في Express:** (1) Zod ضد العقد، (2) **إعادة فحص القيود** على الحل المرتجع بـ `decimal.js` (مجموع الميزانية ≤ السقف، الحدود الدنيا/القصوى، MOQ) — ده **Verification مش Optimization**، ومحتاج موافقة زميلك على فكرة الفحص ده. أي مخالفة = `CONTRACT_VIOLATION` ومفيش حفظ.
**التطوير بدون انتظار الزميل:** `scripts/mockOrService.js` بيطبّق العقد من الـ fixtures، وبيتركّب بـ `OR_SERVICE_URL`. Contract tests بتتشغّل عندنا وعنده.
**الاستخدام داخل AI Pipeline:** الـ Orchestrator في Node يختار النموذج (قوالب معتمدة فقط، `OptimizationRequest` صارم) — ممنوع توليد Solver code.

## 4) سياسة الأرقام غير الموثقة **[مقترح — محتاج موافقتك]**

1. **سجل أرقام لكل Turn (Number Registry):** الحقائق المستخدمة (بوسم الـ Provenance)، نواتج `engine` و`optimization` في نفس الـ Turn، وأرقام رسالة المستخدم الحالية (تُعتبر `user_data`). غير كده مسموح فقط: ترقيم القوائم/الخطوات، والتواريخ/السنوات.
2. **المسار الأساسي — Placeholder Binding:** الـ LLM مطلوب منه يكتب `[[n:<bindingId>]]` بدل الرقم. السيرفر هو اللي بيستبدل بالقيمة المنسّقة حسب اللغة (`Intl`، أرقام عربية/إنجليزية، عملة) مع وسم المصدر. الأرقام اتخزنت في `messages.bindings`.
3. **شبكة الأمان — فحص الأرقام الخام:** أي رقم ظهر في النص ومش Placeholder ولا مسموح (البند 1) بيتطبّع (Arabic-Indic → ASCII) ويتقارن بالسجل (بعد التقريب لدقة العرض).
4. **سياسة الفشل (حد صارم):**
   - 0 أرقام غير موثقة ← `trust.state = verified`.
   - فيه أرقام غير موثقة ← **محاولة إصلاح واحدة فقط** (`TRUST_MAX_REPAIRS = 1`، سقف أقصى 2 بإعداد، مع سقف توكنز/وقت للـ Turn): الـ LLM بيتبلغ بالأرقام المرفوضة ويتطلب منه إزالتها أو إعادة صياغتها من السجل فقط.
   - لو فضلت ← **حجب (Masking)**: الرقم بيتبدّل بـ `[غير موثق]` / `[unverified]` وبيتعلّم، `trust.state = partial`، ومفيش أي رقم بيتعرض كحقيقة.
   - لو التوصية الأساسية نفسها (الحقول المهيكلة) فيها غير موثق ← بتتحجب كلها، `state = unverified`، وبيظهر للمستخدم طلب بيانات ناقصة أو زر تشغيل الحساب.
5. **الـ Streaming:** الجمل اللي من غير أرقام بتتبث فورًا؛ أي جملة فيها رقم/Placeholder بتتحجز لحد الربط/التحقق (ميلّي ثواني) وبعدين بتتبث أو بتتحجب. يعني مفيش رقم غير موثق بيوصل المتصفح أصلًا.
6. القياس: `trust_failure_rate` و`repair_rate` بيتسجلوا ويغذّوا الـ evals.

## 5) Auth، Cookies، CORS، CSRF، Sockets **[مقترح — مش إعداد Production نهائي]**

- **النماذج:** Access JWT (15 دقيقة، `{sub, sid}` فقط) + Refresh Token عشوائي 256-bit مخزّن مُجزّأً في `sessions` مع Rotation وReuse Detection (إلغاء الـ family كلها). `activeOrganizationId` على الـ Session. **قيم المدد افتراضية [A-10].**
- **Cookies:**

| الخاصية | Dev (`localhost`) | Production (مقترح) |
|---|---|---|
| الاسم | `rita_at` / `rita_rt` | `__Host-rita_at` / `__Secure-rita_rt` |
| HttpOnly | ✅ | ✅ |
| Secure | ❌ | ✅ |
| SameSite | Lax | **Lax** (مش None — الدومينات same-site) |
| Domain | بدون | **بدون (Host-only على `api.`)** |
| Path | `/` | access: `/` ، refresh: `/api/v1/auth` |

- **نتيجة مهمة:** الـ Cookie Host-only على `api.` معناه إن Next.js (SSR/Middleware على `app.`) **مش بيقدر يقراها**. فالـ Guard يبقى Client-side (`GET /me`) أو نختار بديل (Q6). مش هنوسّع `Domain=.example.com` لأنه بيعرّض الـ Cookies لأي Subdomain تاني.
- **CORS:** Allow-list دقيقة من `CORS_ORIGINS`، `credentials:true`، من غير `*`، `Vary: Origin`.
- **CSRF:** `SameSite=Lax` **غير كافي لوحده** (أي Subdomain تاني تحت نفس النطاق يعتبر same-site). فبنفرض: (1) فحص `Origin` على كل Unsafe Method (رفض لو مفقود أو خارج الـ Allow-list)، (2) Header إلزامي `X-Rita-Client: web` (بيجبر Preflight فأي Origin مش في الـ Allow-list يتحجب). مسارات `/internal/*` والـ Webhooks مستثناة وبتتحقق بالتوقيع.
- **Socket.IO:** WebSocket مش مقيّد بـ CORS، فـ `allowRequest` بيفحص `Origin` (حماية Cross-Site WebSocket Hijacking)، والـ Auth بالـ Cookie عند الـ Handshake، وعند إلغاء الـ Session أو تعطيل الحساب أو تغيير العضوية: `disconnectSockets()`. `socket.data` بيتبني من السيرفر فقط.
- **Express:** `trust proxy` حسب الـ Reverse Proxy، Helmet + HSTS في Production، الـ Cookie بتتفعل `Secure` من `NODE_ENV`.
- **باقي السياسات:** Password ≥ 8 (Q12)، Lockout بعد 5 محاولات (A-11)، Rate Limit بـ Redis (مع fallback في الاختبارات) بمفتاح `ip+email`. **إرسال الإيميلات الحقيقية مؤجل في الـ MVP (Q7):** يتم بناء `emailService` بواجهة قابلة للتوسّع وMock للاختبارات فقط (بدون SMTP/Resend/SES حاليًا)، مع تفعيل الحساب تلقائيًا عند التسجيل في الـ MVP وإرجاع توكن/رابط الدعوة في استجابة الإنشاء ليشاركه الـ Owner/Admin يدويًا.

## 6) الصلاحيات (RBAC) — المقترح التفصيلي

**قاعدة الإدارة (من `canManageRole` عندك):** owner > admin > analyst > viewer؛ الفاعل بيدير أدوارًا **أقل منه فقط**. `own` = صاحب المورد بس (أو أعلى دور مذكور).

| الصلاحية | owner | admin | analyst | viewer |
|---|:-:|:-:|:-:|:-:|
| `org.update` (الاسم/العملة/المنطقة الزمنية) | ✅ | ✅ | ❌ | ❌ |
| `org.delete` • `ownership.transfer` • `billing.manage` | ✅ | ❌ | ❌ | ❌ |
| `billing.read` • `audit.read` | ✅ | ✅ | ❌ | ❌ |
| `members.read` ⚠ | ✅ | ✅ | ✅ | ✅ |
| `members.invite / changeRole / remove` (أدوار أقل فقط) | ✅ | ✅ | ❌ | ❌ |
| `business.create / update` | ✅ | ✅ | ❌ | ❌ |
| `business.delete` ⚠ | ✅ | ❌ | ❌ | ❌ |
| `profile.write / delete` (facts, products, channels, costs) | ✅ | ✅ | ✅ | ❌ |
| `upload.create / analyze` | ✅ | ✅ | ✅ | ❌ |
| `upload.delete` | ✅ | ✅ | own | ❌ |
| `conversation.read` ⚠ | ✅ | ✅ | ✅ | ✅ |
| `conversation.create / send` | ✅ | ✅ | ✅ | ❌ |
| `conversation.delete` | ✅ | ✅ | own | ❌ |
| `compute.run` • `optimize.run` • `research.refresh` | ✅ | ✅ | ✅ | ❌ |
| `plan.update` • `checkin.create` • `decision.create` | ✅ | ✅ | ✅ | ❌ |
| `decision.delete` | ✅ | ✅ | ❌ | ❌ |
| `report.export` | ✅ | ✅ | ✅ | ❌ |
| `report.read / download` | ✅ | ✅ | ✅ | ✅ |
| `report.share` (روابط خارجية) ⚠ | ✅ | ✅ | ❌ | ❌ |
| `report.delete` | ✅ | ✅ | own | ❌ |
| قراءة باقي الموارد (`*.read`) | ✅ | ✅ | ✅ | ✅ |
| `notifications.*` (الخاصة بالمستخدم) | ✅ | ✅ | ✅ | ✅ |

⚠ = نقاط محتاجة قرارك (viewer يقرأ المحادثات؟ viewer يشوف الأعضاء؟ admin يحذف Business؟ analyst يشارك روابط؟).

**Platform:** `reviewer` ← طابور المراجعة + ملف التقرير المُسند له فقط (Data minimization)، مفيش وصول لباقي بيانات الشركة. `platform_admin` ← صحة النظام، تكلفة الجلسات (مجمّعة من غير محتوى)، تعليق/تفعيل شركة، إسناد المراجعات؛ **من غير وصول لمحتوى الشركات افتراضيًا**. الوصول الاستثنائي `break-glass` (سبب إلزامي، مدة ≤ 60 دقيقة، Audit، وإشعار لمالك الشركة) **[مقترح — Q]**.
**التنفيذ:** `config/permissions.js` (Map: role → Set of codes) + `requirePermission(code)`؛ قواعد `own` داخل الـ Services.

## 7) Generic Payment Adapter

```text
services/payments/
├── paymentService.js          # منطق الاشتراكات (مستقل عن أي مزود)
└── adapters/
    ├── index.js               # registry: getPaymentAdapter(provider)
    ├── adapterBase.js         # العقد (الدوال المطلوبة)
    ├── adapterPaymob.js       # Paymob Unified Intention API + HMAC-SHA512 Webhooks + Refund
    └── adapterManual.js       # تسجيل يدوي (platform_admin)
```
العقد: `createCheckout(org, plan, options) → {url|reference, clientSecret?}` • `verifyWebhook(rawBody, headers, query) → bool` • `parseEvent(rawBody) → { type, providerEventId, providerPaymentId, amount, currency, status, metadata }` • `cancel(subscription)` • `refund(payment)`.
الـ Webhook Route (`POST /api/v1/webhooks/payments/:provider`) بياخد Raw Body (`express.raw`) قبل `express.json`، ويتحقق من توقيع Paymob `HMAC-SHA512` (عبر `?hmac=...` على الحقول الـ 20 المرتبة أبجديًا)، ويتعامل Idempotent عبر `(provider, providerEventId)` Unique.

## 8) Folder Structure النهائي (متوافق مع `MY_PROJECT_CODING_STANDARDS.md`)

```text
rita-backend/
├── server.js                      # نقطة التشغيل (HTTP + Socket.IO + Graceful Shutdown)
├── src/
│   ├── app.js                     # تهيئة Express 5 والـ Middlewares والـ Routers
│   ├── config/                    # env.js (Zod), db.js, redis.js, cloudinary.js, cors.js, cookies.js, permissions.js, taxonomy.js
│   ├── controllers/               # controllerAuth.js, controllerUsers.js, controllerOrganizations.js ...
│   ├── routers/                   # routerAuth.js ... + index.js (/api/v1)
│   ├── models/                    # modelUser.js, modelOrganization.js ... (28) + plugins/ (tenantScope.js, decimalTransform.js)
│   ├── services/                  # authService.js, organizationService.js, membershipService.js, emailService.js ...
│   │   ├── payments/              # paymentService.js + adapters/
│   │   └── integrations/          # orClient.js, cloudinaryService.js, placesClient.js
│   ├── core/                      # منطق نقي (Node.js فقط): ممنوع يستورد express/mongoose/req/res
│   │   ├── engine/                # المحرك المالي (decimal.js)
│   │   ├── orBridge/              # mappers + requestBuilders + responseValidators (عقد التكامل فقط، بدون رياضيات OR)
│   │   ├── ai/                    # orchestrator/, gateway/ (OpenAI+Anthropic+Gemini+Mock), prompts/ (en+ar), diagnostic/
│   │   ├── trust/                 # numberRegistry, binder, verifier, repairPolicy
│   │   ├── pii/                   # pii filter
│   │   ├── data/                  # CSV/Excel analyzers
│   │   ├── reports/               # payloadBuilder, pdfRenderer, docxBuilder, templates/
│   │   ├── research/              # saturationScorer ...
│   │   └── playbooks/             # selector + YAML validator
│   ├── middleware/                # asyncWrapper.js, dbGuard.js, verifyToken.js, resolveTenant.js, resolveBusiness.js,
│   │                              # requirePermission.js, requirePlatformRole.js, validate.js, csrfGuard.js,
│   │                              # rateLimiters.js, sanitize.js, requestId.js, upload.js, internalAuth.js,
│   │                              # errorHandler.js, notFound.js
│   ├── validators/                # authValidator.js, organizationValidator.js ... (Zod)
│   ├── seed/                      # seedPlaybooks.js ...
│   ├── sockets/                   # index.js, socketAuth.js, rooms.js, handlers/
│   ├── jobs/                      # queues.js, workers/ (analysisWorker, reportWorker, researchWorker, dataRequestWorker, retentionSweeper)
│   ├── contracts/                 # optimization/v1/*.json + fixtures
│   └── utils/                     # AppError.js, fail.js, respond.js, httpStatusText.js, generateJwt.js, userRoles.js,
│                                  # queryHelpers.js, withTransaction.js, logActivity.js, money.js, hash.js,
│                                  # canonicalJson.js, logger.js, timezone.js
├── content/                       # playbooks/*.yaml, glossary/
├── scripts/                       # syncPlaybooks.js, mockOrService.js, syncIndexes.js, seed.js
├── tests/                         # unit/, integration/, tenant-isolation/, sockets/, contract/, setup/
├── .env.example
├── .prettierrc
├── eslint.config.js
├── vitest.config.js
└── package.json
```
**قاعدة الاعتماد:** `controllers → services → core + models`. `core` ما بيعتمدش على أي طبقة تانية. الـ Controllers والـ Services هما الوحيدين اللي بيلمسوا `req` و`models`.

## 9) المكتبات المطلوبة (الإصدارات هتتثبت في Phase 2 بعد فحص npm)

| المكتبة | السبب |
|---|---|
| `express` | الـ Framework. **Express 5 مقترح** (Async errors مدعومة) أو 4 (Q5) |
| `mongoose` | ODM + Transactions + Plugins |
| `socket.io` + `@socket.io/redis-adapter` | الـ Real-time + Scaling لأكتر من Instance |
| `ioredis` | Redis (Rate Limit، BullMQ، Socket Adapter، Cache) |
| `bullmq` | العمليات الـ Async (تحليل ملفات، تقارير، أبحاث، إيميلات، Sweeper) |
| `jsonwebtoken`, `bcrypt`, `cookie-parser` | Auth (زي كودك). `bcrypt` (Native) زي ما استخدمت |
| `cors`, `helmet` | CORS Allow-list + Security Headers |
| `express-rate-limit` + `rate-limit-redis` | Limiters مشتركة بين الـ Instances |
| `zod` | التحقق (يغني عن `express-validator`) + مصدر واحد للـ OpenAPI |
| `@asteasolutions/zod-to-openapi` + `swagger-ui-express` | توليد توثيق OpenAPI من الـ Validators |
| `pino` + `pino-http` | Logging منظم مع حجب الحقول الحساسة وـ `requestId` |
| `multer` + `cloudinary` | رفع الملفات (زي أسلوبك، `memoryStorage` + `upload_stream`) |
| `file-type` | فحص نوع الملف الحقيقي (Magic bytes) مش الامتداد |
| `decimal.js` | الحسابات المالية الدقيقة في Node |
| `csv-parse`, `exceljs` | تحليل CSV/Excel (Streaming). مفضّل `exceljs` على `xlsx` لأسباب أمنية/صيانة (يتأكد وقت التثبيت) |
| `playwright` | PDF عربي/إنجليزي (يحتاج Chromium في الـ Docker) **[مقترح]** |
| `docx` | Word `.docx` بجداول أصلية وRTL **[مقترح]** |
| `nodemailer` | إيميلات التفعيل/Reset (المزود Q7) |
| `libphonenumber-js` | كشف أرقام الهواتف في `pii` |
| SDK مزود الـ LLM (`@anthropic-ai/sdk` / `openai`) | يتحدد بعد ADR-001 (Q3) |
| `js-yaml` | قراءة/تحقق الـ Playbooks YAML |
| **Dev:** `vitest`, `supertest`, `mongodb-memory-server` (Replica Set), `socket.io-client`, `fast-check`, `msw`, `eslint`, `prettier`, `nodemon` | اختبارات (Vitest مفضّل لأنه ESM-native، Q) + Property Tests + Mock للـ OR/LLM |

**مش هستخدمها:** `express-validator` (Zod كفاية)، `express-mongo-sanitize` (غير متوافقة مع Express 5 لأنها بتعدّل `req.query`؛ هنكتب `sanitize` بيرفض مفاتيح `$`/`.` من غير تعديل)، `langchain/langgraph` (Pipeline حتمي أبسط وأسهل في الاختبار)، `lodash`.

## 10) سجل القرارات المعتمدة (Q1–Q15)

| # | البند | القرار المعتمد |
|---|---|---|
| Q1 | سياسة الأرقام غير الموثقة (§4) | معتمدة: Placeholder Binding `[[n:<bindingId>]]` + `TRUST_MAX_REPAIRS=1` + Masking + حجز جمل الأرقام في الـ Streaming |
| Q2 | صلاحيات RBAC (§6) + `break-glass` | معتمد: `viewer` يقرأ المحادثات (`conversation.read`) والأعضاء (`members.read`)؛ `business.delete` لـ `owner` فقط؛ `report.share` لـ `owner`/`admin` فقط؛ `platform_admin` بدون وصول لمحتوى الشركات افتراضيًا مع `break-glass` (سبب إلزامي، ≤ 60 دقيقة، Audit، إشعار لمالك الشركة) |
| Q3 | نطاق Node.js vs Python + مزود الـ LLM | Node.js/Express/MongoDB/Mongoose/ESM حصرًا (Python خارج نطاقك ومسنَد للزميل للـ OR فقط). LLM Gateway متعدد المزودين (`OpenAI` + `Anthropic` + `Gemini` عبر Adapter من `.env`) مع Mock للاختبارات |
| Q4 | Google Trends | مؤجل في الـ MVP، والاكتفاء بالإدخال اليدوي مبدئيًا |
| Q5 | إصدار Express + التسمية | `Express 5` + `sanitize` مخصص + `server.js` في الـ root + تسمية `modelX.js` |
| Q6 | استراتيجية Next.js Auth Guard | Client-side Guard عبر `GET /api/v1/auth/me` مع Cookies Host-only على `api.` |
| Q7 | مزود الإيميل | تأجيل الإيميلات الحقيقية بالكامل (بدون SMTP/Resend/SES). `emailService` بواجهة قابلة للتوسّع وMock للاختبارات. في الـ MVP: تفعيل الحساب تلقائيًا عند التسجيل + إرجاع توكن/رابط الدعوة في الاستجابة ليشاركه الـ Owner/Admin يدويًا |
| Q8 | ملكية الشركة | **Owner واحد فقط** لكل شركة + `transferOwnership` داخل Transaction |
| Q9 | المنطقة الزمنية وبداية الأسبوع | إعداد على الشركة: افتراضي `Africa/Cairo` وبداية الأسبوع السبت (`weekStartsOn = 6`) |
| Q10 | الاحتفاظ بالبيانات و`dataRequests` | بيانات الشركة طوال نشاطها؛ Audit مقترح 12 شهرًا (365 يومًا كمقترح أولي غير ملزم قانونيًا)؛ الملفات المؤقتة 30 يومًا؛ ملفات التصدير 7 أيام بحذف تلقائي؛ طلبات التصدير والمسح (`dataRequests`) معزولة لكل شركة ومصرح بها بـ RBAC مع Jobs خلفية، روابط محمية مؤقتة، تأكيد وفحص التزامات الاحتفاظ قبل المسح، وAudit Trail كامل |
| Q11 | شكل الـ Response | `{ status, data }` مع `message` اختيارية في النجاح وإلزامية في الأخطاء |
| Q12 | كلمة المرور | حد أدنى `≥ 8` أحرف |
| Q13 | أداة الاختبار | `Vitest` (ESM-native) + `supertest` + `mongodb-memory-server` + `fast-check` |
| Q14 | التسميات | تصحيح `generatJwt → generateJwt`، واستخدام `requirePermission` و`requirePlatformRole` بدل `allowedToken` |
| Q15 | عقد Python OR | اعتماد مسودة العقد (Decimal Strings + فحص القيود في Express بـ `decimal.js` + Node Mock) لحين مراجعة الزميل قبل المرحلة 5 |

> كل الافتراضات الرقمية والتفصيلية (A-01 … A-12) متسجلة في `design-review.md` §3 بحالة **Proposed**.