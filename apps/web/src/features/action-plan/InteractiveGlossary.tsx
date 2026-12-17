import { useMemo, useState } from "react";
import { BookOpen, Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { GlossaryCategory, SupportedLocale } from "@/api/contracts";
import { MOCK_GLOSSARY_TERMS } from "@/api/mocks/glossaryMockAdapter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/design-system/components/EmptyState";
import { cn } from "@/lib/utils";
import { useActionPlanStore } from "@/stores/actionPlanStore";

type FilterCategory = "all" | GlossaryCategory;

const CATEGORIES: FilterCategory[] = [
  "all",
  "marketing",
  "finance",
  "operations",
];

export function InteractiveGlossary() {
  const { t, i18n } = useTranslation();
  const locale: SupportedLocale = i18n.language === "ar" ? "ar" : "en";
  const highlightedTermId = useActionPlanStore(
    (s) => s.highlightedGlossaryTermId,
  );
  const setHighlightedGlossaryTermId = useActionPlanStore(
    (s) => s.setHighlightedGlossaryTermId,
  );

  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<FilterCategory>("all");

  const filteredTerms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return MOCK_GLOSSARY_TERMS.filter((term) => {
      if (category !== "all" && term.category !== category) return false;
      if (!q) return true;
      return (
        term.acronym.toLowerCase().includes(q) ||
        term.term.en.toLowerCase().includes(q) ||
        term.term.ar.toLowerCase().includes(q) ||
        term.definition.en.toLowerCase().includes(q) ||
        term.definition.ar.toLowerCase().includes(q)
      );
    });
  }, [query, category]);

  return (
    <div className="space-y-4 text-start">
      {/* Search & Category Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            dir="auto"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (highlightedTermId) setHighlightedGlossaryTermId(null);
            }}
            aria-label={t("glossary.searchPlaceholder")}
            placeholder={t("glossary.searchPlaceholder")}
            className="h-9 w-full rounded-lg border border-input bg-card ps-9 pe-8 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={t("app.close")}
              className="absolute end-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => (
            <Button
              key={cat}
              type="button"
              size="sm"
              variant={category === cat ? "default" : "outline"}
              onClick={() => setCategory(cat)}
              className="h-8 text-xs"
            >
              {t(`glossary.categories.${cat}`)}
            </Button>
          ))}
        </div>
      </div>

      {/* Results Grid */}
      {filteredTerms.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title={t("glossary.noResultsTitle")}
          description={t("glossary.noResultsDescription")}
          tag={t("glossary.title")}
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filteredTerms.map((term) => {
            const isHighlighted = highlightedTermId === term.id;
            return (
              <Card
                key={term.id}
                className={cn(
                  "transition-all",
                  isHighlighted &&
                    "border-brand-blue ring-2 ring-brand-blue/25 shadow-sm",
                )}
              >
                <CardContent className="space-y-2.5 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          dir="ltr"
                          className="bidi-isolate rounded-md bg-brand-navy px-2 py-0.5 font-mono text-xs font-semibold text-white"
                        >
                          {term.acronym}
                        </span>
                        <h4 className="text-sm font-semibold text-foreground">
                          {term.term[locale]}
                        </h4>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {locale === "ar" ? term.term.en : term.term.ar}
                      </p>
                    </div>
                    <Badge variant="secondary" className="shrink-0 text-[11px]">
                      {t(`glossary.categories.${term.category}`)}
                    </Badge>
                  </div>

                  <p className="text-xs leading-relaxed text-foreground/90">
                    {term.definition[locale]}
                  </p>

                  <div className="rounded-md border bg-slate-50/80 px-3 py-2 text-xs text-muted-foreground">
                    <span className="font-semibold text-foreground">
                      {t("glossary.exampleLabel")}:{" "}
                    </span>
                    <span dir="auto">{term.example[locale]}</span>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
