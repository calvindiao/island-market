import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { countCards, RESOURCE_LABEL, RESOURCES } from "../shared/model";
import type { BeaconView, PlayerView, SeatCount, SeatId, TeamId, View } from "../shared/model";
import { BEACON_ROLLS, BEACON_STAGES, TEAM_NAMES, beaconQuota } from "../shared/party";
import type { Action } from "../shared/protocol";
import { HousePiece } from "./SeatEmblem";
import { ResourceImage, SeatName } from "./TableMarket";
import "./PartyTable.css";

type Send = (action: Action) => void;
type Controls = { view: View; locked: boolean; send: Send };

export function TeamEmblem({ side }: { side: TeamId }) {
  return <svg className="team-emblem" width="26" height="26" viewBox="0 0 32 32" role="img"
    aria-label={TEAM_NAMES[side]} strokeLinejoin="round" strokeLinecap="round">
    {side === 0 ? <g stroke="#914115">
      <path d="M16 1 19 7 26 5 25 12 31 16 25 20 26 27 19 25 16 31 13 25 6 27 7 20 1 16 7 12 6 5 13 7Z"
        fill="#ffad2f" strokeWidth="1.8" />
      <circle cx="16" cy="16" r="7.3" fill="#fff092" strokeWidth="1.4"/>
      <path d="M12 15Q13 12 16 12" strokeWidth="2" stroke="white" fill="none"/>
    </g> : <>
      <path d="M1 22C11 21 10 4 22 5Q30 5 31 14C24 8 19 16 24 19Q27 21 31 19C26 31 9 30 1 22Z"
        fill="#36c4ed" stroke="#063c79" strokeWidth="2.1"/>
      <path d="M13 18Q18 7 23 9" stroke="white" strokeWidth="2.5" fill="none"/>
      <path d="M7 23Q15 26 19 20Q22 24 27 22Q18 31 7 23" fill="#1172cb"/>
    </>}
  </svg>;
}

export function TeamLobby({ view, locked, send }: Controls) {
  const [first, select] = useState<SeatId | null>(null);
  const teams = view.teams!;
  const host = view.viewer === "player" && view.you.host;
  const mine = view.viewer === "player" ? view.you.seatId : null;
  function choose(id: SeatId) {
    if (first === null || teams.sides[first] === teams.sides[id]) {
      select(id === first ? null : id);
    } else {
      send({ type: "swap-teams", first, second: id });
      select(null);
    }
  }
  return <div className="team-lobby">
    {([0, 1] as const).map(side => {
      const members = view.seats.filter(seat => teams.sides[seat.id] === side);
      return <section data-team={side} key={side} aria-label={TEAM_NAMES[side]}>
        <h2><TeamEmblem side={side} />{TEAM_NAMES[side]}</h2>
        {members.map(seat => {
          const content = <>
            <svg viewBox="-32 -32 64 64" width="24" height="24" aria-hidden="true"><HousePiece seat={seat.id}/></svg>
            <strong title={seat.name}>{seat.name}</strong>
            {mine === seat.id && <span className="self-tag">你</span>}
          </>;
          return host
            ? <button key={seat.id} type="button" className="team-seat" data-seat={seat.id}
              disabled={locked} aria-pressed={seat.id === first} onClick={() => choose(seat.id)}>{content}</button>
            : <div key={seat.id} className="team-seat" data-seat={seat.id}>{content}</div>;
        })}
        {Array.from({ length: view.seatCount / 2 - members.length }, (_, i) =>
          <div className="team-seat empty-seat" key={"empty" + i}>空席</div>)}
      </section>;
    })}
    {host && <p role="status">{first === null ? "各选一名队员，即可互换队伍。" :
      "再选一名" + TEAM_NAMES[teams.sides[first] === 0 ? 1 : 0] + "队员互换，点原人选取消。"}</p>}
  </div>;
}

function GiftPicker({ view, locked, send }: { view: PlayerView; locked: boolean; send: Send }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { seatId, hand, actions } = view.you;
  const teams = view.teams!;
  const allies = view.seats.filter(seat => seat.id !== seatId && teams.sides[seat.id] === teams.sides[seatId]);
  const [target, choose] = useState<SeatId | undefined>(allies.length === 1 ? allies[0].id : undefined);
  const sent = teams.sent.includes(seatId);
  return <>
    <button className="gift-open" type="button" disabled={locked || !actions.canGift} aria-haspopup="dialog"
      onClick={() => dialog.current?.showModal()}>{sent ? "本轮已送" : "送队友"}</button>
    <dialog ref={dialog} className="gift-picker" aria-label="送队友一张资源">
      <div className="section-heading">
        <h2>送队友一张资源</h2>
        <button type="button" className="text-button" aria-label="关闭" onClick={() => dialog.current?.close()}>×</button>
      </div>
      <div className="gift-targets">
        {allies.map(ally => <button type="button" key={ally.id} className="gift-target secondary" data-seat={ally.id}
          aria-pressed={target === ally.id} onClick={() => choose(ally.id)}><SeatName seat={ally} /></button>)}
      </div>
      <p>{target === undefined ? "先选一位队友" : "点一张资源直接送出，每轮限送一张。"}</p>
      <div className="gift-cards">
        {RESOURCES.map(resource => <button type="button" className={"gift-card hand-card--" + resource}
          data-resource={resource} key={resource} disabled={locked || !actions.canGift || target === undefined || !hand[resource]}
          aria-label={"送出一张" + RESOURCE_LABEL[resource] + "，持有 " + hand[resource] + " 张"} onClick={() => {
            if (target === undefined) return;
            send({ type: "gift", turn: view.turn, resource, targetSeatId: target });
            dialog.current?.close();
          }}>
          <ResourceImage resource={resource} />{RESOURCE_LABEL[resource]}<strong>{hand[resource]}</strong>
        </button>)}
      </div>
    </dialog>
  </>;
}

