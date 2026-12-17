# Rita (ريتا) — F-18 Bilingual Design System & Screen Wireframes

**Status:** Phase 1 Foundation (`F-18`) • **Languages:** English (`LTR`) & Arabic (`RTL`) — First-Class Bilingual  
**Target Stack:** Tailwind CSS v4 (Logical CSS) · shadcn/ui (Radix UI) · Lucide Icons · `Inter` + `IBM Plex Sans Arabic` + `JetBrains Mono`

---

## 1. Design Principles

1. **Logical CSS Everywhere:** Every layout spacing, border, corner radius, and alignment uses CSS logical properties (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`, `text-start`, `border-s`, `rounded-s-*`). Physical `ml-*`/`mr-*`/`left-*`/`right-*` are forbidden.
2. **BiDi Integrity:**
   - Mixed-language paragraphs use `dir="auto"`.
   - Inline numeric figures, KPIs, currencies (`$1,180`, `22.0%`, `19.4%`), and English acronyms (`CAC`, `ROAS`, `MILP`) inside Arabic text are wrapped in `unicode-bidi: isolate` (`BiDiText` / `CurrencyAmount`) with `font-variant-numeric: tabular-nums` so numbers and signs never flip.
3. **Zero Unverified Numbers (Provenance-First):** Every metric card or fact carries one of five standardized provenance badges:
   - `user_data` — Client-provided figure
   - `sourced` — External verified source (with reference)
   - `computed` — Deterministic `core/engine` calculation
   - `optimized` — Mathematical optimum from `core/optimization` (OR)
   - `estimated` — Explicit estimate pending client confirmation
4. **Enterprise Clarity:** High-contrast light executive canvas (`#F8FAFC` background, `#FFFFFF` elevated cards, `#0F2147` deep executive navy primary, `#1D4ED8` interactive accent) inspired by `Rita_Tech_Document.pdf`.

---

## 2. Typography & Color Tokens

| Token / Role | Font Family | Weights | Usage |
|---|---|---|---|
| `--font-sans-en` | `Inter`, system-ui | 400, 500, 600, 700 | English UI, headings, navigation |
| `--font-sans-ar` | `IBM Plex Sans Arabic`, system-ui | 400, 500, 600, 700 | Arabic UI, headings, RTL prose |
| `--font-mono` | `JetBrains Mono`, monospace | 400, 500, 600 | Tabular KPIs, currencies, codes, ratios |

| Provenance Type | Light Surface | Text / Border | Meaning |
|---|---|---|---|
| `user_data` | `bg-slate-100` | `text-slate-700 border-slate-300` | Direct business owner input |
| `sourced` | `bg-sky-50` | `text-sky-800 border-sky-200` | External market/API citation |
| `computed` | `bg-indigo-50` | `text-indigo-800 border-indigo-200` | Deterministic financial engine |
| `optimized` | `bg-emerald-50` | `text-emerald-800 border-emerald-200` | Operations Research optimal result |
| `estimated` | `bg-amber-50` | `text-amber-800 border-amber-200` | Explicit assumption / estimate |

---

## 3. Responsive Layout Wireframes

### 3.1 Desktop Split-Screen Workbench (`>= 1024px`, `lg+`)

```text
+-----------------------------------------------------------------------------------+
| [Rita Logo]  Business Switcher | Stage Pill |  [Design System]  [EGP/USD] [AR/EN] |
+------------------------------------+----------------------------------------------+
|  AI CO-PILOT STREAMING PANE (42%)  |  LIVING INTERACTIVE WORKBENCH (58%)          |
|                                    |  [Profile] [Sim & OR] [3-Step Plan] [Reports]|
|  +------------------------------+  +----------------------------------------------+
|  | Stage: Diagnostic / OR       |  |                                              |
|  +------------------------------+  |  Active Workbench View                       |
|                                    |  - Business Profile (Facts + Provenance)     |
|  [User] Message (dir="auto")       |  - Financial & OR Simulator (Recharts/Slider)|
|  [Rita] 60fps Memoized Markdown    |  - 3-Step Action Plan + Interactive Glossary |
|         with Provenance Badges     |  - Report Preview & PDF/Word (.docx) Export  |
|                                    |                                              |
|  +------------------------------+  |                                              |
|  | Prompt Composer + [Stop/Send]|  |                                              |
|  +------------------------------+  +----------------------------------------------+
+-----------------------------------------------------------------------------------+
```
*In RTL (`ar`), CSS Grid + logical properties automatically mirror the Co-Pilot pane to the inline-start (right) and the Workbench pane to the inline-end (left).*

### 3.2 Mobile-First Workspace (`< 1024px`)

```text
+---------------------------------------+
| [Rita]  Business · [USD] [AR/EN]      |
+---------------------------------------+
|                                       |
|  Active Full-Height Pane              |
|  (Chat OR Selected Workbench Tab)     |
|                                       |
|                                       |
+---------------------------------------+
| [Chat] [Profile*] [Sim/OR] [Plan] [..] |  <- Bottom Navigation with live pulse dot (*)
+---------------------------------------+
```
*When SSE events (`profile.patch`, `engine.result`, `or.result`) arrive during a mobile chat session, the corresponding bottom-bar icon displays a pulsing dot indicator so the user knows live business metrics updated without interrupting reading.*

---

## 4. Screen Blueprints Across Roadmap

1. **Streaming Chat Workspace (`S1-14`):** Stage progress pills, 60fps block-memoized Markdown, smart scroll anchor (`↓ Continue reading`), Stop/Abort button, `Last-Event-ID` reconnect indicator.
2. **Guided Diagnostic & Living Business Profile (`S1-15`):** Structured fact cards grouped by domain (Revenue, Unit Economics, Channels, Constraints), provenance badge + version stamp + `as_of` date, CSV/Excel safe upload dropzone.
3. **3-Step Action Plan & Glossary (`S1-16`):** Prioritized 3-step roadmap linked to Playbook & success metric, inline interactive Glossary chips (`CAC`, `ROAS`, `Break-even`, `Shadow Price`).
4. **Financial & OR Workbench (`S2-12`):** Interactive constraint sliders (`Budget`, `Weekly Fulfillment Cap`, `COD Return Rate`), 3-Scenario bar/area comparison, Current vs. Optimal Uplift chart, Shadow Price bottleneck callout, Infeasibility Relaxation card.
5. **Reports Preview & Export (`S2-13`):** Locale selector (`en` / `ar`), preview of `ReportPayload` sections, one-click PDF & editable Word (`.docx`) export + secure share link.
6. **Weekly Tracking & Competitors (`S3-07`):** Expected vs. Actual timeline, check-in delta form, competitor saturation score & gap table.
