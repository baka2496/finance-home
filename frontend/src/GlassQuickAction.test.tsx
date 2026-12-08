// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import GlassQuickAction from "./GlassQuickAction";

afterEach(cleanup);

it("falls back to the plain frosted button when the glass cannot draw (no 2D canvas)", () => {
  const onClick = vi.fn();
  const onRenderer = vi.fn();
  render(
    <GlassQuickAction fallback={<div data-testid="frosted"><button onClick={onClick}>新增交易</button></div>} onRenderer={onRenderer}>
      <button onClick={onClick}>新增交易</button>
    </GlassQuickAction>,
  );
  expect(screen.getByTestId("frosted")).toBeTruthy();
  screen.getByRole("button", { name: "新增交易" }).click();
  expect(onClick).toHaveBeenCalledOnce();
});
