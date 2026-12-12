import { createPortal } from "react-dom";
import { useLayoutEffect, useRef, type CSSProperties, type RefObject } from "react";
import type { DiceFaces } from "./IslandDiceScene";
import { DICE_ROLL_MS } from "../shared/islandTiming";
import "./TableDiceThrow.css";

// CSS cube for browsers without WebGL and players who chose 2D.
const faceTurns = [[0, 0], [0, -90], [90, 0], [-90, 0], [0, 90], [0, 180]] as const;
function Die({ value }: { value: number }) {
  const [x, y] = faceTurns[value - 1];
  return <span className="throw-die">
    <span className="throw-cube" style={{ "--end-x": x + "deg", "--end-y": y + "deg" } as CSSProperties}>
      {faceTurns.map((_, index) => <span className="throw-face" key={index}>
        <img alt="" src={`/assets/island/svg/board/dice_${index + 1}.svg`} />
      </span>)}
    </span>
  </span>;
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
  useModel: boolean;
  reduced: boolean;
}

export function TableDiceThrow({ dice, phase, roller, stage, useModel, reduced, hint, onDismiss }: ThrowProps) {
  const [left, right] = dice;
  const result = <span className="throw-result">{left} + {right} = <b>{left + right}</b></span>;
  if (reduced) {
    return createPortal(<div className="throw-still" aria-hidden="true">{result}</div>, document.body);
  }
  return createPortal(<div className="table-throw" data-phase-dice={phase} aria-hidden={!onDismiss}
    style={{ "--throw-time": `${DICE_ROLL_MS}ms` } as CSSProperties}>
    <Compass />
    <div className="throw-stage" ref={stage} />
    {!useModel && <div className="throw-tray"><Die value={left} /><Die value={right} /></div>}
    {phase === "shaking" ? <>
      <span className="throw-roller">{roller ? roller + " 正在摇骰" : "摇骰中"}</span>
      {onDismiss ? <button className="throw-hint" type="button" onClick={onDismiss}>收起摇骰动画</button>
        : <span className="throw-hint">{hint}</span>}
    </> : roller && <span className="throw-roller">{roller} 投骰</span>}
    {phase === "landed" && result}
  </div>, document.body);
}
