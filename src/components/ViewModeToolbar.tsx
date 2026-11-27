import type { JSX } from "react";
import type { ViewMode } from "@/lib/viewMode";
import { VIEW_MODES } from "@/lib/viewMode";
import { useSettings } from "@/settings/useSettings";
import type { MessageKey } from "@/i18n";
import { Tooltip } from "@/ui/Tooltip";
import { IconButton } from "@/ui/IconButton";
import styles from "./ViewModeToolbar.module.css";

const LABEL_KEY: Record<ViewMode, MessageKey> = {
  list: "viewMode.list",
  tree: "viewMode.tree",
  tilesSmall: "viewMode.tilesSmall",
  tilesLarge: "viewMode.tilesLarge",
};

/** Компактные глифы режимов (декоративные, `aria-hidden`). */
const GLYPH: Record<ViewMode, string> = {
  list: "≡",
  tree: "⊟",
  tilesSmall: "▤",
  tilesLarge: "▦",
};

/**
 * Общий тулбар переключения режима отображения (в стиле панели инструментов
 * Total Commander): один горизонтальный ряд кнопок над панелями, охватывающий
 * обе стороны. Режим общий на обе панели — берётся и меняется через настройки
 * ({@link useSettings}), поэтому тулбар самодостаточен и рендерится один раз в
 * {@link DualPanelManager}. (Переключатель сайдбара дефолтных папок — не режим
 * отображения: он пер-панельный и живёт в тулбаре каждой панели, см.
 * `FilePanel`.)
 */
export function ViewModeToolbar(): JSX.Element {
  const { t, viewMode, setViewMode } = useSettings();
  return (
    <div
      className={styles.toolbar}
      role="toolbar"
      aria-label={t("viewMode.menu.title")}
      data-testid="view-mode-toolbar"
    >
      {VIEW_MODES.map((mode) => {
        const active = viewMode === mode;
        return (
          <Tooltip key={mode} label={t(LABEL_KEY[mode])}>
            <IconButton
              label={t(LABEL_KEY[mode])}
              active={active}
              size="sm"
              className={styles.button}
              testId={`view-mode-toolbar-${mode}`}
              onClick={() => setViewMode(mode)}
            >
              <span aria-hidden="true">{GLYPH[mode]}</span>
            </IconButton>
          </Tooltip>
        );
      })}
    </div>
  );
}
