# Rita — Design Review (Phase 1 → v1.1)

مراجعة نقدية لـ `database-design.md` و`database-erd.md` (v1.0). الحكم لكل فحص من الفحوصات الثمانية المطلوبة، وبعده كل مشكلة والحل المطبّق.

## 1) نتيجة الفحوصات الثمانية

| # | الفحص | النتيجة v1.0 | بعد التعديل | البنود |
|---|---|:-:|:-:|---|
| 1 | كل Collection وعلاقاتها في الـ ERD | ❌ ناقص | ✅ | R-09 |
| 2 | الـ References متوافقة مع الـ Schemas | ⚠️ | ✅ | R-08, R-09, R-12 |
| 3 | الـ Embedded مش بيتعامل معاه كـ Collections | ✅ (مع لبس في الرسم) | ✅ | R-09 (توضيح الـ Legend) |
| 4 | عزل الـ Tenant | ⚠️ فيه ثغرات | ✅ (محتاج اختبارات Phase 6) | R-01, R-02, R-15, R-25 |
| 5 | Indexes وUnique Constraints | ⚠️ | ✅ | R-04, R-05, R-06, R-07 |
| 6 | Transactions | ⚠️ ناقصة | ✅ | R-14 |
| 7 | نواقص/تعارضات | ❌ | ✅ | R-03, R-08, R-10, R-11, R-17, R-24, R-26 |
| 8 | افتراضات اتحولت لقرارات | ❌ | ✅ (متسجلة §3) | R-18, R-19 |

## 2) المشاكل والحلول

