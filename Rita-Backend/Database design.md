# Rita — Database Design (MongoDB / Mongoose — v1.1 Approved)

> النسخة المعتمدة بعد تطبيق تصحيحات `Design review.md` (`R-01` → `R-26`) وقرارات `Q1–Q15`. كل التنفيذ داخل **Node.js / Express 5 / MongoDB / Mongoose / ESM** (ومحرك الـ OR فقط خدمة خارجية عند الزميل عبر عقد HTTP API).

## 0) قواعد عامة تحكم كل الـ Collections

1. **Tenant Key:** كل Collection تابعة لشركة فيها `organizationId` (Required, Indexed, Immutable بعد الإنشاء)، وأول مفتاح في كل Compound Index.
2. **Tenant Scope Plugin (Mongoose):** بيرفض أي `find / update / delete / aggregate / countDocuments` مفيهوش `organizationId` (بيرمي خطأ)، وبيضيفه تلقائيًا من `req.tenant`. الـ Aggregations لازم يكون أول stage فيها `$match: { organizationId }`.
3. **مصدر هوية الشركة:** من `sessions.activeOrganizationId` على السيرفر (متحقق منه بـ `memberships` و`organizations.status` في كل request). مفيش `X-Organization-Id` أو `organizationId` في الـ body بيتصدّق من الـ Frontend. تبديل الشركة بيتم عبر `POST /api/v1/auth/switch-organization`.
4. **الدقة المالية:** كل المبالغ والنسب بتتخزن `Decimal128` (مش `Number`) وبتتتبادل مع الـ API كـ **String** (عبر `toJSON` transform). الحسابات المالية تتم في Node `core/engine` بـ `decimal.js`، ونتائج الـ OR الخارجية تُستقبل كـ Decimal Strings وتُفحص ضد العقد والقيود في `core/orBridge`.
5. **الـ Provenance:** القيم الخمس: `user_data | sourced | computed | optimized | estimated`.
6. **أسماء الحقول القياسية بالإنجليزية (canonical keys)**، والنصوص المعروضة ثنائية اللغة بصيغة `{ en, ar }` أو i18n keys.
7. **Soft delete** (`isDeleted: Boolean` + `deletedAt: Date`) للـ Business / Product / Report فقط؛ توحيد Partial Indexes على Equality لـ Boolean (`isDeleted: false`, `isCurrent: true`, `isLive: true`).
8. `timestamps: true` و`versionKey: 'rev'` على كل Schema.
9. **Transactions** (Replica Set عبر `runInTransaction`): تسجيل مستخدم+شركة+عضوية، تغيير نسخة Fact (`isCurrent` + `profileVersion`)، حفظ `computation` + Facts الناتجة، تفعيل `actionPlan`، نقل الملكية `transferOwnership`، تفعيل `subscription` مع الدفع، استهلاك `invitation`.
10. **Scoped vs Global Models (`R-01`):** الـ Global Models هي (`users`, `organizations`, `sessions`, `playbooks`, `reviewQueueItems` عند المراجعة، `dataRequests` للوصول الاستثنائي). التدفقات التي تسبق حل الـ Tenant (Login، قبول دعوة، Webhook، رابط مشاركة) تستخدم `Model.unscoped(reason)` وتشتق `organizationId` من المستند المُسترجع فقط.
11. **حماية Cross-Tenant References (`R-02`):** أي `ObjectId` وارد من العميل يُفحص عبر `assertSameTenant(Model, ids, { organizationId, businessId })` في الـ Services، و`resolveBusiness` middleware.

---

## 1) القرارات على قائمة الـ Collections (مقارنة بالأمثلة في الـ Prompt)

