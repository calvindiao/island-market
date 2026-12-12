import { createPortal } from "react-dom";
import { Maximize, Minimize, X } from "lucide-react";
import { useLayoutEffect, useRef, type RefObject } from "react";
import type { DiceFaces, DiceMotion } from "./DiceMotion";
import "./TableDiceThrow.css";

// The CSS fallback uses the same poses, collisions and face layout as WebGL.
const pips = [[4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];

function Die() {
  return <span className="throw-die">
    <span className="throw-cube">
      {pips.map((dots, index) => <svg key={index} className="throw-face" viewBox="0 0 12 12">
        {dots.map(dot => <circle key={dot} cx={3 + 3 * (dot % 3)} cy={3 + 3 * Math.floor(dot / 3)}
          r={dots.length === 1 ? 1.55 : .98} fill="currentColor" />)}
      </svg>)}
    </span>
  </span>;
}

export function drawLightDice(stage: HTMLElement, motion: DiceMotion) {
  const size = stage.clientHeight / (2 * motion.halfHeight);
  stage.style.setProperty("--die-size", size + "px");
  stage.querySelectorAll<HTMLElement>(".throw-cube").forEach((cube, i) => {
    const { p, q } = motion.dice[i];
    // CSS looks down +z, while the model uses +y as up.
    const y = p.z * .93 - (p.y - .18) * .36;
    const angle = 2 * Math.acos(Math.max(-1, Math.min(1, q.w)));
    cube.style.transform = `translate(${p.x * size}px,${y * size}px) rotateX(21deg) rotate3d(${-q.x},${-q.z},${-q.y},${angle}rad)`;
  });
}

// The compass is stamped into the cloth once. Only the dice redraw during a throw.
function Compass() {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, 1024, 1024);
    ctx.save();
    ctx.translate(512, 512);
    ctx.strokeStyle = "#e5c178";
    for (const radius of [228, 236, 349, 395, 404, 412]) {
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.lineWidth = radius === 404 ? 4 : 1.4;
      ctx.stroke();
    }
    for (let i = 0; i < 120; i++) {
      ctx.rotate(Math.PI / 60);
      ctx.lineWidth = i % 5 ? 1.6 : 3;
      ctx.beginPath();
      ctx.moveTo(0, -395);
      ctx.lineTo(0, i % 5 ? -382 : -357);
      ctx.stroke();
    }
    for (let i = 0; i < 16; i++) {
      const length = i % 2 ? 212 : i % 4 ? 314 : 454;
      const half = i % 2 ? 15 : 32;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, -70);
        ctx.lineTo(side * half, -122);
        ctx.lineTo(0, -length);
        ctx.closePath();
        ctx.fillStyle = side === 1 ? "#e4bd7070" : "#06303c";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.rotate(Math.PI / 8);
    }
    ctx.restore();
  }, []);
  return <canvas className="throw-compass" ref={ref} width="1024" height="1024" />;
}

interface ThrowProps {
  dice: DiceFaces;
  phase: "shaking" | "rolling" | "landed";
  hint: string;
  onDismiss?: () => void;
  roller?: string;
  stage: RefObject<HTMLDivElement | null>;
  pad: RefObject<HTMLButtonElement | null>;
  useModel: boolean;
  reduced: boolean;
  full: boolean;
  onResize?: () => void;
}

export function TableDiceThrow({ dice, phase, roller, stage, pad, useModel, reduced, hint, full, onResize, onDismiss }: ThrowProps) {
  const tray = useRef<HTMLDivElement>(null);
  // A single portal keeps the live WebGL canvas and the actor's original
  // pointer capture intact while the tray is hidden, scrolled or expanded.
  useLayoutEffect(() => {
    const target = pad.current, layer = tray.current;
    if (!target || !layer || full || reduced) return;
    const place = () => {
      const { top, left, width, height, bottom } = target.getBoundingClientRect();
      const inline = width > 0 && height > 0 && top >= 0 && bottom <= innerHeight;
      layer.toggleAttribute("data-inline", inline);
      if (inline) {
        layer.style.setProperty("--tray-x", left + "px");
        layer.style.setProperty("--tray-y", top + "px");
        layer.style.setProperty("--tray-width", width + "px");
        layer.style.setProperty("--tray-height", height + "px");
      }
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(target);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [pad, phase, full, reduced]);
  const [left, right] = dice;
  const result = <span className="throw-result">{left} + {right} = <b>{left + right}</b></span>;
  if (reduced) {
    return createPortal(<div className="throw-still" aria-hidden="true">{result}</div>, document.body);
  }
  return createPortal(<div ref={tray} className="table-throw" data-phase-dice={phase} data-size={full ? "full" : "small"}
    aria-hidden={!onResize} data-rapid={!onResize || undefined}>
    <div className="throw-cloth"><Compass /></div>
    <div className="throw-stage" ref={stage}>
      {!useModel && <div className="throw-tray"><Die /><Die /></div>}
    </div>
    <div className="throw-readout">
      {phase === "shaking" && roller
        ? <span className="throw-roller"><span>{roller}</span> 正在摇骰</span>
        : phase === "shaking" ? <span className="throw-roller">摇骰中</span>
        : <span className="throw-roller">{roller ? roller + " 投骰" : "正在投骰"}</span>}
      {phase === "shaking" && !onDismiss && <span className="throw-hint">{hint}</span>}
      {phase === "landed" && result}
    </div>
    {onResize && <div className="throw-tools">
      <button className="throw-mode" type="button" onClick={onResize} aria-label={full ? "缩回小窗" : "全屏观看"}>
        {full ? <Minimize size={19} /> : <Maximize size={17} />}
      </button>
      {onDismiss && phase === "shaking" && <button type="button" onClick={onDismiss} aria-label="收起摇骰动画"><X size={20} /></button>}
    </div>}
  </div>, document.body);
}
