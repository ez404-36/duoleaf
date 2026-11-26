import type { DragEvent as ReactDragEvent, JSX } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Locale } from "@/i18n";
import { LOCALES } from "@/i18n";
import { useSettings } from "@/settings/useSettings";
import type { ThemePreference } from "@/settings/settingsStore";
import type { KeyCombo } from "@/lib/keymap";
import { comboEquals, findComboConflict, formatCombo } from "@/lib/keymap";
import type { PanelAction } from "@/lib/panelShortcuts";
import { ACTION_LABEL_KEY, PANEL_ACTIONS } from "@/lib/panelShortcuts";
import { MAX_FBAR_ACTIONS, MIN_FBAR_ACTIONS } from "@/lib/functionKeyBar";
import {
  checkForUpdate,
  openUpdateDialog,
  type UpdateCheckResult,
} from "@/update/updateStore";
import { useAppVersion } from "@/update/useAppVersion";
import { ToggleSwitch } from "@/ui/ToggleSwitch";
import { Button } from "@/ui/Button";
import { ShortcutCapture } from "./ShortcutCapture";
import { Select } from "@/ui/Select";
import { Tooltip } from "@/ui/Tooltip";
import CloseIcon from "@/assets/icons/close.svg?react";
import HelpIcon from "@/assets/icons/help.svg?react";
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

/**
 * Приватный MIME перетаскивания строк в табе «Панель хоткеев». Отдельный от
 * `DRAG_MIME` записей панели (`lib/dragPayload`): это разные жесты в разных
 * контекстах, и перетаскивание файлов не должно приниматься списком настроек
 * (и наоборот). Полезная нагрузка не нужна — исходный индекс хранится в
 * состоянии компонента; строка передаётся только потому, что без `setData`
 * Firefox не инициирует перетаскивание.
 */
