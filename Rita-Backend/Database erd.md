# Rita — Database ERD (MongoDB / Mongoose)

> **مفتاح القراءة**
> - `PK` = `_id` (ObjectId) • `FK` = ObjectId Reference • `UK` = Unique.
> - الـ Entities المسمّاة `*_EMBED` هي **Embedded Documents** داخل مستند الأب (مش Collections مستقلة).
> - كل Collection تابعة لشركة فيها `organizationId` (Tenant Key) كأول مفتاح في كل Index.
> - Cardinality: `||--o{` = 1:N ، `||--||` = 1:1 ، `}o--o{` = N:M (بتتحقق عن طريق Collection وسيطة).

## 1) الهوية والـ Multi-Tenancy

```mermaid
erDiagram
    USERS ||--o{ MEMBERSHIPS : "belongs via"
    ORGANIZATIONS ||--o{ MEMBERSHIPS : "has members"
    USERS }o--o{ ORGANIZATIONS : "N:M through MEMBERSHIPS"
    ORGANIZATIONS ||--o{ INVITATIONS : "issues"
    USERS ||--o{ SESSIONS : "has"
    ORGANIZATIONS ||--o{ SESSIONS : "active org"
    ORGANIZATIONS ||--o{ BUSINESSES : "owns"
    ORGANIZATIONS ||--o{ SUBSCRIPTIONS : "subscribes"
    SUBSCRIPTIONS ||--o{ PAYMENTS : "billed by"
    ORGANIZATIONS ||--o{ ACTIVITY_LOGS : "audited in"
    USERS ||--o{ NOTIFICATIONS : "receives"

    USERS {
        ObjectId PK
        string email UK
        string passwordHash
        string fullName
        string preferredLocale
        string platformRole
        string status
    }
    ORGANIZATIONS {
        ObjectId PK
        string slug UK
        ObjectId ownerId FK
        string defaultCurrency
        string status
        object planLimits_EMBED
    }
    MEMBERSHIPS {
        ObjectId PK
        ObjectId userId FK
        ObjectId organizationId FK
        string role
        string status
    }
    INVITATIONS {
        ObjectId PK
        ObjectId organizationId FK
        string email
        string role
        string tokenHash
        date expiresAt
    }
    SESSIONS {
        ObjectId PK
        ObjectId userId FK
        ObjectId activeOrganizationId FK
        string refreshTokenHash
        string family
        date expiresAt
    }
```

## 2) ملف البيزنس الحي والبيانات التشغيلية

```mermaid
erDiagram
    BUSINESSES ||--o{ FACTS : "versioned facts"
    BUSINESSES ||--o{ PRODUCTS : "catalog"
    BUSINESSES ||--o{ MARKETING_CHANNELS : "decision channels"
    BUSINESSES ||--o{ COST_ITEMS : "cost assumptions"
    MARKETING_CHANNELS ||--o{ COST_ITEMS : "optional ad-spend link"
    BUSINESSES ||--o{ FILES : "uploads"
    FILES ||--o| DATASET_ANALYSES : "analyzed into"
    BUSINESSES ||--o{ DATASET_ANALYSES : "aggregates"
    BUSINESSES ||--o{ MARKET_SIGNALS : "research"
    BUSINESSES ||--o{ DECISION_LOGS : "decisions"
    PRODUCTS ||--|| INVENTORY_EMBED : "embeds"
    PRODUCTS ||--|| SUPPLIER_EMBED : "embeds"
    MARKETING_CHANNELS ||--|| RESPONSE_CURVE_EMBED : "embeds"
    FACTS ||--o| FACTS : "supersededBy"

    BUSINESSES {
        ObjectId PK
        ObjectId organizationId FK
        string name
        string niche
        string baseCurrency
        string locale
        string stage
        string bottleneck
        int profileVersion
    }
    FACTS {
        ObjectId PK
        ObjectId organizationId FK
        ObjectId businessId FK
        string key
        decimal128 valueNumber
        string provenanceType
        ObjectId computationId FK
        int version
        bool isCurrent
        ObjectId supersededBy FK
    }
    PRODUCTS {
        ObjectId PK
        ObjectId businessId FK
        string sku
        decimal128 price
        decimal128 unitCost
    }
    INVENTORY_EMBED {
        int onHand
        int supplierMoq
        int leadTimeDays
    }
    SUPPLIER_EMBED {
        string name
        int paymentTermsDays
    }
    MARKETING_CHANNELS {
        ObjectId PK
        ObjectId businessId FK
        string key
        decimal128 currentSpend
        decimal128 minSpend
        decimal128 maxSpend
    }
    RESPONSE_CURVE_EMBED {
        string model
        array segments
        string fittedFrom
    }
    COST_ITEMS {
        ObjectId PK
        ObjectId businessId FK
        ObjectId channelId FK
        string category
        decimal128 amount
        string period
    }
    FILES {
        ObjectId PK
        ObjectId businessId FK
        ObjectId uploadedBy FK
        string purpose
        string status
    }
    DATASET_ANALYSES {
        ObjectId PK
        ObjectId fileId FK
        ObjectId jobId FK
        string status
        object aggregates
    }
    MARKET_SIGNALS {
        ObjectId PK
        ObjectId businessId FK
        string source
        decimal128 saturationIndex
        date expiresAt
    }
    DECISION_LOGS {
        ObjectId PK
        ObjectId businessId FK
        ObjectId linkedComputationId FK
        ObjectId madeBy FK
    }
```

