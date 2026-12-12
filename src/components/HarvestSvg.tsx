import { useLayoutEffect, useRef } from "react";
import type { Resource } from "../shared/model";

function Lamb() {
  return <g transform="translate(30 73) scale(.89)">
    <ellipse cy="1" rx="11" ry="2.5" fill="#385928" opacity=".6" />
    <g className="harvest-lamb">
      <path fill="#29382b" d="M-9-9h4v9h-3zm11 0h4v9H3Z" />
      <path fill="#fffcef" stroke="#354033" strokeWidth="1.8"
        d="M-12-12q-2-6 4-7 3-5 9-2 6-2 8 4 5 4 0 9-2 5-8 3-4 3-8 0-8 0-5-7Z" />
      <path fill="#304038" d="M4-16q-4-4-7-2 0 4 5 5Q3-4 9-6q5-1 5-8 4 0 4-5-4-1-6 3Z" />
      <path fill="#fffcef" d="M3-16q0-6 5-4 5-3 6 3-6 3-11 1Z" />
      <g fill="white"><circle cx="6" cy="-13" r="1.1" /><circle cx="11" cy="-13" r="1.1" /></g>
    </g>
    <path className="harvest-heart" fill="#e45144" stroke="#fffbdd" strokeWidth="1.4"
      d="M-3-28C-18-36-7-43-3-38 1-43 12-36-3-28Z" />
  </g>;
}

function Tool({ axe }: { axe?: boolean }) {
  return <g transform={axe ? "translate(32 49)" : "translate(85 51) scale(-1 1)"}>
    <g className="harvest-swing" stroke="#492d1c" strokeWidth="2" strokeLinejoin="round">
      <path fill="#e29a48" d="M-6-3H30V2L-6 4Z" />
      <path fill="#b4d7dc" d={axe ? "M20-8H30L29-3 35 6Q28 12 15 7L21-3Z"
        : "M18-5Q23-12 10-16 32-16 31 7L25 0H18Z"} />
      <path stroke="#fffbe7" fill="none" d={axe ? "M18 5Q26 8 32 5" : "M19-13Q27-10 28-3"} />
    </g>
  </g>;
}

function Timber({ fir }: { fir: string }) {
  // Paint the clearing behind the moving fir. Reuse the actual silhouettes
  // from the terrain so the trunk and the two neighboring trees line up.
  return <>
    <path fill="#a9d386" d="M42 50 46 34 48 28 58 11 68 28 72 38 74 52Z" />
    <path fill="#7ab876" d="M42 43 48 46Q62 40 72 38L75 54H41Z" />
    <path fill="#245446" d="M38 54 64 50 82 53 70 58H43Z" />
    <use href={fir} transform="translate(37 56) scale(.63)" />
    <use href={fir} transform="translate(81 55) scale(.76)" />
    <g transform="translate(58 58)"><g className="harvest-fir"><use href={fir} /></g></g>
    <Tool axe />
    <g transform="translate(90 62)">
      <g className="harvest-log">
        <image href="/assets/island/svg/resources/wood.svg" x="-17" y="-17" width="34" height="34" />
      </g>
    </g>
  </>;
}

function Ore() {
  return <>
    <Tool />
    <g transform="translate(57 54)">
      <g className="harvest-crystal" stroke="#1a5362" strokeWidth="2" strokeLinejoin="round">
        <path fill="#46c4d7" d="M-8-1-23-10-26-22-14-20-4-9 9-3 13-16 26-23 24-8 13 0Z" />
        <path fill="#87f8fc" d="M-8-1-12-20-3-32 7-22 8-1Z" />
        <path fill="#fff" stroke="none" d="m-10-20 7-10 1 15Zm-13 0 8 2 3 7Zm38 5 9-5-7 9Z" />
        <path fill="#2f9cc1" stroke="none" d="M-8-18-2-14 1-2H-7Z" />
      </g>
    </g>
  </>;
}

// The terrain files use 120 × 120 artboards with a hexagon radius of 55.
// All motion stays under the number token, roads and interactive targets.
export function HarvestSvg({ x, y, resource, artwork, started }: {
  x: number; y: number; resource: Resource; artwork: string; started?: number;
}) {
  const scene = useRef<SVGGElement>(null);
  useLayoutEffect(() => {
    // Switching board views or losing WebGL must not restart the harvest.
    if (started == null) return;
    const elapsed = performance.now() - started;
    for (const animation of scene.current?.getAnimations?.({ subtree: true }) ?? []) animation.currentTime = elapsed;
  }, [started]);
  return <g ref={scene} className="tile-harvest" data-resource={resource} pointerEvents="none" aria-hidden="true"
    transform={`translate(${x} ${y}) scale(${1 / 55}) translate(-60 -60)`}>
    {resource === "wool" && <Lamb />}
    {resource === "wood" && <Timber fir={artwork + "#fir"} />}
    {resource === "ore" && <Ore />}
    {resource === "grain" && <>
      <path fill="#ffe696" d="M24 31 33 22 60 10 87 22 96 31V52H24Z" />
      <path fill="#fbd35c" d="M24 32Q60 37 96 48L96 53 56 58 24 56Z" />
      <path fill="#f2ba40" d="M24 61Q57 44 96 40V51L55 55Z" />
      <path fill="#ffe478" d="M24 57Q60 45 96 48V52L56 58Z" />
      <g transform="translate(60 55)">
        {[-1, 1].map(side => <g key={side} transform={`scale(${side} 1)`}>
          <g className="harvest-ear"><use href={artwork + "#ear"} /></g>
        </g>)}
        <use href={artwork + "#ear"} />
        <path className="harvest-tie" d="M-13-11Q-1-8 13-11V-5Q0-2-13-5Z" stroke="#7c311b" strokeWidth="2" fill="#ef6231" />
      </g>
    </>}
    {resource === "brick" && <>
      <path fill="#ffc07d" d="M26 33 43 20H78L94 34 94 53H26Z" />
      <path fill="#f29d60" d="M23 33H35L48 41 85 42 95 33 95 53H23Z" />
      <path fill="#aa4029" d="M24 54 41 48H95L88 56 49 58Z" />
      {[[32, 40], [56, 40], [44, 28]].map(([cx, cy], index) => <g key={cx} transform={`translate(${cx} ${cy})`}>
        <g className="harvest-brick" style={{ animationDelay: index * 350 + "ms" }}><use href={artwork + "#brick"} /></g>
      </g>)}
    </>}
    {resource !== "wool" && <g transform="translate(60 48)">
      <path className="harvest-sparks" stroke="#fff8b2" strokeWidth="3" strokeLinecap="round"
        d="M-30 1l-8 1m13-11-6-4m14-6-5-6M30 1l8 1M25-9l6-4m-14-6 5-6" />
    </g>}
  </g>;
}
