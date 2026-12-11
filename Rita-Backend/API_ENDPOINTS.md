# Rita Backend — API Endpoints & Socket.IO Reference

مرجع الربط الجاهز للـ Frontend (Next.js) وPostman. مبني مباشرة على الـ Routers والـ Validators الفعلية في المشروع.

---

## 0) قواعد الربط الأساسية (اقرأها قبل أول Request)

- **Base URL (التطوير):** `http://localhost:5000`
- **API Prefix:** `/api/v1`
- **المصادقة (Cookies Only — HttpOnly):**
  - في التطوير: `rita_at` (Access JWT 15 دقيقة، Path `/`) و`rita_rt` (Refresh 7 أيام، Path `/api/v1/auth`).
  - في الإنتاج: `__Host-rita_at` و`__Secure-rita_rt` (`Secure`, `HttpOnly`, `SameSite=Lax`).
  - لازم تمرّر `credentials: "include"` في `fetch` (أو `withCredentials: true` في `axios`).
  - للتحقق من تسجيل الدخول في Next.js (Client-side Guard): نادِ `GET /api/v1/auth/me`.
- **حماية CSRF (إلزامية على كل `POST` / `PATCH` / `PUT` / `DELETE`):**
  - Header `Origin`: لازم يكون ضمن `CORS_ORIGINS` (مثلاً `http://localhost:3000`).
  - Header `X-Rita-Client: web`.
  - *(المسارات المستثناة فقط: `/api/v1/webhooks/*` و`/api/v1/internal/*`)*.
- **الهوية والشركة النشطة (Multi-Tenancy):**
  - السيرفر يحدد الشركة النشطة من الـ Session (`sessions.activeOrganizationId`).
  - **ممنوع** إرسال `organizationId` داخل `req.body` في المسارات التابعة لشركة (يرجع `400`).
  - للتبديل بين الشركات: `POST /api/v1/auth/switch-organization`.
- **الدقة المالية:** كل المبالغ والنسب تُرسل وتُستقبل كـ **Decimal Strings** مثل `"450.50"` أو `"0.20"` (مش `number`).
- **شكل الاستجابة الموحد:**
  - نجاح: `{ "status": "success", "data": ..., "message"?: "..." }`
  - خطأ: `{ "status": "error", "message": "...", "details"?: [{ "path": "...", "message": "..." }] }`
- **الـ Pagination المشترك على قوائم `GET`:** `?page=1&limit=20` (الحد الأقصى `limit=100`) ويرجع `{ ..., page, limit, total, pages }`.

### مثال جاهز لـ `fetch` في Next.js
```js
const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api/v1";

export async function apiFetch(path, { method = "GET", body, isFormData = false } = {}) {
  const headers = {};
  if (method !== "GET" && method !== "HEAD") {
    headers["X-Rita-Client"] = "web";
  }
  if (body && !isFormData) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    credentials: "include",
    headers,
    body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
  });

  const json = await res.json();
  if (!res.ok) throw Object.assign(new Error(json.message || "Request failed"), { status: res.status, details: json.details });
  return json.data;
}
```

---

## 1) Health Check

| Method | Path | Auth | الوصف |
|---|---|---|---|
| `GET` | `/health` | Public | فحص جاهزية السيرفر (`{ status: "ok", env }`) |

---

## 2) Auth & Sessions (`/api/v1/auth`)

| Method | Path | Auth / Guard | Body / Notes |
|---|---|---|---|
| `POST` | `/api/v1/auth/register` | Public + CSRF + `authLimiter` | إنشاء مستخدم + شركة + عضوية `owner` + Cookies |
| `POST` | `/api/v1/auth/login` | Public + CSRF + `loginLimiter` (`ip+email`) | تسجيل الدخول (Lockout بعد 5 محاولات → `429`) |
| `POST` | `/api/v1/auth/refresh` | Refresh Cookie (`rita_rt`) + CSRF + `authLimiter` | تدوير التوكن (إعادة استخدام توكن قديم تلغي الـ Family كلها → `401`) |
| `GET` | `/api/v1/auth/me` | `verifyToken` | بيانات المستخدم + الشركة النشطة + `role` + `permissions[]` + `organizations[]` |
| `POST` | `/api/v1/auth/logout` | `verifyToken` + CSRF | إنهاء الجلسة الحالية (أو كل الجلسات) وفصل الـ Sockets |
| `POST` | `/api/v1/auth/switch-organization` | `verifyToken` + CSRF | تغيير الشركة النشطة على الـ Session |
| `POST` | `/api/v1/auth/change-password` | `verifyToken` + CSRF | تغيير كلمة المرور وإلغاء باقي الجلسات |

