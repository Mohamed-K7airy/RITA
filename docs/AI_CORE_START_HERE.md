# دليل البدء السريع لفريق الـ AI Core — التوزيع النهائي المعتمد (Rita)

هذا الدليل يطابق **النسخة النهائية لتوزيع شغل الـ Core**، ويوضح العقود المقفولة وجاهزية كل موديول بحيث كل مهندس يفتح Branch ويبدأ شغله فورًا بدون أي تعارض.

---

## 1. ترتيب التسليم والاعتمادية بين الـ 5 مسارات

```text
[1] خيري (يسلّم أولًا — بدون اعتمادية)
    └── core/profile (Fact schema + versioning + Postgres checkpointer)
    └── core/gateway (multi-provider + fallback + cost tracker + pii_filter)
    └── core/diagnostic (question bank + fact extraction + stage & bottleneck)
          │
          ├──► [2] سمعان: core/optimization (4 OR models + shadow prices + elastic relaxation)
          ├──► [3] جشوا:  core/data (Polars + SKU margins + benchmarks)
          │               core/playbooks (YAML + hard filter + missing questions + 15 playbooks)
          │               core/research (Background Researcher -> ResearchBundle)
          └──► [4] أمير:  core/trust (numeric verifier + provenance tags + Critic)
                          evals/ (20 bilingual golden cases + property tests + CI gate)
                                  │
                                  ▼
                [5] يوسف (الليدر): core/orchestrator
                    6-Stage StateGraph: intake -> diagnostic -> compute -> optimize -> plan -> report
                    + ToolResult[T] + RetryPolicy + Postgres Checkpointer + Typed SSE
```

---

## 2. ما هو جاهز ومقفول حاليًا في المستودع (البنية التحتية اللي هتبنوا عليها)

| المسار | المالك | الجاهز حاليًا |
|---|---|---|
| [`core/contracts/`](../core/contracts/) | مقفول للجميع | كل العقود الموحدة: `Fact`, `BusinessProfileSnapshot`, `ToolResult[T]`, `PipelineStage`, `RetryPolicy`, `ReportPayload`, `OptimizationRequest` (للنماذج الـ 4), `OptimizationResult`, `DataAnalysisResult`, `PlaybookSelectionResult`, `ResearchBundle`, `TrustVerificationReport`, `StreamEvent`, وكل الـ `Protocols`. |
| [`core/orchestrator/`](../core/orchestrator/) | **يوسف** | **شغال End-to-End** على 6 مراحل ثابتة (`intake → diagnostic → compute → optimize → plan → report`)، مع محرك إعادة المحاولة ومعالجة الفشل (`execution.py`)، ربط Postgres Checkpointer (`checkpointer.py`)، وتشغيل Playbook حقيقي وبث `Typed SSE`. |
| [`docs/specs/`](../docs/specs/) | **يوسف + سمعان** | [`sse_protocol.md`](specs/sse_protocol.md) • [`tool_contracts_and_pipeline.md`](specs/tool_contracts_and_pipeline.md) • [`or_models_spec.md`](specs/or_models_spec.md). |
| [`infra/github/workflows/ai_core_ci.yml`](../infra/github/workflows/ai_core_ci.yml) | **أمير** | بوابة الـ CI الجاهزة (`ruff` + `pytest` + `evals/runner.py`). |

---

## 3. نقطة البداية الدقيقة لكل مهندس

### 1) يوسف — [`core/orchestrator/`](../core/orchestrator/)
* **تم بناء:** الـ 6-Stage `StateGraph`، عقد `ToolResult[T]` و`RetryPolicy`، ربط Checkpointer، وتوثيق `sse_protocol.md` و`tool_contracts_and_pipeline.md`، وتشغيل E2E على `cod-whatsapp-confirmation.yaml`.
* **المطلوب عند الدمج:** مراجعة PRs العقود، واستبدال الـ fallback adapters في `OrchestratorDependencies` بالنسخ الإنتاجية من خيري، سمعان، جشوا، وأمير بمجرد جاهزية كل موديول.