| المقترح في الـ Prompt | القرار | السبب (من الـ Blueprint) |
|---|---|---|
| Users, Organizations, Memberships | ✅ مُبقاة | Multi-tenancy |
| BusinessProfiles | ✅ بتتقسم إلى `businesses` + `facts` | الذاكرة = جداول مهيكلة بإصدارات (مبدأ 4)، مش مستند واحد |
| Products | ✅ مُبقاة، والـ Inventory **Embedded** فيها | نموذج المخزون يحتاج SKU + MOQ + سيولة |
| Inventory | ❌ مش Collection مستقلة | 1:1 مع المنتج. تُضاف `inventoryMovements` لاحقًا لو احتجنا سجل حركة |
| Sales | ❌ **مش بنخزن صفوف مبيعات** | مبدأ 7: الملفات بتُعالج لمؤشرات مجمّعة فقط → `datasetAnalyses` |
| Customers | ❌ **محذوفة** | بيانات الأفراد PII ومبدأ 7 يمنع تخزينها. (Lead Gen مؤجل للمرحلة 2) |
| Expenses | 🔄 اتحولت إلى `costItems` | الـ Blueprint محتاج افتراضات تكاليف (`F_fixed`)، مش دفتر محاسبة |
| Campaigns | 🔄 اتحولت إلى `marketingChannels` | متغير القرار في نموذج الـ OR هو "قناة/شريحة حملات" `c ∈ C` |
| Conversations, Messages | ✅ مُبقاة | |
| Reports | ✅ مُبقاة + `files` | PDF/Word |
| Notifications, ActivityLogs, Subscriptions | ✅ مُبقاة + `payments` | باقة التأسيس + اشتراك المتابعة |
| — | ➕ `facts` | ملف البيزنس الحي بإصداراته |
| — | ➕ `jobs`, `computations` | مهام Python غير المتزامنة ونتائجها الثابتة (Engine / OR) |
| — | ➕ `actionPlans`, `checkIns`, `decisionLogs` | خطة الـ 3 خطوات، المتابعة الأسبوعية، سجل القرارات |
| — | ➕ `datasetAnalyses` | مخرجات محلل CSV/Excel |
| — | ➕ `marketSignals` | `core/research` (Places/Trends) |
| — | ➕ `reviewQueueItems` | طابور المراجعة البشرية للتقارير (مهمة S3-13) |
| — | ➕ `playbooks` (Global) | نسخة قراءة فقط من YAML الـ Playbooks |
| — | ➕ `sessions`, `invitations` | Refresh Token Rotation + دعوة الأعضاء |
| — | ➕ `dataRequests` | طلبات التصدير والمسح المعزولة للشركات (Q10 / R-17) |

**الإجمالي: 28 Collection.**

---

## 2) الأدوار والصلاحيات **[افتراض — الـ Blueprint مفيهوش RBAC]**

**Platform role** (على `users.platformRole`): `user` (افتراضي) | `reviewer` (طابور المراجعة) | `platform_admin` (لوحة الإدارة الداخلية).
**Organization role** (على `memberships.role`):

| الصلاحية | owner | admin | analyst | viewer |
|---|:-:|:-:|:-:|:-:|
| `org.manage`, `billing.manage`, `org.delete` | ✅ | ❌ | ❌ | ❌ |
| `members.manage` | ✅ | ✅ | ❌ | ❌ |
| `business.create/delete` | ✅ | ✅ | ❌ | ❌ |
| `profile.write` (facts, products, channels, costs, uploads) | ✅ | ✅ | ✅ | ❌ |
| `ai.chat` (إنشاء محادثات ورسائل) | ✅ | ✅ | ✅ | ❌ |
| `compute.run` / `optimize.run` | ✅ | ✅ | ✅ | ❌ |
| `plan.write` / `checkin.write` | ✅ | ✅ | ✅ | ❌ |
| `report.export` / `report.share` | ✅ | ✅ | ✅ | ❌ |
| `*.read` (قراءة كل ما سبق) | ✅ | ✅ | ✅ | ✅ |
| `audit.read` | ✅ | ✅ | ❌ | ❌ |

الصلاحيات معرّفة كـ Map ثابت في `config/permissions.js`، والـ middleware `requirePermission('profile.write')` بيقارن بدور العضوية. أدوار الـ Platform بتمر بـ router منفصل `/admin` فقط، وكل وصول عبر الشركات (cross-tenant) بيتسجل في `activityLogs` بـ `actorType: 'admin'` وسبب إلزامي.

---

## 3) تفصيل الـ Collections

**الاختصارات:** R = Required ، O = Optional ، UK = Unique. كل Collection تابعة لشركة فيها `organizationId` (R) و`timestamps` ولن أكررهم.

### 3.1 `users` — حسابات الأشخاص (Global، مش تابعة لشركة)

| Field | Type | R/O | Default / Validation |
|---|---|---|---|
| email | String | R | UK، lowercase، trim، regex email، max 254 |
| passwordHash | String | R | `select:false`، bcrypt (cost ≥ 12) |
| fullName | String | R | trim، 2–100 |
| phone | String | O | E.164 |
| preferredLocale | String | R | enum `en\|ar`، default `en` |
| platformRole | String | R | enum `user\|reviewer\|platform_admin`، default `user` |
| status | String | R | enum `pending_activation\|active\|deactivated`، default `pending_activation` |
| emailVerifiedAt | Date | O | |
| activation | {tokenHash, expiresAt} | O | `select:false` (SHA-256 للتوكن) |
| passwordReset | {tokenHash, expiresAt} | O | `select:false`، صلاحية 30 دقيقة |
| passwordChangedAt | Date | O | بيبطّل أي Access Token أقدم منه |
| lastLoginAt | Date | O | |
| failedLoginCount / lockedUntil | Number / Date | O | قفل مؤقت بعد 5 محاولات |
| avatar | {url, publicId} | O | Embedded (Cloudinary) |

**Indexes:** `{email:1}` unique • `{status:1}`.
**علاقات:** 1:N `memberships`, `sessions`, `notifications`. Deactivation = تغيير `status` (مش حذف)، ويُبطل كل الـ sessions.

