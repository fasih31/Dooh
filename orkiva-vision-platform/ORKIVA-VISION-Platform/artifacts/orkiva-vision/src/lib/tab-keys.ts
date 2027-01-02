import type { KeyboardEvent } from "react";

/**
 * Arrow keys on a row of tabs: left and right (the other way round in Arabic), Home and End. Put it on the element
 * with role="tablist". Only the open tab is a Tab stop, so give the others tabIndex={-1}.
 */
export function onTabKeys(event: KeyboardEvent<HTMLElement>): void {
  const tabs = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
  const at = tabs.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  const forward = document.documentElement.dir === "rtl" ? "ArrowLeft" : "ArrowRight";
  const back = forward === "ArrowLeft" ? "ArrowRight" : "ArrowLeft";
  const next = event.key === forward ? (at + 1) % tabs.length
    : event.key === back ? (at + tabs.length - 1) % tabs.length
    : event.key === "Home" ? 0
    : event.key === "End" ? tabs.length - 1 : -1;
  if (next < 0) return;
  event.preventDefault();
  tabs[next]!.focus();
  tabs[next]!.click();
}
