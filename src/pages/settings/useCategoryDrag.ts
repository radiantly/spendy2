import { useRef, useState, type PointerEvent } from "react";

/** A category being moved, by a drag or from the keyboard. */
export type Drag = {
  /** The category's. */
  name: string;
  /**
   * Where it'd go if let go now: under a category (its name), to the top
   * level (null), or nowhere (undefined).
   */
  target: string | null | undefined;
  /** Where the pointer is in the window, for a drag by pointer. */
  point: { x: number; y: number } | null;
};

/** The attribute of an element a category can be dropped on, to go under the category it names. */
export const DROP_ON = "data-drop-on";
/** The attribute of an element a category can be dropped on to go to the top level. */
export const DROP_TOP = "data-drop-top";

/** How far the pointer moves, in px, before a press is a drag rather than a press. */
const SLOP = 4;

type Options = {
  /** Whether `name` can be dropped on `target` (null: the top level). */
  canDrop: (name: string, target: string | null) => boolean;
  onDrop: (name: string, target: string | null) => void;
};

/**
 * Moving categories by dragging them onto where they go: the elements
 * marked `DROP_ON` and `DROP_TOP`. An element given `handleProps` drags its
 * category, by mouse, pen or touch. The same move can be made from the
 * keyboard, with `pickUp`, `aim` and `drop`.
 */
export function useCategoryDrag({ canDrop, onDrop }: Options) {
  const [drag, setDrag] = useState<Drag | null>(null);
  // The press a drag could start from, and whether it has.
  const pressRef = useRef<{ x: number; y: number; dragged: boolean } | null>(null);

  /** The nearest thing at the point that `name` can be dropped on, from the innermost out. */
  function targetAt(name: string, x: number, y: number) {
    const selector = `[${DROP_ON}],[${DROP_TOP}]`;
    let zone = document.elementFromPoint(x, y)?.closest(selector);
    while (zone) {
      const target = zone.getAttribute(DROP_ON);
      if (canDrop(name, target)) return target;
      zone = zone.parentElement?.closest(selector);
    }
    return undefined;
  }

  const handleProps = (name: string) => ({
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.button !== 0) return;
      pressRef.current = { x: event.clientX, y: event.clientY, dragged: false };
      // The drag carries on wherever the pointer goes.
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const press = pressRef.current;
      if (!press) return;
      const { clientX: x, clientY: y } = event;
      if (!press.dragged && Math.hypot(x - press.x, y - press.y) < SLOP) return;
      press.dragged = true;
      setDrag({ name, target: targetAt(name, x, y), point: { x, y } });
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      const press = pressRef.current;
      pressRef.current = null;
      if (!press?.dragged) return;
      setDrag(null);
      const target = targetAt(name, event.clientX, event.clientY);
      if (target !== undefined) onDrop(name, target);
    },
    onPointerCancel() {
      pressRef.current = null;
      setDrag(null);
    },
    // A touch on it drags it, rather than scrolling.
    style: { touchAction: "none" },
  });

  return {
    drag,
    handleProps,
    /** Starts moving `name` from the keyboard, aimed nowhere yet. */
    pickUp: (name: string) => setDrag({ name, target: undefined, point: null }),
    aim: (target: string | null) => setDrag((current) => current && { ...current, target }),
    /** Puts what's being moved where it's aimed, if anywhere. */
    drop() {
      if (drag && drag.target !== undefined) onDrop(drag.name, drag.target);
      setDrag(null);
    },
    cancel: () => setDrag(null),
  };
}
