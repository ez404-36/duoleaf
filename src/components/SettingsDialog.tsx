import type { JSX } from "react";
import { useEffect } from "react";
import type { Locale } from "@/i18n";
import { LOCALES } from "@/i18n";
import { useSettings } from "@/settings/useSettings";
import type { ThemePreference } from "@/settings/settingsStore";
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

/**
 * Диалог настроек: выбор языка (RU/EN) и темы (light/dark/system). Кастомный
 * overlay; изменения применяются сразу (через контекст настроек) и персистятся.
 */
export function SettingsDialog({ onClose }: SettingsDialogProps): JSX.Element {
  const { locale, theme, t, setLocale, setTheme } = useSettings();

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

        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>{t("settings.language")}</h3>
          <div className={styles.options} role="group" aria-label={t("settings.language")}>
            {LOCALES.map((option: Locale) => (
              <button
                key={option}
                type="button"
                className={cx(styles.option, option === locale && styles.optionActive)}
                aria-pressed={option === locale}
                data-testid={`settings-locale-${option}`}
                onClick={() => setLocale(option)}
              >
                {t(LOCALE_LABEL_KEY[option])}
              </button>
            ))}
          </div>
        </section>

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
