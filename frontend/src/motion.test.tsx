// @vitest-environment jsdom
// 2026-12-24 feedback: "every button appears in an instant, I want a transition on all of them".
// These checks keep it that way for buttons and panels added later.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type ReactNode, StrictMode, useRef, useState } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Appear, installMotion, Swap, useFold, withScreenFade } from "./motion";
import { Button, DateInput, Dialog, Select } from "./ui";

type Played = { node: Element; frames: Record<string, unknown>[]; finish: () => void; currentTime?: number };
let played: Played[] = [];
let uninstall = () => {};

/** jsdom has no animations: record what would play and let the test end it. */
beforeEach(() => {
  played = [];
  HTMLElement.prototype.animate = function animate(this: HTMLElement, frames: unknown) {
    const animation = { onfinish: null as (() => void) | null, oncancel: null as (() => void) | null, cancel() { this.oncancel?.(); } };
    played.push({ node: this, frames: frames as Record<string, unknown>[], finish: () => animation.onfinish?.() });
    return animation as unknown as Animation;
  } as unknown as typeof HTMLElement.prototype.animate;
  Element.prototype.getAnimations = function getAnimations(this: Element) { return playedOn(this) as unknown as Animation[]; };
  uninstall = installMotion();
});

afterEach(async () => {
  uninstall();
  cleanup();
  await Promise.resolve(); // copies are put in right after React is done
  document.querySelectorAll("[data-motion-copy]").forEach((copy) => copy.remove());
  delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
  delete (Element.prototype as Partial<Element>).getAnimations;
  vi.unstubAllGlobals();
});

const playedOn = (node: Element) => played.filter((item) => item.node === node);
const copies = () => [...document.querySelectorAll("[data-motion-copy]")];
const finishAll = () => act(() => { played.splice(0).forEach((item) => item.finish()); });
/** Copies and fade-ins start right after React has changed the page: let those run too. */
const click = async (node: Element) => {
  await act(async () => { fireEvent.click(node); });
  await new Promise((resolve) => setTimeout(resolve));
};

/** Shows something and forgets the fade-in of that first showing. */
const show = async (ui: ReactNode) => {
  const view = render(ui);
  await new Promise((resolve) => setTimeout(resolve));
  played = [];
  return view;
};

describe("a tap is answered on every kind of button", () => {
  it("buttons, links and fold-out rows dip and spring back", async () => {
    await show(<>
      <button>plain</button>
      <Button icon={<span />} label="icon" />
      <a href="#x">link</a>
      <details><summary>row</summary>text</details>
    </>);
    for (const node of [screen.getByText("plain"), screen.getByRole("button", { name: "icon" }), screen.getByText("link"), screen.getByText("row")]) {
      await click(node);
      expect(playedOn(node)[0]?.frames.map((frame) => frame.scale), node.textContent ?? "").toEqual([1, expect.any(Number), 1]);
    }
  });

  it("also when the tap lands on the icon inside", async () => {
    render(<Button icon={<svg data-testid="icon" />} label="save" />);
    await click(screen.getByTestId("icon"));
    expect(playedOn(screen.getByRole("button"))).toHaveLength(1);
  });

  it("also when the button keeps the event to itself", async () => {
    render(<button onClick={(event) => event.nativeEvent.stopImmediatePropagation()}>quiet</button>);
    await click(screen.getByText("quiet"));
    expect(playedOn(screen.getByText("quiet"))).toHaveLength(1);
  });

  it("with the phone set to reduce motion it blinks instead of moving", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    render(<button>plain</button>);
    await click(screen.getByText("plain"));
    expect(played[0].frames.every((frame) => frame.scale === undefined && frame.opacity !== undefined)).toBe(true);
  });
});

