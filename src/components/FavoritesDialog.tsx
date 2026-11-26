import type { JSX } from "react";
import { HotlistDialog } from "./HotlistDialog";
import type { HotlistDialogProps, HotlistTab } from "./HotlistDialog";

export type FavoritesTab = HotlistTab;
export type FavoritesDialogProps = Omit<HotlistDialogProps, "kind">;

/**
 * Отдельная модалка избранного: две вкладки — избранные папки и файлы.
 * Использует общую основу `HotlistDialog`, но самостоятельный режим и
 * самостоятельный test-id (`favorites-dialog`).
 */
export function FavoritesDialog(props: FavoritesDialogProps): JSX.Element {
  return <HotlistDialog {...props} kind="favorites" />;
}
