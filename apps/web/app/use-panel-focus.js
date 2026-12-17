"use client";
import { useCallback, useLayoutEffect, useRef } from "react";

// Move focus when React commits the new controls, before a user can start typing.
export function usePanelFocus(panel, selector) {
  const requested = useRef(false);
  useLayoutEffect(() => {
    if (!requested.current) return;
    requested.current = false;
    panel.current?.querySelector(selector)?.focus();
  });
  return useCallback(() => {
    requested.current = true;
  }, []);
}
