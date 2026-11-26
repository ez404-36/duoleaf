import type { JSX } from "react";
import { HotlistDialog } from "./HotlistDialog";
import type { HotlistDialogProps, HotlistTab } from "./HotlistDialog";

export type HistoryTab = HotlistTab;
export type HistoryDialogProps = Omit<HotlistDialogProps, "kind">;

/**
 * Отдельная модалка истории: две вкладки — папки (посещённые каталоги) и
 * файлы (недавние открытые/изменённые файлы).
 */
export function HistoryDialog(props: HistoryDialogProps): JSX.Element {
  return <HotlistDialog {...props} kind="history" />;
}
