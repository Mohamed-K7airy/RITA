import { useState } from "react";
import { Check, Compass, Pencil, Plus, ShieldAlert, Target, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CurrencyAmount } from "@/design-system/components/CurrencyAmount";
import { ProvenanceBadge } from "@/design-system/components/ProvenanceBadge";
import { useProfileStore } from "@/stores/profileStore";

type ListKey = "assumptions" | "constraints" | "growth_targets";

export function BusinessAssumptionsCard() {
  const { t } = useTranslation();
  const assumptions = useProfileStore((s) => s.profile.assumptions);
  const isSaving = useProfileStore((s) => s.isSaving);
  const updateAssumptions = useProfileStore((s) => s.updateAssumptions);

  const [isEditing, setIsEditing] = useState(false);
  const [budgetInput, setBudgetInput] = useState(
    String(assumptions.available_budget),
  );
  const [lists, setLists] = useState<Record<ListKey, string[]>>({
    assumptions: assumptions.assumptions,
    constraints: assumptions.constraints,
    growth_targets: assumptions.growth_targets,
  });
  const [error, setError] = useState<string | null>(null);

  const handleStartEdit = () => {
    setBudgetInput(String(assumptions.available_budget));
    setLists({
      assumptions: [...assumptions.assumptions],
      constraints: [...assumptions.constraints],
      growth_targets: [...assumptions.growth_targets],
    });
    setError(null);
    setIsEditing(true);
  };

  const handleItemChange = (key: ListKey, idx: number, value: string) => {
    setLists((prev) => ({
      ...prev,
      [key]: prev[key].map((item, i) => (i === idx ? value : item)),
    }));
  };

  const handleAddItem = (key: ListKey) => {
    setLists((prev) => ({
      ...prev,
      [key]: [...prev[key], ""],
    }));
  };

  const handleRemoveItem = (key: ListKey, idx: number) => {
    setLists((prev) => ({
      ...prev,
      [key]: prev[key].filter((_, i) => i !== idx),
    }));
  };

  const handleSave = async () => {
    const parsedBudget = Number(budgetInput);
    if (!Number.isFinite(parsedBudget) || parsedBudget < 0) {
      setError(t("profile.validation.positiveNumber"));
      return;
    }

    await updateAssumptions({
      available_budget: parsedBudget,
      assumptions: lists.assumptions.map((s) => s.trim()).filter(Boolean),
      constraints: lists.constraints.map((s) => s.trim()).filter(Boolean),
      growth_targets: lists.growth_targets.map((s) => s.trim()).filter(Boolean),
    });
    setIsEditing(false);
  };

  const sections: Array<{
    key: ListKey;
    title: string;
    icon: typeof Compass;
    badgeClass: string;
  }> = [
    {
      key: "assumptions",
      title: t("profile.assumptions.itemsLabel"),
      icon: Compass,
      badgeClass: "text-indigo-700",
    },
    {
      key: "constraints",
      title: t("profile.assumptions.constraintsLabel"),
      icon: ShieldAlert,
      badgeClass: "text-amber-700",
    },
    {
      key: "growth_targets",
      title: t("profile.assumptions.targetsLabel"),
      icon: Target,
      badgeClass: "text-emerald-700",
    },
  ];

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 pb-3">
        <div className="space-y-1 text-start">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>{t("profile.assumptions.title")}</CardTitle>
            <ProvenanceBadge
              type={assumptions.provenance_type}
              asOf={assumptions.as_of}
            />
          </div>
          <CardDescription>{t("profile.assumptions.subtitle")}</CardDescription>
        </div>

        {!isEditing && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleStartEdit}
            className="shrink-0 gap-1.5"
          >
            <Pencil className="size-3.5" />
            <span>{t("profile.actions.edit")}</span>
          </Button>
        )}
      </CardHeader>

      <CardContent className="space-y-4 text-start">
        {/* Available Budget Banner */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-slate-50/80 px-4 py-3">
          <span className="text-xs font-medium text-muted-foreground">
            {t("profile.assumptions.budgetLabel")}
          </span>
          {isEditing ? (
            <input
              type="number"
              min="0"
              dir="ltr"
              value={budgetInput}
              onChange={(e) => setBudgetInput(e.target.value)}
              className="h-8 w-36 rounded-md border border-input bg-card px-2.5 font-mono text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
            />
          ) : (
            <CurrencyAmount
              value={assumptions.available_budget}
              currency={assumptions.budget_currency}
              className="text-lg font-bold text-foreground"
            />
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {sections.map(({ key, title, icon: Icon, badgeClass }) => (
            <div
              key={key}
              className="flex flex-col gap-2 rounded-lg border bg-card p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${badgeClass}`}>
                  <Icon className="size-3.5" />
                  <span>{title}</span>
                </span>
                {isEditing && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => handleAddItem(key)}
                    aria-label={t("profile.actions.addItem")}
                    className="size-6"
                  >
                    <Plus className="size-3.5" />
                  </Button>
                )}
              </div>

              {isEditing ? (
                <div className="space-y-2">
                  {lists[key].map((item, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <input
                        type="text"
                        dir="auto"
                        value={item}
                        onChange={(e) =>
                          handleItemChange(key, idx, e.target.value)
                        }
                        className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(key, idx)}
                        aria-label={t("profile.actions.removeItem")}
                        className="rounded p-1 text-muted-foreground hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <ul className="list-disc space-y-1.5 ps-4 text-xs leading-relaxed text-muted-foreground">
                  {assumptions[key].map((item, idx) => (
                    <li key={idx} dir="auto">
                      {item}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>

        {error && <p className="text-xs font-medium text-rose-600">{error}</p>}

        {isEditing && (
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsEditing(false)}
              disabled={isSaving}
              className="gap-1.5"
            >
              <X className="size-3.5" />
              <span>{t("profile.actions.cancel")}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleSave()}
              disabled={isSaving}
              className="gap-1.5"
            >
              <Check className="size-3.5" />
              <span>{t("profile.actions.save")}</span>
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
