# Changelog

All notable changes to Duoleaf are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
