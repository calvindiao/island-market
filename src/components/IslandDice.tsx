import { DiceHeading } from "./DiceHeading";
import { useLayoutEffect, useEffect, useRef, useState, useEffectEvent } from "react";
import type { DiceFaces, DiceScene } from "./IslandDiceScene";
import { createDiceSound } from "./IslandDiceSound";
import { DICE_ROLL_MS, FINAL_TAP_MS, FIRST_LANDING_MS, RESULT_HOLD_MS, SECOND_LANDING_MS } from "../shared/islandTiming";
import { TableDiceThrow } from "./TableDiceThrow";
import { useDiceGrip } from "./useDiceGrip";
import { usePhoneShake } from "./usePhoneShake";
import "./IslandDice.css";

export interface IslandDiceProps {
  roll: { id: string; dice: DiceFaces } | null;
  roller?: string;
  shortcut?: HTMLButtonElement | null;
  shakingPlayer?: string;
  onShake?: (active: boolean) => void;
  canRoll: boolean;
  onLanded?: (id: string) => void;
  onRoll: () => void | Promise<unknown>;
  reducedMotion?: boolean;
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
export function IslandDice({ roll, roller, canRoll, onRoll, onLanded, shortcut, shakingPlayer, onShake, disabled = false, reducedMotion = false, syncKey = 0 }: IslandDiceProps) {
  const [preferFlat, setPreferFlat] = useState(() => remembered("flat"));
  const [muted, setMuted] = useState(() => remembered("muted"));
  const [systemReduced, setSystemReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [coasting, setCoasting] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [background, setBackground] = useState(document.hidden);
  const [waiting, setWaiting] = useState(false);
  const [phase, setPhase] = useState<"rolling" | "landed" | null>(null);
  const playing = phase === "rolling";
  const started = useRef(0);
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
  const strength = useRef(0);
  const released = useRef(false);
  const lastRattle = useRef(-Infinity);
  const rattleClip = useRef(0);
  const simpleMotion = reducedMotion || systemReduced;
  const useCanvas = !preferFlat && !simpleMotion && !failed;
  const currentId = roll?.id ?? null;
  const faces = roll?.dice ?? restFaces;
  function rattle(force: number) {
    const now = performance.now();
    if (muteRef.current || document.hidden || now - lastRattle.current < 66) return;
    lastRattle.current = now;
    sound.current?.hit(rattleClip.current, .36 + force * .42);
    rattleClip.current = 1 - rattleClip.current;
  }
  function swing(dx: number, dy: number, vx: number, vy: number) {
    const force = Math.min(1, Math.hypot(vx, vy) * .55);
    strength.current = Math.max(force, strength.current * .9);
    if (force > .2) rattle(force);
    if (simpleMotion) return;
    if (!useCanvas) {
      pad.current?.style.setProperty("--dice-x", Math.max(-35, Math.min(35, dx)) + "px");
      pad.current?.style.setProperty("--dice-y", Math.max(-23, Math.min(23, dy)) + "px");
    }
    scene.current?.impulse(vx, vy);
  }
  const active = canRoll && !disabled && !waiting && !phase && !background;
  const { pressed, shaking } = useDiceGrip(pad, shortcut, active, syncKey, swing,
    (commit, armed) => {
      pad.current?.style.removeProperty("--dice-x");
      pad.current?.style.removeProperty("--dice-y");
      if (commit) submit(armed);
    });
  const phone = usePhoneShake(active && !pressed, syncKey,
    (x, y) => swing(x * 1.8, -y * 1.3, x * .14, -y * .14),
    () => submit(true));
  const winding = shaking || phone.shaking;
  useEffect(() => { if (!shakingPlayer) setDismissed(false); }, [shakingPlayer]);
  const liveShake = !background && !phase && (winding || coasting || (!!shakingPlayer && !dismissed));
  const displayPhase = phase ?? (liveShake && !simpleMotion ? "shaking" : null);
  const broadcast = useEffectEvent((active: boolean) => onShake?.(active));
  useEffect(() => {
    if (!winding) return;
    released.current = false;
    broadcast(true);
    const pulse = window.setInterval(() => broadcast(true), 1000);
    return () => {
      window.clearInterval(pulse);
      if (!released.current) broadcast(false);
    };
  }, [winding]);
  useEffect(() => {
    if (!liveShake) return;
    let timer = 0;
    function shakeSound() {
      const force = strength.current;
      rattle(.28 + .14 * Math.random() + .58 * force);
      strength.current *= .7;
      timer = window.setTimeout(shakeSound, 99 + Math.random() * 54 - 32 * force);
    }
    shakeSound();
    return () => { window.clearTimeout(timer); strength.current = 0; };
  }, [liveShake]);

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
    currentFaces.current = faces;
    const changed = prior.id !== currentId;
    const recovered = prior.syncKey !== syncKey;
    if (!changed && !recovered && !simpleMotion) return;
    clearWait();
    stopEffects();
    if (!currentId || !changed || recovered || document.hidden) {
      scene.current?.settle(faces);
      return;
    }
    const impact = (index: number, volume?: number) => {
      if (!muteRef.current && !document.hidden) sound.current?.hit(index, volume);
    };
    if (simpleMotion) {
      scene.current?.settle(faces);
      onLanded?.(currentId);
      setPhase("landed");
      timers.current = [
        window.setTimeout(() => impact(2), 80),
        window.setTimeout(() => setPhase(null), RESULT_HOLD_MS),
      ];
      return;
    }
    started.current = performance.now();
    setPhase("rolling");
    timers.current = [
      ...[35, 112, 202, 275, 352, 432].map((ms, i) => window.setTimeout(() => impact(i % 2, .36 + i * .042), ms)),
      window.setTimeout(() => impact(1), FIRST_LANDING_MS),
      window.setTimeout(() => impact(0, .82), SECOND_LANDING_MS),
      window.setTimeout(() => impact(2, .8), FINAL_TAP_MS),
      window.setTimeout(() => setPhase("landed"), DICE_ROLL_MS),
      window.setTimeout(() => {
        setPhase(null);
        onLanded?.(currentId);
      }, DICE_ROLL_MS + RESULT_HOLD_MS),
    ];
  }, [currentId, syncKey, simpleMotion]);

  // Keep one GPU context for the small tray and the full-screen throw, even when
  // the phone's dice sheet is closed. A late model joins at the current frame.
  useLayoutEffect(() => {
    const dice = scene.current;
    if (!dice || !ready) return;
    dice.present(stage.current);
    if (displayPhase === "shaking") dice.shake();
    else if (displayPhase === "rolling") dice.play(currentFaces.current, started.current);
    else dice.settle(currentFaces.current);
  }, [displayPhase, ready, currentId, syncKey]);

  function submit(armed = false) {
    if (!active || pending.current || document.hidden) return;
    released.current = true;
    setCoasting(armed);
    if (!muteRef.current) sound.current?.unlock();
    pending.current = true;
    setWaiting(true);
    // A lost connection can postpone a receipt. The room still validates the phase and deduplicates its command.
    waitTimer.current = window.setTimeout(clearWait, 4500);
    try {
      const reply = onRoll();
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
      data-motion={playing ? "rolling" : liveShake ? "shaking" : "rest"} data-roll-id={currentId ?? ""}>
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
      dice={faces} phase={displayPhase} stage={stage} useModel={showCanvas} reduced={simpleMotion}
      onDismiss={shakingPlayer ? () => setDismissed(true) : undefined}
      hint={coasting ? "正在投骰…" : phone.shaking ? "停稳后掷出" : "松手掷出"} />}
  </form>;
}

export default IslandDice;
