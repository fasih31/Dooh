let answer: boolean | null = null;

/** Whether this browser can draw the map. Some phones and locked-down computers can't, and then the list takes the whole width. */
export function drawsMaps(): boolean {
  if (answer === null) {
    try { const canvas = document.createElement("canvas"); answer = Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl")); } catch { answer = false; }
  }
  return answer;
}
