import type { ComponentType, JSX, SVGProps } from "react";
import type { FileEntry, FileKind } from "@/types/sftp";
import { iconNameForEntry } from "@/lib/fileIconMap";
import FolderIcon from "@/assets/icons/folder.svg?react";
import FileIcon from "@/assets/icons/file.svg?react";
import SymlinkIcon from "@/assets/icons/symlink.svg?react";
import OtherIcon from "@/assets/icons/other.svg?react";
import androidUrl from "material-icon-theme/icons/android.svg?url";
import astroUrl from "material-icon-theme/icons/astro.svg?url";
import audioUrl from "material-icon-theme/icons/audio.svg?url";
import cUrl from "material-icon-theme/icons/c.svg?url";
import certificateUrl from "material-icon-theme/icons/certificate.svg?url";
import clojureUrl from "material-icon-theme/icons/clojure.svg?url";
import consoleUrl from "material-icon-theme/icons/console.svg?url";
import cppUrl from "material-icon-theme/icons/cpp.svg?url";
import csharpUrl from "material-icon-theme/icons/csharp.svg?url";
import cssUrl from "material-icon-theme/icons/css.svg?url";
import dartUrl from "material-icon-theme/icons/dart.svg?url";
import databaseUrl from "material-icon-theme/icons/database.svg?url";
import discUrl from "material-icon-theme/icons/disc.svg?url";
import dllUrl from "material-icon-theme/icons/dll.svg?url";
import dockerUrl from "material-icon-theme/icons/docker.svg?url";
import documentUrl from "material-icon-theme/icons/document.svg?url";
import editorconfigUrl from "material-icon-theme/icons/editorconfig.svg?url";
import elixirUrl from "material-icon-theme/icons/elixir.svg?url";
import epubUrl from "material-icon-theme/icons/epub.svg?url";
import erlangUrl from "material-icon-theme/icons/erlang.svg?url";
import eslintUrl from "material-icon-theme/icons/eslint.svg?url";
import exeUrl from "material-icon-theme/icons/exe.svg?url";
import fontUrl from "material-icon-theme/icons/font.svg?url";
import gitUrl from "material-icon-theme/icons/git.svg?url";
import goUrl from "material-icon-theme/icons/go.svg?url";
import gradleUrl from "material-icon-theme/icons/gradle.svg?url";
import hUrl from "material-icon-theme/icons/h.svg?url";
import haskellUrl from "material-icon-theme/icons/haskell.svg?url";
import hexUrl from "material-icon-theme/icons/hex.svg?url";
import hppUrl from "material-icon-theme/icons/hpp.svg?url";
import htmlUrl from "material-icon-theme/icons/html.svg?url";
import imageUrl from "material-icon-theme/icons/image.svg?url";
import javaUrl from "material-icon-theme/icons/java.svg?url";
import javascriptUrl from "material-icon-theme/icons/javascript.svg?url";
import jsonUrl from "material-icon-theme/icons/json.svg?url";
import keyUrl from "material-icon-theme/icons/key.svg?url";
import kotlinUrl from "material-icon-theme/icons/kotlin.svg?url";
import lessUrl from "material-icon-theme/icons/less.svg?url";
import licenseUrl from "material-icon-theme/icons/license.svg?url";
import lockUrl from "material-icon-theme/icons/lock.svg?url";
import logUrl from "material-icon-theme/icons/log.svg?url";
import luaUrl from "material-icon-theme/icons/lua.svg?url";
import makefileUrl from "material-icon-theme/icons/makefile.svg?url";
import markdownUrl from "material-icon-theme/icons/markdown.svg?url";
import mdxUrl from "material-icon-theme/icons/mdx.svg?url";
import nodejsUrl from "material-icon-theme/icons/nodejs.svg?url";
import npmUrl from "material-icon-theme/icons/npm.svg?url";
import pdfUrl from "material-icon-theme/icons/pdf.svg?url";
import phpUrl from "material-icon-theme/icons/php.svg?url";
import pnpmUrl from "material-icon-theme/icons/pnpm.svg?url";
import powerpointUrl from "material-icon-theme/icons/powerpoint.svg?url";
import powershellUrl from "material-icon-theme/icons/powershell.svg?url";
import prettierUrl from "material-icon-theme/icons/prettier.svg?url";
import prologUrl from "material-icon-theme/icons/prolog.svg?url";
import pythonUrl from "material-icon-theme/icons/python.svg?url";
import rUrl from "material-icon-theme/icons/r.svg?url";
import reactUrl from "material-icon-theme/icons/react.svg?url";
import react_tsUrl from "material-icon-theme/icons/react_ts.svg?url";
import readmeUrl from "material-icon-theme/icons/readme.svg?url";
import rubyUrl from "material-icon-theme/icons/ruby.svg?url";
import rustUrl from "material-icon-theme/icons/rust.svg?url";
import sassUrl from "material-icon-theme/icons/sass.svg?url";
import scalaUrl from "material-icon-theme/icons/scala.svg?url";
import settingsUrl from "material-icon-theme/icons/settings.svg?url";
import svelteUrl from "material-icon-theme/icons/svelte.svg?url";
import svgUrl from "material-icon-theme/icons/svg.svg?url";
import swiftUrl from "material-icon-theme/icons/swift.svg?url";
import tableUrl from "material-icon-theme/icons/table.svg?url";
import texUrl from "material-icon-theme/icons/tex.svg?url";
import tomlUrl from "material-icon-theme/icons/toml.svg?url";
import tsconfigUrl from "material-icon-theme/icons/tsconfig.svg?url";
import tuneUrl from "material-icon-theme/icons/tune.svg?url";
import typescriptUrl from "material-icon-theme/icons/typescript.svg?url";
import videoUrl from "material-icon-theme/icons/video.svg?url";
import viteUrl from "material-icon-theme/icons/vite.svg?url";
import vueUrl from "material-icon-theme/icons/vue.svg?url";
import webassemblyUrl from "material-icon-theme/icons/webassembly.svg?url";
import wordUrl from "material-icon-theme/icons/word.svg?url";
import xmlUrl from "material-icon-theme/icons/xml.svg?url";
import yamlUrl from "material-icon-theme/icons/yaml.svg?url";
import yarnUrl from "material-icon-theme/icons/yarn.svg?url";
import zipUrl from "material-icon-theme/icons/zip.svg?url";
import styles from "./fileIcon.module.css";

