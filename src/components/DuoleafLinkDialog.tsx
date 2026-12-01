import type { JSX } from "react";
import type { SetStateAction } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CloseIcon from "@/assets/icons/close.svg?react";
import HistoryIcon from "@/assets/icons/history.svg?react";
import type { DuoleafLinkEvent, DuoleafLinkStatus } from "@/types/duoleafLink";
import {
  fetchDuoleafLinkStatus as defaultStatus,
  listenDuoleafLinkEvents as defaultListenEvents,
  setDuoleafLinkRoot as defaultSetRoot,
  startDuoleafLink as defaultStart,
  stopDuoleafLink as defaultStop,
} from "@/services/duoleafLink";
import { copyTextToClipboard } from "@/services/clipboard";
import type { ListDir } from "@/hooks/usePathSuggestions";
import { usePathSuggestions } from "@/hooks/usePathSuggestions";
import { completePath } from "@/lib/pathSuggest";
import { toFsError } from "@/types/fsError";
import type { FsError } from "@/types/fsError";
import { fsErrorText } from "@/lib/fsErrorText";
import { formatSize } from "@/lib/fileSort";
import {
  DUOLEAF_LINK_TARGET_HISTORY_LIMIT,
  loadDuoleafLinkSettings,
  saveDuoleafLinkSettings,
  type DuoleafLinkSettings,
} from "@/settings/settingsStore";
import { useSettings } from "@/settings/useSettings";
import { useToast } from "@/toast/useToast";
import { Button } from "@/ui/Button";
import { IconButton } from "@/ui/IconButton";
import { ToggleSwitch } from "@/ui/ToggleSwitch";
import styles from "./DuoleafLinkDialog.module.css";

/** Строка списка трансферов (агрегирует события по id). */
interface TransferRow {
  readonly id: string;
  readonly direction: "upload" | "download";
  readonly name: string;
  /** Байт передано (для upload растёт по uploadProgress). */
  bytes: number;
  /** Ожидаемый размер (0, если неизвестен). */
  readonly size: number;
  state: "active" | "done" | "failed";
  finalName: string | null;
}

/** Инъекция зависимостей — для тестируемости без Tauri. */
export interface DuoleafLinkDialogDeps {
  /** `port` не задан (undefined) — ОС выбирает свободный порт сама. */
  readonly start: (root: string, port?: number) => Promise<DuoleafLinkStatus>;
  readonly stop: () => Promise<void>;
  readonly status: () => Promise<DuoleafLinkStatus>;
  readonly setRoot: (root: string) => Promise<DuoleafLinkStatus>;
  /** Листинг локальной директории для автодополнения пути цели. */
  readonly listDir: ListDir;
  readonly copyUrl: (url: string) => Promise<void>;
  readonly listenEvents: (onEvent: (event: DuoleafLinkEvent) => void) => Promise<() => void>;
}

const defaultDeps: DuoleafLinkDialogDeps = {
  start: defaultStart,
  stop: defaultStop,
  status: defaultStatus,
  setRoot: defaultSetRoot,
  listDir: () => Promise.reject(new Error("листинг недоступен")),
  // Инжектится снаружи (defaultPanelDeps) — сервис импортируется напрямую
  // здесь только ради одного вызова, минуя прокидывание через пропсы.
  copyUrl: copyTextToClipboard,
  listenEvents: defaultListenEvents,
};

export interface DuoleafLinkDialogProps {
  /** Дефолтная цель приёма (уже с учётом персиста — считает вызывающий). */
  readonly initialTarget: string;
  /**
   * Последние применённые цели (новые — в начале; считает вызывающий).
   * Необязателен для DI-тестов: в приложении его передаёт менеджер.
   */
  readonly initialTargetHistory?: readonly string[];
  /** Успешно применённая цель (персист + reload панелей — на вызывающем). */
  readonly onTargetApplied: (root: string) => void;
  /** Папка приёма изменилась извне (uploadDone) — reload совпавших панелей. */
  readonly onEntriesChanged: (dir: string) => void;
  /**
   * Синхронизация статуса с header-toggle. Необязателен для DI-тестов;
   * без него диалог работает на собственном статусе.
   */
  readonly onStatusChanged?: ((next: SetStateAction<DuoleafLinkStatus | null>) => void) | undefined;
  /** Закрытие диалога (сервер продолжает работать до idle-автостопа). */
  readonly onClose: () => void;
  /**
   * Переопределение зависимостей (тесты / интеграция). Частичное: не заданные
   * члены берутся из дефолтов (`services/duoleafLink` + буфер обмена).
   */
  readonly deps?: Partial<DuoleafLinkDialogDeps>;
}

