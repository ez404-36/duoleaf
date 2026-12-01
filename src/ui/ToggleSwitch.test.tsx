import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToggleSwitch } from "./ToggleSwitch";

describe("ToggleSwitch", () => {
  it("рендерит подпись и отражает checked", () => {
    render(
      <ToggleSwitch checked={true} onChange={vi.fn()} label="Показать скрытые" testId="t" />,
    );
    expect(screen.getByTestId("t")).toHaveTextContent("Показать скрытые");
    expect(screen.getByTestId("t-input")).toBeChecked();
  });

  it("checked=false — input не отмечен", () => {
    render(<ToggleSwitch checked={false} onChange={vi.fn()} label="X" testId="t" />);
    expect(screen.getByTestId("t-input")).not.toBeChecked();
  });

  it("hideLabel сохраняет доступное имя и убирает видимую подпись", () => {
    render(
      <ToggleSwitch
        checked={false}
        onChange={vi.fn()}
        label="Запустить канал"
        hideLabel
        testId="t"
      />,
    );
    expect(screen.queryByText("Запустить канал")).not.toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Запустить канал" })).toBeInTheDocument();
  });

  it("клик вызывает onChange с инвертированным значением", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ToggleSwitch checked={false} onChange={onChange} label="X" testId="t" />);
    await user.click(screen.getByTestId("t-input"));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("имеет role=switch с корректным aria-checked", () => {
    render(<ToggleSwitch checked={true} onChange={vi.fn()} label="X" testId="t" />);
    expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "true");
  });

  it("disabled не вызывает onChange", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ToggleSwitch checked={false} onChange={onChange} label="X" disabled testId="t" />);
    await user.click(screen.getByTestId("t-input"));
    expect(onChange).not.toHaveBeenCalled();
  });
});