/** Компонент SVG-иконки (типизация как у svgr-импортов `*.svg?react`). */
type IconComponent = ComponentType<SVGProps<SVGSVGElement>>;

/**
 * Монохромные иконки по {@link FileKind} — **фолбэк** для записей без цветной
 * иконки по имени/расширению (директории, симлинки, неизвестные расширения).
 * Один тип = один `.svg`-файл (`currentColor`, наследует цвет текста, корректны
 * в обеих темах).
 */
const KIND_ICON: Record<FileKind, IconComponent> = {
  directory: FolderIcon,
  file: FileIcon,
  symlink: SymlinkIcon,
  other: OtherIcon,
};

/**
 * Имя иконки Material Icon Theme → URL её SVG-ассета. Импортируются только
 * иконки, используемые резолвером ({@link iconNameForEntry}) — Vite подставит в
 * бандл лишь их. В отличие от `kind`-иконок, эти **многоцветные** и НЕ следуют
 * теме (осознанное исключение из правила `currentColor`: узнаваемость
 * JS/TS/HTML держится на фирменных цветах), поэтому рендерятся как `<img>`, а
 * не svgr-компоненты.
 */
const COLOR_ICON_URL: Readonly<Record<string, string>> = {
  android: androidUrl,
  astro: astroUrl,
  audio: audioUrl,
  c: cUrl,
  certificate: certificateUrl,
  clojure: clojureUrl,
  console: consoleUrl,
  cpp: cppUrl,
  csharp: csharpUrl,
  css: cssUrl,
  dart: dartUrl,
  database: databaseUrl,
  disc: discUrl,
  dll: dllUrl,
  docker: dockerUrl,
  document: documentUrl,
  editorconfig: editorconfigUrl,
  elixir: elixirUrl,
  epub: epubUrl,
  erlang: erlangUrl,
  eslint: eslintUrl,
  exe: exeUrl,
  font: fontUrl,
  git: gitUrl,
  go: goUrl,
  gradle: gradleUrl,
  h: hUrl,
  haskell: haskellUrl,
  hex: hexUrl,
  hpp: hppUrl,
  html: htmlUrl,
  image: imageUrl,
  java: javaUrl,
  javascript: javascriptUrl,
  json: jsonUrl,
  key: keyUrl,
  kotlin: kotlinUrl,
  less: lessUrl,
  license: licenseUrl,
  lock: lockUrl,
  log: logUrl,
  lua: luaUrl,
  makefile: makefileUrl,
  markdown: markdownUrl,
  mdx: mdxUrl,
  nodejs: nodejsUrl,
  npm: npmUrl,
  pdf: pdfUrl,
  php: phpUrl,
  pnpm: pnpmUrl,
  powerpoint: powerpointUrl,
  powershell: powershellUrl,
  prettier: prettierUrl,
  prolog: prologUrl,
  python: pythonUrl,
  r: rUrl,
  react: reactUrl,
  react_ts: react_tsUrl,
  readme: readmeUrl,
  ruby: rubyUrl,
  rust: rustUrl,
  sass: sassUrl,
  scala: scalaUrl,
  settings: settingsUrl,
  svelte: svelteUrl,
  svg: svgUrl,
  swift: swiftUrl,
  table: tableUrl,
  tex: texUrl,
  toml: tomlUrl,
  tsconfig: tsconfigUrl,
  tune: tuneUrl,
  typescript: typescriptUrl,
  video: videoUrl,
  vite: viteUrl,
  vue: vueUrl,
  webassembly: webassemblyUrl,
  word: wordUrl,
  xml: xmlUrl,
  yaml: yamlUrl,
  yarn: yarnUrl,
  zip: zipUrl,
};