/** Верхний предел списка трансферов (старые строки вытесняются). */
const MAX_ROWS = 50;
/** Верхний предел activity-log (старые записи вытесняются). */
const MAX_LOG_ROWS = 100;

/** Строит адрес TV-режима из URL обычного устройства (токен не нужен). */
function tvEndpointUrl(deviceUrl: string): string {
  const url = new URL(deviceUrl);
  url.pathname = "/tv";
  url.search = "";
  url.hash = "";
  return url.toString();
}

/** Оставляет в поле порта только десятичные цифры (ввод и вставка). */
function sanitizePortDraft(value: string): string {
  return value.replace(/[^0-9]/g, "");
}

/**
 * Диалог Duoleaf Link: QR-карточка подключения, выбор целевой папки, список
 * трансферов и управление каналом. Кастомный overlay (паттерн ArchiveDialog).
 */
export function DuoleafLinkDialog({
  initialTarget,
  initialTargetHistory = [],
  onTargetApplied,
  onEntriesChanged,
  onStatusChanged,
  onClose,
  deps: depsOverrides,
}: DuoleafLinkDialogProps): JSX.Element {
  const { t } = useSettings();
  const { show } = useToast();
  // Мерж дефолтов с переопределениями мемоизирован: эффекты ниже зависят от
  // идентичности `deps` — литерал пересоздавал бы подписку на каждом рендере.
  const deps = useMemo<DuoleafLinkDialogDeps>(
    () => ({ ...defaultDeps, ...depsOverrides }),
    [depsOverrides],
  );
  const [internalStatus, setInternalStatus] = useState<DuoleafLinkStatus | null>(null);
  const [targetDraft, setTargetDraft] = useState(initialTarget);
  /** Последние успешно применённые цели (новые — в начале). */
  const [targetHistory, setTargetHistory] = useState(initialTargetHistory);
  const initialLinkSettings = loadDuoleafLinkSettings(globalThis.localStorage);
  /** Порт из конфигурации (строкой — поле ввода; пусто = авто). */
  const [portDraft, setPortDraft] = useState(String(initialLinkSettings.port ?? ""));
  /** Последний прочитанный autostart. */
  const [autostart, setAutostart] = useState(initialLinkSettings.autostart);
  /** Применённый корень песочницы (по нему приходит uploadDone). */
  const [appliedTarget, setAppliedTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Ошибка хранится как FsError (код + params), чтобы перевод следовал локали.
  const [error, setError] = useState<FsError | null>(null);
  const [targetMissing, setTargetMissing] = useState(false);
  const [endpointIndex, setEndpointIndex] = useState(0);
  /** Открыт ли кастомный дропдаун выбора адреса (канон HostSelector). */
  const [endpointOpen, setEndpointOpen] = useState(false);
  const endpointMenuRef = useRef<HTMLDivElement>(null);
  /** Открыт ли селектор последних целей приёма. */
  const [targetHistoryOpen, setTargetHistoryOpen] = useState(false);
  const targetHistoryRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [targetFocused, setTargetFocused] = useState(false);
  const [rows, setRows] = useState<readonly TransferRow[]>([]);
  /** Живой activity-log (новые записи сверху). */
  const [requestLog, setRequestLog] = useState<readonly DuoleafLinkEvent[]>([]);
  /** Корень расшаренной телефоном папки (`null` — не расшарена). */
  const [deviceSharedRoot, setDeviceSharedRoot] = useState<string | null>(null);
  /** Живой корень для обработчика событий (стейт не виден в замыкании). */
  const appliedTargetRef = useRef<string | null>(null);

  // Header и диалог смотрят на один статус: любое изменение из диалога
  // реплицируется наружу (включая updater-функцию, если она пришла в setter).
  const setStatus = useCallback(
    (next: SetStateAction<DuoleafLinkStatus | null>) => {
      setInternalStatus(next);
      onStatusChanged?.(next);
    },
    [onStatusChanged],
  );
  const status = internalStatus;

  const updateSettings = useCallback((next: DuoleafLinkSettings): void => {
    saveDuoleafLinkSettings(globalThis.localStorage, next);
  }, []);

  const suggestions = usePathSuggestions(deps.listDir, targetDraft, targetFocused);

  // Первичный статус: канал мог остаться running с прошлого открытия
  // (idle-автостоп) — тогда показываем его QR и корень.
  useEffect(() => {
    let cancelled = false;
    void deps
      .status()
      .then((s) => {
        if (cancelled) {
          return;
        }
        setStatus(s);
        if (s.running && s.root !== null) {
          const root = s.root;
          setAppliedTarget(s.root);
          appliedTargetRef.current = s.root;
          setTargetDraft(s.root);
          // Корень уже был применён ранее; показываем его и в истории,
          // даже если запись сделана в старом формате хранилища.
          setTargetHistory((prev) =>
            [root, ...prev.filter((path) => path !== root)].slice(
              0,
              DUOLEAF_LINK_TARGET_HISTORY_LIMIT,
            ),
          );
        }
        // Канал уже работает (в т.ч. с портом 0 — ОС выбрала сама):
        // показываем в поле ФАКТИЧЕСКИЙ порт, чтобы поле всегда отражало
        // реальность и повторный старт после стопа переиспользовал его.
        if (s.running && s.port !== null) {
          setPortDraft(String(s.port));
        }
      })
      .catch(() => {
        // Диалог останется в «остановлен»-состоянии; повторная попытка —
        // кнопкой «Запустить» (ошибка старта там показывается inline).
      });
    return () => {
      cancelled = true;
    };
  }, [deps, setStatus]);

  // Подписка на события канала: трансферы, targetMissing, stopped.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void deps
      .listenEvents((event) => {
        switch (event.kind) {
          case "uploadStarted":
          case "downloadStarted": {
            const row: TransferRow = {
              id: event.id,
              direction: event.kind === "uploadStarted" ? "upload" : "download",
              name: event.name,
              bytes: 0,
              size: event.size,
              state: "active",
              finalName: null,
            };
            setRows((prev) => [row, ...prev.filter((r) => r.id !== event.id)].slice(0, MAX_ROWS));
            break;
          }
          case "uploadProgress":
            setRows((prev) =>
              prev.map((r) => (r.id === event.id ? { ...r, bytes: event.bytes } : r)),
            );
            break;
          case "uploadDone":
            setRows((prev) =>
              prev.map((r) =>
                r.id === event.id
                  ? { ...r, bytes: event.bytes, state: "done", finalName: event.finalName }
                  : r,
              ),
            );
            show(t("duoleafLink.uploadDoneToast", { name: event.finalName }), { variant: "success" });
            {
              const root = appliedTargetRef.current;
              if (root !== null) {
                onEntriesChanged(root);
              }
            }
            break;
          case "uploadFailed":
            setRows((prev) => prev.map((r) => (r.id === event.id ? { ...r, state: "failed" } : r)));
            show(
              t("duoleafLink.uploadFailedToast", { name: event.name, message: event.message }),
              { variant: "warning" },
            );
            break;
          case "downloadDone":
            setRows((prev) =>
              prev.map((r) =>
                r.id === event.id ? { ...r, bytes: event.bytes, state: "done" } : r,
              ),
            );
            show(t("duoleafLink.downloadDoneToast", { name: event.name }), { variant: "info" });
            break;
          case "targetMissing":
            setTargetMissing(true);
            show(t("duoleafLink.targetMissing"), { variant: "warning" });
            break;
          case "deviceDirListed":
            setDeviceSharedRoot(event.root);
            break;
          case "deviceFileRequested":
            setRows((prev) => [
              {
                id: event.requestId,
                direction: "download",
                name: event.path,
                bytes: 0,
                size: 0,
                state: "active",
                finalName: null,
              },
              ...prev,
            ]);
            break;
          case "stopped":
            setRows([]);
            setDeviceSharedRoot(null);
            setStatus((prev) =>
              prev === null ? null : { ...prev, running: false, endpoints: [], port: null },
            );
            show(
              event.reason === "idle"
                ? t("duoleafLink.stopped.idle")
                : t("duoleafLink.stopped.manual"),
              { variant: "info" },
            );
            break;
          case "requestLogged":
            setRequestLog((prev) => [event, ...prev].slice(0, MAX_LOG_ROWS));
            break;
        }
      })
      .then((off) => {
        if (disposed) {
          off();
        } else {
          unlisten = off;
        }
      })
      .catch(() => {
        // Без подписки диалог продолжает управлять каналом кнопками.
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [deps, onEntriesChanged, setStatus, show, t]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Закрытие дропдауна адреса: клик вне + Escape. stopPropagation в Escape
  // не даёт событию дойти до window-обработчика диалога (иначе Escape при
  // открытом меню закрыл бы весь диалог). Клики по пунктам меню и триггеру
  // гасятся собственными stopPropagation.
  useEffect(() => {
    if (!endpointOpen) {
      return;
    }
    const onDocPointer = (e: PointerEvent): void => {
      if (endpointMenuRef.current !== null && !endpointMenuRef.current.contains(e.target as Node)) {
        setEndpointOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setEndpointOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDocPointer);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDocPointer);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [endpointOpen]);

  // Закрытие селектора истории: клик вне + Escape (capture не даёт событию
  // закрыть весь диалог до того, как закроется только селектор).
  useEffect(() => {
    if (!targetHistoryOpen) {
      return;
    }
    const onDocPointer = (e: PointerEvent): void => {
      if (
        targetHistoryRef.current !== null &&
        !targetHistoryRef.current.contains(e.target as Node)
      ) {
        setTargetHistoryOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setTargetHistoryOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDocPointer);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDocPointer);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [targetHistoryOpen]);

  const running = status?.running ?? false;

  // Порт применяется только при СТАРТЕ канала (перезапускать слушателя на
  // лету нельзя — QR/токен у телефона уже в ходу). Пусто = порт 0 (авто).
  const parsedPort = useMemo<{ port: number | undefined; error: string | null }>(() => {
    const trimmed = portDraft.trim();
    if (trimmed === "") {
      return { port: undefined, error: null };
    }
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n < 1024 || n > 65535) {
      return { port: undefined, error: t("duoleafLink.portInvalid") };
    }
    return { port: n, error: null };
  }, [portDraft, t]);

  const start = useCallback(async (): Promise<void> => {
    if (parsedPort.error !== null) {
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const next = await deps.start(targetDraft, parsedPort.port);
      setStatus(next);
      setTargetMissing(false);
      const root = next.root;
      if (root !== null) {
        setAppliedTarget(root);
        appliedTargetRef.current = root;
        setTargetHistory((prev) =>
          [root, ...prev.filter((path) => path !== root)].slice(
            0,
            DUOLEAF_LINK_TARGET_HISTORY_LIMIT,
          ),
        );
        updateSettings({ ...loadDuoleafLinkSettings(globalThis.localStorage), root });
        onTargetApplied(root);
      }
    } catch (e) {
      setError(toFsError(e));
    } finally {
      setBusy(false);
    }
  }, [deps, targetDraft, parsedPort, onTargetApplied, setStatus, updateSettings]);

  const stop = useCallback(async (): Promise<void> => {
    setError(null);
    setBusy(true);
    try {
      await deps.stop();
      setStatus(await deps.status());
    } catch (e) {
      setError(toFsError(e));
    } finally {
      setBusy(false);
    }
  }, [deps, setStatus]);

  const applyTarget = useCallback(async (): Promise<void> => {
    if (!running) {
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const next = await deps.setRoot(targetDraft);
      setStatus(next);
      setTargetMissing(false);
      const root = next.root;
      if (root !== null) {
        setAppliedTarget(root);
        appliedTargetRef.current = root;
        setTargetHistory((prev) =>
          [root, ...prev.filter((path) => path !== root)].slice(
            0,
            DUOLEAF_LINK_TARGET_HISTORY_LIMIT,
          ),
        );
        updateSettings({ ...loadDuoleafLinkSettings(globalThis.localStorage), root });
        onTargetApplied(root);
      }
    } catch (e) {
      setError(toFsError(e));
    } finally {
      setBusy(false);
    }
  }, [deps, running, targetDraft, onTargetApplied, setStatus, updateSettings]);

  const endpoint = status?.endpoints[Math.min(endpointIndex, status.endpoints.length - 1)];
  const settingsLocked = running;

  const changePort = (raw: string): void => {
    const next = sanitizePortDraft(raw);
    setPortDraft(next);
    // Невалидный промежуточный ввод не должен затирать сохраненный порт.
    const parsed = next === "" ? null : Number(next);
    if (parsed !== null && (!Number.isInteger(parsed) || parsed < 1024 || parsed > 65535)) {
      return;
    }
    updateSettings({
      ...loadDuoleafLinkSettings(globalThis.localStorage),
      port: parsed,
    });
  };

  const changeAutostart = (next: boolean): void => {
    setAutostart(next);
    updateSettings({ ...loadDuoleafLinkSettings(globalThis.localStorage), autostart: next });
  };

  const copyUrl = useCallback(async (): Promise<void> => {
    if (endpoint === undefined) {
      return;
    }
    try {
      await deps.copyUrl(endpoint.url);
      setCopied(true);
      show(t("duoleafLink.copied"), { variant: "info" });
    } catch {
      show(endpoint.url, { variant: "info" });
    }
  }, [deps, endpoint, show, t]);

  return (
    <div className={styles.overlay} role="presentation" onClick={onClose}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t("duoleafLink.title")}
        data-testid="duoleaf-link-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.titleRow}>
          <h2 className={styles.title}>{t("duoleafLink.title")}</h2>
          <IconButton
            label={t("dialog.close")}
            testId="duoleaf-link-close"
            onClick={onClose}
          >
            <CloseIcon aria-hidden="true" />
          </IconButton>
        </div>

        <p className={styles.statusLine} data-testid="duoleaf-link-status">
          {running && status !== null
            ? `${t("duoleafLink.status.running", { host: status.host })} · ${t("duoleafLink.idle", { secs: status.idleSecs })}`
            : t("duoleafLink.status.stopped")}
        </p>

        {running && status?.tlsFingerprint != null && (
          <p className={styles.hint} data-testid="duoleaf-link-fingerprint">
            {t("duoleafLink.fingerprint", {
              fp: `${status.tlsFingerprint.slice(0, 16)}…`,
            })}
          </p>
        )}

        {deviceSharedRoot !== null && (
          <p className={styles.hint} data-testid="duoleaf-link-device-shared">
            {t("duoleafLink.deviceShared", { root: deviceSharedRoot })}
          </p>
        )}

        {running && endpoint !== undefined && status !== null && (
          <div className={styles.qrCard} data-testid="duoleaf-link-qr">
            <p className={styles.qrHint}>{t("duoleafLink.qrHint")}</p>
            <div
              className={styles.qr}
              data-testid="duoleaf-link-qr-image"
              // QR-SVG генерирует наш backend (крейт qrcode) из URL с токеном —
              // не пользовательский ввод; XML-декларация вырезана на backend.
              dangerouslySetInnerHTML={{ __html: endpoint.qrSvg }}
            />
            {status.endpoints.length > 1 && (
              <div className={styles.endpointRow}>
                <span className={styles.endpointLabel}>{t("duoleafLink.endpoint")}</span>
                <div className={styles.endpointRoot} ref={endpointMenuRef}>
                  <button
                    type="button"
                    className={styles.endpointTrigger}
                    aria-label={t("duoleafLink.endpoint")}
                    aria-haspopup="true"
                    aria-expanded={endpointOpen}
                    data-testid="duoleaf-link-endpoint"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEndpointOpen((v) => !v);
                    }}
                  >
                    {endpoint.ip}:{endpoint.port}
                  </button>
                  {endpointOpen && (
                    <div
                      className={styles.endpointMenu}
                      role="menu"
                      data-testid="duoleaf-link-endpoint-menu"
                    >
                      {status.endpoints.map((ep, i) => (
                        <button
                          key={ep.ip}
                          type="button"
                          role="menuitem"
                          className={
                            styles.endpointItem +
                            (i === endpointIndex ? ` ${styles.endpointItemActive}` : "")
                          }
                          data-testid={`duoleaf-link-endpoint-item-${i}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setEndpointIndex(i);
                            setEndpointOpen(false);
                          }}
                        >
                          {ep.ip}:{ep.port}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
            <div className={styles.urlRow}>
              <code className={styles.url}>{endpoint.url}</code>
              <Button
                onClick={() => void copyUrl()}
                testId="duoleaf-link-copy"
              >
                {t("duoleafLink.copyUrl")}
              </Button>
            </div>
            {copied && <p className={styles.copiedHint}>{t("duoleafLink.copied")}</p>}
          </div>
        )}

        {running && status !== null && endpoint !== undefined && (
          <section className={styles.tvCard} data-testid="duoleaf-link-tv">
            <h3 className={styles.tvTitle}>{t("duoleafLink.tv.title")}</h3>
            <p className={styles.tvHint}>{t("duoleafLink.tv.hint")}</p>
            <div className={styles.tvRow}>
              <span className={styles.tvLabel}>{t("duoleafLink.tv.url")}</span>
              <code className={styles.tvUrl} data-testid="duoleaf-link-tv-url">
                {tvEndpointUrl(endpoint.url)}
              </code>
            </div>
            <div className={styles.tvRow}>
              <span className={styles.tvLabel}>{t("duoleafLink.tv.code")}</span>
              <code className={styles.tvCode} data-testid="duoleaf-link-tv-code">
                {status.tvPairingCode}
              </code>
            </div>
          </section>
        )}

        <label className={styles.field}>
          <span className={styles.label}>{t("duoleafLink.target")}</span>
          <div className={styles.inputGroup}>
            <input
              className={styles.input}
              type="text"
              value={targetDraft}
              aria-label={t("duoleafLink.target")}
              data-testid="duoleaf-link-target"
              spellCheck={false}
              onChange={(e) => setTargetDraft(e.target.value)}
              onFocus={() => setTargetFocused(true)}
              onBlur={() => setTargetFocused(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void (running ? applyTarget() : start());
                }
              }}
              {...(suggestions.length > 0 && targetFocused
                ? { "aria-expanded": true as const }
                : {})}
            />
            <div className={styles.historyRoot} ref={targetHistoryRef}>
              <IconButton
                label={t("duoleafLink.targetHistory")}
                testId="duoleaf-link-target-history"
                size="sm"
                disabled={targetHistory.length === 0}
                aria-haspopup="true"
                aria-expanded={targetHistoryOpen}
                className={styles.historyButton}
                onClick={() => setTargetHistoryOpen((v) => !v)}
              >
                <HistoryIcon aria-hidden="true" />
              </IconButton>
              {targetHistoryOpen && (
                <div
                  className={styles.historyMenu}
                  role="menu"
                  data-testid="duoleaf-link-target-history-menu"
                >
                  {targetHistory.map((path, index) => (
                    <button
                      key={path}
                      type="button"
                      role="menuitem"
                      className={styles.historyItem}
                      title={path}
                      data-testid={`duoleaf-link-target-history-item-${index}`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setTargetDraft(path);
                        setTargetHistoryOpen(false);
                      }}
                    >
                      {path}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {suggestions.length > 0 && targetFocused && (
              <ul className={styles.suggestions} data-testid="duoleaf-link-suggestions">
                {suggestions.map((s) => (
                  <li key={s}>
                    <button
                      type="button"
                      className={styles.suggestion}
                      // pointerDown, а не click: mousedown на кнопке уронил бы
                      // фокус инпута (blur → список размонтируется → click
                      // не доходит). preventDefault сохраняет фокус — после
                      // выбора сразу видны подсказки детей выбранной папки.
                      // completePath заменяет незавершённый сегмент пути именем
                      // и добавляет разделитель (иначе голое имя затирало путь).
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setTargetDraft((cur) => completePath(cur, s));
                      }}
                    >
                      {s}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </label>
        <label className={styles.field}>
          <span className={styles.label}>{t("duoleafLink.port")}</span>
          <input
            className={styles.input}
            type="text"
            inputMode="numeric"
            value={portDraft}
            disabled={running || busy}
            placeholder={t("duoleafLink.portAuto")}
            aria-label={t("duoleafLink.port")}
            data-testid="duoleaf-link-port"
            spellCheck={false}
            onChange={(e) => changePort(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void (running ? applyTarget() : start());
              }
            }}
          />
        </label>
        {parsedPort.error !== null && (
          <p className={styles.warning} role="alert">
            {parsedPort.error}
          </p>
        )}
        <div className={styles.settings}>
          <div className={styles.settingRow}>
            <ToggleSwitch
              checked={autostart}
              onChange={(next) => changeAutostart(next)}
              disabled={busy || settingsLocked || parsedPort.error !== null}
              label={t("duoleafLink.settings.autostart")}
              testId="duoleaf-link-autostart"
            />
          </div>
        </div>
        {targetMissing && (
          <p className={styles.warning} data-testid="duoleaf-link-target-missing" role="alert">
            {t("duoleafLink.targetMissing")}
          </p>
        )}

        <p className={styles.warning}>{t("duoleafLink.securityWarning")}</p>
        <p className={styles.hint}>{t("duoleafLink.firewallHint")}</p>

        {error !== null && (
          <p className={styles.error} role="alert">
            {fsErrorText(error, t)}
          </p>
        )}

        <section className={styles.transfers}>
          <h3 className={styles.transfersTitle}>{t("duoleafLink.transfers")}</h3>
          {rows.length === 0 ? (
            <p className={styles.hint}>{t("duoleafLink.transfers.empty")}</p>
          ) : (
            <ul className={styles.transferList} data-testid="duoleaf-link-transfers">
              {rows.map((row) => (
                <li key={row.id} className={styles.transferRow} data-state={row.state}>
                  <span className={styles.transferDir}>
                    {row.direction === "upload"
                      ? t("duoleafLink.upload")
                      : t("duoleafLink.download")}
                  </span>
                  <span className={styles.transferName} title={row.finalName ?? row.name}>
                    {row.finalName ?? row.name}
                  </span>
                  <span className={styles.transferMeta}>
                    {row.state === "done"
                      ? t("duoleafLink.transfer.done")
                      : row.state === "failed"
                        ? t("duoleafLink.transfer.failed")
                        : formatSize(row.bytes, false)}
                    {row.state === "active" && row.size > 0
                      ? ` / ${formatSize(row.size, false)}`
                      : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={styles.transfers}>
          <h3 className={styles.transfersTitle}>{t("duoleafLink.log.title")}</h3>
          {requestLog.length === 0 ? (
            <p className={styles.hint}>{t("duoleafLink.log.empty")}</p>
          ) : (
            <ul className={styles.logList} data-testid="duoleaf-link-request-log">
              {requestLog.map((entry) =>
                entry.kind === "requestLogged" ? (
                  <li key={`${entry.ts}-${entry.method}-${entry.path}-${entry.status}`} className={styles.logRow}>
                    <span className={styles.logTime}>
                      {new Date(entry.ts * 1000).toLocaleTimeString(undefined, {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                        hour12: false,
                      })}
                    </span>
                    <code className={styles.logPath}>{entry.method} {entry.path}</code>
                    <span className={styles.logMeta}>
                      {entry.status} · {entry.remoteAddr} · {entry.durationMs} ms
                    </span>
                  </li>
                ) : null,
              )}
            </ul>
          )}
        </section>

        <details className={styles.manual} data-testid="duoleaf-link-manual">
          <summary>{t("duoleafLink.manual.title")}</summary>
          <div className={styles.manualBody}>
            <ol>
              <li>{t("duoleafLink.manual.step1")}</li>
              <li>{t("duoleafLink.manual.step2")}</li>
              <li>{t("duoleafLink.manual.step3")}</li>
            </ol>
            <p>{t("duoleafLink.manual.tokenHint")}</p>
          </div>
        </details>

        <div className={styles.actions}>
          {running ? (
            <>
              <Button
                variant="primary"
                disabled={busy || targetDraft === appliedTarget}
                onClick={() => void applyTarget()}
                testId="duoleaf-link-apply"
              >
                {t("duoleafLink.applyTarget")}
              </Button>
              <Button
                disabled={busy}
                onClick={() => void stop()}
                testId="duoleaf-link-stop"
              >
                {t("duoleafLink.stop")}
              </Button>
            </>
          ) : (
            <Button
              variant="primary"
              disabled={busy || parsedPort.error !== null}
              onClick={() => void start()}
              testId="duoleaf-link-start"
            >
              {t("duoleafLink.start")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