function GiftReceipt({ view }: { view: PlayerView }) {
  const previous = useRef(view);
  const [receipt, show] = useState<{ text: string }>();
  useEffect(() => {
    const prior = previous.current;
    previous.current = view;
    const { event, you } = view;
    if (event?.kind !== "gift" || event.targetSeatId === undefined || view.version !== prior.version + 1) return;
    const sent = event.seatId === you.seatId;
    if (!sent && event.targetSeatId !== you.seatId) return;
    // Some updates retain the previous event. Verify this transfer against our own hand only.
    const changed = RESOURCES.filter(r => you.hand[r] !== prior.you.hand[r]);
    if (changed.length !== 1 || you.hand[changed[0]] - prior.you.hand[changed[0]] !== (sent ? -1 : 1)) return;
    const name = view.seats[sent ? event.targetSeatId : event.seatId].name;
    show({ text: (sent ? "你送给" + name : name + "送给你") + " 1 张" + RESOURCE_LABEL[changed[0]] });
  }, [view]);
  useEffect(() => {
    if (!receipt) return;
    const timeout = window.setTimeout(() => show(undefined), 2400);
    return () => clearTimeout(timeout);
  }, [receipt]);
  return receipt ? <p className="gift-receipt" role="status">{receipt.text}</p> : null;
}

export function TeamScores({ view, locked = false, send }: { view: View; locked?: boolean; send?: Send }) {
  const teams = view.teams!;
  const mine = view.viewer === "player" ? teams.sides[view.you.seatId] : null;
  return <section aria-label="双队赛" className="team-tally">
    {([0, 1] as const).map(side =>
      <div className="team-score" key={side} data-team={side} data-mine={mine === side}>
        <TeamEmblem side={side} />
        <span>{TEAM_NAMES[side]}</span>
        <strong key={teams.scores[side]}>{teams.scores[side]}</strong><small>/{view.goal}</small>
      </div>)}
    {send && view.viewer === "player" && <>
      {view.phase === "action" && <GiftPicker view={view} send={send} locked={locked} />}
      <GiftReceipt view={view} />
    </>}
  </section>;
}

const beaconArt = (stage: number) => "/assets/island/beacon/" + stage + ".webp";
const milestones = ["建造塔身", "安装塔灯", "点亮灯塔"];

export function BeaconQuest({ view, locked, send }: Controls) {
  const { stage, rollsLeft, needs } = view.beacon!;
  if (stage !== 0 && stage !== 1 && stage !== 2) return null;
  const quota = beaconQuota(view.seatCount);
  const you = view.viewer === "player" && view.phase === "action" ? view.you : null;
  return <section className="beacon-quest" aria-label="灯塔救援" data-stage={stage}>
    <img className="beacon-art" src={beaconArt(stage)} alt="" key={stage} />
    <div className="beacon-mission" aria-live="polite">
      <strong>{milestones[stage]} <small>{stage + 1}/{BEACON_STAGES.length}</small></strong>
      <span className="beacon-day" data-urgent={rollsLeft <= 3}>
        {rollsLeft ? "还剩 " + rollsLeft + " 投" : "最后一轮"}
        <span aria-hidden="true"><i style={{ width: (rollsLeft / BEACON_ROLLS * 100) + "%" }} /></span>
      </span>
    </div>
    {BEACON_STAGES[stage].map(resource => {
      const count = quota - needs[resource];
      const supplied = !needs[resource];
      const content = <>
        <ResourceImage resource={resource} />
        <span>{RESOURCE_LABEL[resource]}</span>
        <strong key={count}>{count}/{quota}</strong>
        {you && <small>{supplied ? "已备齐" : you.hand[resource] ? "交 1 张" : "手中暂无"}</small>}
      </>;
      return you
        ? <button type="button" key={resource} className="supply-card" data-resource={resource} data-full={supplied}
          disabled={locked || !you.actions.canSupply || supplied || !you.hand[resource]}
          aria-label={"交一张" + RESOURCE_LABEL[resource] + "，已收集 " + count + "/" + quota}
          onClick={() => send({ type: "supply", stage, resource })}>{content}</button>
        : <div className="supply-card" key={resource} data-resource={resource} data-full={supplied}>{content}</div>;
    })}
  </section>;
}

export function BeaconResult({ beacon, seatCount, children }: { beacon: BeaconView; seatCount: SeatCount; children: ReactNode }) {
  const lit = beacon.outcome === "lit";
  const total = BEACON_STAGES.flat().length * beaconQuota(seatCount);
  const delivered = BEACON_STAGES.slice(0, beacon.stage + 1).flat().length * beaconQuota(seatCount) - countCards(beacon.needs);
  return <section className="winner-banner beacon-result" data-testid="winner" data-outcome={beacon.outcome}>
    <img src={beaconArt(beacon.stage)} className="beacon-art" alt="" />
    <div>
      <h1>{lit ? "灯塔亮了，全桌获胜！" : "风暴来了，救援失败"}</h1>
      <p>投骰 {BEACON_ROLLS - beacon.rollsLeft} 次 · 收集 {delivered}/{total} 张材料</p>
    </div>
    {lit && children}
  </section>;
}
