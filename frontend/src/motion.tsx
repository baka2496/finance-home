// Every button has a transition (2026-12-24 feedback: "everything appears in an instant").
// - a tap on any button, link or fold-out row makes it dip and spring back (installMotion)
// - whatever the tap opens fades or slides in (the .motion-* classes in index.css); anything else that
//   newly appears, now or in code written later, fades in by itself (fadeInNew)
// - whatever it closes fades out: React removes the real element at once, so a lifeless copy plays the exit
// Without Element.animate (old browsers, tests) everything still works, only without the movement.
import {
  Component,
  createElement,
  createRef,
  type HTMLAttributes,
  type ReactNode,
  type Ref,
  type RefObject,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from "react";
import { flushSync } from "react-dom";

const PRESS_MS = 240;
const ENTER_MS = 260;
const LEAVE_MS = 190;
const EASE = "cubic-bezier(.2, .8, .2, 1)";

const canAnimate = (node: Element | null | undefined): node is HTMLElement =>
  node instanceof HTMLElement && typeof node.animate === "function";

/** The phone's "reduce motion" setting: keep the fades, drop the movement. */
const calm = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function whenDone(animation: Animation, ms: number, done: () => void) {
  let ran = false;
  const once = () => { if (!ran) { ran = true; done(); } };
  animation.onfinish = once;
  animation.oncancel = once;
  window.setTimeout(once, ms + 400); // a hidden tab may never report the end
}

/* ---------- leaving ---------- */

const NOT_ON_A_COPY = ["id", "name", "role", "aria-modal", "aria-live", "aria-labelledby", "data-picker-popover"];

/** A copy only plays the exit: it cannot be tapped, focused, read out, submitted or found by the page's code. */
function silence(copy: HTMLElement) {
  copy.inert = true;
  copy.setAttribute("aria-hidden", "true");
  copy.setAttribute("data-motion-copy", "");
  for (const element of [copy, ...copy.querySelectorAll("*")]) {
    if (element instanceof SVGElement) continue; // chart gradients are found by id
    NOT_ON_A_COPY.forEach((name) => element.removeAttribute(name));
  }
}

/** Call from a layout-effect cleanup, while `node` is still on the page. */
function leaveCopy(node: HTMLElement, leave: (copy: HTMLElement) => Animation) {
  if (!canAnimate(node) || !node.isConnected) return;
  const parent = node.parentNode;
  const next = node.nextSibling;
  const copy = node.cloneNode(true) as HTMLElement;
  const scrolled = [node, ...node.querySelectorAll("*")].flatMap((element, index) => (element.scrollTop ? [[index, element.scrollTop]] : []));
  silence(copy);
  queueMicrotask(() => {
    // Still there: React only re-ran the effect. Parent gone: the whole page is being replaced.
    if (node.isConnected || !parent?.isConnected) return;
    parent.insertBefore(copy, next?.parentNode === parent ? next : null);
    const parts = [copy, ...copy.querySelectorAll("*")];
    scrolled.forEach(([index, top]) => { parts[index].scrollTop = top; });
    whenDone(leave(copy), LEAVE_MS, () => copy.remove());
  });
}

const fadeOut = (node: HTMLElement) => node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: LEAVE_MS, easing: "ease-out", fill: "forwards" });

/** Fades the dimmed background and lets the panel in it sink away. */
function sinkOut(copy: HTMLElement) {
  const panel = copy.firstElementChild;
  if (canAnimate(panel) && !calm()) panel.animate([{ translate: "0 0" }, { translate: "0 28px" }], { duration: LEAVE_MS, easing: "ease-in", fill: "forwards" });
  return fadeOut(copy);
}

function dropOut(copy: HTMLElement) {
  if (!calm()) copy.animate([{ translate: "0 0" }, { translate: "0 -8px" }], { duration: LEAVE_MS, easing: "ease-in", fill: "forwards" });
  return fadeOut(copy);
}

/* ---------- height ---------- */

const FLAT = { height: "0px", marginTop: "0px", marginBottom: "0px", paddingTop: "0px", paddingBottom: "0px", borderTopWidth: "0px", borderBottomWidth: "0px", opacity: 0 };

function fullSize(node: HTMLElement) {
  const { marginTop, marginBottom, paddingTop, paddingBottom, borderTopWidth, borderBottomWidth } = getComputedStyle(node);
  return { height: `${node.offsetHeight}px`, marginTop, marginBottom, paddingTop, paddingBottom, borderTopWidth, borderBottomWidth, opacity: 1 };
}

const clippedBy = new WeakMap<HTMLElement, Animation>();

/** Hides what sticks out while the height changes. A newer animation on the same node takes over the clip. */
function clipped(node: HTMLElement, animation: Animation, ms: number, done?: () => void) {
  clippedBy.set(node, animation);
  node.setAttribute("data-motion-clip", "");
  whenDone(animation, ms, () => {
    if (clippedBy.get(node) === animation) node.removeAttribute("data-motion-clip");
    done?.();
  });
  return animation;
}

