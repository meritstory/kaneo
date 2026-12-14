import { Archive, Clock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { BacklogSectionId } from "./backlog-search";

export function BacklogScopeBar({
  section,
  onSectionChange,
}: {
  section: BacklogSectionId;
  onSectionChange: (section: BacklogSectionId) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/80 bg-card px-3 py-2">
      <div
        role="group"
        aria-label={t("tasks:view.backlog")}
        className="flex items-center gap-0.5 rounded-lg border border-border/80 bg-background p-0.5 dark:bg-input/32"
      >
        {(["planned", "archived"] as const).map((id) => (
          <Button
            key={id}
            size="xs"
            variant={section === id ? "secondary" : "ghost"}
            aria-pressed={section === id}
            onClick={() => onSectionChange(id)}
          >
            {id === "planned" ? <Clock /> : <Archive />}
            {t(`tasks:backlog.sections.${id}`)}
          </Button>
        ))}
      </div>
    </div>
  );
}