### 3.2 `organizations` — الـ Tenant (Global)

| Field | Type | R/O | Default / Validation |
|---|---|---|---|
| name | String | R | 2–120 |
| slug | String | R | UK، lowercase `[a-z0-9-]` |
| ownerId | ObjectId→users | R | لازم يكون عضو `owner` |
| countryCode | String | O | ISO-3166 alpha-2 |
| defaultCurrency | String | R | enum `USD\|EGP\|SAR\|AED`، default `USD` |
| defaultLocale | String | R | enum `en\|ar`، default `en` |
| timezone | String | R | IANA timezone، default `Africa/Cairo` (Q9 / R-16) |
| weekStartsOn | Number | R | `0`–`6` (الأحد=0..السبت=6)، default `6` (السبت، Q9 / R-16) |
| status | String | R | enum `active\|suspended\|deleted`، default `active` |
| planLimits | Embedded | R | `{maxBusinesses:1, maxMembers:5, reportsPerMonth:30, aiMessagesPerMonth:500}` (R-24) |

**Indexes:** `{slug:1}` unique • `{ownerId:1}`.

### 3.3 `memberships` — User ↔ Organization (N:M)

| Field | Type | R/O | Default / Validation |
|---|---|---|---|
| userId | ObjectId→users | R | |
| role | String | R | enum `owner\|admin\|analyst\|viewer` |
| status | String | R | enum `active\|suspended`، default `active` |
| invitedBy | ObjectId→users | O | |
| joinedAt | Date | R | default now |

**Indexes:** `{organizationId:1,userId:1}` **unique** • `{userId:1,status:1}`.
**قواعد Service:** لازم يفضل `owner` واحد على الأقل (تحقق داخل Transaction)؛ المستخدم ممكن ينتمي لأكتر من شركة (ده اللي بيدعم وكالات المرحلة 3).

### 3.4 `invitations`

| Field | Type | R/O | Validation |
|---|---|---|---|
| email | String | R | lowercase |
| role | String | R | enum `admin\|analyst\|viewer` (مفيش دعوة owner) |
| tokenHash | String | R | SHA-256 |
| invitedBy | ObjectId→users | R | |
| status | String | R | enum `pending\|accepted\|revoked\|expired`، default `pending` |
| expiresAt | Date | R | TTL index (7 أيام) |

**Indexes:** `{organizationId:1,email:1}` partial unique حيث `status:'pending'` • `{tokenHash:1}` unique • TTL على `expiresAt`.

### 3.5 `sessions` — Refresh Token Rotation (Global)

| Field | Type | R/O | Validation |
|---|---|---|---|
| userId | ObjectId→users | R | |
| activeOrganizationId | ObjectId→organizations | O | **مصدر هوية الـ Tenant**؛ بيتحقق مع `memberships` في كل request |
| refreshTokenHash | String | R | SHA-256 |
| family | String | R | UUID؛ لو توكن مستخدم قديم اتستخدم تاني (reuse) → بنلغي كل الـ family |
| userAgent / ip | String | O | |
| expiresAt | Date | R | TTL (7 أيام) |
| revokedAt | Date | O | |

**Indexes:** `{refreshTokenHash:1}` unique • `{userId:1,revokedAt:1}` • `{family:1}` • TTL.
الـ Access JWT (15 دقيقة، HttpOnly cookie) فيه `sub` و`sid` فقط، **مفيش organizationId فيه**.

### 3.6 `businesses` — جذر ملف البيزنس الحي

| Field | Type | R/O | Default / Validation |
|---|---|---|---|
| name | String | R | 2–120 |
| niche | String | R | enum `ecommerce\|retail\|pharmacy\|clinic\|restaurant\|saas\|services\|other` **[افتراض: الـ Blueprint بيبدأ بالتجارة الإلكترونية والتجزئة/الصيدليات، والباقي مرحلة 3]** |
| country | String | O | ISO alpha-2 |
| baseCurrency | String | R | enum `USD\|EGP\|SAR\|AED` |
| locale | String | R | enum `en\|ar` |
| stage | String | O | enum `idea\|first_customers\|growth\|scaling` **[افتراض: `first_customers`,`growth` من مثال YAML]** |
| bottleneck | String | O | قيمة من قائمة ثابتة في `config/taxonomy.js` (مثال: `high_return_rate`, `low_net_margin`) |
| channelsUsed | [String] | O | |
| profileVersion | Number | R | default 0، بيزيد مع كل Fact متغيّر (Optimistic UI sync) |
| diagnosticCompletedAt | Date | O | |
| deletedAt | Date | O | Soft delete |

**Indexes:** `{organizationId:1,deletedAt:1,createdAt:-1}`.
**علاقات:** 1:N مع كل الـ Collections التشغيلية. حد `maxBusinesses` بيتفرض في Service.