const FBAR_DRAG_MIME = "application/x-duoleaf-fbar-action";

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
    reorderFunctionKeyBarActions,
    resetFunctionKeyBarActions,
  } = useSettings();
  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
  // Сообщение о конфликте назначения (одна комбинация — два действия). Живёт до
  // следующего действия пользователя; успешное назначение его очищает.
  const [conflict, setConflict] = useState<string | null>(null);
  const [updateCheck, setUpdateCheck] = useState<UpdateCheckResult | null>(null);
  const [updateBusy, setUpdateBusy] = useState(false);
  const currentVersion = useAppVersion(true);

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

  // Нижний список таба F-bar: действия, не попавшие в панель. Порядок —
  // канонический (PANEL_ACTIONS), в отличие от верхнего списка: нижний это
  // «каталог доступного», и он не должен перетасовываться при каждом
  // добавлении/удалении, иначе строки прыгают под курсором.
  const handleCheckForUpdate = useCallback(async () => {
    setUpdateBusy(true);
    try {
      const result = await checkForUpdate();
      setUpdateCheck(result);
      if (result.status === "available") {
        openUpdateDialog();
      }
    } finally {
      setUpdateBusy(false);
    }
  }, []);

  // Нижний список таба F-bar: действия, не попавшие в панель. Порядок —
  // канонический (PANEL_ACTIONS), в отличие от верхнего списка: нижний это
  // «каталог доступного», и он не должен перетасовываться при каждом
  // добавлении/удалении, иначе строки прыгают под курсором.
  const inactiveActions = useMemo(
    () => PANEL_ACTIONS.filter((action) => !functionKeyBarActions.includes(action)),
    [functionKeyBarActions],
  );

  // Индекс перетаскиваемой строки и индекс строки под курсором. Живут только на
  // время жеста; `null` = перетаскивания нет.
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  // Сообщение для скринридера о результате реордера (см. live-регион в разметке).
  const [liveMessage, setLiveMessage] = useState("");

  /**
   * Единая точка реордера для обоих способов (DnD и стрелки) — оба обязаны
   * давать одинаковый результат, поэтому проходят через `reorderFbarActions` в
   * провайдере, а не двигают массив по-своему.
   */
  const moveAction = useCallback(
    (from: number, to: number) => {
      const action = functionKeyBarActions[from];
      if (action === undefined || to < 0 || to >= functionKeyBarActions.length || from === to) {
        return;
      }
      reorderFunctionKeyBarActions(from, to);
      setLiveMessage(
        t("settings.fbar.moved", {
          action: t(ACTION_LABEL_KEY[action]),
          position: to + 1,
          total: functionKeyBarActions.length,
        }),
      );
    },
    [functionKeyBarActions, reorderFunctionKeyBarActions, t],
  );

  const onRowDragStart = useCallback((index: number, e: ReactDragEvent<HTMLDivElement>) => {
    setDragIndex(index);
    setDropIndex(index);
    // Приватный MIME отделяет реордер строк настроек от DnD записей панели
    // (`lib/dragPayload`) — списки не должны реагировать на чужие перетаскивания
    // и наоборот. `effectAllowed = "move"` отражает семантику (перемещение, не
    // копирование). Firefox не начинает drag без setData — значение не важно.
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData(FBAR_DRAG_MIME, String(index));
  }, []);

  const onRowDragEnd = useCallback(() => {
    setDragIndex(null);
    setDropIndex(null);
  }, []);

  /** Реагируем только на собственное перетаскивание строк этого списка. */
  const isFbarDrag = useCallback(
    (e: ReactDragEvent<HTMLDivElement>): boolean =>
      dragIndex !== null && e.dataTransfer.types.includes(FBAR_DRAG_MIME),
    [dragIndex],
  );

  const onRowDragOver = useCallback(
    (index: number, e: ReactDragEvent<HTMLDivElement>) => {
      if (!isFbarDrag(e)) {
        return;
      }
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setDropIndex(index);
    },
    [isFbarDrag],
  );

  const onRowDrop = useCallback(
    (index: number, e: ReactDragEvent<HTMLDivElement>) => {
      if (!isFbarDrag(e) || dragIndex === null) {
        return;
      }
      // Без этого drop дополнительно обработается контейнером (`onActiveListDrop`)
      // с ещё не обновлённым `dragIndex` и переставит уже не ту строку.
      e.stopPropagation();
      e.preventDefault();
      moveAction(dragIndex, index);
      setDragIndex(null);
      setDropIndex(null);
    },
    [dragIndex, isFbarDrag, moveAction],
  );

  // Drop мимо строк (в отступы/пустое место контейнера) трактуем как «в конец»,
  // а не как отмену: пользователь уже выразил намерение переместить, и молчаливый
  // no-op выглядел бы как баг.
  const onActiveListDragOver = useCallback(
    (e: ReactDragEvent<HTMLDivElement>) => {
      if (!isFbarDrag(e)) {
        return;
      }
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
    },
    [isFbarDrag],
  );

  const onActiveListDrop = useCallback(
    (e: ReactDragEvent<HTMLDivElement>) => {
      if (!isFbarDrag(e) || dragIndex === null) {
        return;
      }
      e.preventDefault();
      moveAction(dragIndex, functionKeyBarActions.length - 1);
      setDragIndex(null);
      setDropIndex(null);
    },
    [dragIndex, functionKeyBarActions.length, isFbarDrag, moveAction],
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

                <section className={styles.section}>
                  <h3 className={styles.sectionTitle}>{t("settings.updates.title")}</h3>
                  <div className={styles.updateControls}>
                    <div className={styles.updateRow}>
                      <Button
                        disabled={updateBusy}
                        onClick={() => void handleCheckForUpdate()}
                        testId="settings-check-updates"
                      >
                        {updateBusy ? t("update.checking") : t("settings.updates.check")}
                      </Button>
                      <p
                        className={styles.currentVersion}
                        data-testid="settings-current-version"
                      >
                        {t("settings.updates.currentVersion", {
                          version: currentVersion === null ? "—" : `v${currentVersion}`,
                        })}
                      </p>
                    </div>
                    {updateCheck?.status === "up-to-date" && (
                      <p className={styles.updateStatusSuccess} role="status">
                        {t("settings.updates.upToDate")}
                      </p>
                    )}
                    {updateCheck?.status === "error" && (
                      <p className={styles.updateStatusError} role="alert">
                        {t("update.error")}: {updateCheck.message}
                      </p>
                    )}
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
                  <Button
                    testId="settings-shortcut-reset-all"
                    onClick={() => {
                      setConflict(null);
                      resetKeymap();
                    }}
                  >
                    {t("settings.shortcuts.resetAll")}
                  </Button>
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

                {/*
                  Подсказка про способы переупорядочивания — в help-тултипе у
                  заголовка, а не отдельным абзацем над списком: она нужна один
                  раз при первом знакомстве и не должна постоянно занимать
                  вертикальное место, которого в диалоге фиксированной высоты
                  мало (два списка + счётчик + кнопка сброса).
                */}
                <div className={styles.fbarSectionHeader}>
                  <h3 className={cx(styles.sectionTitle, styles.fbarSectionTitle)}>
                    {t("settings.fbar.activeTitle")}
                  </h3>
                  <Tooltip label={t("settings.fbar.reorderHint")} multiline>
                    <button
                      type="button"
                      className={styles.helpButton}
                      aria-label={t("settings.fbar.reorderHint")}
                      data-testid="settings-fbar-reorder-help"
                    >
                      <HelpIcon aria-hidden="true" />
                    </button>
                  </Tooltip>
                </div>

                <div
                  className={cx(styles.shortcutList, styles.fbarActiveList)}
                  data-testid="settings-fbar-active-list"
                  onDragOver={onActiveListDragOver}
                  onDrop={onActiveListDrop}
                >
                  {functionKeyBarActions.map((action, index) => {
                    const label = t(ACTION_LABEL_KEY[action]);
                    // Последнее оставшееся действие убрать нельзя — F-bar
                    // никогда не пуст (MIN_FBAR_ACTIONS).
                    const lockedLast = functionKeyBarActions.length <= MIN_FBAR_ACTIONS;
                    return (
                      <div
                        key={action}
                        className={cx(
                          styles.fbarRow,
                          styles.fbarActiveRow,
                          dragIndex === index && styles.fbarRowDragging,
                          dropIndex === index && dragIndex !== index && styles.fbarRowDropTarget,
                        )}
                        data-testid={`settings-fbar-active-row-${action}`}
                        draggable
                        onDragStart={(e) => onRowDragStart(index, e)}
                        onDragEnd={onRowDragEnd}
                        onDragOver={(e) => onRowDragOver(index, e)}
                        onDrop={(e) => onRowDrop(index, e)}
                      >
                        <span className={styles.fbarGrip} aria-hidden="true">
                          ⠿
                        </span>
                        <span className={styles.fbarRowLabel}>{label}</span>
                        <div className={styles.fbarRowControls}>
                          <button
                            type="button"
                            className={styles.iconButton}
                            aria-label={t("settings.fbar.moveUp", { action: label })}
                            data-testid={`settings-fbar-up-${action}`}
                            disabled={index === 0}
                            onClick={() => moveAction(index, index - 1)}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className={styles.iconButton}
                            aria-label={t("settings.fbar.moveDown", { action: label })}
                            data-testid={`settings-fbar-down-${action}`}
                            disabled={index === functionKeyBarActions.length - 1}
                            onClick={() => moveAction(index, index + 1)}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className={styles.iconButton}
                            aria-label={t("settings.fbar.remove", { action: label })}
                            data-testid={`settings-fbar-remove-${action}`}
                            disabled={lockedLast}
                            onClick={() => toggleFunctionKeyBarAction(action)}
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <h3 className={cx(styles.sectionTitle, styles.fbarInactiveTitle)}>
                  {t("settings.fbar.inactiveTitle")}
                </h3>

                <div
                  className={cx(styles.shortcutList, styles.fbarInactiveList)}
                  data-testid="settings-fbar-inactive-list"
                >
                  {inactiveActions.length === 0 ? (
                    <p className={styles.fbarEmpty} data-testid="settings-fbar-inactive-empty">
                      {t("settings.fbar.inactiveEmpty")}
                    </p>
                  ) : (
                    inactiveActions.map((action) => {
                      const label = t(ACTION_LABEL_KEY[action]);
                      // При достижении лимита добавлять новые действия нельзя —
                      // кнопки нижнего списка блокируются, но сам список
                      // остаётся видимым (что именно недоступно — очевидно).
                      const limitReached = functionKeyBarActions.length >= MAX_FBAR_ACTIONS;
                      return (
                        <div
                          key={action}
                          className={styles.fbarRow}
                          data-testid={`settings-fbar-inactive-row-${action}`}
                        >
                          <span className={styles.fbarRowLabel}>{label}</span>
                          <div className={styles.fbarRowControls}>
                            <button
                              type="button"
                              className={styles.iconButton}
                              aria-label={t("settings.fbar.add", { action: label })}
                              data-testid={`settings-fbar-add-${action}`}
                              disabled={limitReached}
                              onClick={() => toggleFunctionKeyBarAction(action)}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/*
                  Реордер стрелками не двигает фокус и не меняет видимый текст
                  строки — без live-региона пользователь скринридера не узнает о
                  результате нажатия. Сообщение формируем только для реордера
                  (добавление/удаление слышно по изменению списка).
                */}
                <p
                  className={styles.srOnly}
                  role="status"
                  aria-live="polite"
                  data-testid="settings-fbar-live"
                >
                  {liveMessage}
                </p>

                <div className={styles.shortcutFooter}>
                  <Button
                    testId="settings-fbar-reset-all"
                    onClick={() => {
                      setLiveMessage("");
                      resetFunctionKeyBarActions();
                    }}
                  >
                    {t("settings.fbar.resetAll")}
                  </Button>
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
