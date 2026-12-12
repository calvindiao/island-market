import { useEffect, useEffectEvent, useState, type RefObject } from "react";

// Both the tray and the mobile quick-roll button keep the original pointer
// captured while the canvas moves out of the panel and into the full viewport.
export function useDiceGrip(
  pad: RefObject<HTMLButtonElement | null>, shortcut: HTMLButtonElement | null | undefined,
  enabled: boolean, syncKey: number | string,
  move: (dx: number, dy: number, vx: number, vy: number) => void,
  release: (commit: boolean, shaken: boolean) => void,
) {
  const [pressed, setPressed] = useState(false);
  const [shaking, setShaking] = useState(false);
  const onMove = useEffectEvent(move);
  const onRelease = useEffectEvent(release);
  useEffect(() => {
    if (!enabled || !pad.current) return;
    const buttons = shortcut ? [pad.current, shortcut] : [pad.current];
    let grip: { button: HTMLButtonElement; id: number; x: number; y: number; lastX: number; lastY: number; time: number } | null = null;
    let delay = 0;
    let armed = false;
    function arm() {
      if (!grip || armed) return;
      armed = true;
      setShaking(true);
    }
    function down(e: PointerEvent) {
      if (e.button !== 0 || !e.isPrimary || grip || document.hidden) return;
      const button = e.currentTarget as HTMLButtonElement;
      button.setPointerCapture(e.pointerId);
      grip = { button, id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, time: e.timeStamp };
      setPressed(true);
      delay = window.setTimeout(arm, 145);
    }
    function drag(e: PointerEvent) {
      if (!grip || grip.id !== e.pointerId) return;
      const dx = e.clientX - grip.x, dy = e.clientY - grip.y;
      if (Math.hypot(dx, dy) > 7) arm();
      if (!armed) return;
      const dt = Math.max(6, Math.min(45, e.timeStamp - grip.time));
      onMove(dx, dy, (e.clientX - grip.lastX) / dt, (e.clientY - grip.lastY) / dt);
      grip.lastX = e.clientX;
      grip.lastY = e.clientY;
      grip.time = e.timeStamp;
    }
    function finish(commit: boolean) {
      if (!grip) return;
      const { button, id } = grip;
      grip = null;
      window.clearTimeout(delay);
      if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
      setPressed(false);
      setShaking(false);
      onRelease(commit, armed);
      armed = false;
    }
    function end(e: PointerEvent) {
      if (grip?.id !== e.pointerId) return;
      if (e.type === "pointerup" && (e.clientX !== grip.lastX || e.clientY !== grip.lastY)) drag(e);
      finish(e.type === "pointerup");
    }
    function cancel() { finish(false); }
    function key(e: KeyboardEvent) { if (e.key === "Escape") cancel(); }
    function preventMenu(e: Event) { e.preventDefault(); }
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    for (const button of buttons) {
      button.addEventListener("pointerdown", down, options);
      button.addEventListener("pointermove", drag, options);
      button.addEventListener("pointerup", end, options);
      button.addEventListener("pointercancel", end, options);
      button.addEventListener("lostpointercapture", end, options);
      button.addEventListener("contextmenu", preventMenu, options);
    }
    // Keyboard/assistive clicks still use native form submission.
    shortcut?.addEventListener("click", e => { if (e.detail) e.preventDefault(); }, options);
    window.addEventListener("blur", cancel, options);
    window.addEventListener("keydown", key, options);
    document.addEventListener("visibilitychange", cancel, options);
    return () => { listeners.abort(); cancel(); };
  }, [pad, shortcut, enabled, syncKey]);
  return { pressed, shaking };
}
