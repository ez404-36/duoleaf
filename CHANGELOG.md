# Changelog

All notable changes to Duoleaf are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.5] - 2026-12-03

### Added

- **Ui:** Счётчики групповых целей в контекстном меню
- **Ui:** Merge trash and permanent delete into one context-menu item

### Changed

- **Ui:** Скрыть нативные стрелки number-инпутов

### Fixed

- **Ui:** Render tooltips into the document body so they are no longer clipped by scrollable containers such as the Hotlist history lists
- **Update:** Ссылка на конкретный релиз и работающее открытие URL

## [0.3.4] - 2026-12-03

### Fixed

- **Ssh:** Restore the `fs_remote_home_dir` command registration, accidentally dropped in v0.3.0 — SSH connections failed with "Command not found", and the panel kept showing the pre-switch local path instead of the remote home
- **Panels:** Recover gracefully when remote home resolution fails — open the SFTP root with a warning toast instead of a stale local path with a misleading "path not found" error
- **Panels:** Reconnect no longer sends the stale pre-switch path to the server; it re-opens the bookmark/tab target path, or the current directory after a disconnect
- **Panels:** Resolve the remote home for the selected SSH user (UserSelector) instead of the inventory default user session

## [0.3.3] - 2026-12-03

### Added

- **Ui:** Add archive actions to context menu

### Changed

- **Deps:** Sync rustfmt and Cargo.lock pins

### Fixed

- **Release:** Publish draft by GitHub release ID
- **Release:** Enable signed updater artifacts
- **Deps:** Align clipboard manager versions
- **Disks:** Show Windows Explorer drive names

## [0.3.2] - 2026-12-02

### Added

- **Ui:** Unified open menu with system app picker

## [0.3.1] - 2026-12-02

### Added

- **Duoleaf Link:** Header quick toggle, persisted port/autostart settings, recent target-folder history, the absolute destination path shown to the device, an activity log, and expanded on-device instructions.
- **Device transfers:** Uploaded files now queue before sending, so files can be removed from the queue before upload and cleared progressively as each transfer starts.
- **Device transfers:** Active upload and download transfers can be canceled from the device page.

### Changed

- **Duoleaf Link:** Simplified the channel as an inherently LAN-based service and removed the redundant network-scope toggle.

## [0.3.0] - 2026-12-01

### Added

- **DnD:** Action chooser modal after dropping files onto a panel — Copy / Move / Create symlink (within one drive), with C/M/L shortcuts that work regardless of keyboard layout. Includes the new `fs_symlink_create` command.
- **UI:** Panel keyboard navigation — Tab switches panel focus, Ctrl+←/→ moves focus to a specific panel, Enter activates the cursor row (go up via «..», enter a directory, open a file; Alt+Enter opens Properties), and arrow keys can now reach the «..» parent row.
- **UI:** Per-panel sidebar with default folders — Home plus XDG directories, showing real localized folder names read from `~/.config/user-dirs.dirs` (locally and over SFTP).

### Changed

- Removed the tooltip on the sidebar collapse button.

## [0.2.0] - 2026-11-27

### Added

- Terminal integration and quick access workflow.
- **UI:** Quick SSH connection and context menu icons.
- **Path input:** Tab path autocompletion with cycling suggestions.

### Fixed

- **Panels:** Directory item counts («Размер» column) no longer go stale — a directory's own listing overrides the cached count after its contents change (e.g. after deleting everything inside), and «Обновить» (F2) now re-counts visible directories instead of reusing the cache.

## [0.1.0] - 2026-11-24

### Added

- Initial public release of the dual-pane file manager.
- Local and SSH/SFTP filesystems with native in-process SSH transport and a reusable session pool.
- File operations, permissions and metadata, recursive SFTP search, archives, bookmarks and Duoleaf Link.
- Manual DEB package distribution for Linux on amd64.
- Built-in updater UI with release notes and download progress.