## 3) الذكاء الاصطناعي، الحسابات، الخطة، والتقارير

```mermaid
erDiagram
    BUSINESSES ||--o{ CONVERSATIONS : "has"
    USERS ||--o{ CONVERSATIONS : "creates"
    CONVERSATIONS ||--o{ MESSAGES : "contains"
    MESSAGES ||--|| USAGE_EMBED : "embeds"
    MESSAGES ||--|| TRUST_EMBED : "embeds"
    MESSAGES }o--o{ COMPUTATIONS : "references via artifacts"
    BUSINESSES ||--o{ JOBS : "async work"
    JOBS ||--o| COMPUTATIONS : "produces"
    BUSINESSES ||--o{ COMPUTATIONS : "immutable results"
    COMPUTATIONS ||--o{ FACTS : "provenance computed/optimized"
    BUSINESSES ||--o{ ACTION_PLANS : "has"
    ACTION_PLANS ||--o{ PLAN_STEPS_EMBED : "embeds max 3"
    ACTION_PLANS }o--o{ PLAYBOOKS : "references"
    ACTION_PLANS ||--o{ CHECK_INS : "tracked by"
    CHECK_INS ||--o{ REPORTED_METRICS_EMBED : "embeds"
    BUSINESSES ||--o{ REPORTS : "has"
    REPORTS }o--o{ COMPUTATIONS : "includes"
    REPORTS ||--o| FILES : "rendered file"
    REPORTS ||--o| JOBS : "render job"
    REPORTS ||--o| REVIEW_QUEUE_ITEMS : "may require review"
    REPORTS ||--o{ SHARE_LINKS_EMBED : "embeds"

    CONVERSATIONS {
        ObjectId PK
        ObjectId organizationId FK
        ObjectId businessId FK
        ObjectId userId FK
        string status
        string processingState
        string orchestratorThreadId
    }
    MESSAGES {
        ObjectId PK
        ObjectId conversationId FK
        int seq
        string role
        string status
        string clientMessageId
        array artifacts
    }
    USAGE_EMBED {
        string model
        int inputTokens
        int outputTokens
        decimal128 costUsd
    }
    TRUST_EMBED {
        int verifiedNumbers
        int unverifiedNumbers
    }
    JOBS {
        ObjectId PK
        string type
        string status
        string idempotencyKey
        int attempts
    }
    COMPUTATIONS {
        ObjectId PK
        string kind
        string model
        string inputHash
        string solverStatus
        object output
        array bindingConstraints
    }
    ACTION_PLANS {
        ObjectId PK
        ObjectId businessId FK
        int version
        string status
    }
    PLAN_STEPS_EMBED {
        string stepId
        int order
        string playbookId
        string status
    }
    PLAYBOOKS {
        ObjectId PK
        string playbookId UK
        int version
    }
    CHECK_INS {
        ObjectId PK
        ObjectId planId FK
        date weekStart
    }
    REPORTED_METRICS_EMBED {
        string factKey
        decimal128 actual
        decimal128 expected
    }
    REPORTS {
        ObjectId PK
        ObjectId businessId FK
        string format
        string locale
        string status
        string payloadHash
        ObjectId fileId FK
    }
    SHARE_LINKS_EMBED {
        string tokenHash
        date expiresAt
        date revokedAt
    }
    REVIEW_QUEUE_ITEMS {
        ObjectId PK
        ObjectId reportId FK
        ObjectId assignedTo FK
        string status
    }
```

## 4) ملخص: Embedded vs Referenced

| العلاقة | القرار | السبب |
|---|---|---|
| Product → Inventory / Supplier | **Embedded** | 1:1، بتتقرأ وتتحدّث مع المنتج، وبتتبعت مع بعض لنموذج الـ OR الثالث |
| MarketingChannel → ResponseCurve | **Embedded** | 1:1، محدودة الحجم، ملهاش معنى لوحدها |
| ActionPlan → Steps | **Embedded** | الحد الأقصى 3 خطوات (قاعدة من الـ Blueprint) وبتتقرأ دايمًا مع الخطة |
| CheckIn → ReportedMetrics | **Embedded** | محدودة بعدد مؤشرات الأسبوع |
| Report → ShareLinks | **Embedded** | عدد قليل، بتتعمل لها revoke مع التقرير |
| Message → Usage / Trust | **Embedded** | 1:1 وبتتقرأ مع الرسالة |
| Organization → PlanLimits | **Embedded** | إعدادات صغيرة |
| Conversation → Messages | **Reference** | غير محدودة النمو (حد 16MB) وبتتعمل لها pagination |
| Business → Facts | **Reference** | كل حقيقة لها إصدارات وتاريخ ومصدر |
| Computation ← Message / Report / Fact | **Reference** | النتيجة immutable وبتتشارك بين أكتر من مستند |
| User ↔ Organization (N:M) | **Reference عبر Memberships** | الدور والحالة خاصية للعلاقة نفسها |