import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Select } from "./Select";

const OPTIONS = [
  { value: "ru", label: "Русский" },
  { value: "en", label: "English" },
] as const;

describe("Select", () => {
  it("триггер показывает подпись текущего значения; список закрыт по умолчанию", () => {
    render(
      <Select value="ru" options={OPTIONS} onChange={vi.fn()} ariaLabel="Язык" testId="lang" />,
    );
    expect(screen.getByTestId("lang-trigger")).toHaveTextContent("Русский");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("клик по триггеру открывает список опций", async () => {
    const user = userEvent.setup();
    render(
      <Select value="ru" options={OPTIONS} onChange={vi.fn()} ariaLabel="Язык" testId="lang" />,
    );
    await user.click(screen.getByTestId("lang-trigger"));
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(screen.getByTestId("lang-option-ru")).toHaveTextContent("Русский");
    expect(screen.getByTestId("lang-option-en")).toHaveTextContent("English");
  });

  it("текущее значение помечено aria-selected", async () => {
    const user = userEvent.setup();
    render(
      <Select value="en" options={OPTIONS} onChange={vi.fn()} ariaLabel="Язык" testId="lang" />,
    );
    await user.click(screen.getByTestId("lang-trigger"));
    expect(screen.getByTestId("lang-option-en")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("lang-option-ru")).toHaveAttribute("aria-selected", "false");
  });

  it("клик по опции вызывает onChange и закрывает список", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Select value="ru" options={OPTIONS} onChange={onChange} ariaLabel="Язык" testId="lang" />,
    );
    await user.click(screen.getByTestId("lang-trigger"));
    await user.click(screen.getByTestId("lang-option-en"));
    expect(onChange).toHaveBeenCalledWith("en");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("Escape закрывает список", async () => {
    const user = userEvent.setup();
    render(
      <Select value="ru" options={OPTIONS} onChange={vi.fn()} ariaLabel="Язык" testId="lang" />,
    );
    await user.click(screen.getByTestId("lang-trigger"));
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("клик вне списка закрывает его", async () => {
    const user = userEvent.setup();
    render(
      <div>
        <Select value="ru" options={OPTIONS} onChange={vi.fn()} ariaLabel="Язык" testId="lang" />
        <button type="button" data-testid="outside">
          вне
        </button>
      </div>,
    );
    await user.click(screen.getByTestId("lang-trigger"));
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await user.click(screen.getByTestId("outside"));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("без совпадения value в options подпись пустая (не падает)", () => {
    render(
      <Select
        value="fr"
        options={OPTIONS}
        onChange={vi.fn()}
        ariaLabel="Язык"
        testId="lang"
      />,
    );
    expect(screen.getByTestId("lang-trigger")).not.toHaveTextContent("Русский");
    expect(screen.getByTestId("lang-trigger")).not.toHaveTextContent("English");
  });
});
