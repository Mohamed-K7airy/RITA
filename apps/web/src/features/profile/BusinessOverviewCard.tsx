import { useState } from "react";
import { Building2, Check, MapPin, Pencil, Users, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { BusinessOverview } from "@/api/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ProvenanceBadge } from "@/design-system/components/ProvenanceBadge";
import { useProfileStore } from "@/stores/profileStore";

const INDUSTRIES = [
  "ecommerce",
  "retail",
  "pharmacy",
  "saas",
  "services",
  "food_beverage",
] as const;

const BUSINESS_MODELS = [
  "d2c_cod",
  "d2c_prepaid",
  "b2b",
  "marketplace",
  "subscription",
] as const;

const TEAM_SIZES = ["solo", "2_10", "11_50", "51_200", "200_plus"] as const;

export function BusinessOverviewCard() {
  const { t } = useTranslation();
  const overview = useProfileStore((s) => s.profile.overview);
  const isSaving = useProfileStore((s) => s.isSaving);
  const updateOverview = useProfileStore((s) => s.updateOverview);

  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<BusinessOverview>(overview);
  const [error, setError] = useState<string | null>(null);

  const handleStartEdit = () => {
    setDraft(overview);
    setError(null);
    setIsEditing(true);
  };

  const handleSave = async () => {
    if (!draft.name.trim() || !draft.location.trim()) {
      setError(t("profile.validation.overviewRequired"));
      return;
    }
    setError(null);
    await updateOverview({
      ...draft,
      name: draft.name.trim(),
      location: draft.location.trim(),
      description: draft.description.trim(),
    });
    setIsEditing(false);
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 pb-3">
        <div className="space-y-1 text-start">
          <div className="flex flex-wrap items-center gap-2">
            <Building2 className="size-4 text-brand-blue" />
            <CardTitle>{t("profile.overview.title")}</CardTitle>
            <ProvenanceBadge type="user_data" />
          </div>
          <CardDescription>{t("profile.overview.subtitle")}</CardDescription>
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

      <CardContent>
        {isEditing ? (
          <div className="space-y-4 text-start">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-medium text-foreground">
                <span>{t("profile.overview.fields.name")}</span>
                <input
                  type="text"
                  dir="auto"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>

              <label className="space-y-1 text-xs font-medium text-foreground">
                <span>{t("profile.overview.fields.location")}</span>
                <input
                  type="text"
                  dir="auto"
                  value={draft.location}
                  onChange={(e) =>
                    setDraft({ ...draft, location: e.target.value })
                  }
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>

              <label className="space-y-1 text-xs font-medium text-foreground">
                <span>{t("profile.overview.fields.industry")}</span>
                <select
                  value={draft.industry}
                  onChange={(e) =>
                    setDraft({ ...draft, industry: e.target.value })
                  }
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {INDUSTRIES.map((key) => (
                    <option key={key} value={key}>
                      {t(`profile.overview.industries.${key}`)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-xs font-medium text-foreground">
                <span>{t("profile.overview.fields.model")}</span>
                <select
                  value={draft.model}
                  onChange={(e) =>
                    setDraft({ ...draft, model: e.target.value })
                  }
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {BUSINESS_MODELS.map((key) => (
                    <option key={key} value={key}>
                      {t(`profile.overview.models.${key}`)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-xs font-medium text-foreground sm:col-span-2">
                <span>{t("profile.overview.fields.size")}</span>
                <select
                  value={draft.size}
                  onChange={(e) => setDraft({ ...draft, size: e.target.value })}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {TEAM_SIZES.map((key) => (
                    <option key={key} value={key}>
                      {t(`profile.overview.sizes.${key}`)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-xs font-medium text-foreground sm:col-span-2">
                <span>{t("profile.overview.fields.description")}</span>
                <textarea
                  rows={3}
                  dir="auto"
                  value={draft.description}
                  onChange={(e) =>
                    setDraft({ ...draft, description: e.target.value })
                  }
                  className="w-full rounded-md border border-input bg-background p-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>
            </div>

            {error && <p className="text-xs font-medium text-rose-600">{error}</p>}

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
          </div>
        ) : (
          <div className="space-y-3 text-start">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-semibold text-foreground">
                {overview.name}
              </span>
              <Badge variant="accent">
                {t(`profile.overview.industries.${overview.industry}`, {
                  defaultValue: overview.industry,
                })}
              </Badge>
              <Badge variant="secondary">
                {t(`profile.overview.models.${overview.model}`, {
                  defaultValue: overview.model,
                })}
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-3.5 text-brand-blue" />
                <span>{overview.location}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Users className="size-3.5 text-brand-blue" />
                <span>
                  {t(`profile.overview.sizes.${overview.size}`, {
                    defaultValue: overview.size,
                  })}
                </span>
              </span>
            </div>

            <p dir="auto" className="text-sm leading-relaxed text-muted-foreground">
              {overview.description}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
