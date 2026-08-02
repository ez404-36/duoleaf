import type { JSX } from "react";
import { useCallback, useEffect, useState } from "react";
import type { KeyCombo } from "@/lib/keymap";
import { keyFromEvent } from "@/lib/keymap";

/** Голые модификаторы — их `KeyboardEvent.key` не образует комбинацию. */
const BARE_MODIFIERS = new Set(["Control", "Alt", "Shift", "Meta"]);

export interface ShortcutCaptureProps {
  /** Метка кнопки в неактивном состоянии (напр. «Добавить комбинацию»). */
  readonly label: string;
  /** Метка/подсказка во время захвата (напр. «Нажмите сочетание…»). */
  readonly capturingLabel: string;
  /** Захвачена комбинация (голые модификаторы отфильтрованы). */
  readonly onCapture: (combo: KeyCombo) => void;
  /** Стили кнопки в обычном и активном состоянии. */
  readonly className?: string | undefined;
  readonly capturingClassName?: string | undefined;
  readonly testId?: string | undefined;
}

/**
 * Кнопка захвата комбинации клавиш «вживую». По клику переходит в режим
 * захвата: вешает документный `keydown` (capture-фаза, чтобы перехватить до
 * прочих хендлеров), формирует {@link KeyCombo} из первого не-модификаторного
 * нажатия и отдаёт его через `onCapture`. `Escape` отменяет захват без вызова
 * колбэка.
 *
 * `metaKey` (клавиша Win/Super на Windows/Linux, Cmd на macOS) при захвате
 * **игнорируется**: `Win+C` записывается как чистый `C`, а не как `Ctrl+C`.
 * `KeyCombo` не имеет флага meta, а схлопывать Win в `ctrl` нежелательно (на
 * Windows Win ≠ Ctrl). Runtime-матчинг в `actionForEvent` при этом по-прежнему
 * сводит `ctrlKey || metaKey`, поэтому назначенный `Ctrl+C` продолжает
 * срабатывать и по `Cmd+C` на macOS — только сам захват Cmd-комбинаций как
 * отдельных не поддерживается (осознанный компромисс).
 */
export function ShortcutCapture({
  label,
  capturingLabel,
  onCapture,
  className,
  capturingClassName,
  testId,
}: ShortcutCaptureProps): JSX.Element {
  const [capturing, setCapturing] = useState(false);

  useEffect(() => {
    if (!capturing) {
      return;
    }
    const onKey = (e: KeyboardEvent): void => {
      // Гасим событие, пока идёт захват: иначе клавиша (напр. Escape/Tab)
      // может задеть прочие хендлеры (диалог, панель) во время назначения.
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setCapturing(false);
        return;
      }
      if (BARE_MODIFIERS.has(e.key)) {
        // Ждём содержательную клавишу — голый модификатор не комбинация.
        return;
      }
      onCapture({
        // Храним layout-independent ключ (Latin), чтобы назначенный шорткат
        // срабатывал на любой раскладке (Ctrl+D → "d", а не "в" на русской).
        // `keyFromEvent` выводит букву из `e.code` (`KeyD`→`d`), а для
        // спецклавиш (F5, Enter) берёт `e.key`.
        key: keyFromEvent(e.key, e.code),
        alt: e.altKey,
        shift: e.shiftKey,
        // metaKey (Win/Super/Cmd) намеренно НЕ учитывается — см. JSDoc выше.
        ctrl: e.ctrlKey,
      });
      setCapturing(false);
    };
    // Capture-фаза: перехватываем раньше глобального keydown панели/диалога.
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [capturing, onCapture]);

  const onClick = useCallback(() => setCapturing((v) => !v), []);

  return (
    <button
      type="button"
      className={capturing ? capturingClassName : className}
      aria-pressed={capturing}
      data-testid={testId}
      onClick={onClick}
    >
      {capturing ? capturingLabel : label}
    </button>
  );
}