export interface FileIconProps {
  /** Запись ФС, определяющая иконку (по имени/расширению, иначе по типу). */
  readonly entry: FileEntry;
}

/**
 * Декоративная иконка типа записи (слева от имени в {@link FilePanel}).
 *
 * Сначала пытается подобрать **цветную** иконку по имени/расширению файла
 * (Material Icon Theme, рендер как `<img>`); если сопоставления нет — рисует
 * монохромную `kind`-иконку-фолбэк (svgr, `currentColor`).
 *
 * `aria-hidden` / `alt=""` — тип уже читается из текста имени/контекста, иконка
 * не несёт дополнительного смысла для скринридера. Обёртка `<span>` несёт
 * `data-testid`: `file-icon-ext-<iconName>` для цветной иконки и
 * `file-icon-<kind>` для фолбэка (тестируется без завязки на SVG-геометрию).
 */
export function FileTypeIcon({ entry }: FileIconProps): JSX.Element {
  const iconName = iconNameForEntry(entry);
  const colorUrl = iconName !== null ? COLOR_ICON_URL[iconName] : undefined;
  if (iconName !== null && colorUrl !== undefined) {
    return (
      <span className={styles.icon} data-testid={`file-icon-ext-${iconName}`} aria-hidden="true">
        <img src={colorUrl} alt="" className={styles.img} />
      </span>
    );
  }
  const Icon = KIND_ICON[entry.kind];
  return (
    <span className={styles.icon} data-testid={`file-icon-${entry.kind}`} aria-hidden="true">
      <Icon />
    </span>
  );
}