| ID | الخطورة | المشكلة | الحل المطبّق |
|---|:-:|---|---|
| R-01 | 🔴 | الـ `tenantScope` plugin هيكسر تدفقات مشروعة مفيهاش Tenant بعد: Login (`memberships` بالـ `userId`)، قبول دعوة، Webhook الدفع، رابط التقرير العام، Callbacks، Admin | تعريف **Scoped vs Global Models** وقاعدة `Model.unscoped(reason)` مسموح بيها لقائمة Services ثابتة، والـ `organizationId` بيتشتق من المستند اللي اتلاقى (مش من الـ Body أبدًا). `database-design` §0 قاعدة 10 |
| R-02 | 🔴 | **مفيش حماية من Cross-Tenant References:** أي ObjectId جاي من العميل (`channelId`, `planId`, `fileId`, `artifacts[].refId`, `computationIds`…) ممكن يشاور على مستند شركة تانية | `assertSameTenant(Model, ids, {organizationId, businessId})` إلزامي في الـ Services + `resolveBusiness` middleware + `match: {organizationId}` في Virtual Populate. قاعدة 11 |
| R-03 | 🔴 | تعارض: `memberships` بتسمح بأكتر من `owner` بينما `organizations.ownerId` واحد | **Owner واحد** = `ownerId`، والنقل بـ `transferOwnership` (Transaction). *(Q8)* |
| R-04 | 🟠 | Partial Indexes بتستخدم `$in` و`deletedAt:null` — دعمهم بيختلف حسب إصدار MongoDB | توحيد على Equality على Boolean: `isCurrent`, `isDeleted:false`, `isLive:true`, `status:'active'`، و`$type:'string'` لـ `clientMessageId` |
| R-05 | 🟠 | Partial unique على `facts` من غير `organizationId` (مخالفة لقاعدة "أول مفتاح دايمًا") | اتصحح: `{organizationId,businessId,key}` |
| R-06 | 🔴 | **ثغرة خصوصية:** TTL على `files.retentionUntil` بيمسح الـ Metadata بس، والملف الخام يفضل على Cloudinary يتيم | شيل الـ TTL؛ `retentionSweeper` (BullMQ) بيمسح من Cloudinary الأول ثم يعلّم `deleted` |
| R-07 | 🟠 | Text Index على `name.en/ar`: مفيش Stemming عربي، وMongo بتسمح بـ Text Index واحد | شيله؛ Regex مُهرَّب زي أسلوبك الحالي، وتحسين لاحق (`searchKey` أو Atlas Search) |
| R-08 | 🟠 | `playbooks` بإصدارات لكن `playbookId` Unique لوحده؛ الخطط مش بتثبّت الإصدار | Unique `{playbookId,version}` + `playbookVersion` على الخطوات + ربط بـ String key في الـ ERD |
| R-09 | 🟠 | الـ ERD ناقص/ملبّس: علاقات مفقودة (`datasetAnalyses↔facts`, `checkIns↔computations`, `decisionLogs↔messages/computations`, `conversations→actionPlans`, `users→reports/activityLogs`)، Entities بدون تعريف (`notifications`, `activityLogs`, `subscriptions`, `payments`)، و`N:M` مرسومة كأنها عبر Collection وسيطة | اتضافت كلها + Legend مصحح (N:M يا بـ Collection وسيطة أو بـ Array of References) |
| R-10 | 🟠 | `jobs.type` كان فيه `optimization/financial_compute/agent_run` و`computations.jobId` — اتبنى على إن Python بيعمل كل حاجة | `jobs` للـ Async فقط (`dataset_analysis`, `report_render`, `market_research`)؛ Engine وOR وAI بيتنفذوا Inline وحالتهم على `computations`/`messages` |
| R-11 | 🔴 | `phase1-analysis.md` §6 (Python Agent/Compute/Datasets/Reports/Research) بقى غلط بعد قرارك | `architecture.md` §2–3 بتحل محله؛ والملف القديم اتعلّم Superseded |
| R-12 | 🟡 | `conversations.orchestratorThreadId` خاص بـ LangGraph/Python | اتشال؛ اتضاف `contextSummary` لإدارة الـ Context Window |
| R-13 | 🔴 | `messages.trust` مش كفاية لسياسة الأرقام | `trust{state, verified/unverified/masked, repairAttempts}` + `bindings[]` |
| R-14 | 🟠 | Transactions: ناقص تفعيل خطة جديدة (Supersede)، حفظ `computation` + Facts الناتجة، نقل الملكية، Cascade الحذف. وملاحظة: `messages.seq` **مش** محتاج Transaction (الـ Gaps مقبولة) | القائمة اتحدّثت §4. بتحتاج Replica Set (Dev أيضًا) و`session.withTransaction` لإعادة المحاولة |
| R-15 | 🟠 | `notifications.organizationId` اختياري: إشعار شركة A ممكن يظهر وأنت شغال على B | `organizationId` Required إلا `scope:'global'` |
| R-16 | 🟡 | `checkIns.weekStart = UTC Monday`: الأسبوع في مصر/السعودية غالبًا بيبدأ السبت/الأحد | `organizations.timezone` + `weekStartsOn` |
| R-17 | 🟠 | مفيش **دورة حياة للبيانات**: حذف Business/Org، تصدير بيانات المستخدم، مسح (الـ Blueprint بيذكر قانون 151/2020) | Collection جديدة `dataRequests` + Cascade Jobs (§3.28) |
| R-18 | 🟠 | افتراضات اتحوّلت لقرارات صامتة (أرقام، Enums، مدد) | سجل الافتراضات §3 |
| R-19 | 🟡 | `confidence` Default 1 لـ `user_data` بيتعارض مع مثال الـ Blueprint (0.95) | شيل الـ Default |
| R-20 | 🟡 | `Decimal128` بيتسلسل JSON كـ `{$numberDecimal}`؛ وحقول `Mixed` (`output`, `aggregates`) | `toJSON` transform → String؛ جوه الـ Mixed القيم Decimal Strings |
| R-21 | 🟡 | TTL الـ Audit (400 يوم) مفروض من عندي | ضمن سجل الافتراضات (A-07) ومرتبط بقرار قانوني |
| R-22 | 🟡 | الوصول على مستوى الشركة كلها (مفيش صلاحيات لكل Business) — محتاج لاحقًا لـ Agency Workspaces (Phase 3 في الـ Blueprint) | موثّق كافتراض A-13؛ يتضاف `businessAccess` لاحقًا من غير تغيير الـ Schemas الحالية |
| R-23 | 🟢 | TTL على `invitations` بيمسح الدعوات المقبولة | مقبول (الـ Audit بيحتفظ بالتاريخ) |
| R-24 | 🟠 | مفيش ضبط لتكلفة الـ AI لكل شركة | `planLimits.aiMessagesPerMonth` + العدّ من `messages` (Index موجود) |
| R-25 | 🟡 | `sessions.activeOrganizationId` لشركة اتعلّقت/اتحذفت | `resolveTenant` بيفحص `organizations.status` + `memberships.status` في كل Request |
| R-26 | 🟠 | إرسال الإيميلات (تفعيل/Reset/دعوات) مش متصمم | `emailService` + `emailWorker` (`architecture.md` §5/§9) |