### 3.7 `facts` — الحقائق الموثقة بالإصدارات (Provenance)

| Field | Type | R/O | Default / Validation |
|---|---|---|---|
| businessId | ObjectId→businesses | R | |
| key | String | R | regex `^[a-z][a-z0-9_]{1,63}$` (canonical English) |
| valueNumber | Decimal128 | O* | *واحد فقط من `valueNumber/valueText/valueBool` |
| valueText | String | O* | max 2000 |
| valueBool | Boolean | O* | |
| unit | String | R | enum `currency\|ratio\|percent\|count\|days\|text\|bool` |
| currency | String | O | R لو `unit=currency` |
| provenanceType | String | R | enum الخمسة |
| sourceRef | String | R | وصف المصدر |
| sourceUrl | String | O | **R لو `sourced`** |
| computationId | ObjectId→computations | O | **R لو `computed` أو `optimized`** |
| confidence | Number | R | 0–1، default 1 لـ user_data، ≤0.6 لـ estimated |
| asOf | Date | R | |
| version | Number | R | يبدأ 1 |
| isCurrent | Boolean | R | default true |
| supersededBy | ObjectId→facts | O | |
| createdBy | ObjectId→users | O | null لو نظام |

**Indexes:** `{organizationId:1,businessId:1,key:1,version:-1}` **unique** • `{businessId:1,key:1}` **partial unique** حيث `isCurrent:true` (يضمن نسخة حالية واحدة) • `{businessId:1,isCurrent:1,provenanceType:1}`.
**Immutable:** التعديل = إنشاء مستند جديد + قلب `isCurrent` داخل Transaction. ده بيدي تاريخ كامل ويمنع "الأرقام اللي بتتغير في الخفاء". الافتراضات (`/assumptions`) = Facts بـ `provenanceType:'estimated'`.

### 3.8 `products`

| Field | Type | R/O | Validation |
|---|---|---|---|
| businessId | ObjectId | R | |
| sku | String | R | trim، uppercase، 1–64 |
| name | {en, ar} | R | واحد منهم على الأقل |
| category | String | O | |
| price | Decimal128 | R | ≥ 0 |
| unitCost | Decimal128 | R | ≥ 0 |
| currency | String | R | enum العملات |
| expectedReturnRate | Decimal128 | O | 0–1 |
| isActive | Boolean | R | default true |
| inventory | Embedded | O | `{onHand:int≥0, reorderPoint:int, supplierMoq:int≥1, leadTimeDays:int, shelfLifeDays:int, unitsPerStorageSlot:Decimal128, updatedAt}` |
| supplier | Embedded | O | `{name, paymentTermsDays}` |
| deletedAt | Date | O | |

**Indexes:** `{organizationId:1,businessId:1,sku:1}` unique (partial `deletedAt:null`) • text index على `name.en,name.ar,sku` للبحث.
**لماذا Embedded للمخزون:** بيتحدّث ويتبعت مع المنتج لنموذج `InventoryCashflowModel` كوحدة واحدة، ومفيش سيناريو بنحتاج فيه المخزون بدون المنتج.

### 3.9 `marketingChannels` — متغيرات قرار نموذج تخصيص الميزانية

| Field | Type | R/O | Validation |
|---|---|---|---|
| businessId | ObjectId | R | |
| key | String | R | `meta_retargeting`… نفس regex الـ facts |
| label | {en, ar} | R | |
| type | String | R | enum `acquisition\|retargeting\|search\|whatsapp_reactivation\|other` |
| currentSpend | Decimal128 | R | ≥ 0 |
| minSpend / maxSpend | Decimal128 | O | `min ≤ max` |
| responseCurve | Embedded | O | `{model:'piecewise_linear_concave', segments:[{upTo, marginalReturn}] (يتحقق من تناقص marginalReturn), fittedFrom:'user_data\|estimated\|computed', version}` |
| isActive | Boolean | R | default true |

**Indexes:** `{organizationId:1,businessId:1,key:1}` unique.

### 3.10 `costItems` — افتراضات التكاليف (مش دفتر محاسبي)

| Field | Type | R/O | Validation |
|---|---|---|---|
| businessId | ObjectId | R | |
| name | String | R | |
| category | String | R | enum `fixed\|variable\|advertising\|logistics\|payroll\|other` |
| amount | Decimal128 | R | ≥ 0 |
| currency | String | R | |
| period | String | R | enum `weekly\|monthly\|one_time` |
| channelId | ObjectId→marketingChannels | O | بيربط المصروف الإعلاني بقناته (علاقة Expense↔Campaign) |
| provenanceType | String | R | الخمسة |
| effectiveFrom / effectiveTo | Date | R / O | `to ≥ from` |

**Indexes:** `{organizationId:1,businessId:1,category:1}` • `{channelId:1}` sparse.

### 3.11 `files` — Metadata لكل ملف (Uploads + Reports)

