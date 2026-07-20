import type { JSX } from "react";
import { useEffect, useState } from "react";
import type { Locale } from "@/i18n";
import { LOCALES } from "@/i18n";
import { useSettings } from "@/settings/useSettings";
import type { ThemePreference } from "@/settings/settingsStore";
import { ToggleSwitch } from "./ToggleSwitch";
import styles from "./SettingsDialog.module.css";

export interface SettingsDialogProps {
  /** Закрытие диалога. */
  readonly onClose: () => void;
}

/** Объединяет CSS-классы, отбрасывая пустые/undefined. */
function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

const THEMES: readonly ThemePreference[] = ["light", "dark", "system"];

const LOCALE_LABEL_KEY = {
  ru: "settings.language.ru",
  en: "settings.language.en",
} as const;

const THEME_LABEL_KEY = {
  light: "settings.theme.light",
  dark: "settings.theme.dark",
  system: "settings.theme.system",
} as const;

type SettingsTab = "general" | "appearance";

const TABS: readonly SettingsTab[] = ["general", "appearance"];

const TAB_LABEL_KEY = {
  general: "settings.tab.general",
  appearance: "settings.tab.appearance",
} as const;

/**
 * Диалог настроек: вкладки General (язык) и Appearance (тема). Кастомный
 * overlay; изменения применяются сразу (через контекст настроек) и персистятся.
 * Табы — задел на будущее (в диалоге со временем появится больше секций).
 */
export function SettingsDialog({ onClose }: SettingsDialogProps): JSX.Element {
  const {
    locale,
    theme,
    showHidden,
    foldersFirst,
    t,
    setLocale,
    setTheme,
    setShowHidden,
    setFoldersFirst,
  } = useSettings();
  const [activeTab, setActiveTab] = useState<SettingsTab>("general");

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className={styles.overlay} role="presentation" onClick={onClose}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t("settings.title")}
        data-testid="settings-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className={styles.title}>{t("settings.title")}</h2>

        <div className={styles.tabs} role="tablist" aria-label={t("settings.title")}>
          {TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={tab === activeTab}
              className={cx(styles.tab, tab === activeTab && styles.tabActive)}
              data-testid={`settings-tab-${tab}`}
              onClick={() => setActiveTab(tab)}
            >
              {t(TAB_LABEL_KEY[tab])}
            </button>
          ))}
        </div>

        <div className={styles.tabPanel} role="tabpanel">
          {activeTab === "general" && (
            <>
              <section className={styles.section}>
                <h3 className={styles.sectionTitle}>{t("settings.language")}</h3>
                <select
                  className={styles.select}
                  aria-label={t("settings.language")}
                  data-testid="settings-locale-select"
                  value={locale}
                  onChange={(e) => setLocale(e.target.value as Locale)}
                >
                  {LOCALES.map((option: Locale) => (
                    <option key={option} value={option}>
                      {t(LOCALE_LABEL_KEY[option])}
                    </option>
                  ))}
                </select>
              </section>

              <section className={styles.section}>
                <div className={styles.toggles}>
                  <ToggleSwitch
                    checked={showHidden}
                    onChange={setShowHidden}
                    label={t("settings.showHidden")}
                    testId="settings-show-hidden"
                  />
                  <ToggleSwitch
                    checked={foldersFirst}
                    onChange={setFoldersFirst}
                    label={t("settings.foldersFirst")}
                    testId="settings-folders-first"
                  />
                </div>
              </section>
            </>
          )}

          {activeTab === "appearance" && (
            <section className={styles.section}>
              <h3 className={styles.sectionTitle}>{t("settings.theme")}</h3>
              <div className={styles.options} role="group" aria-label={t("settings.theme")}>
                {THEMES.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={cx(styles.option, option === theme && styles.optionActive)}
                    aria-pressed={option === theme}
                    data-testid={`settings-theme-${option}`}
                    onClick={() => setTheme(option)}
                  >
                    {t(THEME_LABEL_KEY[option])}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.button}
            data-testid="settings-close"
            onClick={onClose}
          >
            {t("settings.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