**أمثلة الـ Body:**
```json
// POST /api/v1/auth/register
{
  "email": "founder@company.com",
  "password": "Password123!",
  "fullName": "Karim Mansour",
  "organizationName": "Nile Apparel Co.",
  "preferredLocale": "ar",
  "defaultCurrency": "EGP",
  "timezone": "Africa/Cairo",
  "weekStartsOn": 6
}
```
```json
// POST /api/v1/auth/login
{ "email": "owner@rita.demo", "password": "Password123!" }

// POST /api/v1/auth/logout
{ "allSessions": false }

// POST /api/v1/auth/switch-organization
{ "organizationId": "65f0..." }

// POST /api/v1/auth/change-password
{ "currentPassword": "Password123!", "newPassword": "NewPassword456!" }
```

---

## 3) User Profile (`/api/v1/users`)

| Method | Path | Auth | Body / Notes |
|---|---|---|---|
| `GET` | `/api/v1/users/me` | `verifyToken` | جلب الملف الشخصي للمستخدم الحالي |
| `PATCH` | `/api/v1/users/me` | `verifyToken` + CSRF | `{ fullName?, phone?, preferredLocale?: "en"|"ar" }` (`.strict()`) |

---

## 4) Organizations (`/api/v1/organizations`)

كل المسارات تتطلب `verifyToken` + `resolveTenant`.

| Method | Path | Permission (الأدوار) | Body / Notes |
|---|---|---|---|
| `GET` | `/api/v1/organizations/current` | `org.read` (الكل) | بيانات الشركة النشطة |
| `PATCH` | `/api/v1/organizations/current` | `org.update` (owner, admin) | `{ name?, countryCode?, defaultCurrency?, defaultLocale?, timezone?, weekStartsOn? }` |
| `POST` | `/api/v1/organizations/current/transfer-ownership` | `ownership.transfer` (owner فقط) | `{ "targetUserId": "65f0..." }` — نقل الملكية ذريًا (المالك القديم يصبح `admin`) |

---

## 5) Members (`/api/v1/members`)

كل المسارات تتطلب `verifyToken` + `resolveTenant`. إدارة الأدوار تخضع لهرمية `owner > admin > analyst > viewer`.

| Method | Path | Permission (الأدوار) | Query / Body |
|---|---|---|---|
| `GET` | `/api/v1/members` | `members.read` (الكل) | Query: `page`, `limit`, `role`, `status` |
| `PATCH` | `/api/v1/members/:id/role` | `members.change_role` (owner, admin) | `{ "role": "admin" \| "analyst" \| "viewer" }` |
| `PATCH` | `/api/v1/members/:id/status` | `members.remove` (owner, admin) | `{ "status": "active" \| "suspended" }` |
| `DELETE` | `/api/v1/members/:id` | `members.remove` (owner, admin) | إزالة العضو وفصل الـ Sockets فورًا |

---

## 6) Invitations (`/api/v1/invitations`)

| Method | Path | Guard / Permission | Query / Body |
|---|---|---|---|
| `POST` | `/api/v1/invitations/accept` | `verifyToken` + `authLimiter` + CSRF (Pre-tenant) | `{ "token": "..." }` — يشتق الشركة من التوكن ويشترط مطابقة إيميل المستخدم |
| `GET` | `/api/v1/invitations` | `verifyToken` + `resolveTenant` + `members.read` | Query: `page`, `limit`, `status` |
| `POST` | `/api/v1/invitations` | `verifyToken` + `resolveTenant` + `members.invite` (owner, admin) | `{ "email": "user@co.com", "role": "admin" \| "analyst" \| "viewer" }` — يرجع `inviteToken` و`inviteUrl` للمشاركة اليدوية في الـ MVP |
| `DELETE` | `/api/v1/invitations/:id` | `verifyToken` + `resolveTenant` + `members.invite` (owner, admin) | إلغاء دعوة معلّقة |

