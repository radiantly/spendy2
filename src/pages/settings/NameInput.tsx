import { useState } from "react";

type NameInputProps = {
  /** The category's name, which the field starts with. */
  name: string;
  label: string;
  /**
   * Renames it to what the field has, or returns why it can't be. `how`:
   * by Enter, the field keeping focus, or by leaving the field.
   */
  onRename: (to: string, how: "enter" | "leave") => string | null;
};

/**
 * A field that renames a category, which looks like the name it edits, as
 * wide as it, until it's hovered or focused. Enter keeps the name, and shows
 * why if it can't be kept; Escape puts back the one it had. Leaving the field
 * keeps the name too, or puts the old one back if it can't be.
 */
function NameInput({ name, label, onRename }: NameInputProps) {
  const [text, setText] = useState(name);
  const [error, setError] = useState<string | null>(null);

  function keep(how: "enter" | "leave") {
    const wanted = text.trim();
    const problem = wanted === name ? null : onRename(wanted, how);
    setError(problem);
    if (problem === null) setText(wanted);
    return problem === null;
  }

  function cancel() {
    setText(name);
    setError(null);
  }

  return (
    <div className="min-w-0">
      <input
        value={text}
        aria-label={label}
        aria-invalid={error !== null || undefined}
        onChange={(event) => {
          setText(event.target.value);
          setError(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") keep("enter");
          else if (event.key === "Escape") {
            // Only the edit's: a dialog the field is in stays open.
            event.preventDefault();
            cancel();
          }
        }}
        onBlur={() => keep("leave") || cancel()}
        // Its font is its row's. Empty, still wide enough to press.
        className="max-w-full min-w-8 [field-sizing:content] rounded-md border border-transparent bg-transparent px-2 py-1 font-[inherit] text-ink hover:bg-field focus:bg-field focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-danger"
      />
      {error !== null && (
        <p role="alert" className="mt-1 px-2 text-xs font-normal text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export default NameInput;
