import type { DiceLaunch, ShakeFrame } from "../shared/protocol";
import { Maximize, Minimize } from "lucide-react";
import type { DiceTrack } from "../client/DiceTrack";
import { DiceHeading } from "./DiceHeading";
import { useLayoutEffect, useEffect, useRef, useState, useEffectEvent } from "react";
import { DiceMotion, type DiceFaces } from "./DiceMotion";
import type { DiceScene } from "./IslandDiceScene";
import { createDiceSound } from "./IslandDiceSound";
import { DICE_ROLL_MS, RESULT_HOLD_MS } from "../shared/islandTiming";
import { drawLightDice, TableDiceThrow } from "./TableDiceThrow";
import { useDiceGrip } from "./useDiceGrip";
import { usePhoneShake } from "./usePhoneShake";
import "./IslandDice.css";

export interface IslandDiceProps {
  roll: { id: string; dice: DiceFaces } | null;
  roller?: string;
  shortcut?: HTMLButtonElement | null;
  shakingPlayer?: string;
  onShake?: (active: boolean, frame?: ShakeFrame) => void;
  shakeTrack?: DiceTrack;
  launch?: DiceLaunch;
  canRoll: boolean;
  onLanded?: (id: string) => void;
  onRoll: (launch?: DiceLaunch) => void | Promise<unknown>;
  reducedMotion?: boolean;
  rapid?: boolean;
  disabled?: boolean;
  /** Changes on an authoritative reconnect snapshot. These faces are shown silently. */
  syncKey?: number | string;
}

function remembered(key: string) {
  try { return localStorage.getItem("island.dice." + key) === "1"; } catch { return false; }
}
function remember(key: string, enabled: boolean) {
  try { localStorage.setItem("island.dice." + key, enabled ? "1" : "0"); } catch { /* A private session can still play. */ }
}