---

## 7) Activity Logs (`/api/v1/activity-logs`)

كل المسارات تتطلب `verifyToken` + `resolveTenant` + `audit.read` (owner, admin).

| Method | Path | Query / Notes |
|---|---|---|
| `GET` | `/api/v1/activity-logs` | Query: `page`, `limit`, `actorId`, `action`, `resourceKind`, `resourceId`, `outcome`, `from`, `to` |
| `GET` | `/api/v1/activity-logs/actions` | قائمة كل أسماء الـ Actions المسجلة في النظام |
| `GET` | `/api/v1/activity-logs/:id` | تفاصيل سجل تدقيق واحد (`404` لو تابع لشركة أخرى) |

---

## 8) Businesses (`/api/v1/businesses`)

كل المسارات تتطلب `verifyToken` + `resolveTenant` (و`resolveBusiness` على `/:businessId`).

| Method | Path | Permission (الأدوار) | Query / Body |
|---|---|---|---|
| `GET` | `/api/v1/businesses` | `business.read` (الكل) | Query: `page`, `limit`, `niche`, `stage` |
| `POST` | `/api/v1/businesses` | `business.create` (owner, admin) | يفرض `planLimits.maxBusinesses` (`409` عند التجاوز) |
| `GET` | `/api/v1/businesses/:businessId` | `business.read` (الكل) | تفاصيل البيزنس |
| `PATCH` | `/api/v1/businesses/:businessId` | `business.update` (owner, admin) | تحديث جزئي لنفس حقول الإنشاء |
| `DELETE` | `/api/v1/businesses/:businessId` | `business.delete` (**owner فقط**) | Soft Delete |

**مثال Body (`POST /api/v1/businesses`):**
```json
{
  "name": "Nile Apparel Storefront",
  "niche": "ecommerce",
  "country": "EG",
  "baseCurrency": "EGP",
  "locale": "ar",
  "stage": "growth",
  "bottleneck": "high_return_rate",
  "channelsUsed": ["acquisition", "retargeting", "whatsapp_reactivation"]
}
```
- `niche`: `ecommerce | retail | pharmacy | clinic | restaurant | saas | services | other`
- `stage`: `idea | first_customers | growth | scaling`
- `bottleneck`: `high_return_rate | low_net_margin | high_cac | cashflow_crunch | inventory_stockout | slow_inventory_turnover | low_conversion_rate | sales_capacity_limit | other`

---

## 9) Versioned Facts (`/api/v1/businesses/:businessId/facts`)

| Method | Path | Permission (الأدوار) | Query / Body |
|---|---|---|---|
| `GET` | `/api/v1/businesses/:businessId/facts` | `profile.read` (الكل) | Query: `page`, `limit`, `provenanceType`, `key`, `assumptionsOnly=true` |
| `POST` | `/api/v1/businesses/:businessId/facts` | `profile.write` (owner, admin, analyst) | Upsert دفعة (1–50 حقيقة) داخل Transaction مع ترقية الإصدار وزيادة `profileVersion` |
| `GET` | `/api/v1/businesses/:businessId/facts/:key/history` | `profile.read` (الكل) | تاريخ كل الإصدارات لحقيقة معينة |

**مثال Body (`POST .../facts`):**
```json
{
  "facts": [
    {
      "key": "avg_order_value",
      "valueNumber": "520.00",
      "unit": "currency",
      "currency": "EGP",
      "provenanceType": "user_data",
      "sourceRef": "Shopify last 30 days",
      "confidence": 1
    }
  ]
}
```
> **قيود مهمة:** قيمة واحدة فقط (`valueNumber` أو `valueText` أو `valueBool`) • `currency` إلزامي فقط مع `unit="currency"` • `sourceUrl` إلزامي مع `sourced` • `computationId` إلزامي مع `computed`/`optimized` • `confidence <= 0.7` مع `estimated`.

---

## 10) Products (`/api/v1/businesses/:businessId/products`)

