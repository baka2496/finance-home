// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { Button, DateInput, Dialog, Field, Input, MonthInput, Select } from "./ui";

afterEach(cleanup);

function DialogHarness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>開啟</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="測試表單" description="說明文字">
        <Input aria-label="第一個欄位" />
        <Button>儲存</Button>
      </Dialog>
    </>
  );
}

describe("Dialog accessibility", () => {
  it("exposes dialog semantics, locks scrolling and closes with Escape", async () => {
    const user = userEvent.setup();
    render(<DialogHarness />);
    const opener = screen.getByRole("button", { name: "開啟" });
    await user.click(opener);

    expect(screen.getByRole("dialog", { name: "測試表單" })).toBeTruthy();
    expect(document.body.style.overflow).toBe("hidden");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("");
    expect(document.activeElement).toBe(opener);
  });
});

describe("custom date pickers", () => {
  it("closes only the calendar with Escape and preserves the surrounding draft", async () => {
    const user = userEvent.setup();
    function Harness() {
      const [open, setOpen] = useState(true);
      return <Dialog open={open} onClose={() => setOpen(false)} title="更新餘額">
        <Input aria-label="餘額" defaultValue="1200" />
        <DateInput defaultValue="2026-08-18" />
      </Dialog>;
    }
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "選擇日期" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "選擇日期" })).toBeNull();
    expect((screen.getByRole("textbox", { name: "餘額" }) as HTMLInputElement).value).toBe("1200");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "選擇日期" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("selects a date from the calendar and updates the submitted value", async () => {
    const user = userEvent.setup();
    render(
      <form data-testid="form">
        <DateInput name="snapshot_date" defaultValue="2026-08-18" />
      </form>,
    );

    await user.click(screen.getByRole("button", { name: "選擇日期" }));
    expect(screen.getByRole("dialog", { name: "選擇日期" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "2026年8月25日" }));

    expect(screen.queryByRole("dialog", { name: "選擇日期" })).toBeNull();
    expect(new FormData(screen.getByTestId("form") as HTMLFormElement).get("snapshot_date")).toBe("2026-08-25");
    expect(screen.getByText("2026年8月25日")).toBeTruthy();
  });

  it("uses a twelve-month panel instead of the browser month input", async () => {
    const user = userEvent.setup();

    function Harness() {
      const [month, setMonth] = useState("2026-07");
      return <MonthInput value={month} onChange={(event) => setMonth(event.target.value)} />;
    }

    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "選擇月份" }));
    expect(screen.getByRole("dialog", { name: "選擇月份" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "8月" }));
    expect(screen.getByText("2026年8月")).toBeTruthy();
  });
});

describe("typing a year in the calendar", () => {
  it.each([["date", DateInput, "2026-12-24"], ["month", MonthInput, "2026-12"]] as const)("keeps the cursor in the year field after every digit (%s)", async (_kind, Picker, value) => {
    const user = userEvent.setup();
    render(<Picker aria-label="picker" defaultValue={value} />);
    await user.click(screen.getByRole("button", { name: /picker/ }));
    const year = screen.getByLabelText<HTMLInputElement>("跳至年份");
    await user.tripleClick(year);
    await user.keyboard("2025");
    expect(document.activeElement).toBe(year);
    expect(year.value).toBe("2025");
  });
});

/** iPhones (and Chrome until 2026) press a label's field even when the tapped option has just gone from the page. */
function pressLikeAnIphone(container: HTMLElement) {
  container.addEventListener("click", (event) => {
    const label = event.composedPath().find((node) => node instanceof HTMLLabelElement) as HTMLLabelElement | undefined;
    const target = event.target as Element;
    setTimeout(() => { // React has taken the tapped option off the page by now
      if (!label?.control || event.defaultPrevented || label.control.contains(target)) return;
      if (label.contains(target) && target.closest("button, input, select, a")) return;
      label.control.click();
    });
  });
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("drop-down menus (2027-01-02: the category menu stayed open after choosing)", () => {
  function CategoryForm({ onSubmit = () => undefined }: { onSubmit?: () => void }) {
    const [open, setOpen] = useState(true);
    const [value, setValue] = useState("");
    return <Dialog open={open} onClose={() => setOpen(false)} title="變更分類">
      <form onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
        <p>超市採買</p>
        <Field label="分類"><Select required value={value} onChange={(event) => setValue(event.target.value)}>
          <option value="">清除分類</option><option value="1">餐飲</option><option value="2">交通</option>
        </Select></Field>
        <Field label="帳戶"><Select defaultValue="a"><option value="a">現金</option><option value="b">銀行</option></Select></Field>
        <Field label="日期"><DateInput defaultValue="2027-01-02" /></Field>
        <Field label="摘要"><Input /></Field>
        <button type="submit">儲存</button>
      </form>
    </Dialog>;
  }
  const menu = () => screen.queryByRole("listbox");
  const button = (text: string) => screen.getAllByRole("button").find((item) => item.textContent === text)!;

  it("closes as soon as an option is tapped, also on iPhones", async () => {
    render(<CategoryForm />);
    pressLikeAnIphone(document.body);
    const user = userEvent.setup();
    await user.click(button("清除分類"));
    expect(menu()).toBeTruthy();
    await user.click(within(menu()!).getByRole("option", { name: "交通" }));
    await settle();
    expect(menu()).toBeNull();
    expect(button("交通")).toBeTruthy();
  });

  it("a tap beside a field's name opens nothing; typing fields still take the cursor", async () => {
    render(<CategoryForm />);
    pressLikeAnIphone(document.body);
    const user = userEvent.setup();
    await user.click(button("清除分類"));
    await user.click(screen.getByText("帳戶"));
    await settle();
    expect(menu()).toBeNull();
    await user.click(screen.getByText("日期"));
    await settle();
    expect(screen.queryByRole("dialog", { name: "選擇日期" })).toBeNull();
    await user.click(screen.getByText("摘要"));
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "摘要" }));
  });

  it("closes on a tap on plain text, for which an iPhone sends no mouse events", async () => {
    render(<CategoryForm />);
    await userEvent.setup().click(button("清除分類"));
    fireEvent.pointerDown(screen.getByText("超市採買"));
    expect(menu()).toBeNull();
  });

  it("Escape closes the menu and keeps the dialog, wherever the focus is", async () => {
    render(<CategoryForm />);
    const user = userEvent.setup();
    await user.click(button("清除分類"));
    (document.activeElement as HTMLElement).blur(); // Safari does not focus a tapped button
    await user.keyboard("{Escape}");
    expect(menu()).toBeNull();
    expect(screen.getByRole("dialog", { name: "變更分類" })).toBeTruthy();
  });

  it("saving with a required menu still empty opens that menu", async () => {
    let saved = 0;
    render(<CategoryForm onSubmit={() => { saved += 1; }} />);
    const user = userEvent.setup();
    await user.click(button("儲存"));
    expect(saved).toBe(0);
    await user.click(within(menu()!).getByRole("option", { name: "餐飲" }));
    await user.click(button("儲存"));
    expect(saved).toBe(1);
  });

  it("closes the calendar on a tap beside it, without a mouse", async () => {
    render(<DateInput aria-label="日期" defaultValue="2027-01-02" />);
    await userEvent.setup().click(screen.getByRole("button", { name: "日期" }));
    fireEvent.click(screen.getByRole("dialog", { name: "選擇日期" }).parentElement!);
    expect(screen.queryByRole("dialog", { name: "選擇日期" })).toBeNull();
  });
});