| Field | Type | R/O | Validation |
|---|---|---|---|
| businessId | ObjectId | O | |
| uploadedBy | ObjectId→users | R | |
| purpose | String | R | enum `sales_upload\|report\|avatar\|attachment` |
| originalName | String | R | sanitize |
| mimeType | String | R | whitelist: csv, xlsx, xls, pdf, docx, png, jpg |
| sizeBytes | Number | R | حد أقصى حسب `purpose` (مثلاً 10MB للمبيعات) |
| storage | Embedded | R | `{provider:'cloudinary\|local', publicId, secureUrl, resourceType, accessType:'authenticated'}` |
| checksumSha256 | String | R | |
| status | String | R | enum `uploaded\|ready\|rejected\|deleted` |
| retentionUntil | Date | O | يُنظّف عبر `retentionSweeper` (بدون TTL لحذف الملف من التخزين أولًا — R-06): 30 يومًا للملفات المؤقتة/الخام، 7 أيام لملفات التصدير (Q10) |

**Indexes:** `{organizationId:1,purpose:1,createdAt:-1}` • `{status:1,retentionUntil:1}` (لمسح `retentionSweeper`).
**الوصول:** الروابط دايمًا Signed وقصيرة العمر بعد التحقق من العضوية، ومفيش public URL.

### 3.12 `datasetAnalyses` — مؤشرات مجمّعة من ملف مبيعات

| Field | Type | R/O | Validation |
|---|---|---|---|
| businessId, fileId | ObjectId | R | |
| jobId | ObjectId→jobs | R | |
| status | String | R | enum `queued\|processing\|completed\|failed` |
| period | {from, to} | O | |
| aggregates | Object | O | بيطابق عقد Python (`total_orders`, `aov`, `return_rate`, `monthly_series[]`…) + `schemaVersion` |
| qualityReport | Embedded | O | `{rowsRead, rowsRejected, warnings[]}` |
| piiDetected | Boolean | R | default false |
| derivedFactIds | [ObjectId→facts] | O | الحقائق اللي اتولدت (`provenance: computed`/`user_data`) |

**Indexes:** `{organizationId:1,businessId:1,createdAt:-1}` • `{fileId:1}` unique.

### 3.13 `conversations`

| Field | Type | R/O | Validation |
|---|---|---|---|
| businessId | ObjectId | R | |
| userId | ObjectId→users | R | المنشئ |
| title | String | O | max 140 |
| locale | String | R | `en\|ar` |
| status | String | R | enum `active\|archived` |
| processingState | String | R | enum `idle\|processing\|failed`، default `idle` |
| contextSummary | String | O | ملخص السياق لإدارة الـ Context Window في Node Orchestrator (R-12) |
| lastMessageAt | Date | R | |
| messageCount | Number | R | default 0 |

**Indexes:** `{organizationId:1,businessId:1,lastMessageAt:-1}` • `{organizationId:1,userId:1,lastMessageAt:-1}`.
**الرؤية [افتراض]:** المحادثات مشتركة داخل نفس الـ Business لكل أعضاء الشركة اللي عندهم `ai.read`.

### 3.14 `messages`

| Field | Type | R/O | Validation |
|---|---|---|---|
| conversationId | ObjectId→conversations | R | |
| seq | Number | R | ترتيب تصاعدي داخل المحادثة (counter atomic على `conversations`) |
| role | String | R | enum `user\|assistant\|system\|tool` |
| content | String | R | max 20,000 |
| status | String | R | enum `pending\|streaming\|completed\|failed\|aborted` |
| clientMessageId | String | O | UUID لمنع التكرار (Idempotency) |
| artifacts | [{kind, refId}] | O | `kind: computation\|plan\|report\|fact_patch` (مراجع مش نسخ) |
| trust | Embedded | O | `{state:'verified\|partial\|unverified', verified, unverified, masked, repairAttempts}` (R-13) |
| bindings | [{bindingId, factId, computationId, rawValue, formattedValue, provenanceType}] | O | ربط الأرقام `[[n:<bindingId>]]` (Q1 / R-13) |
| usage | Embedded | O | `{model, inputTokens, outputTokens, costUsd:Decimal128, latencyMs}` |
| error | Embedded | O | `{code, message}` (من غير تفاصيل داخلية) |

**Indexes:** `{conversationId:1,seq:1}` unique • `{conversationId:1,clientMessageId:1}` partial unique • `{organizationId:1,createdAt:-1}`.
الرسالة بتتحفظ `streaming` فورًا وبتتحدّث عند `stream.done` أو الفشل/الإلغاء (نفس مبدأ الإيقاف من الـ Blueprint مع الاحتفاظ بالجزء المكتوب).

### 3.15 `jobs` — تتبع الشغل غير المتزامن (Python + BullMQ)

