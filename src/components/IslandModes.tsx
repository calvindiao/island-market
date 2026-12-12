import { RESOURCE_LABEL, RESOURCES } from "../shared/model";
import type { IslandMode, PlayerView, RollInterval, View } from "../shared/model";
import type { Action } from "../shared/protocol";
import { ResourceImage } from "./TableMarket";

export const modeNames = { classic: "经典", rush: "极速", tide: "潮汐航线" } as const;

function ModeArt({ mode }: { mode: IslandMode }) {
  return <svg aria-hidden="true" width="35" height="32" viewBox="0 0 42 36" stroke="#083651"
    strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
    {mode === "classic" ? <>
      <path d="M4 29 9 24 29 21 39 29 24 34Z" fill="#7cb77c"/>
      <path d="M10 13 27 9 33 19V27L20 31 10 26Z" fill="#ffcf7a"/>
      <path d="M8 15 15 5 22 16V30L8 26Z" fill="#fff1ce"/>
      <path d="M4 17 15 3 29 6 37 19 22 17 15 9 8 18Z" fill="#ed6347"/>
      <path d="m15 3 8 11 12 2M12 27v-7h5v8M27 22h3v3h-3z" fill="#764230"/>
    </> : mode === "rush" ? <>
      <path d="M3 12h9M1 18h8M5 24h5" stroke="currentColor" strokeWidth="2.6"/>
      <path d="m13 11 14-7 12 8-4 17-15 4-11-9z" fill="#f6aa44"/>
      <path d="M13 11 27 4 39 12 24 18Z" fill="#fff4cd"/>
      <path d="M24 18 39 12 35 29 20 33Z" fill="#ffd779"/>
      <path d="m22 12 5-3-1 2 3 .5-6 2.5 2-2z" fill="#ef6341" strokeWidth=".8"/>
      <path d="M15 17h.2M17 25h.2M28 23h.2M34 18h.2M25 28h.2" strokeWidth="3.3"/>
    </> : <>
      <path d="M20 2v23M20 2l9 3-9 3" fill="#ff6257"/>
      <path d="M18 6Q14 16 4 22L18 20ZM23 9Q33 13 36 22L23 19Z" fill="#fff4cf"/>
      <path d="M5 23Q22 27 38 23L31 31H12Z" fill="#d97840"/>
      <path d="M2 31Q8 27 15 31T28 31T40 31" fill="none" stroke="#52d1dc" strokeWidth="3"/>
    </>}
  </svg>;
}

export function ModePicker({ mode, interval, change, speed, busy }: {
  mode: IslandMode; interval: RollInterval; change: (mode: IslandMode) => void;
  speed: (interval: RollInterval) => void; busy: boolean;
}) {
  return <div className="mode-picker">
    <fieldset aria-label="对局模式" disabled={busy}>
      {(["classic", "rush", "tide"] as const).map(value =>
        <label className="home-option" key={value}>
          <input type="radio" name="mode" value={value} checked={mode === value} onChange={() => change(value)} />
          <span><ModeArt mode={value}/>{modeNames[value]}</span>
        </label>)}
    </fieldset>
    {mode === "rush" && <fieldset className="mode-speed" aria-label="自动投骰间隔" disabled={busy}>
      <legend>同时行动，每隔</legend>
      {([5, 8, 12] as const).map(value => <label className="home-option" key={value}>
        <input type="radio" name="speed" value={value} checked={interval === value} onChange={() => speed(value)}/>
        <span>{value} 秒</span>
      </label>)}<b>投骰</b>
    </fieldset>}
    {mode === "tide" && <p>商船靠岸时，谁都能拿两种货换一张资源。</p>}
  </div>;
}

export function ModeNote({ view }: { view: View }) {
  if (!view.rush && !view.tide) return null;
  return <div className="mode-note">
    <ModeArt mode={view.rush ? "rush" : "tide"}/>
    {view.rush ? <span><strong>极速 · 每 {view.rush.interval} 秒投骰</strong>
      起点按顺序选好后，同时建造、交易、打牌。超过 9 张才需弃牌。</span>
      : <span><strong>潮汐航线</strong>每次掷出非 7 点，所有人都能到集市向商船换货一次。</span>}
  </div>;
}

export function TideShip({ view, locked, send }: {
  view: View; locked?: boolean; send?: (action: Action) => void;
}) {
  const tide = view.tide;
  if (!tide || view.phase !== "action" || !view.roll?.production) return null;
  const you = view.viewer === "player" ? view.you : null;
  const served = you && tide.served.includes(you.seatId);
  const missing = you && tide.cargo.filter(r => !you.hand[r]).map(r => RESOURCE_LABEL[r]).join("、");
  return <section className="tide-ship table-market private-panel" aria-label="潮汐商船">
    <div className="tide-header">
      <ModeArt key={view.roll.id} mode="tide" />
      <div><h3>商船靠岸</h3><small>{served ? "已换货，等下次靠岸" : missing ? "还缺" + missing :
        you ? "各给一张，选一张换回" : tide.served.length + " 人已换货"}</small></div>
      <div className="tide-give" role="img" aria-label={"交出" + tide.cargo.map(r => RESOURCE_LABEL[r]).join("和") + "各一张"}>{tide.cargo.map(r => <ResourceImage key={r} resource={r}/>)}</div>
    </div>
    {you && !served && <div className="tide-want">
      {RESOURCES.filter(r => !tide.cargo.includes(r)).map(want => <button type="button" className="secondary" key={want}
        disabled={locked || !you.actions.canShip} onClick={() => send?.({ type: "tide-trade", turn: view.turn, want })}>
        <ResourceImage resource={want}/>换{RESOURCE_LABEL[want]}</button>)}
    </div>}
  </section>;
}

export function VoteButton({ view, locked, send }: {
  view: PlayerView; locked: boolean; send: (action: Action) => void;
}) {
  const ready = view.rush!.votes.includes(view.you.seatId);
  return <button type="button" className="rush-vote" title={ready ? "再次点按，撤回同意" : "所有人都同意就立即投骰"} aria-pressed={ready} disabled={locked || !view.you.actions.canVote}
    onClick={() => send({ type: "vote-roll", turn: view.turn, ready: !ready })}>
    {ready ? "已准备" : "提前投"} <b>{view.rush!.votes.length}/{view.seatCount}</b>
  </button>;
}