| Method | Path | Permission (الأدوار) | Query / Body |
|---|---|---|---|
| `GET` | `/api/v1/businesses/:businessId/products` | `profile.read` (الكل) | Query: `page`, `limit`, `active=true|false`, `category`, `search` (عربي/إنجليزي/SKU) |
| `POST` | `/api/v1/businesses/:businessId/products` | `profile.write` (owner, admin, analyst) | إنشاء منتج مع `inventory` و`supplier` اختياريين |
| `GET` | `/api/v1/businesses/:businessId/products/:id` | `profile.read` (الكل) | تفاصيل منتج |
| `PATCH` | `/api/v1/businesses/:businessId/products/:id` | `profile.write` (owner, admin, analyst) | تحديث جزئي |
| `DELETE` | `/api/v1/businesses/:businessId/products/:id` | `profile.delete` (owner, admin, analyst) | Soft Delete (يسمح بإعادة استخدام الـ SKU لاحقًا) |

**مثال Body (`POST .../products`):**
```json
{
  "sku": "TEE-EG-001",
  "name": { "en": "Cotton Oversized Tee", "ar": "تيشيرت قطن أوفر سايز" },
  "category": "Tops",
  "price": "420.00",
  "unitCost": "145.00",
  "currency": "EGP",
  "expectedReturnRate": "0.15",
  "inventory": { "onHand": 210, "reorderPoint": 50, "supplierMoq": 80, "leadTimeDays": 7 },
  "supplier": { "name": "Delta Cotton Mills", "paymentTermsDays": 30 }
}
```

---

## 11) Marketing Channels (`/api/v1/businesses/:businessId/channels`)

| Method | Path | Permission (الأدوار) | Query / Body |
|---|---|---|---|
| `GET` | `/api/v1/businesses/:businessId/channels` | `profile.read` (الكل) | Query: `page`, `limit`, `active`, `type` |
| `POST` | `/api/v1/businesses/:businessId/channels` | `profile.write` (owner, admin, analyst) | إنشاء قناة (يتحقق من تقعّر `responseCurve` و`minSpend <= maxSpend`) |
| `GET` | `/api/v1/businesses/:businessId/channels/:id` | `profile.read` (الكل) | تفاصيل قناة |
| `PATCH` | `/api/v1/businesses/:businessId/channels/:id` | `profile.write` (owner, admin, analyst) | تحديث جزئي |
| `DELETE` | `/api/v1/businesses/:businessId/channels/:id` | `profile.delete` (owner, admin, analyst) | حذف قناة |

**مثال Body (`POST .../channels`):**
```json
{
  "key": "meta_retargeting",
  "label": { "en": "Meta Retargeting", "ar": "إعادة استهداف ميتا" },
  "type": "retargeting",
  "currentSpend": "7000.00",
  "minSpend": "3000.00",
  "maxSpend": "14000.00",
  "responseCurve": {
    "model": "piecewise_linear_concave",
    "fittedFrom": "estimated",
    "version": 1,
    "segments": [
      { "upTo": "8000.00", "marginalReturn": "4.4" },
      { "upTo": "14000.00", "marginalReturn": "2.9" }
    ]
  }
}
```

---

## 12) Cost Items (`/api/v1/businesses/:businessId/cost-items`)

| Method | Path | Permission (الأدوار) | Query / Body |
|---|---|---|---|
| `GET` | `/api/v1/businesses/:businessId/cost-items` | `profile.read` (الكل) | Query: `page`, `limit`, `category`, `period`, `channelId` |
| `POST` | `/api/v1/businesses/:businessId/cost-items` | `profile.write` (owner, admin, analyst) | إنشاء بند تكلفة (`channelId` يُفحص داخل نفس الشركة والبيزنس) |
| `GET` | `/api/v1/businesses/:businessId/cost-items/:id` | `profile.read` (الكل) | تفاصيل بند |
| `PATCH` | `/api/v1/businesses/:businessId/cost-items/:id` | `profile.write` (owner, admin, analyst) | تحديث جزئي |
| `DELETE` | `/api/v1/businesses/:businessId/cost-items/:id` | `profile.delete` (owner, admin, analyst) | حذف بند |

**مثال Body (`POST .../cost-items`):**
```json
{
  "name": "Meta Retargeting Spend",
  "category": "advertising",
  "amount": "7000.00",
  "currency": "EGP",
  "period": "monthly",
  "channelId": "65f0...",
  "provenanceType": "user_data",
  "effectiveFrom": "2026-01-01T00:00:00Z"
}
```

---

## 13) Playbooks (`/api/v1/playbooks` + Recommended)