| Field | Type | R/O | Validation |
|---|---|---|---|
| businessId | ObjectId | O | |
| requestedBy | ObjectId→users | O | |
| type | String | R | enum `dataset_analysis\|report_render\|market_research\|data_export\|data_deletion` (العمليات غير المتزامنة فقط — R-10/Q10) |
| status | String | R | enum `queued\|running\|succeeded\|failed\|timed_out\|cancelled` |
| idempotencyKey | String | O | |
| bullJobId | String | O | |
| inputRef / resultRef | {kind, id} | O | |
| progress | Number | O | 0–100 |
| attempts / maxAttempts | Number | R | default 0 / 3 |
| timeoutMs | Number | R | حسب النوع (OR: 5,000؛ Report: 60,000؛ Analysis: 120,000) |
| error | Embedded | O | `{code, message, retryable}` |
| startedAt / finishedAt | Date | O | |

**Indexes:** `{organizationId:1,idempotencyKey:1}` partial unique • `{organizationId:1,status:1,createdAt:-1}` • TTL على `finishedAt` (90 يوم).

### 3.16 `computations` — نتائج Engine / OR الثابتة (Immutable)

| Field | Type | R/O | Validation |
|---|---|---|---|
| businessId | ObjectId | R | |
| kind | String | R | enum `engine\|optimization` |
| model | String | R | enum `unit_economics_scenarios\|budget_allocation\|pricing_product_mix\|inventory_cashflow\|sales_capacity` |
| modelVersion / engineVersion | String | R | |
| inputSnapshot | Object | R | الحقائق المستخدمة بقيمها وإصداراتها `{factId, key, version, value}` + المنتجات والقنوات المجمّدة |
| inputHash | String | R | SHA-256 لـ canonical JSON (للـ cache) |
| status | String | R | enum `completed\|failed` |
| solverStatus | String | O | enum `OPTIMAL\|FEASIBLE\|INFEASIBLE\|UNBOUNDED\|TIMEOUT\|ERROR\|RELAXED` |
| output | Object | R | بيتحقق ضد عقد الـ Python قبل الحفظ |
| objective | Embedded | O | `{current, optimal, upliftPct}` Decimal128 |
| bindingConstraints | [{name, shadowPrice:Decimal128}] | O | أسعار الظل |
| relaxation | Object | O | نتيجة Infeasibility Relaxation |
| solveTimeMs | Number | O | |
| jobId | ObjectId→jobs | O | |
| createdBy | ObjectId→users | O | |

**Indexes:** `{organizationId:1,businessId:1,kind:1,model:1,createdAt:-1}` • `{organizationId:1,businessId:1,inputHash:1,model:1}` (cache lookup).
**لماذا مستقلة عن `jobs`؟** النتيجة بتتشاور عليها `facts` و`messages` و`reports`، ولازم تفضل ثابتة حتى لو الـ Job اتمسح بالـ TTL.

### 3.17 `actionPlans`

| Field | Type | R/O | Validation |
|---|---|---|---|
| businessId | ObjectId | R | |
| version | Number | R | |
| status | String | R | enum `draft\|active\|completed\|superseded` |
| steps | [Embedded] | R | **maxlength 3**؛ `{stepId, order(1–3), title{en,ar}, description{en,ar}, playbookId, successMetricKey, baselineValue, targetValue (Decimal128), status('todo\|in_progress\|done\|skipped'), startedAt, completedAt}` |
| sourceComputationIds | [ObjectId] | O | |
| conversationId | ObjectId | O | |

**Indexes:** `{organizationId:1,businessId:1,status:1}` • partial unique `{businessId:1}` حيث `status:'active'` (خطة نشطة واحدة).

### 3.18 `checkIns`

| Field | Type | R/O | Validation |
|---|---|---|---|
| businessId, planId | ObjectId | R | |
| weekStart | Date | R | UTC Monday |
| reportedMetrics | [Embedded] | R | `{factKey, actual, expected}` Decimal128 |
| stepUpdates | [{stepId, status}] | O | |
| notes | String | O | max 2000 |
| recalibrationJobId | ObjectId→jobs | O | |
| resultingComputationIds | [ObjectId] | O | |
| submittedBy | ObjectId→users | R | |

**Indexes:** `{organizationId:1,businessId:1,weekStart:1}` unique.

### 3.19 `decisionLogs`

`businessId`, `title` (R), `decision` (R), `rationale` (O), `linkedComputationId` (O), `linkedMessageId` (O), `tags` ([String]), `madeBy` (R), `decidedAt` (R).
**Indexes:** `{organizationId:1,businessId:1,decidedAt:-1}`.

### 3.20 `marketSignals`

