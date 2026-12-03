import { describe, expect, it } from "vitest";
import {
  buildChangelogSection,
  changelogRevisionRange,
  changelogReleaseBody,
  changelogSectionForType,
  extractChangelogSection,
  normalizeVersion,
  updateChangelog,
} from "./changelog";

const HEADER = `# Changelog\n\nIntro.\n`;

describe("changelog generators", () => {
  it("нормализует tag-префикс версии", () => {
    expect(normalizeVersion("v0.1.0")).toBe("0.1.0");
    expect(normalizeVersion("V0.2.0")).toBe("0.2.0");
  });

  it("готовый диапазон из CI не склеивается с дефолтным --to (регрессия v0.3.5)", () => {
    // auto-tag-release.yml передаёт --from "v0.3.4..HEAD"; дефолт --to ""
    // раньше приклеивал ещё и "..HEAD" → невалидный "v0.3.4..HEAD..HEAD".
    expect(changelogRevisionRange("v0.3.4..HEAD")).toBe("v0.3.4..HEAD");
    expect(changelogRevisionRange("v0.3.4..HEAD", "")).toBe("v0.3.4..HEAD");
    expect(changelogRevisionRange("v0.3.4", "HEAD")).toBe("v0.3.4..HEAD");
    expect(changelogRevisionRange("abcdef1")).toBe("abcdef1");
  });
  it("группирует conventional commits по секциям Keep a Changelog", () => {
    const section = buildChangelogSection({
      version: "v0.2.0",
      date: "2026-11-24",
      commits: [
        { subject: "feat(updater): add signed update flow", body: "" },
        { subject: "fix(ui): keep focus in dialog", body: "" },
        { subject: "docs: describe release flow", body: "" },
      ],
    });

    expect(section).toContain("## [0.2.0] - 2026-11-24");
    expect(section.indexOf("### Added")).toBeLessThan(section.indexOf("### Changed"));
    expect(section.indexOf("### Changed")).toBeLessThan(section.indexOf("### Fixed"));
    expect(section).toContain("- **Updater:** Add signed update flow");
    expect(section).toContain("- Describe release flow");
    expect(section).toContain("- **Ui:** Keep focus in dialog");
  });

  it("поддерживает явную секцию и игнорирует служебный коммит", () => {
    const section = buildChangelogSection({
      version: "0.2.0",
      date: "2026-11-24",
      commits: [
        { subject: "chore: rotate signing key", body: "Changelog-Section: Security" },
        { subject: "ci: rebuild runners", body: "Changelog: ignore" },
      ],
    });

    expect(section).toContain("### Security");
    expect(section).toContain("- Rotate signing key");
    expect(section).not.toContain("rebuild runners");
    expect(section).not.toContain("### Changed");
  });

  it("неизвестные сообщения попадают в Changed, а пустой релиз имеет заглушку", () => {
    const withUnknown = buildChangelogSection({
      version: "0.2.0",
      date: "2026-11-24",
      commits: [{ subject: "improve panel responsiveness", body: "" }],
    });
    expect(withUnknown).toContain("- Improve panel responsiveness");

    const empty = buildChangelogSection({
      version: "0.2.0",
      date: "2026-11-24",
      commits: [{ subject: "chore: cleanup", body: "Changelog: ignore" }],
    });
    expect(empty).toContain("- No user-facing changes.");
  });

  it("вставляет секцию после преамбулы и заменяет существующую версию", () => {
    const initial = `${HEADER}## [0.1.0] - 2026-11-01\n\n### Added\n\n- Old.\n`;
    const section = buildChangelogSection({
      version: "0.2.0",
      date: "2026-11-24",
      commits: [{ subject: "feat: next", body: "" }],
    });
    const updated = updateChangelog(initial, section);
    expect(updated.startsWith(`${HEADER}\n## [0.2.0]`)).toBe(true);
    expect(updated).toContain("- Old.");

    const replacement = buildChangelogSection({
      version: "0.2.0",
      date: "2026-11-25",
      commits: [{ subject: "feat: replacement", body: "" }],
    });
    const replaced = updateChangelog(updated, replacement);
    expect(replaced).toContain("## [0.2.0] - 2026-11-25");
    expect(replaced).not.toContain("- Next");
    expect(replaced).toContain("- Replacement");
  });

  it("извлекает полную секцию и body для GitHub Release", () => {
    const changelog = `${HEADER}## [0.1.0] - 2026-11-24\n\n### Added\n\n- Initial release.\n\n## [0.0.1] - 2026-11-01\n\n### Added\n\n- Prototype.\n`;
    expect(extractChangelogSection(changelog, "v0.1.0")).toContain("## [0.1.0]");
    expect(extractChangelogSection(changelog, "0.1.0")).not.toContain("Prototype.");
    expect(changelogReleaseBody(changelog, "0.1.0")).toBe("### Added\n\n- Initial release.");
    expect(changelogReleaseBody(changelog, "9.9.9")).toBeNull();
  });

  it("отображает типы коммитов без отдельной спецификации в Changed", () => {
    expect(changelogSectionForType("perf")).toBe("Changed");
    expect(changelogSectionForType("test")).toBe("Changed");
    expect(changelogSectionForType("feat")).toBe("Added");
  });
});
