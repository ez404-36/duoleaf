import type { JSX } from "react";
import { useCallback, useEffect, useState } from "react";
import type { Locale } from "@/i18n";
import { LOCALES } from "@/i18n";
import { useSettings } from "@/settings/useSettings";
import type { ThemePreference } from "@/settings/settingsStore";
import type { KeyCombo } from "@/lib/keymap";
import { comboEquals, findComboConflict, formatCombo } from "@/lib/keymap";
import type { PanelAction } from "@/lib/panelShortcuts";
import { ACTION_LABEL_KEY, PANEL_ACTIONS } from "@/lib/panelShortcuts";
import { MAX_FBAR_ACTIONS, MIN_FBAR_ACTIONS } from "@/lib/functionKeyBar";
import { ToggleSwitch } from "./ToggleSwitch";
import { ShortcutCapture } from "./ShortcutCapture";
import { Select } from "./Select";
import { Tooltip } from "./Tooltip";
import CloseIcon from "@/assets/icons/close.svg?react";
import styles from "./SettingsDialog.module.css";

export interface SettingsDialogProps {
  /** Закрытие диалога. */
  readonly onClose: () => void;
}

/** Объединяет CSS-классы, отбрасывая пустые/undefined. */
function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

const THEMES: readonly ThemePreference[] = ["light", "dark"];

const LOCALE_LABEL_KEY = {
  ru: "settings.language.ru",
  en: "settings.language.en",
} as const;

const THEME_LABEL_KEY = {
  light: "settings.theme.light",
  dark: "settings.theme.dark",
} as const;

type SettingsTab = "general" | "appearance" | "shortcuts" | "fbar";

const TABS: readonly SettingsTab[] = ["general", "appearance", "shortcuts", "fbar"];

const TAB_LABEL_KEY = {
  general: "settings.tab.general",
  appearance: "settings.tab.appearance",
  shortcuts: "settings.tab.shortcuts",
  fbar: "settings.tab.fbar",
} as const;

/**
 * Диалог настроек: разделы General (язык), Appearance (тема) и Shortcuts
 * выбираются вертикальным меню слева, контент раздела — справа. Кастомный
 * overlay; изменения применяются сразу (через контекст настроек) и персистятся.
 * Размер диалога фиксирован и не зависит от активного раздела — контент
 * раздела скроллится внутри своей области.
 */