| Method | Path | Permission (الأدوار) | Query / Notes |
|---|---|---|---|
| `GET` | `/api/v1/playbooks` | `profile.read` (الكل) | Query: `page`, `limit`, `niche`, `evidenceStatus` |
| `GET` | `/api/v1/playbooks/:playbookId` | `profile.read` (الكل) | Query: `version?` (يجلب أحدث إصدار افتراضيًا) |
| `GET` | `/api/v1/businesses/:businessId/playbooks/recommended` | `profile.read` (الكل) | Query: `limit` (1–20) — يرجع أفضل الـ Playbooks مع `score` و`missingFacts` |

---

## 14) Financial Engine & OR Computations (`/api/v1/businesses/:businessId/computations`)

| Method | Path | Permission (الأدوار) | Body / Notes |
|---|---|---|---|
| `GET` | `/api/v1/businesses/:businessId/computations` | `compute.read` (الكل) | Query: `page`, `limit`, `kind`, `model`, `status` |
| `GET` | `/api/v1/businesses/:businessId/computations/:id` | `compute.read` (الكل) | تفاصيل حساب محفوظ (Immutable) |
| `POST` | `/api/v1/businesses/:businessId/computations/engine` | `compute.run` (owner, admin, analyst) | تشغيل المحرك المالي (`unit_economics_scenarios` أو `cashflow_runway`) |
| `POST` | `/api/v1/businesses/:businessId/computations/optimize` | `optimize.run` (owner, admin, analyst) | تشغيل جسر الـ OR (`budget_allocation`, `pricing_product_mix`, `inventory_cashflow`, `sales_capacity`) |

**أمثلة Body:**
```json
// POST .../computations/engine
{
  "model": "unit_economics_scenarios",
  "useCache": true,
  "persistDerivedFacts": true,
  "inputs": {
    "avgOrderValue": "520.00",
    "cogsPerOrder": "195.00",
    "shippingCostPerOrder": "55.00",
    "returnRate": "0.22",
    "paymentFeeRate": "0.02",
    "cac": "48.00",
    "monthlyOrders": "950",
    "monthlyFixedCosts": "65000.00"
  }
}

// POST .../computations/optimize
{
  "model": "budget_allocation",
  "overrides": { "totalBudget": "25000.00" },
  "options": { "timeLimitMs": 5000, "returnShadowPrices": true, "relaxIfInfeasible": true },
  "useCache": true,
  "persistDerivedFacts": true
}
```

---

## 15) AI Conversations & Messages (`/api/v1/businesses/:businessId/conversations`)

| Method | Path | Permission (الأدوار) | Body / Notes |
|---|---|---|---|
| `GET` | `/api/v1/businesses/:businessId/conversations` | `conversation.read` (الكل، بما فيهم `viewer`) | Query: `page`, `limit`, `status=active|archived` |
| `POST` | `/api/v1/businesses/:businessId/conversations` | `conversation.create` (owner, admin, analyst) | `{ "title"?: "...", "locale"?: "en"|"ar" }` |
| `GET` | `/api/v1/businesses/:businessId/conversations/:id` | `conversation.read` (الكل) | Query: `page`, `limit` — يرجع المحادثة + الرسائل مرتبة بـ `seq` |
| `POST` | `/api/v1/businesses/:businessId/conversations/:id/messages` | `conversation.send` (owner, admin, analyst) | `{ "content": "...", "clientMessageId"?: "uuid" }` — يطبق PII + Trust + Streaming + حصة AI الشهرية (`429`) |
| `DELETE` | `/api/v1/businesses/:businessId/conversations/:id` | `conversation.delete` (owner/admin الكل؛ analyst محادثاته فقط `own`) | حذف المحادثة ورسائلها |

---

## 16) Uploads & Async Jobs (`/api/v1/businesses/:businessId/uploads` و`/jobs`)