function growIn(node: HTMLElement) {
  if (!canAnimate(node)) return;
  const frames = calm() ? [{ opacity: 0 }, { opacity: 1 }] : [FLAT, fullSize(node)];
  clipped(node, node.animate(frames, { duration: ENTER_MS, easing: EASE }), ENTER_MS);
}

function shrinkOut(node: HTMLElement) {
  if (calm()) return fadeOut(node);
  const animation = node.animate([fullSize(node), FLAT], { duration: LEAVE_MS, easing: "ease-out", fill: "forwards" });
  node.setAttribute("data-motion-clip", "");
  return animation;
}

/* ---------- components ---------- */

const LEAVE = { fade: fadeOut, sheet: sinkOut, drop: dropOut, grow: shrinkOut, row: shrinkOut };

type AppearProps = HTMLAttributes<HTMLElement> & {
  /**
   * fade: only fades. sheet: dimmed background whose first child rises. drop: a list under its field.
   * grow: a block that pushes the page down. row: a list row; folds away when deleted.
   */
  motion: keyof typeof LEAVE;
  as?: "div" | "section" | "li" | "button" | "form";
  ref?: Ref<HTMLElement>;
  type?: "button";
};

/** Render it conditionally (`{open && <Appear …>}`): it comes in and goes out with a transition. */
export function Appear({ motion, as = "div", className, ref, ...props }: AppearProps) {
  const node = useRef<HTMLElement>(null);
  useImperativeHandle(ref, () => node.current!, []);
  useLayoutEffect(() => {
    const element = node.current;
    if (!element) return;
    if (motion === "grow") growIn(element);
    return () => leaveCopy(element, LEAVE[motion]);
  }, [motion]);
  const enter = motion === "grow" ? "" : motion === "drop" ? "motion-drop" : "motion-fade";
  return createElement(as, { ...props, ref: node, className: [enter, className].filter(Boolean).join(" ") || undefined });
}

type SwapProps = Omit<HTMLAttributes<HTMLDivElement>, "id"> & {
  /** What is being shown. When it changes, the new content comes in with a transition. */
  id: string | number;
  children: ReactNode;
  /** Slide in from this side (months, pages). Default: from below. */
  from?: "left" | "right";
  /** Also glide from the old height to the new one. For small boxes: dialogs, calendars. */
  resize?: boolean;
};

/** Content that is replaced in place: tabs, months, steps of a form. Nothing inside is remounted. */
export class Swap extends Component<SwapProps> {
  private node = createRef<HTMLDivElement>();

  getSnapshotBeforeUpdate(previous: SwapProps) {
    return previous.id !== this.props.id && this.props.resize ? this.node.current?.offsetHeight ?? null : null;
  }

  componentDidUpdate(previous: SwapProps, _state: unknown, oldHeight: number | null) {
    const node = this.node.current;
    if (previous.id === this.props.id || !canAnimate(node)) return;
    const shift = this.props.from === "left" ? "-24px 0" : this.props.from === "right" ? "24px 0" : "0 10px";
    node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ENTER_MS, easing: "ease-out" });
    if (calm()) return;
    node.animate([{ translate: shift }, { translate: "0 0" }], { duration: ENTER_MS, easing: EASE });
    if (oldHeight !== null && oldHeight !== node.offsetHeight) {
      clipped(node, node.animate([{ height: `${oldHeight}px` }, { height: `${node.offsetHeight}px` }], { duration: ENTER_MS, easing: EASE }), ENTER_MS);
    }
  }

  render() {
    const { id: _id, from: _from, resize: _resize, children, ...props } = this.props;
    return <div {...props} ref={this.node}>{children}</div>;
  }
}

/** For a block that stays on the page and is hidden with a class: unfold and fold it when `open` changes. */
export function useFold(ref: RefObject<HTMLElement | null>, open: boolean) {
  const shown = useRef(open);
  const running = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (shown.current === open || !canAnimate(node)) return;
    shown.current = open;
    running.current?.cancel();
    if (open) {
      node.style.display = "";
      const animation = node.animate(calm() ? [{ opacity: 0 }, { opacity: 1 }] : [FLAT, fullSize(node)], { duration: ENTER_MS, easing: EASE });
      running.current = clipped(node, animation, ENTER_MS);
      return;
    }
    node.style.display = "block"; // the class already hides it; keep it visible until it has folded
    const animation = node.animate(calm() ? [{ opacity: 1 }, { opacity: 0 }] : [fullSize(node), FLAT], { duration: LEAVE_MS, easing: "ease-out", fill: "forwards" });
    running.current = clipped(node, animation, LEAVE_MS, () => {
      if (running.current !== animation) return;
      node.style.display = "";
      animation.cancel();
    });
  }, [open, ref]);
}

/* ---------- <details> ---------- */

const folding = new WeakMap<HTMLDetailsElement, Animation>();