export function SettingsDialog({ onClose }: SettingsDialogProps): JSX.Element {
  const {
    locale,
    theme,
    showHidden,
    foldersFirst,
    keymap,
    t,
    setLocale,
    setTheme,
    setShowHidden,
    setFoldersFirst,
    restoreTabsOnStartup,
    setRestoreTabsOnStartup,
    setActionCombos,
    resetActionKeymap,
    resetKeymap,
    showFunctionKeyBar,
    setShowFunctionKeyBar,
    functionKeyBarActions,
    toggleFunctionKeyBarAction,
    resetFunctionKeyBarActions,
  } = useSettings();
  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
  // Сообщение о конфликте назначения (одна комбинация — два действия). Живёт до
  // следующего действия пользователя; успешное назначение его очищает.
  const [conflict, setConflict] = useState<string | null>(null);

  // Назначение захваченной комбинации действию. Дубликат в том же действии —
  // no-op (не плодим одинаковые чипы). Конфликт с другим действием —
  // показываем предупреждение и НЕ применяем (одна комбинация не должна вести к
  // двум действиям).
  const assignCombo = useCallback(
    (action: PanelAction, combo: KeyCombo) => {
      const current = keymap[action];
      if (current.some((c) => comboEquals(c, combo))) {
        setConflict(null);
        return;
      }
      const conflictAction = findComboConflict(keymap, combo, action);
      if (conflictAction !== null) {
        setConflict(
          t("settings.shortcuts.conflict", {
            combo: formatCombo(combo),
            action: t(ACTION_LABEL_KEY[conflictAction]),
          }),
        );
        return;
      }
      setConflict(null);
      setActionCombos(action, [...current, combo]);
    },
    [keymap, setActionCombos, t],
  );

  const removeCombo = useCallback(
    (action: PanelAction, combo: KeyCombo) => {
      setConflict(null);
      setActionCombos(
        action,
        keymap[action].filter((c) => !comboEquals(c, combo)),
      );
    },
    [keymap, setActionCombos],
  );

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
        <div className={styles.header}>
          <h2 className={styles.title}>{t("settings.title")}</h2>
          <Tooltip label={t("settings.close")}>
            <button
              type="button"
              className={styles.closeButton}
              aria-label={t("settings.close")}
              data-testid="settings-close"
              onClick={onClose}
            >
              <CloseIcon aria-hidden="true" />
            </button>
          </Tooltip>
        </div>

        <div className={styles.body}>
          <div
            className={styles.nav}
            role="tablist"
            aria-orientation="vertical"
            aria-label={t("settings.title")}
          >
            {TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={tab === activeTab}
                className={cx(styles.navItem, tab === activeTab && styles.navItemActive)}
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
                  <Select
                    value={locale}
                    options={LOCALES.map((option: Locale) => ({
                      value: option,
                      label: t(LOCALE_LABEL_KEY[option]),
                    }))}
                    onChange={(next) => setLocale(next)}
                    ariaLabel={t("settings.language")}
                    testId="settings-locale-select"
                  />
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
                    <ToggleSwitch
                      checked={restoreTabsOnStartup}
                      onChange={setRestoreTabsOnStartup}
                      label={t("settings.restoreTabsOnStartup")}
                      testId="settings-restore-tabs"
                    />
                  </div>
                </section>
              </>
            )}

            {activeTab === "appearance" && (
              <section className={styles.section}>
                <h3 className={styles.sectionTitle}>{t("settings.theme")}</h3>
                <Select
                  value={theme}
                  options={THEMES.map((option) => ({
                    value: option,
                    label: t(THEME_LABEL_KEY[option]),
                  }))}
                  onChange={(next) => setTheme(next)}
                  ariaLabel={t("settings.theme")}
                  testId="settings-theme-select"
                />
              </section>
            )}

            {activeTab === "shortcuts" && (
              <section className={styles.shortcutsSection}>
                <div className={styles.shortcutList} data-testid="settings-shortcut-list">
                  {PANEL_ACTIONS.map((action) => (
                    <div
                      key={action}
                      className={styles.shortcutRow}
                      data-testid={`settings-shortcut-row-${action}`}
                    >
                      <span className={styles.shortcutLabel}>{t(ACTION_LABEL_KEY[action])}</span>
                      <div className={styles.shortcutCombos}>
                        {keymap[action].length === 0 ? (
                          <span className={styles.comboNone}>{t("settings.shortcuts.none")}</span>
                        ) : (
                          keymap[action].map((combo) => {
                            const label = formatCombo(combo);
                            return (
                              <span key={label} className={styles.comboChip}>
                                <span>{label}</span>
                                <button
                                  type="button"
                                  className={styles.comboRemove}
                                  aria-label={t("settings.shortcuts.remove", { combo: label })}
                                  data-testid={`settings-shortcut-remove-${action}-${label}`}
                                  onClick={() => removeCombo(action, combo)}
                                >
                                  ×
                                </button>
                              </span>
                            );
                          })
                        )}
                        <ShortcutCapture
                          label="+"
                          capturingLabel={t("settings.shortcuts.capture")}
                          onCapture={(combo) => assignCombo(action, combo)}
                          className={styles.iconButton}
                          capturingClassName={cx(styles.iconButton, styles.capturing)}
                          testId={`settings-shortcut-add-${action}`}
                        />
                        <button
                          type="button"
                          className={styles.iconButton}
                          aria-label={t("settings.shortcuts.resetRow")}
                          data-testid={`settings-shortcut-reset-${action}`}
                          onClick={() => {
                            setConflict(null);
                            resetActionKeymap(action);
                          }}
                        >
                          ↺
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {conflict !== null && (
                  <p
                    className={styles.conflict}
                    role="alert"
                    data-testid="settings-shortcut-conflict"
                  >
                    {conflict}
                  </p>
                )}

                <div className={styles.shortcutFooter}>
                  <button
                    type="button"
                    className={styles.button}
                    data-testid="settings-shortcut-reset-all"
                    onClick={() => {
                      setConflict(null);
                      resetKeymap();
                    }}
                  >
                    {t("settings.shortcuts.resetAll")}
                  </button>
                </div>
              </section>
            )}

            {activeTab === "fbar" && (
              <section className={styles.shortcutsSection}>
                <div className={styles.toggles}>
                  <ToggleSwitch
                    checked={showFunctionKeyBar}
                    onChange={setShowFunctionKeyBar}
                    label={t("settings.fbar.show")}
                    testId="settings-fbar-show"
                  />
                </div>

                <p className={styles.fbarCount} data-testid="settings-fbar-count">
                  {t("settings.fbar.count", {
                    count: functionKeyBarActions.length,
                    max: MAX_FBAR_ACTIONS,
                  })}
                </p>

                <div className={styles.shortcutList} data-testid="settings-fbar-list">
                  {PANEL_ACTIONS.map((action) => {
                    const checked = functionKeyBarActions.includes(action);
                    // Последнее оставшееся действие снять нельзя (F-bar никогда не
                    // пуст) — чекбокс становится disabled только в этом случае.
                    const disableUncheck = checked && functionKeyBarActions.length <= MIN_FBAR_ACTIONS;
                    // При достижении лимита новые действия добавлять нельзя —
                    // невыбранные чекбоксы блокируются, уже выбранные остаются
                    // доступными для снятия.
                    const disableCheck =
                      !checked && functionKeyBarActions.length >= MAX_FBAR_ACTIONS;
                    return (
                      <label
                        key={action}
                        className={styles.fbarRow}
                        data-testid={`settings-fbar-row-${action}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disableUncheck || disableCheck}
                          data-testid={`settings-fbar-toggle-${action}`}
                          onChange={() => toggleFunctionKeyBarAction(action)}
                        />
                        <span>{t(ACTION_LABEL_KEY[action])}</span>
                      </label>
                    );
                  })}
                </div>

                <div className={styles.shortcutFooter}>
                  <button
                    type="button"
                    className={styles.button}
                    data-testid="settings-fbar-reset-all"
                    onClick={() => resetFunctionKeyBarActions()}
                  >
                    {t("settings.fbar.resetAll")}
                  </button>
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