| Method | Path | Permission (الأدوار) | Body / Notes |
|---|---|---|---|
| `GET` | `/api/v1/businesses/:businessId/uploads` | `upload.read` (الكل) | Query: `page`, `limit`, `purpose` |
| `POST` | `/api/v1/businesses/:businessId/uploads/sales` | `upload.create` + `upload.analyze` (owner, admin, analyst) | `multipart/form-data` حقل **`file`** (`.csv` أو `.xlsx` بحد 10MB + فحص Magic Bytes) |
| `GET` | `/api/v1/businesses/:businessId/uploads/:id` | `upload.read` (الكل) | تفاصيل الملف + نتيجة `DatasetAnalysis` المجمّعة |
| `GET` | `/api/v1/businesses/:businessId/uploads/:id/download` | `upload.read` (الكل) | رابط تحميل Signed مؤقت (300 ثانية) |
| `DELETE` | `/api/v1/businesses/:businessId/uploads/:id` | `upload.delete` (owner/admin الكل؛ analyst ملفاته فقط `own`) | حذف من التخزين أولًا ثم تعليم `deleted` |
| `GET` | `/api/v1/businesses/:businessId/jobs` | `upload.read` أو `report.read` (الكل) | Query: `page`, `limit`, `type`, `status` |
| `GET` | `/api/v1/businesses/:businessId/jobs/:id` | `upload.read` أو `report.read` (الكل) | حالة وتقدم المهمة غير المتزامنة |

---

## 17) Action Plans (`/api/v1/businesses/:businessId/plans`)

| Method | Path | Permission (الأدوار) | Body / Notes |
|---|---|---|---|
| `GET` | `/api/v1/businesses/:businessId/plans` | `plan.read` (الكل) | Query: `page`, `limit`, `status` |
| `POST` | `/api/v1/businesses/:businessId/plans` | `plan.update` (owner, admin, analyst) | إنشاء خطة (1–3 خطوات كحد أقصى)؛ لو `activate: true` تُلغى الخطة النشطة السابقة لـ `superseded` |
| `GET` | `/api/v1/businesses/:businessId/plans/:id` | `plan.read` (الكل) | تفاصيل خطة |
| `POST` | `/api/v1/businesses/:businessId/plans/:id/activate` | `plan.update` (owner, admin, analyst) | تفعيل الخطة ذريًا داخل Transaction |
| `PATCH` | `/api/v1/businesses/:businessId/plans/:id/steps/:stepId` | `plan.update` (owner, admin, analyst) | `{ "status": "todo" \| "in_progress" \| "done" \| "skipped" }` |

---

## 18) Weekly Check-ins & Decision Logs

| Method | Path | Permission (الأدوار) | Body / Notes |
|---|---|---|---|
| `GET` | `/api/v1/businesses/:businessId/check-ins` | `checkin.read` (الكل) | Query: `page`, `limit`, `planId` |
| `POST` | `/api/v1/businesses/:businessId/check-ins` | `checkin.create` (owner, admin, analyst) | متابعة أسبوعية واحدة لكل أسبوع (`409` عند التكرار)، تحدّث الخطوات وتضيف الحقائق |
| `GET` | `/api/v1/businesses/:businessId/decisions` | `decision.read` (الكل) | Query: `page`, `limit`, `tag` |
| `POST` | `/api/v1/businesses/:businessId/decisions` | `decision.create` (owner, admin, analyst) | `{ title, decision, rationale?, linkedComputationId?, linkedMessageId?, tags?, decidedAt? }` |
| `DELETE` | `/api/v1/businesses/:businessId/decisions/:id` | `decision.delete` (**owner, admin فقط**) | حذف سجل قرار |

**مثال Body (`POST .../check-ins`):**
```json
{
  "planId": "65f0...",
  "forDate": "2026-06-08T12:00:00Z",
  "reportedMetrics": [
    { "factKey": "return_rate", "actual": "0.17", "expected": "0.18", "unit": "ratio" }
  ],
  "stepUpdates": [{ "stepId": "step-cod-wa", "status": "in_progress" }],
  "notes": "First week results"
}
```

---

## 19) Reports & Public Share Links