const contentOf = (details: HTMLDetailsElement) => [...details.children].filter((child) => child.tagName !== "SUMMARY" && canAnimate(child)) as HTMLElement[];

/** For a row opened from elsewhere on the page: its content fades in. */
export function fadeInContent(details: HTMLDetailsElement) {
  contentOf(details).forEach((child) => child.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ENTER_MS, easing: "ease-out" }));
}

/** Opens or closes a fold-out row with a transition. */
function setFold(details: HTMLDetailsElement, open: boolean) {
  const summary = details.querySelector<HTMLElement>(":scope > summary");
  if (!canAnimate(details) || !summary || calm()) {
    details.open = open;
    if (open) fadeInContent(details);
    return;
  }
  const from = details.offsetHeight;
  folding.get(details)?.cancel();
  if (open) details.open = true;
  details.toggleAttribute("data-folding-shut", !open); // the arrow turns back right away
  const style = getComputedStyle(details);
  const closed = summary.offsetHeight + [style.paddingTop, style.paddingBottom, style.borderTopWidth, style.borderBottomWidth].reduce((sum, value) => sum + (parseFloat(value) || 0), 0);
  const duration = open ? ENTER_MS : LEAVE_MS;
  const animation = details.animate([{ height: `${from}px` }, { height: `${open ? details.offsetHeight : closed}px` }], { duration, easing: open ? EASE : "ease-out" });
  contentOf(details).forEach((child) => child.animate([{ opacity: open ? 0 : 1 }, { opacity: open ? 1 : 0 }], { duration, easing: "ease-out" }));
  folding.set(details, animation);
  clipped(details, animation, duration, () => {
    if (folding.get(details) !== animation) return;
    folding.delete(details);
    if (!open) details.open = false;
    details.removeAttribute("data-folding-shut");
  });
}

/* ---------- every button ---------- */

const PRESSABLE = 'button, summary, a[href], [role="button"], label[data-press]';

function press(target: HTMLElement) {
  if (!canAnimate(target) || target.closest("[data-no-press]")) return;
  // About 4px on each side whatever the size, so a wide row does not jump.
  const scale = 1 - Math.min(0.1, 8 / Math.max(target.offsetWidth, target.offsetHeight, 1));
  target.animate(
    calm() ? [{ opacity: 1 }, { opacity: 0.6 }, { opacity: 1 }] : [{ scale: 1 }, { scale, offset: 0.35 }, { scale: 1 }],
    { duration: PRESS_MS, easing: "ease-out" },
  );
}

const pressableAt = (event: MouseEvent) => (event.target instanceof Element ? event.target.closest<HTMLElement>(PRESSABLE) : null);

function onAnyClick(event: MouseEvent) {
  const target = pressableAt(event);
  if (target) press(target);
}

function onRowClick(event: MouseEvent) {
  // A button or link inside the row does its own job; only the row itself folds.
  const summary = pressableAt(event);
  const details = summary?.tagName === "SUMMARY" ? summary.parentElement : null;
  if (!(details instanceof HTMLDetailsElement) || event.defaultPrevented || !canAnimate(details)) return;
  if ((event.target as Element).closest("input, select, textarea, label")) return;
  event.preventDefault();
  setFold(details, !details.open || details.hasAttribute("data-folding-shut"));
}

/**
 * Fades in whatever was just put on the page, unless it or something around it has just started to move.
 * Something in the second half of its own fade is nearly solid, so what loads into it by then needs its own.
 * Runs before it is painted.
 */
function fadeInNew(changes: MutationRecord[]) {
  const moving = new Map<Element, boolean>();
  const isMoving = (node: Element | null): boolean => {
    if (!node || node === document.body) return false;
    if (!moving.has(node)) moving.set(node, node.getAnimations().some((item) => !(Number(item.currentTime) > ENTER_MS / 2)) || isMoving(node.parentElement));
    return moving.get(node)!;
  };
  for (const { addedNodes } of changes) {
    for (const node of addedNodes) {
      if (!(node instanceof HTMLElement) || !canAnimate(node) || !node.isConnected || node.closest("[data-motion-copy]") || isMoving(node)) continue;
      node.animate([{ opacity: 0 }, {}], { duration: ENTER_MS, easing: "ease-out" });
    }
  }
}

/** One set of listeners for the whole app, so a button added later has its transition too. */
export function installMotion() {
  document.addEventListener("click", onAnyClick, true); // first in line: a handler may stop the event on its way
  document.addEventListener("click", onRowClick);
  const observer = new MutationObserver(fadeInNew);
  if (typeof Element.prototype.getAnimations === "function") observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    document.removeEventListener("click", onAnyClick, true);
    document.removeEventListener("click", onRowClick);
    observer.disconnect();
  };
}

/** Cross-fades the whole screen around a change such as light → dark. */
export function withScreenFade(change: () => void) {
  if (typeof document.startViewTransition !== "function") {
    change();
    return;
  }
  document.startViewTransition(() => flushSync(change));
}