`businessId`, `source` (enum `google_places|google_trends|manual`), `query` (R), `geo` (GeoJSON Point, O)، `competitors` (Embedded array: `{name, placeId, priceLevel, rating, reviewCount}`)، `trendSeries` (O)، `saturationIndex` (Decimal128 0–1, من Python)، `fetchedAt` (R)، `expiresAt` (R, TTL).
**Indexes:** `{organizationId:1,businessId:1,source:1,fetchedAt:-1}` • `{geo:'2dsphere'}` sparse • TTL.
**[افتراض/مخاطرة]:** شروط Google Places بتحدد مدة تخزين البيانات؛ الـ TTL قصير ولازم نراجع الشروط قبل الإنتاج.

### 3.21 `reports`

| Field | Type | R/O | Validation |
|---|---|---|---|
| businessId | ObjectId | R | |
| requestedBy | ObjectId→users | R | |
| format | String | R | enum `pdf\|docx` |
| locale | String | R | enum `en\|ar` |
| status | String | R | enum `queued\|generating\|ready\|failed\|expired` |
| includedComputationIds | [ObjectId] | R | |
| includedPlanId | ObjectId | O | |
| payloadHash | String | R | بصمة الـ ReportPayload اللي اتبعت لـ Python |
| trustSummary | Embedded | O | `{verified, unverified}`؛ **التصدير يترفض لو `unverified > 0`** (مبدأ 3 + بوابة Zero Hallucination) |
| fileId | ObjectId→files | O | |
| jobId | ObjectId→jobs | O | |
| review | Embedded | O | `{required, status('pending\|approved\|rejected'), reviewedBy, reviewedAt, notes}` |
| shareLinks | [Embedded] | O | `{tokenHash, expiresAt, revokedAt, createdBy}` |
| downloadCount | Number | R | default 0 |
| error | Embedded | O | |
| deletedAt | Date | O | |

**Indexes:** `{organizationId:1,businessId:1,createdAt:-1}` • `{organizationId:1,status:1}` • `{'shareLinks.tokenHash':1}` sparse.

### 3.22 `reviewQueueItems`

`reportId` (R, unique), `status` (enum `pending|in_review|approved|rejected`), `assignedTo` (→users, platform reviewer), `priority` (enum `normal|high`), `notes`, `resolvedAt`.
**Indexes:** `{status:1,priority:-1,createdAt:1}` • `{organizationId:1,reportId:1}`.
**استثناء Tenant:** الـ Reviewer بيشوف عبر الشركات، فالـ `/admin` router بيستخدم `Model.withoutTenantScope({ reason })` ومعمول له Audit إلزامي.

### 3.23 `notifications`

| Field | Type | R/O | Validation |
|---|---|---|---|
| userId | ObjectId→users | R | |
| organizationId | ObjectId | O | |
| type | String | R | enum `job_completed\|job_failed\|report_ready\|check_in_due\|plan_updated\|billing\|system` |
| titleKey / bodyKey | String | R | **i18n keys** (مش نصوص) عشان تتعرض EN/AR |
| params | Object | O | |
| link | {kind, id} | O | |
| readAt | Date | O | |
| expiresAt | Date | R | TTL (90 يوم) |

**Indexes:** `{userId:1,readAt:1,createdAt:-1}` • TTL.

### 3.24 `activityLogs` — Audit (Append-only)

`actorId` (O), `actorType` (enum `user|system|admin|python_service`), `action` (مثال `fact.update`, `report.export`, `auth.login_failed`), `resource` `{kind,id}`, `changes` `{before, after}` (بعد حجب الحقول الحساسة)، `outcome` (enum `success|denied|failed`), `ip`, `userAgent`, `requestId`, `reason` (لـ admin). 
**Indexes:** `{organizationId:1,createdAt:-1}` • `{organizationId:1,'resource.kind':1,'resource.id':1}` • TTL مقترح 12 شهرًا (365 يومًا قابل للضبط من `.env` كمقترح أولي خاضع للمراجعة القانونية — Q10).
**Hooks:** بتمنع `update/delete` من خلال الـ Model.

### 3.25 `subscriptions`

`planCode` (enum `founding_package|weekly_followup`)، `status` (enum `trialing|active|past_due|cancelled|expired`)، `amount` Decimal128، `currency`، `interval` (enum `one_time|weekly|monthly`)، `currentPeriodStart/End`، `cancelAtPeriodEnd`، `provider` + `providerSubscriptionId`، `entitlements` Embedded `{reportsPerMonth, ...}`.
**Indexes:** `{organizationId:1,status:1}` • partial unique `{organizationId:1,planCode:1}` حيث `status ∈ {active,trialing,past_due}`.
**[افتراض]:** مزود الدفع غير محدد في الـ Blueprint؛ الحقل `provider` عام والـ Webhook handler بيتجهز كـ Adapter.

### 3.26 `payments`

`subscriptionId` (→subscriptions)، `amount` Decimal128، `currency`، `status` (enum `pending|paid|failed|refunded`)، `provider`، `providerPaymentId`، `providerEventId`، `paidAt`، `receiptFileId`.
**Indexes:** `{provider:1,providerPaymentId:1}` unique • `{provider:1,providerEventId:1}` unique (Idempotent Webhooks) • `{organizationId:1,paidAt:-1}`.

