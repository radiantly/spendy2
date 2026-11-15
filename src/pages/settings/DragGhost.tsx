import type { Drag } from "./useCategoryDrag.ts";

/** The name of the category being dragged, following the pointer. */
function DragGhost({ drag }: { drag: Drag | null }) {
  if (!drag?.point) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed z-10 rounded-full border border-line bg-surface px-3 py-1 text-sm font-medium shadow-lg"
      style={{ left: drag.point.x + 12, top: drag.point.y + 12 }}
    >
      {drag.name}
    </div>
  );
}

export default DragGhost;
