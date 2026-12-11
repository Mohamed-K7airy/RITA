# My Existing Coding Style Analysis

> **نطاق التحليل (بصراحة):** الملفات اللي وصلتني فعليًا: `controllerUsers.js`، `routerUsers.js` (اتبعت مرتين)، ملف اتصال الـ DB، `verifyToken.js`، `asyncWrapper.js`، `AppError.js`.
> **ما وصلنيش:** `server.js`، أي Mongoose Model (`ModelUser.js`, `modelBlackList.js`)، `userRoles.js`، `allowedToken.js`، `uploadCloudinary.js`، `generatJwt.js`، `httpStatusText.js`، Global Error Handler، `config/cloudinary.js`.
> البنود اللي بتعتمد على الملفات دي معلّمة **(استنتاج من الـ imports/الاستخدام)** ومش تحليل فعلي. لو بعتّها هطابق عليها بدقة.

## 1) التحليل بند بند

| البند | اللي لقيته فعليًا | هحتفظ بيه | هطوّره لـ Rita |
|---|---|---|---|
| **`server.js` وتشغيل السيرفر** | غير متاح | — | هبنيه بنفس الفكرة: `app.js` (الـ Express app) + `server.js` (HTTP + Socket.IO + Graceful Shutdown) |
| **Routers** | `express.Router()`، الـ Limiter معرّف جوه الـ Router، Guard مركّب كثابت (`staffManagers = allowedToken(...)`)، `.route().get().post()` متسلسلة، المسارات الثابتة (`/me`) قبل `/:id`، `export default router` | كل ده | `routers/index.js` بيركّب كل الـ Routers تحت `/api/v1`؛ الـ Limiters المشتركة في `middleware/rateLimiters.js` (Redis)؛ إضافة `validate(schema)` و`tenant` في السلسلة |
| **Controllers** | `export default { ...handlers }`، كل Handler مغلّف بـ `asyncWrapper`، فواصل `// ─── Helpers ───`، Helpers صغيرة (`fail`, `pick`, `reject`)، `return next(fail(...))` كـ early return، Response ثابت `{status, data}`، تحقق مدمج، Pagination مدمجة | الشكل كله + فواصل الأقسام + `fail` + `pick` (حماية Mass Assignment) | Controller رفيع: يقرأ الـ Request → ينادي Service → يرد. الـ Business Logic تتنقل لـ `services/`. التحقق على Zod. Pagination في `utils/pagination.js` |
| **Mongoose Models** *(استنتاج)* | `ModelUser.js` (مفرد، PascalCase)، `select:false` على `password` و`salary`، حقول `isActive`, `lastLogin`, `passwordChangedAt`, `deactivatedAt`, `createdBy` | تسمية `ModelX.js` + نمط `select:false` للحقول الحساسة | `tenantScope` plugin، Indexes، `Decimal128` للأرقام المالية، `toJSON` transform |
| **Middleware** | `verifyToken` (Cookie → فحص Blacklist → `jwt.verify` → `req.currentUser`)، `allowedToken(...roles)`، `upload.single()` + `uploadImage` (Cloudinary)، `asyncWrapper` | أسلوب تركيب الـ Middleware والأسماء | Access/Refresh بدل JWT واحد 7 أيام؛ `sessions` بدل Blacklist للتوكن الخام؛ `resolveTenant` بيقرأ العضوية في كل Request ويتحقق من الحالة |
| **الأخطاء** | `AppError.create(message, code, statusText)` + `asyncWrapper` + `httpStatusText.ERROR/SUCCESS` | نفس شكل الاستدعاء `AppError.create(...)` بالظبط (كل الـ call sites تفضل زي ما هي) | **إصلاح الـ Singleton (انظر §2-1)** + Global Error Handler بيحوّل Mongoose/JWT/Zod/Duplicate-Key لـ AppError |
| **Authentication** | Cookie `token` (HttpOnly، `secure` في Production)، bcrypt cost 12، رسالة موحدة لـ "Email أو Password غلط" (ممتازة ضد User Enumeration)، فحص `isActive` بعد مطابقة الباسورد | bcrypt 12، الرسالة الموحدة، `select("+password")`، HttpOnly | Access قصير + Refresh Rotation + `sameSite:'lax'`، Lockout، Verified email قبل استخدام الـ AI |
| **Authorization** *(استنتاج)* | `userRoles.js` فيه `ROLE_VALUES`, `getPermissions(role)`, `canManageRole(actor, target)`؛ الـ `getMe` بيرجّع `permissions` مع الـ user | **Hierarchy بتاعة `canManageRole`** و**إرجاع `permissions` للـ Frontend** (فكرة ممتازة لـ Next.js) | الأدوار بقت على مستوى الـ Membership (مش على الـ User)، و`requirePermission('code')` فوق `allowedToken` |
| **الاتصال بالـ DB** | `connectDB` (اسم Export ثابت)، `dotenv.config()` جوه الملف، `.then/.catch` + `console.log` | اسم `connectDB` ومكان `config/db.js` | `config/env.js` مركزي (Zod) و**Fail-fast**: لو الاتصال فشل `process.exit(1)` (الكود الحالي بيكمّل السيرفر من غير DB)، Events، Graceful Shutdown |
| **Services / Utils** | `utils/`: `AppError`, `httpStatusText`, `generatJwt`, `userRoles`. **مفيش Services layer** (المنطق في الـ Controllers) | تسمية ملفات `utils` camelCase | إضافة `services/` و`core/` (Pure logic) — ده التغيير المعماري الأكبر، ومطلوب لحجم Rita |
| **التسمية** | ملفات: `controllerUsers.js`, `routerUsers.js` (جمع)، `ModelUser.js` (مفرد)، `verifyToken.js`. متغيرات/دوال camelCase. ثوابت `MIN_PASSWORD`, `ROLE_VALUES`. Arrow functions كـ `const`. حالات الـ Status نصوص `"success"/"error"` | كل ده | توحيد `modelBlackList.js` → `ModelX.js` (مش هيتنقل أصلًا)، وتصحيح `generatJwt` → `generateJwt` (**بموافقتك**) |
| **Imports والتنسيق** | ESM بامتداد `.js` صريح، ترتيب: مكتبات خارجية ثم ملفات محلية. الملفات الأحدث: Double quotes + Semicolons + Trailing commas + 2 spaces (شكل Prettier). ملف الـ DB القديم: Single quotes و4 spaces | شكل الملفات الأحدث | Prettier بنفس الإعدادات (`singleQuote:false`, `trailingComma:"all"`, `printWidth:80`) + ESLint |