| Method | Path | Permission / Guard | Body / Notes |
|---|---|---|---|
| `GET` | `/api/v1/businesses/:businessId/reports` | `report.read` (الكل) | Query: `page`, `limit`, `format`, `status` |
| `POST` | `/api/v1/businesses/:businessId/reports` | `report.export` (owner, admin, analyst) | `{ format: "pdf"|"docx", locale?: "en"|"ar", includedComputationIds: [...], includedPlanId?, requireReview?, reviewPriority? }` — يرفض بـ `422` لو فيها بيانات غير موثقة |
| `GET` | `/api/v1/businesses/:businessId/reports/:id/download` | `report.download` (الكل) | رابط تحميل Signed مؤقت (300 ثانية) |
| `POST` | `/api/v1/businesses/:businessId/reports/:id/share` | `report.share` (**owner, admin فقط**) | `{ "expiresInDays": 7 }` — يرجع `shareToken` و`shareUrl` |
| `DELETE` | `/api/v1/businesses/:businessId/reports/:id` | `report.delete` (owner/admin الكل؛ analyst تقاريره فقط `own`) | Soft Delete + إلغاء كل روابط المشاركة فورًا |
| `GET` | `/api/v1/shared/reports/:token` | **Public (بدون تسجيل دخول)** | فتح تقرير مشارك بتوكن صالح والحصول على رابط تحميل Signed مؤقت |

---

## 20) Market Research (`/api/v1/businesses/:businessId/research`)

| Method | Path | Permission (الأدوار) | Body / Notes |
|---|---|---|---|
| `GET` | `/api/v1/businesses/:businessId/research` | `research.read` (الكل) | Query: `page`, `limit`, `source` |
| `POST` | `/api/v1/businesses/:businessId/research` | `research.refresh` (owner, admin, analyst) | `{ source: "manual" | "google_places", query, geo?, competitors?, trendSeries? }` — `google_trends` يرجع `400` (مؤجل في الـ MVP) |

---

## 21) Notifications (`/api/v1/notifications`)

| Method | Path | Permission (الأدوار) | Query / Notes |
|---|---|---|---|
| `GET` | `/api/v1/notifications` | `notifications.read` (الكل) | Query: `page`, `limit`, `unreadOnly=true` — يرجع إشعارات الشركة النشطة أو `global` فقط |
| `PATCH` | `/api/v1/notifications/:id/read` | `notifications.update` (الكل) | تعليم إشعار كمقروء |

---

## 22) Billing & Paymob Payment Webhooks

| Method | Path | Permission / Auth | Body / Notes |
|---|---|---|---|
| `GET` | `/api/v1/billing` | `billing.read` (owner, admin) | الاشتراكات والمدفوعات + `defaultProvider` + `providers[]` + `plans[]` |
| `POST` | `/api/v1/billing/checkout` | `billing.manage` (**owner فقط**) | إنشاء جلسة دفع Paymob Unified Checkout (يرجع `url` و`clientSecret` و`reference`) أو `manual` |
| `POST` | `/api/v1/billing/subscriptions/:id/cancel` | `billing.manage` (**owner فقط**) | إلغاء اشتراك نشط |
| `POST` | `/api/v1/billing/payments/:id/refund` | `billing.manage` (**owner فقط**) | استرداد مبلغ دفعة مدفوعة عبر مزودها (Paymob Refund API / Manual) |
| `POST` | `/api/v1/webhooks/payments/paymob?hmac=<sha512>` | **Raw JSON + Paymob HMAC-SHA512** (`?hmac=` أو `x-paymob-hmac`) | Transaction Processed Callback من Paymob؛ يفعل الاشتراك والـ `planLimits` ذريًا وبشكل Idempotent |
| `POST` | `/api/v1/webhooks/payments/manual` | **Raw JSON + HMAC-SHA256** (`x-payment-signature`) | Webhook يدوي للاختبار أو التسجيل اليدوي |

**مثال Body (`POST /api/v1/billing/checkout` لـ Paymob):**
```json
{
  "planCode": "weekly_followup",
  "provider": "paymob",
  "currency": "EGP",
  "redirectionUrl": "http://localhost:3000/billing/result",
  "billingData": {
    "firstName": "Karim",
    "lastName": "Mansour",
    "email": "owner@rita.demo",
    "phoneNumber": "+201012345678",
    "city": "Cairo",
    "country": "EG"
  }
}
```
**شكل Response لـ Paymob Checkout (`201 Created`):**
```json
{
  "status": "success",
  "data": {
    "provider": "paymob",
    "reference": "rita__65f0...__weekly_followup__ab12cd34ef56",
    "intentionId": "pi_...",
    "clientSecret": "egy_csk_test_...",
    "url": "https://accept.paymob.com/unifiedcheckout/?publicKey=...&clientSecret=...",
    "amount": "79.00",
    "currency": "EGP",
    "organizationId": "65f0...",
    "planCode": "weekly_followup"
  }
}
```
> **ربط Paymob Dashboard:** ضع عنوان الـ Webhook في Paymob تحت **Transaction Processed Callback** كالتالي: `https://api.example.com/api/v1/webhooks/payments/paymob` (وسيرسل Paymob التوقيع تلقائيًا في `?hmac=...`).