### 3.27 `playbooks` — Global، قراءة فقط للشركات

`playbookId` (مثال `cod-whatsapp-confirmation`)، `version` (Number)، `niche[]`, `when {stage[], bottleneck[], channels[]}`, `requiredFacts[]`, `linkedOrModel`, `locales {en:{title,why,steps[]}, ar:{...}}`, `successMetric`, `evidenceStatus` (enum `field_tested|expert_reviewed|experimental`), `isActive`.
**Indexes:** `{playbookId:1,version:1}` **unique** (R-08). **مفيش `organizationId`** (Global Model).

### 3.28 `dataRequests` — طلبات التصدير والمسح (Q10 / R-17)

| Field | Type | R/O | Validation |
|---|---|---|---|
| organizationId | ObjectId→organizations | R | Tenant Key (عزل صارم؛ لا يسمح مطلقًا بالتصدير أو المسح لشركة أخرى) |
| requestedBy | ObjectId→users | R | |
| type | String | R | enum `export\|deletion` |
| scope | String | R | enum `organization\|business\|user_data` |
| targetBusinessId | ObjectId→businesses | O | عند `scope='business'` (يُفحص بـ `assertSameTenant`) |
| status | String | R | enum `requested\|awaiting_confirmation\|confirmed\|queued\|processing\|completed\|failed\|rejected\|cancelled\|expired` |
| confirmation | Embedded | O | `{tokenHash, confirmedBy, confirmedAt, expiresAt}` — إلزامي لطلبات المسح |
| retentionCheck | Embedded | O | `{checkedAt, passed, blockedReason, obligations[]}` — فحص الالتزامات القانونية والمالية قبل المسح |
| jobId | ObjectId→jobs | O | للتصدير الكبير والمسح المتدرج في الخلفية |
| exportFileId | ObjectId→files | O | ملف التصدير (يُحذف تلقائيًا بعد 7 أيام عبر `retentionSweeper`) |
| downloadExpiresAt | Date | O | صلاحية روابط التحميل المؤقتة المحمية بالصلاحية |
| attempts / maxAttempts | Number | R | default `0` / `3` (سياسة إعادة محاولة محدودة) |
| error | Embedded | O | `{code, message, retryable, failedAt}` |
| statusHistory | [{from, to, changedBy, reason, at}] | R | سجل انتقالات الحالة (مع Audit Trail كامل في `activityLogs`) |

**Indexes:** `{organizationId:1,createdAt:-1}` • `{organizationId:1,type:1,status:1}` • `{status:1,downloadExpiresAt:1}`.
**قواعد التشغيل الآمن (Q10):** المسح يتطلب تأكيدًا صريحًا + اجتياز فحص التزامات الاحتفاظ القانونية/المالية ثم التنفيذ التدريجي على دفعات (Batched Cascade Job) مع إمكانية إعادة المحاولة الآمنة (Idempotent) وتسجيل كل انتقال في `activityLogs`. مدد الاحتفاظ (30 يومًا للملفات المؤقتة، 7 أيام لملفات التصدير، 12 شهرًا مقترحًا لـ Audit Logs) هي مقترحات أولية قابلة للضبط من `.env` وليست ضمانات قانونية نهائية.

---

## 4) متى بنستخدم إيه (ملخص)

| الأداة | مكان الاستخدام |
|---|---|
| **ObjectId Reference** | معظم العلاقات، خصوصًا الأطراف غير المحدودة (messages, facts, files) |
| **Embedded** | product.inventory, plan.steps, checkIn.reportedMetrics, report.shareLinks, message.usage |
| **Virtual Populate** | `business.facts/products/channels`, `conversation.messages`, `report.file` (من غير تخزين مصفوفات IDs في الأب) |
| **Compound Index** | كلها تبدأ بـ `organizationId` |
| **Partial Unique** | `facts.isCurrent`, `actionPlans.active`, `invitations.pending`, `subscriptions.active` |
| **TTL** | sessions, invitations, jobs, notifications, marketSignals, files.retentionUntil, activityLogs |
| **Transactions** | register, fact versioning, ownership/members, invitation accept, payment→subscription |

## 5) سياسة اختبار عزل الـ Tenant (للمرحلة 6)

لكل Resource Router: مستخدم من شركة A يحاول `GET/PATCH/DELETE` على `_id` تابع لشركة B → لازم يرجع **404** (مش 403 عشان ما نكشفش وجود المورد). بالإضافة لاختبارات: الـ plugin يرفض query من غير `organizationId`، الـ Aggregation من غير `$match` أول stage يفشل، Socket Join لـ room شركة تانية يترفض، وإرسال `organizationId` في الـ body يتم تجاهله/رفضه.