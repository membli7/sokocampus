"use client";

import { useId, useState } from "react";
import { Button } from "@soko/ui";

export function canonicalCourse(value) {
  return value.replace(/[- ]/, "").toUpperCase();
}

export function CourseField({ label, value, onChange, disabled, publicLabel = false }) {
  const hint = useId();
  return (
    <label>
      {label}
      <input
        type="text"
        aria-label={label}
        aria-describedby={hint}
        placeholder="e.g. CSC 101"
        value={value}
        disabled={disabled}
        maxLength={14}
        autoComplete="off"
        spellCheck={false}
        pattern="[A-Za-z]{2,8}(?: |-)?[0-9]{1,4}[A-Za-z]?"
        title="Use 2–8 letters, 1–4 digits and an optional final letter, like CSC 101 or MATH-200A."
        onChange={(e) => onChange(e.target.value)}
      />
      <small id={hint}>
        {publicLabel ? "Public label. Never enter your student ID. " : ""}Use 2–8 letters, 1–4
        digits and an optional final letter.
      </small>
    </label>
  );
}

export function CourseFilter({ course, apply, busy }) {
  const [input, edit] = useState(course);
  return (
    <form
      className="courseFilter"
      onSubmit={(e) => {
        e.preventDefault();
        const code = canonicalCourse(input);
        edit(code);
        apply(code);
      }}
    >
      <CourseField label="Filter by course" value={input} onChange={edit} disabled={busy} />
      <div className="hubRow">
        <Button disabled={busy || !input}>Apply course</Button>
        {course && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              edit("");
              apply("");
            }}
          >
            Clear {course}
          </button>
        )}
      </div>
    </form>
  );
}
