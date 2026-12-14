import { Slot } from "@radix-ui/react-slot";
import type { ComponentProps } from "react";
export function Button({
  asChild = false,
  ...props
}: ComponentProps<"button"> & { asChild?: boolean }) {
  const Control = asChild ? Slot : "button";
  return <Control className="action" {...props} />;
}
export function Wordmark() {
  return (
    <div className="brand">
      <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
        <rect width="36" height="36" rx="10" fill="currentColor" />
        <path
          d="M7 15h22l-3 12H10z M12 15l5-7m7 7-5-7m-4 12 1 3m5-3-1 3"
          stroke="white"
          fill="none"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
      SokoCampus
    </div>
  );
}
export * from "./components";