## 3) سجل الافتراضات (كلها Proposed — ولا واحد معتمد)

| ID | الافتراض | القيمة المقترحة | المصدر |
|---|---|---|---|
| A-01 | قيم `businesses.niche` | `ecommerce, retail, pharmacy, clinic, restaurant, saas, services, other` | الـ Blueprint بيذكر القطاعات لكن مش كـ Enum |
| A-02 | قيم `businesses.stage` | `idea, first_customers, growth, scaling` | الـ Blueprint يذكر `first_customers, growth` فقط |
| A-03 | Owner واحد لكل شركة | نعم | تصميمي |
| A-04 | `maxBusinesses = 1` للـ MVP | نعم | الـ Blueprint (Agency = Phase 3) |
| A-05 | `planLimits` (`maxMembers:5`, `reportsPerMonth:30`, `aiMessagesPerMonth`) | أرقام مبدئية | تصميمي |
| A-06 | حدود `confidence` (`estimated ≤ 0.7`) | مبدئي | تصميمي |
| A-07 | الاحتفاظ: ملفات خام 30 يوم، Audit 400 يوم، Notifications 90، Jobs 90 | مبدئي، **يحتاج مراجعة قانونية** | تصميمي |
| A-08 | قيم `playbooks.evidenceStatus` (`expert_reviewed`, `experimental`) | مبدئي | الـ Blueprint يذكر `field_tested` فقط |
| A-09 | `weekStartsOn` الافتراضي = 1 (الإثنين) | يتحدد لكل شركة | تصميمي |
| A-10 | Access 15 دقيقة / Refresh 7 أيام | مبدئي | كودك (7 أيام JWT واحد) |
| A-11 | Lockout بعد 5 محاولات | مبدئي | تصميمي |
| A-12 | Timeouts (OR 5s، Report 60s، Analysis 120s، Research 30s) | مبدئي | الـ Blueprint يذكر زمن حل أقل من 100ms فقط |
| A-13 | وصول لكل أعضاء الشركة لكل الـ Businesses، والمحادثات مشتركة داخل الـ Business | نعم | تصميمي |
| A-14 | `marketSignals` TTL قصير | مبدئي، **راجع شروط Google Places** | تصميمي |
| A-15 | الاحتفاظ بنص رسائل المستخدم كما هو (الفلترة قبل المزود فقط) | نعم | الـ Blueprint (مبدأ 7) بيفلتر قبل الاستدعاء الخارجي |

## 4) قائمة الـ Transactions النهائية

| العملية | ليه |
|---|---|
| Register (User + Organization + Membership owner) | ذرية |
| تحديث Facts (قلب `isCurrent` لعدة حقائق + `businesses.profileVersion`) | All-or-nothing |
| حفظ `computation` + إنشاء Facts (`computed/optimized`) | ما نسيبش Facts من غير مصدر |
| تفعيل `actionPlan` جديدة (القديمة → `superseded`) | Unique للنشطة |
| قبول دعوة (Membership + Invitation) | منع التكرار |
| `transferOwnership` (`ownerId` + دورين) | Invariant الـ Owner الواحد |
| Payment Webhook (Payment + Subscription + `isLive`) | اتساق مالي |
| Cascade حذف Business | بيتنفذ كدُفعات في Job (مش Transaction واحدة كبيرة) |

مش محتاجين: `messages.seq`، CRUD المنتجات/القنوات/التكاليف، الإشعارات، الـ Audit.

## 5) اختبارات العزل الإضافية (لـ Phase 6)

كل Router: مورد شركة B من مستخدم A ← **404**. الـ Plugin يرفض Query من غير `organizationId`. Aggregation بدون `$match` أول Stage يفشل. `organizationId` في الـ Body يتجاهل أو يرفض. **ObjectId لمورد شركة تانية داخل Body (`channelId`, `fileId`, `computationIds`…) يترفض (R-02).** Socket Join لمحادثة شركة تانية يترفض. Callback من Python/Webhook بيشتق الـ Tenant من المستند مش من الـ Body. مستخدم اتشال من الشركة ← Sockets بتتفصل وRequests بترجع 401/403.