---

## 23) Data Governance — Export & Deletion Requests (`/api/v1/data-requests`)

| Method | Path | Permission (الأدوار) | Body / Notes |
|---|---|---|---|
| `GET` | `/api/v1/data-requests` | `data_request.read` (owner, admin) | Query: `page`, `limit`, `type`, `status` |
| `POST` | `/api/v1/data-requests` | `data_request.create` (owner, admin) | `{ "type": "export" \| "deletion", "scope": "organization" \| "business" \| "user_data", "targetBusinessId"?: "..." }` |
| `GET` | `/api/v1/data-requests/:id/download` | `data_request.read` (owner, admin) | رابط تحميل مؤقت محمي لملف التصدير (ينتهي بعد 7 أيام) |
| `POST` | `/api/v1/data-requests/:id/confirm` | `data_request.confirm` (**owner فقط**) | `{ "confirmationToken": "..." }` — تأكيد وتنفيذ المسح التدريجي الآمن |
| `POST` | `/api/v1/data-requests/:id/cancel` | `data_request.create` (owner, admin) | إلغاء طلب قبل التنفيذ |

---

## 24) Platform Review Queue & Admin (`/api/v1/admin`)

تتطلب `verifyToken` + `requirePlatformRole(...)` (بدون `resolveTenant`).

| Method | Path | Platform Role | Body / Notes |
|---|---|---|---|
| `GET` | `/api/v1/admin/review-queue` | `reviewer`, `platform_admin` | Query: `page`, `limit`, `status` |
| `GET` | `/api/v1/admin/review-queue/:id/file` | `reviewer`, `platform_admin` | رابط تحميل Signed لملف التقرير المُسند فقط (Data Minimization) |
| `POST` | `/api/v1/admin/review-queue/:id/resolve` | `reviewer`, `platform_admin` | `{ "decision": "approved" \| "rejected", "notes"?: "...", "reason": "..." }` |
| `GET` | `/api/v1/admin/overview` | `platform_admin` | إحصاءات مجمّعة فقط بدون محتوى الشركات |
| `PATCH` | `/api/v1/admin/organizations/:id/status` | `platform_admin` | `{ "status": "active" \| "suspended", "reason": "..." }` |
| `POST` | `/api/v1/admin/break-glass` | `platform_admin` | `{ "organizationId": "...", "reason": "...(>=10)", "durationMinutes": 1..60 }` — يسجل Audit ويُشعر المالك فورًا |
| `POST` | `/api/v1/admin/billing/manual-payment` | `platform_admin` | `{ organizationId, planCode, amount, currency, reference, reason }` |

---

## 25) Socket.IO Events (Real-time)

- **الاتصال:** `io("http://localhost:5000", { withCredentials: true, transports: ["websocket"] })` (يشترط `Origin` مسموح في `CORS_ORIGINS` + كوكي `rita_at` صالح).
- **Client → Server Events:**
  - `org:join` `(organizationId, ack)` → ينضم لغرفة الشركة الحالية فقط (`{ ok: true | false }`).
  - `conversation:join` `(conversationId, ack)` → يتحقق من ملكية الشركة للمحادثة قبل الانضمام (`{ ok: true | false }`).
  - `conversation:leave` `(conversationId)` → مغادرة غرفة المحادثة.
- **Server → Client Events:**
  - `chat:stream.start` `{ conversationId, messageId, seq }`
  - `chat:stream.chunk` `{ conversationId, messageId, chunk }` *(كل الأرقام مفحوصة أو محجوبة قبل الإرسال)*
  - `chat:stream.done` `{ conversationId, message }`
  - `chat:stream.error` `{ conversationId, messageId, code }`
  - `job:completed` `{ jobId, type, analysisId }`
  - `job:failed` `{ jobId, type, analysisId }`
  - `notification:new` `{ notificationId, userId, type, titleKey }`