const restFaces: DiceFaces = [1, 1];
export function IslandDice({ roll, roller, canRoll, onRoll, onLanded, shortcut, shakingPlayer, onShake, shakeTrack, launch, disabled = false, reducedMotion = false, rapid = false, syncKey = 0 }: IslandDiceProps) {
  const [preferFlat, setPreferFlat] = useState(() => remembered("flat"));
  const [preferFull, setPreferFull] = useState(() => remembered("full"));
  const full = !rapid && preferFull;
  function toggleSize() {
    remember("full", !full);
    setPreferFull(!full);
  }
  const [muted, setMuted] = useState(() => remembered("muted"));
  const [systemReduced, setSystemReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [coasting, setCoasting] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [background, setBackground] = useState(document.hidden);
  const [waiting, setWaiting] = useState(false);
  const [phase, setPhase] = useState<"rolling" | "landed" | null>(null);
  const playing = coasting || phase === "rolling";
  const [motion] = useState(() => new DiceMotion());
  const stage = useRef<HTMLDivElement>(null);
  const inline = useRef<HTMLSpanElement>(null);
  const pad = useRef<HTMLButtonElement>(null);
  const scene = useRef<DiceScene | null>(null);
  const sound = useRef<ReturnType<typeof createDiceSound> | null>(null);
  const muteRef = useRef(muted);
  const currentFaces = useRef<DiceFaces>(roll?.dice ?? restFaces);
  const previous = useRef({ id: roll?.id ?? null, syncKey });
  const timers = useRef<number[]>([]);
  const pending = useRef(false);
  const waitTimer = useRef(0);
  const lastSwing = useRef({ x: 0, y: 0 });
  const lastBuzz = useRef(-Infinity);
  const released = useRef(false);
  const lastRattle = useRef(-Infinity);
  const rattleClip = useRef(0);
  const simpleMotion = reducedMotion || systemReduced;
  const useCanvas = !preferFlat && !simpleMotion && !failed;
  const currentId = roll?.id ?? null;
  const faces = roll?.dice ?? restFaces;
  // Keep a compact throw's walls constant as panels open and close. Other
  // viewers receive these same bounds, even when they play it full-screen.
  const trayAspect = () => full ? window.innerWidth / window.innerHeight : 1.35;
  function rattle(force: number) {
    const now = performance.now();
    if (muteRef.current || document.hidden || now - lastRattle.current < 66) return;
    lastRattle.current = now;
    sound.current?.hit(rattleClip.current, .36 + force * .42);
    rattleClip.current = 1 - rattleClip.current;
  }
  function grab(now: number, automatic = false) {
    motion.resize(trayAspect());
    motion.grab(now, currentFaces.current, automatic);
  }
  function swing(dx: number, dy: number, vx: number, vy: number) {
    const force = Math.min(1, Math.hypot(vx, vy) * .55);
    const prior = lastSwing.current;
    if (force > .2 && (simpleMotion || prior.x * vx + prior.y * vy <= 0)) rattle(force);
    lastSwing.current = { x: vx, y: vy };
    if (!simpleMotion && !useCanvas) {
      pad.current?.style.setProperty("--dice-x", Math.max(-35, Math.min(35, dx)) + "px");
      pad.current?.style.setProperty("--dice-y", Math.max(-23, Math.min(23, dy)) + "px");
    }
    const now = performance.now();
    grab(now);
    motion.drag(now, dx, dy, vx, vy);
  }
  const active = canRoll && !disabled && !waiting && !phase && !background;
  const { pressed, shaking } = useDiceGrip(pad, shortcut, active, syncKey, swing,
    (commit, armed) => {
      pad.current?.style.removeProperty("--dice-x");
      pad.current?.style.removeProperty("--dice-y");
      if (commit) submit(armed);
      else motion.reset();
    });
  const phone = usePhoneShake(active && !pressed, syncKey,
    (x, y) => swing(x * 5, -y * 5, x * .14, -y * .14),
    () => submit(true));
  const winding = shaking || phone.shaking;
  useEffect(() => { if (!shakingPlayer) setDismissed(false); }, [shakingPlayer]);
  const liveShake = !background && !phase && !coasting && (winding || (!!shakingPlayer && !dismissed));
  const displayPhase = phase ?? (coasting ? "rolling" : liveShake && !simpleMotion ? "shaking" : null);
  const broadcast = useEffectEvent((active: boolean) => {
    if (!active) return onShake?.(false);
    if (released.current || document.hidden) return;
    const now = performance.now();
    grab(now);
    motion.advance(now);
    const packet = motion.frame(now);
    // Keep the live stream compact. The release keeps full precision.
    for (const pose of packet.dice) {
      for (let i = 0; i < pose.length; i++) pose[i] = Math.round(pose[i] * 10000) / 10000;
    }
    onShake?.(true, packet);
  });
  useEffect(() => {
    if (!winding) return;
    released.current = false;
    broadcast(true);
    const pulse = window.setInterval(() => broadcast(true), 50);
    return () => {
      window.clearInterval(pulse);
      if (!released.current) broadcast(false);
    };
  }, [winding]);
  useEffect(() => {
    if (!winding) lastSwing.current = { x: 0, y: 0 };
  }, [winding]);

  function stopEffects() {
    timers.current.forEach(window.clearTimeout);
    timers.current = [];
    setPhase(null);
  }
  function clearWait() {
    window.clearTimeout(waitTimer.current);
    pending.current = false;
    setWaiting(false);
    setCoasting(false);
  }
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const changed = () => setSystemReduced(query.matches);
    query.addEventListener("change", changed);
    const audio = createDiceSound();
    sound.current = audio;
    const unlock = () => { if (!muteRef.current) audio.unlock(); };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock);
    function visibility() {
      setBackground(document.hidden);
      if (!document.hidden) return;
      stopEffects();
      clearWait();
      motion.reset();
      scene.current?.settle(currentFaces.current);
    }
    document.addEventListener("visibilitychange", visibility);
    return () => {
      query.removeEventListener("change", changed);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      timers.current.forEach(window.clearTimeout);
      window.clearTimeout(waitTimer.current);
      audio.dispose();
      sound.current = null;
    };
  }, []);

  useEffect(() => {
    setReady(false);
    const element = inline.current;
    if (!useCanvas || !element) return;
    const controller = new AbortController();
    function unavailable() {
      if (!controller.signal.aborted) setFailed(true);
    }
    void import("./IslandDiceScene")
      .then(({ createDiceScene }) => controller.signal.aborted ? null : createDiceScene(element, controller.signal, unavailable))
      .then(dice => {
        if (!dice) return;
        if (controller.signal.aborted) { dice.dispose(); return; }
        scene.current = dice;
        dice.settle(currentFaces.current);
        setReady(true);
      }).catch(unavailable);
    return () => {
      controller.abort();
      scene.current = null;
    };
  }, [useCanvas]);

  useLayoutEffect(() => {
    const prior = previous.current;
    previous.current = { id: currentId, syncKey };
    const priorFaces = currentFaces.current;
    currentFaces.current = faces;
    const changed = prior.id !== currentId;
    const recovered = prior.syncKey !== syncKey;
    // A quick opponent can finish before the prior result fades out.
    // Accept the new roller's first tap or live motion immediately.
    const handoff = (canRoll || !!shakingPlayer) && !simpleMotion && (changed || phase !== null);
    if (!changed && !recovered && !simpleMotion && !handoff) return;
    clearWait();
    stopEffects();
    if (!currentId || !changed || recovered || document.hidden || handoff) {
      motion.reset();
      scene.current?.settle(faces);
      if (handoff && currentId && !recovered && !document.hidden) onLanded?.(currentId);
      return;
    }
    const impact = (index: number, volume?: number) => {
      if (!muteRef.current && !document.hidden) sound.current?.hit(index, volume);
    };
    if (simpleMotion) {
      motion.reset();
      scene.current?.settle(faces);
      onLanded?.(currentId);
      setPhase("landed");
      timers.current = [
        window.setTimeout(() => impact(2), 80),
        window.setTimeout(() => setPhase(null), RESULT_HOLD_MS),
      ];
      return;
    }
    const now = performance.now();
    motion.resize(trayAspect());
    // A tap, keyboard roll or remote result can arrive without a prior grip.
    if (motion.phase !== "free") released.current = false;
    if (motion.phase === "landing") motion.reset();
    if (launch && motion.phase !== "free") motion.playLaunch(now, launch, faces);
    else {
      motion.grab(now, priorFaces, true);
      motion.resolve(now, faces);
    }
    setPhase("rolling");
    timers.current = [
      window.setTimeout(() => setPhase("landed"), DICE_ROLL_MS),
      window.setTimeout(() => {
        motion.reset();
        setPhase(null);
        onLanded?.(currentId);
      }, DICE_ROLL_MS + RESULT_HOLD_MS),
    ];
  }, [currentId, syncKey, simpleMotion, canRoll, shakingPlayer]);

  // One clock for the entire gesture. A late WebGL model samples the same
  // state as the lightweight renderer, including a throw already in flight.
  useLayoutEffect(() => {
    const dice = scene.current;
    const host = stage.current;
    if (ready) dice?.present(host);
    if (!host || simpleMotion) {
      // The receipt effect above may just have scheduled the first portal.
      if (motion.phase !== "landing") motion.reset();
      dice?.settle(currentFaces.current);
      return;
    }
    if (displayPhase === "shaking" && motion.phase !== "landing") {
      if (shakeTrack) motion.watch(shakeTrack);
      else if (motion.phase === "rest") grab(performance.now(), !!shakingPlayer);
    }
    let frame = 0;
    function draw(now: number) {
      motion.resize(Math.max(1, host!.clientWidth) / Math.max(1, host!.clientHeight));
      motion.advance(now);
      if (ready && dice) dice.draw(motion, now);
      else drawLightDice(host!, motion);
      motion.dice.forEach((body, i) => {
        if (body.impact && !document.hidden && !muteRef.current) {
          sound.current?.hit(body.impact < .4 ? 2 : i, .26 + .74 * body.impact);
        }
        // A brief contact pulse only for the player who physically threw.
        if (body.impact > .72 && released.current && motion.phase !== "held" && !muteRef.current &&
            now - lastBuzz.current > 145 && navigator.maxTouchPoints > 0 && !document.hidden) {
          navigator.vibrate?.(9);
          lastBuzz.current = now;
        }
        body.impact = 0;
      });
      if (displayPhase !== "landed" && !document.hidden) frame = requestAnimationFrame(draw);
    }
    draw(performance.now());
    if (displayPhase !== "landed") return () => cancelAnimationFrame(frame);
    const fit = new ResizeObserver(() => draw(performance.now()));
    fit.observe(host);
    return () => fit.disconnect();
  }, [displayPhase, ready, syncKey, simpleMotion, motion, shakeTrack]);

  function submit(armed = false) {
    if (!active || pending.current || document.hidden) return;
    released.current = true;
    const now = performance.now();
    grab(now, !armed);
    const flight = motion.release(now);
    setCoasting(!simpleMotion);
    if (!muteRef.current) sound.current?.unlock();
    pending.current = true;
    setWaiting(true);
    // A lost connection can postpone a receipt. The room still validates the phase and deduplicates its command.
    waitTimer.current = window.setTimeout(clearWait, 4500);
    try {
      const reply = onRoll(flight);
      if (reply) void Promise.resolve(reply).catch(clearWait);
    } catch { clearWait(); }
  }
  function toggleSound() {
    const value = !muted;
    muteRef.current = value;
    remember("muted", value);
    setMuted(value);
    if (value) sound.current?.mute();
    else sound.current?.unlock();
  }
  function toggleView() {
    const value = !preferFlat && !failed;
    remember("flat", value);
    setFailed(false);
    setPreferFlat(value);
  }
  let caption = roll ? `${faces[0]} + ${faces[1]} = ${faces[0] + faces[1]}` : "尚未投骰";
  if (canRoll && !disabled) caption = phone.enabled ? "摇动手机，停稳投骰" : "按住甩骰，松手掷出";
  if (phone.shaking) caption = "停稳后投骰";
  if (pressed) caption = "松手投骰";
  if (shakingPlayer) caption = shakingPlayer + " 正在摇骰";
  if (waiting || playing) caption = "正在投骰…";
  const showCanvas = ready && useCanvas;
  return <form id="table-roll" onSubmit={event => { event.preventDefault(); submit(); }} className="island-dice" aria-label="骰盘" data-view={showCanvas ? "3d" : "2d"}
      data-rapid={rapid || undefined} data-motion={simpleMotion ? liveShake ? "shaking" : "rest" : displayPhase ?? "rest"}
      data-roll-id={currentId ?? ""}>
    <DiceHeading rolling={playing} total={roll && !playing ? faces[0] + faces[1] : undefined} />
    <button ref={pad} type="button" className="island-dice__pad" aria-label="投骰"
        disabled={!canRoll || disabled || waiting} data-pressed={(pressed || phone.shaking) && !simpleMotion}
        onClick={e => { if (e.detail === 0) submit(); }}>
      {useCanvas && <span ref={inline} className="island-dice__inlay" aria-hidden="true" />}
      {!showCanvas && <span className="island-dice__flat" key={currentId} aria-hidden="true">
        {faces.map((v, i) => <img key={i} draggable={false} alt="" src={"/assets/island/svg/board/dice_" + v + ".svg"} />)}
      </span>}
    </button>
    <div className="island-dice__caption">
      <span role="status" aria-live="polite">{caption}</span>
      <div className="island-dice__settings">
        {!simpleMotion && !rapid && <button type="button" className="island-dice__size" onClick={toggleSize}
          aria-label={full ? "切换到小窗投骰" : "切换到全屏投骰"}>
          {full ? <Minimize size={14} /> : <Maximize size={14} />}{full ? "小窗" : "全屏"}
        </button>}
        {!simpleMotion && <button type="button" onClick={toggleView} aria-label={useCanvas ? "使用轻量骰子" : "使用三维骰子"}>{useCanvas ? "切换 2D" : "切换 3D"}</button>}
        <button type="button" onClick={toggleSound} aria-label={muted ? "打开骰子音效" : "关闭骰子音效"} aria-pressed={!muted}>{muted ? "静音" : "有声"}</button>
      </div>
    </div>
    {canRoll && <div className="island-dice__settings">
      <button type="button" aria-pressed={phone.enabled} disabled={phone.requesting || disabled}
        onClick={() => { if (!muted) sound.current?.unlock(); void phone.toggle(); }}>摇手机投骰</button>
      {phone.notice && <small role="status">{phone.notice}</small>}
    </div>}
    {displayPhase && <TableDiceThrow roller={displayPhase === "shaking" ? shakingPlayer : roller}
      dice={faces} phase={displayPhase} stage={stage} pad={pad} useModel={showCanvas} reduced={simpleMotion}
      full={full} onResize={rapid ? undefined : toggleSize}
      onDismiss={!rapid && shakingPlayer ? () => setDismissed(true) : undefined}
      hint={phone.shaking ? "停稳后掷出" : "松手掷出"} />}
  </form>;
}

export default IslandDice;