### 2) خيري (أول واحد يسلّم) — [`core/profile/`](../core/profile/) + [`core/gateway/`](../core/gateway/) + [`core/diagnostic/`](../core/diagnostic/)
* **الملفات المجهّزة لك:**
  * `core/profile/repository.py` + `core/profile/checkpointer.py` (`ProfileRepositoryProtocol` & `CheckpointerFactoryProtocol`)
  * `core/gateway/client.py` + `core/gateway/cost_tracker.py` + `core/gateway/pii_filter.py` (`LLMGatewayProtocol`)
  * `core/diagnostic/extractor.py` + `core/diagnostic/question_bank.py` (`DiagnosticExtractorProtocol`)
* **ابدأ فورًا بـ:** مراجعة/تثبيت `Fact` schema وربط Postgres + `AsyncPostgresSaver`، تفعيل `LiteLLM` بـ fallback + `CostTracker` + `pii_filter`، وترقية `diagnostic` لاستخراج الحقائق وتصنيف `stage` و`bottleneck` من محادثات عربية وإنجليزية حقيقية.

### 3) سمعان — [`core/optimization/`](../core/optimization/)
* **الملفات المجهّزة لك:**
  * `core/optimization/models/budget_allocation.py` (النموذج #1 شغال كمرجع معماري)
  * `core/optimization/models/templates.py` (هياكل النماذج #2، #3، #4)
  * `docs/specs/or_models_spec.md` + `evals/property_tests/test_budget_invariants.py`
* **ابدأ فورًا بـ:** استكمال النماذج الأربعة بـ Pydantic صارم (OR-Tools / HiGHS / CVXPY) بحد زمن حل `< 2s`، و`Optimal Uplift`، و`Shadow Prices`، وElastic Relaxation، مع توثيق المواصفة الرياضية لكل نموذج وProperty Tests.

### 4) جشوا — [`core/data/`](../core/data/) + [`core/playbooks/`](../core/playbooks/) + [`core/research/`](../core/research/)
* **الملفات المجهّزة لك:**
  * `core/data/analyzer.py` + `core/data/benchmarks.py` (`DataAnalyzerProtocol` — AOV + return rate + هامش المساهمة لكل SKU + benchmarks + حذف PII)
  * `core/playbooks/selector.py` + `content/playbooks/cod-whatsapp-confirmation.yaml` (`PlaybookSelectorProtocol` — فلترة صلبة وإرجاع أسئلة ناقصة لو `required_facts` ناقصة)
  * `core/research/agent.py` + `core/research/cache.py` + `core/research/tools.py` (`ResearcherProtocol` — Background-only، 3–5 مصادر بـ URL وتاريخ، سقف توكنز، وكاش لكل نيش)
* **ابدأ فورًا بـ:** ترقية `core/data` لـ Polars (CSV/Excel)، كتابة الـ 15 Playbook ثنائي اللغة بـ `evidence_status` صريح، وبناء أدوات الـ Background Researcher Agent.

### 5) أمير — [`core/trust/`](../core/trust/) + [`evals/`](../evals/)
* **الملفات المجهّزة لك:**
  * `core/trust/verifier.py` (`TrustVerifierProtocol` — numeric verifier + provenance tagging + starter Critic pass)
  * `evals/runner.py` + `evals/golden_cases/` + `infra/github/workflows/ai_core_ci.yml`
* **ابدأ فورًا بـ:** تقوية الـ numeric verifier والـ Critic pass، وتوسيع `evals/golden_cases/` إلى **20 حالة ذهبية ثنائية اللغة** بصفر أرقام غير موثقة، وتفعيل بوابة الـ CI.

---

## 4. القواعد الملزمة على الجميع
1. **مفيش حد يبني على عقد لسه مش مقفول:** أي تعديل في `core/contracts/` يمر بمراجعة PR قبل البناء عليه.
2. **كل Module له Tests قبل الدمج:** ومفيش Merge على `main` بدون Code Review واجتياز `pytest` + `ruff` + `evals/runner.py`.
3. **ممنوع أي LLM يحسب رقم:** الحسابات والتحسين في الكود فقط (`core/engine` و`core/optimization`).
4. **الصراحة الكاملة عند عدم اليقين:** أي حقيقة ناقصة يرجع لها سؤال صريح، وأي Playbook غير مجرب ميدانيًا يتسجل بـ `evidence_status` الحقيقي (`hypothesis` أو `benchmark_backed`).

---

## 5. أوامر التشغيل والفحص قبل كل PR
```powershell
ruff check core evals tests scripts
pytest -v
python evals/runner.py
python scripts/demo_vertical_slice.py
```
