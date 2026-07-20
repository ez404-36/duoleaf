import type { JSX } from "react";
import { useCallback, useEffect, useState } from "react";
import type { Locale, MessageKey } from "@/i18n";
import { LOCALES } from "@/i18n";
import { useSettings } from "@/settings/useSettings";
import type { ThemePreference } from "@/settings/settingsStore";
import type { KeyCombo } from "@/lib/keymap";
import { comboEquals, findComboConflict, formatCombo } from "@/lib/keymap";
import type { PanelAction } from "@/lib/panelShortcuts";
import { PANEL_ACTIONS } from "@/lib/panelShortcuts";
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

type SettingsTab = "general" | "appearance" | "shortcuts";

const TABS: readonly SettingsTab[] = ["general", "appearance", "shortcuts"];

const TAB_LABEL_KEY = {
  general: "settings.tab.general",
  appearance: "settings.tab.appearance",
  shortcuts: "settings.tab.shortcuts",
} as const;

/**
 * Ключ локализованной подписи действия панели. Собран из `PANEL_ACTIONS` —
 * типобезопасно (`Record<PanelAction, MessageKey>`), поэтому добавление нового
 * действия без соответствующего ключа перевода поймает typecheck.
 */
const ACTION_LABEL_KEY: Record<PanelAction, MessageKey> = {
  view: "settings.shortcuts.action.view",
  edit: "settings.shortcuts.action.edit",
  copy: "settings.shortcuts.action.copy",
  move: "settings.shortcuts.action.move",
  mkdir: "settings.shortcuts.action.mkdir",
  delete: "settings.shortcuts.action.delete",
  trash: "settings.shortcuts.action.trash",
  rename: "settings.shortcuts.action.rename",
  up: "settings.shortcuts.action.up",
  refresh: "settings.shortcuts.action.refresh",
  properties: "settings.shortcuts.action.properties",
  search: "settings.shortcuts.action.search",
  archive: "settings.shortcuts.action.archive",
  extract: "settings.shortcuts.action.extract",
  selectAll: "settings.shortcuts.action.selectAll",
  filter: "settings.shortcuts.action.filter",
  newTab: "settings.shortcuts.action.newTab",
  closeTab: "settings.shortcuts.action.closeTab",
  nextTab: "settings.shortcuts.action.nextTab",
  multiRename: "settings.shortcuts.action.multiRename",
  clipCopy: "settings.shortcuts.action.clipCopy",
  clipCut: "settings.shortcuts.action.clipCut",
  clipPaste: "settings.shortcuts.action.clipPaste",
};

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
    setActionCombos,
    resetActionKeymap,
    resetKeymap,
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
          </div>
        </div>
      </div>
    </div>
  );
}
