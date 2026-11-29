"use client";

/**
 * A date field with a Clear button beside it. Phone browsers give no
 * dependable way to empty a native date field once it has a value, so the
 * field carries its own.
 */
export function DateField({
  id,
  name,
  value,
  onChange,
}: {
  id: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="datefield">
      <input
        id={id}
        name={name}
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <button className="btn ghost" type="button" onClick={() => onChange("")}>
        Clear
      </button>
    </div>
  );
}