## 2) ملاحظات لازم تتصلّح في Rita (مش نقد للمطعم، كلها واقعية على بيئة SaaS)

1. **`AppError` Singleton (أهم نقطة):** الملف بيصدّر `new AppError` واحد، و`create()` بتعدّل `this` وترجّعه. يعني **كل الأخطاء في التطبيق هي نفس الـ Object**. المشكلة بتظهر فعليًا في كودك هنا:
   ```js
   catch (err) { await removeAvatar(req.uploadedImage); throw err; }
   ```
   بين إنشاء الخطأ ومعالجته فيه `await` (رفع/مسح من Cloudinary)؛ لو Request تاني نادى `fail()` في الفترة دي، الأول هيرد برسالة وStatus بتوع التاني. كمان الـ stack trace بيتحسب مرة واحدة وقت تحميل الـ module. **الحل بدون ما يتغير أي call site:** `AppError` تبقى Class عادية بـ `static create(message, statusCode, statusText) { return new AppError(message, statusCode, statusText) }` وبتورّث `Error` كويس + `isOperational = true`.
2. **Blacklist بيخزن الـ JWT الخام:** لو الـ DB اتسربت، التوكنات الصالحة (لحد 7 أيام) تتسرق. في Rita بنستخدم `sessions` بـ Refresh Token مُجزّأ (SHA-256) وبنلغي الـ Session.
3. **`sameSite: "none"` في Production:** ضروري لو الدومينات مختلفة، لكن بما إنك اخترت `app.` و`api.` تحت نفس النطاق، `lax` أأمن (بيقلل مساحة CSRF). انظر `architecture.md` §5.
4. **الـ Role جوه الـ JWT:** لو الدور اتغيّر أو الحساب اتعطّل، التوكن القديم يفضل شغال (`verifyToken` مش بيفحص `isActive`). في Rita الدور والحالة بيتقروا من الـ Membership في كل Request.
5. **Rate Limiter بالـ Memory ومفتاحه IP بس:** مش بيشتغل صح مع أكتر من Instance، ومحدّش بيمنع تخمين الباسورد على إيميل واحد من IPs مختلفة. في Rita: Redis store + مفتاح `ip + email`.
6. **حد الباسورد 6 أحرف:** مقترح 8 كحد أدنى (**قرار منك**).
7. **`register` مقيّد بأول مستخدم فقط** (منطق المطعم Single-tenant). في Rita التسجيل مفتوح وبينشئ Organization + Membership(owner) داخل Transaction.
8. **غياب Error Handler للأخطاء غير الـ AppError** (Mongoose `CastError`/`ValidationError`/Duplicate Key `11000`/`JsonWebTokenError`) — لازم يتحوّلوا لـ 400/409/401 بدل 500.
9. **رسالة الـ Response للنجاح:** كودك بيرد `{status, data}` من غير `message`. الـ prompt الأصلي طلب `{status, message, data}`. **اقتراحي:** نحافظ على شكلك ونضيف `message` اختيارية (دايمًا موجودة في الأخطاء) — **قرار منك**.

## 3) الخلاصة

**بحتفظ بـ:** تسمية `controllerX / routerX / ModelX / xService / xValidator`، الـ Controller كـ Object افتراضي Export، `asyncWrapper` + `AppError.create` + `httpStatusText`، فواصل الأقسام، `fail/pick`، تركيب الـ Router (Limiter + Guard ثابت + `.route()`)، `canManageRole`/`getPermissions`، الـ Cloudinary cleanup عند الفشل، Pagination بحد أقصى 100، وSearch بـ Regex مُهرَّب.
**بطوّر:** طبقة Services وCore، Zod، Tenant Context، Sessions، Error Handler مركزي، Fail-fast على الـ DB، Redis للـ Limiters، واختبارات.
**مش هنقل:** أي Module خاص بالمطعم (Users نفسه هيتكتب من جديد لـ Rita بنموذج Multi-tenant).