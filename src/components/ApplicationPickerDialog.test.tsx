import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsProvider } from "@/settings/SettingsProvider";
import { ApplicationPickerDialog } from "./ApplicationPickerDialog";

const { deps } = vi.hoisted(() => ({
  deps: {
    list: vi.fn(),
    open: vi.fn(),
  },
}));

const onError = vi.fn();
const onClose = vi.fn();

function renderDialog(): ReturnType<typeof render> {
  return render(
    <SettingsProvider>
      <ApplicationPickerDialog
        targetPath="/tmp/report.txt"
        targetName="report.txt"
        onError={onError}
        onClose={onClose}
        deps={deps}
      />
    </SettingsProvider>,
  );
}

describe("ApplicationPickerDialog", () => {
  beforeEach(() => {
    deps.list.mockReset();
    deps.open.mockReset();
    onError.mockClear();
    onClose.mockClear();
  });

  it("показывает приложения и фильтрует по названию", async () => {
    deps.list.mockResolvedValueOnce([
      { id: "editor", name: "Текстовый редактор", icon: "data:image/png;base64,UE5H" },
      { id: "browser", name: "Web Browser" },
    ]);
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByTestId("application-picker-item-editor")).toBeInTheDocument();
    expect(screen.getByTestId("application-picker-icon-editor")).toHaveAttribute(
      "src",
      "data:image/png;base64,UE5H",
    );
    expect(screen.getByTestId("application-picker-fallback-browser")).toBeInTheDocument();
    expect(screen.getByTestId("application-picker-item-browser")).toBeInTheDocument();
    await user.type(screen.getByTestId("application-picker-search"), "web");
    expect(screen.queryByTestId("application-picker-item-editor")).not.toBeInTheDocument();
    expect(screen.getByTestId("application-picker-item-browser")).toBeInTheDocument();
  });

  it("запускает выбранное приложение и закрывает диалог", async () => {
    deps.list.mockResolvedValueOnce([{ id: "editor", name: "Text Editor" }]);
    deps.open.mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    renderDialog();
    await user.click(await screen.findByTestId("application-picker-item-editor"));

    expect(deps.open).toHaveBeenCalledWith("/tmp/report.txt", "editor");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it("сообщает, если реестр недоступен", async () => {
    deps.list.mockRejectedValueOnce(new Error("registry failed"));
    renderDialog();
    expect(await screen.findByTestId("application-picker-error")).toBeInTheDocument();
    expect(onError).not.toHaveBeenCalled();
  });
});