describe("what opens comes in, what closes goes out", () => {
  function DialogHarness() {
    const [open, setOpen] = useState(false);
    return <>
      <button onClick={() => setOpen(true)}>open</button>
      <Dialog open={open} title="Test" onClose={() => setOpen(false)}>
        <form><input id="amount" name="amount" defaultValue="120" /></form>
      </Dialog>
    </>;
  }

  it("a dialog rises in, and leaves a lifeless copy that fades out and is removed", async () => {
    render(<StrictMode><DialogHarness /></StrictMode>);
    await click(screen.getByText("open"));
    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toContain("motion-sheet");
    expect(dialog.parentElement?.className).toContain("motion-fade");
    expect(dialog.parentElement?.parentElement).toBe(document.body); // not inside a page that is still sliding
    expect(copies()).toHaveLength(0); // opening alone (even React's double run in development) leaves nothing behind

    await click(within(dialog).getByRole("button", { name: "關閉" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    const [copy] = copies() as HTMLElement[];
    expect(copy.getAttribute("aria-hidden")).toBe("true");
    expect(copy.inert).toBe(true);
    expect(copy.querySelector<HTMLInputElement>("input")?.value).toBe("120");
    expect(copy.querySelectorAll("[id], [name], [role]")).toHaveLength(0);
    expect(playedOn(copy)[0].frames.at(-1)).toMatchObject({ opacity: 0 });
    finishAll();
    expect(copies()).toHaveLength(0);
  });

  it("the calendar and the dropdown list do the same, and Escape still reaches the dialog afterwards", async () => {
    render(<><DateInput defaultValue="2026-08-18" /><Select aria-label="acc" defaultValue="a"><option value="a">A</option><option value="b">B</option></Select></>);
    await click(screen.getByRole("button", { name: "選擇日期" }));
    expect(screen.getByRole("dialog").className).toMatch(/motion-(sheet|drop)/);
    await click(screen.getByRole("button", { name: "2026年8月25日" }));
    expect(copies()).toHaveLength(1);
    expect(document.querySelector("[data-picker-popover]")).toBeNull();
    finishAll();

    await click(screen.getByRole("button", { name: "acc" }));
    expect(screen.getByRole("listbox").className).toContain("motion-drop");
    await click(within(screen.getByRole("listbox")).getByRole("option", { name: "B" }));
    expect(copies()).toHaveLength(1);
  });

  it("turning the calendar page slides the new month in from that side", async () => {
    render(<DateInput defaultValue="2026-08-18" />);
    await click(screen.getByRole("button", { name: "選擇日期" }));
    const month = screen.getByRole("button", { name: "2026年8月25日" }).parentElement!;
    await click(screen.getByRole("button", { name: "上一個月" }));
    expect(playedOn(month).some((item) => String(item.frames[0].translate).startsWith("-"))).toBe(true);
  });

  it("a message or panel grows open and folds shut where it stood", async () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return <div data-testid="box"><button onClick={() => setOpen(!open)}>toggle</button>{open && <Appear motion="grow">panel</Appear>}<p>after</p></div>;
    }
    render(<Harness />);
    await click(screen.getByText("toggle"));
    expect(playedOn(screen.getByText("panel"))[0].frames[0]).toMatchObject({ height: "0px", opacity: 0 });
    await click(screen.getByText("toggle"));
    expect([...screen.getByTestId("box").children].map((child) => child.textContent)).toEqual(["toggle", "panel", "after"]);
    finishAll();
    expect(screen.queryByText("panel")).toBeNull();
  });

  it("anything else that newly appears fades in by itself, once, and only its outermost part", async () => {
    function Harness() {
      const [count, setCount] = useState(0);
      return <><button onClick={() => setCount(count + 1)}>more</button>{count > 0 && <section data-testid="new"><p>inside {count}</p></section>}</>;
    }
    await show(<Harness />);
    await click(screen.getByText("more"));
    expect(playedOn(screen.getByTestId("new")).map((item) => item.frames[0])).toEqual([{ opacity: 0 }]);
    expect(playedOn(screen.getByText("inside 1"))).toHaveLength(0);
    await click(screen.getByText("more"));
    expect(playedOn(screen.getByTestId("new"))).toHaveLength(1); // an update is not an appearance
  });

  it("what loads while the page itself fades in joins that fade early on, and gets its own near the end", async () => {
    function Page() {
      const [parts, setParts] = useState(0);
      return <div data-testid="page"><button onClick={() => setParts(parts + 1)}>load</button>{parts > 0 && <p>early</p>}{parts > 1 && <p>late</p>}</div>;
    }
    await show(<Page />);
    const fade: Played = { node: screen.getByTestId("page"), frames: [], finish: () => {}, currentTime: 40 };
    played.push(fade);
    await click(screen.getByText("load"));
    expect(playedOn(screen.getByText("early"))).toHaveLength(0);
    fade.currentTime = 230;
    await click(screen.getByText("load"));
    expect(playedOn(screen.getByText("late"))).toHaveLength(1);
  });

  it("nothing is left behind when the page around it goes away", async () => {
    const view = render(<div><Appear motion="row">row</Appear></div>);
    await act(async () => { view.unmount(); });
    expect(copies()).toHaveLength(0);
  });
});

describe("fold-out rows", () => {
  it("open and close with a transition, and stay open until the closing one has ended", async () => {
    const toggled = vi.fn();
    render(<details data-testid="row" onToggle={toggled}><summary>head<button>inside</button></summary><p>body</p></details>);
    const row = screen.getByTestId("row") as HTMLDetailsElement;
    await click(screen.getByText("head"));
    expect(row.open).toBe(true);
    expect(playedOn(row)).toHaveLength(1);
    finishAll();

    await click(screen.getByText("head"));
    expect(row.open).toBe(true);
    expect(row.hasAttribute("data-folding-shut")).toBe(true);
    finishAll();
    expect(row.open).toBe(false);
    expect(row.hasAttribute("data-folding-shut")).toBe(false);
  });

  it("a second tap while it is closing opens it again", async () => {
    render(<details data-testid="row" open><summary>head</summary><p>body</p></details>);
    const row = screen.getByTestId("row") as HTMLDetailsElement;
    await click(screen.getByText("head"));
    await click(screen.getByText("head"));
    finishAll();
    expect(row.open).toBe(true);
    expect(row.hasAttribute("data-motion-clip")).toBe(false);
  });

  it("a button inside the row does not fold it", async () => {
    render(<details data-testid="row"><summary>head<button>inside</button></summary><p>body</p></details>);
    await click(screen.getByText("inside"));
    expect((screen.getByTestId("row") as HTMLDetailsElement).open).toBe(false);
  });

  it("a settings section hidden by a class folds before it disappears", async () => {
    function Section() {
      const [open, setOpen] = useState(false);
      const ref = useRef<HTMLDivElement>(null);
      useFold(ref, open);
      return <><button onClick={() => setOpen(!open)}>toggle</button><div ref={ref} data-testid="content" className={open ? "block" : "hidden"}>content</div></>;
    }
    await show(<Section />);
    const content = screen.getByTestId("content");
    await click(screen.getByText("toggle"));
    expect(playedOn(content)).toHaveLength(1);
    finishAll();
    await click(screen.getByText("toggle"));
    expect(content.style.display).toBe("block");
    finishAll();
    expect(content.style.display).toBe("");
  });
});

describe("content replaced in place", () => {
  it("plays when the shown thing changes, not on other updates, and keeps what was typed", () => {
    const view = render(<Swap id="a" data-testid="swap"><input /></Swap>);
    const input = view.container.querySelector("input")!;
    input.value = "typed";
    view.rerender(<Swap id="a" data-testid="swap"><input /></Swap>);
    expect(played).toHaveLength(0);
    view.rerender(<Swap id="b" data-testid="swap"><input /></Swap>);
    expect(playedOn(screen.getByTestId("swap")).length).toBeGreaterThan(0);
    expect(view.container.querySelector("input")).toBe(input);
  });

  it("the light/dark switch cross-fades the screen, or just switches where that is unsupported", () => {
    const change = vi.fn();
    withScreenFade(change);
    expect(change).toHaveBeenCalledTimes(1);
    const start = vi.fn((update: () => void) => { update(); });
    Object.assign(document, { startViewTransition: start });
    withScreenFade(change);
    expect(start).toHaveBeenCalledTimes(1);
    expect(change).toHaveBeenCalledTimes(2);
    delete (document as { startViewTransition?: unknown }).startViewTransition;
  });
});

describe("new code cannot bring the instant switch back", () => {
  const files = [__dirname, join(__dirname, "pages")].flatMap((folder) =>
    readdirSync(folder).filter((name) => name.endsWith(".tsx") && !name.includes(".test.")).map((name) => ({ name, source: readFileSync(join(folder, name), "utf8").replaceAll("\r\n", "\n") })));
  const css = readFileSync(join(__dirname, "index.css"), "utf8");

  it("panels and messages shown by a button use Appear, so closing them has a transition too", () => {
    // {somethingOpen && <div …>, {message && (<div …>
    const conditional = /\{[^{}\n]*(?<![.\w])(?:\w*(?:Open|Mode|Message)|open|message|active)\b[^{}\n]*&&\s*\(?\s*<(?:div|section|form|aside|ul|p|button)\b([^>]*)>/g;
    const bare = files.flatMap(({ name, source }) => [...source.matchAll(conditional)]
      .filter(([, attributes]) => !attributes.includes("sr-only"))
      .map((match) => `${name}: ${match[0].replace(/\s+/g, " ").slice(0, 110)}`));
    expect(bare).toEqual([]);
  });

  it("full-screen layers use Appear, so they fade in and out", () => {
    const bare = files.flatMap(({ name, source }) => [...source.matchAll(/<(\w+)([^<>]*?(?:=>[^<>]*?)*)className="[^"]*\bfixed inset-0\b/g)]
      .filter(([, tag]) => tag !== "Appear").map(([, tag]) => `${name}: <${tag}>`));
    expect(bare).toEqual([]);
  });

  it("the app installs the button listener and moves between pages with a transition", () => {
    expect(files.find(({ name }) => name === "main.tsx")!.source).toContain("installMotion();");
    expect(files.find(({ name }) => name === "App.tsx")!.source).toMatch(/key=\{pathname\} className="motion-page"/);
  });

  it("the classes exist and respect the reduce-motion setting", () => {
    for (const name of [".motion-fade", ".motion-page", ".motion-sheet", ".motion-drop", "[data-motion-clip]"]) expect(css).toContain(name);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*:root \{\s*--motion-distance: 0;/);
  });
});
