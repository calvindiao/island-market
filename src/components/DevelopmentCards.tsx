import { useLayoutEffect, useRef, useState } from "react";
import { DEVELOPMENT_LABEL, RESOURCE_LABEL, RESOURCES } from "../shared/model";
import type { DevelopmentCard, DevelopmentKind, PlayerView, Resource } from "../shared/model";
import { ERROR_MESSAGES, type Action } from "../shared/protocol";
import { DevelopmentArt } from "./DevelopmentArt";
import { ResourceImage } from "./TableMarket";
import "./DevelopmentCards.css";

interface Controls {
  view: PlayerView;
  locked: boolean;
  send: (action: Action) => void;
  roomMessage?: string;
}

const effects: Record<DevelopmentKind, string> = {
  knight: "移动盗贼，选一位相邻玩家，随机抽 1 张资源。",
  "victory-point": "立即计入你的总分，无需打出。",
  "road-building": "最多免费铺 2 条路，可提前结束。",
  "year-of-plenty": "从银行拿 2 张资源，可选同种。",
  monopoly: "选一种资源，收走其他玩家手中该资源的全部牌。",
};

function availability(view: PlayerView, card: DevelopmentCard) {
  const { actions, seatId } = view.you;
  if (card.kind === "victory-point") return "+1 暗分";
  if (view.pausedRemainingMs !== null) return "已暂停";
  if (card.boughtTurn === view.turn) return view.rush ? "下次掷骰后" : view.seatCount === 4 ? "下回合" : "下次行动";
  if (actions.developmentPlayed) return "已出过牌";
  if (card.kind === "year-of-plenty" && actions.plentyCount === 0) return "银行已空";
  if (actions.canSkipRoads || actions.robberTiles.length || actions.victims.length) return "行动中";
  if (!view.rush && view.actor !== seatId) return "等待回合";
  if (card.kind === "road-building" && (view.phase === "roll" || view.phase === "action")) return "无路可铺";
  return "暂不可用";
}

export function PurchaseReceipt({ view }: Pick<Controls, "view">) {
  const latest = view.you.development.at(-1);
  if (!latest || latest.boughtTurn !== view.turn) return null;
  return <div key={latest.id} className="development-receipt" role="status">
    <DevelopmentArt kind={latest.kind} />
    <span><strong>抽到{DEVELOPMENT_LABEL[latest.kind]}</strong>
      {latest.kind === "victory-point" ? "暗分 +1，已计入总分" : view.rush ? "下次自动掷骰后可用"
        : view.seatCount === 4 ? "你的下回合可用" : "下次行动时可用"}
    </span>
  </div>;
}

function CardForm({ view, card, locked, send, roomMessage }: Controls & { card: DevelopmentCard }) {
  const [choices, setChoices] = useState<(Resource | "")[]>(["", ""]);
  const [submitted, setSubmitted] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const monopoly = card.kind === "monopoly";
  const count = monopoly ? 1 : view.you.actions.plentyCount ?? 2;
  const chosen = choices.slice(0, count).filter((value): value is Resource => !!value);
  const complete = chosen.length === count && count > 0;
  const failed = submitted && roomMessage === ERROR_MESSAGES["bank-unavailable"];
  function choose(index: number, value: Resource | "") {
    setSubmitted(false);
    setChoices(current => current.map((resource, i) => index === i ? value : resource));
  }
  useLayoutEffect(() => {
    form.current?.scrollIntoView({ block: "nearest" });
  }, [complete, failed]);
  return <form className="development-picker" ref={form} onSubmit={event => {
    event.preventDefault();
    if (locked || !complete) return;
    setSubmitted(true);
    send(monopoly ? { type: "play-development", cardId: card.id, resource: chosen[0] }
      : { type: "play-development", cardId: card.id, resources: chosen });
  }}>
    <div className="market-tokens">
      {RESOURCES.map(resource => {
        const amount = chosen.filter(value => value === resource).length;
        return <button key={resource} type="button" disabled={locked}
          className={`market-token hand-card--${resource}`} data-selected={amount > 0}
          aria-label={`选择${RESOURCE_LABEL[resource]}`} aria-pressed={amount > 0}
          onClick={() => choose(choices[0] ? count - 1 : 0, resource)}>
          <ResourceImage resource={resource} />{RESOURCE_LABEL[resource]}
          {amount > 0 && <b>{amount}</b>}
        </button>;
      })}
    </div>
    <div className="development-confirm">
      {Array.from({ length: count }, (_, i) => {
        const label = monopoly ? "指定资源" : i ? "第二张资源" : "第一张资源";
        return <select key={label} value={choices[i]} aria-label={label} disabled={locked}
          onChange={event => choose(i, event.target.value as Resource | "")}>
          <option value="">{monopoly ? "指定资源" : i ? "第二张" : "第一张"}</option>
          {RESOURCES.map(resource => <option key={resource} value={resource}>{RESOURCE_LABEL[resource]}</option>)}
        </select>;
      })}
      <button type="submit" className="primary" disabled={locked || !complete}>确认{DEVELOPMENT_LABEL[card.kind]}</button>
    </div>
    {failed && <p role="alert">银行没有足够的这种资源，请重新选择。</p>}
  </form>;
}

export function DevelopmentCards(props: Controls) {
  const { view, locked, send } = props;
  const [selected, setSelected] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<{ version: number; hand: PlayerView["you"]["hand"]; cardId: string }>();
  const { development, actions, hand } = view.you;
  // A concurrent client can change our hand in Rush. Only describe gains if
  // this exact play is the next committed action, never infer from other seats.
  const received = attempt && attempt.version + 1 === view.version && view.event?.kind === "play-development" &&
      view.event.seatId === view.you.seatId && !development.some(card => card.id === attempt.cardId)
    ? RESOURCES.filter(r => hand[r] > attempt.hand[r]).map(r => `${hand[r] - attempt.hand[r]} 张${RESOURCE_LABEL[r]}`)
    : undefined;
  return <details className="private-panel development-cards" open={development.length > 0 || !!received || undefined}>
    <summary><strong>发展卡</strong><span>{development.length} 张</span></summary>
    {received && <p role="status" className="development-result">
      {received.length ? `获得 ${received.join("、")}` : "其他玩家没有这种资源。"}
    </p>}
    {development.length === 0 ? (!received && <p className="private-note">买到的发展卡会出现在这里。</p>) : <>
      <p className="development-timing">{view.rush
        ? "两次掷骰间可打 1 张。新卡下次自动掷骰后可用。"
        : view.seatCount === 4 ? "每回合可打 1 张，掷骰前后均可。"
          : "主行动和配对行动各可打 1 张。"}</p>
      {development.map(card => {
        const picker = card.kind === "monopoly" || card.kind === "year-of-plenty";
        const playable = actions.playCardIds.includes(card.id);
        const open = picker && selected === card.id && playable;
        const label = DEVELOPMENT_LABEL[card.kind];
        let effect = effects[card.kind];
        if (card.kind === "year-of-plenty") {
          if (actions.plentyCount === 0) effect = "等银行补充资源后再领取。";
          if (actions.plentyCount === 1) effect = "银行仅剩 1 张资源，这次只能领取 1 张。";
        }
        if (card.kind === "knight" && view.rush) effect = "移动盗贼，系统随机选一位相邻玩家，抽 1 张资源。";
        if (card.kind === "knight" && view.teams) effect = "移动盗贼，随机抽取一位相邻对手的 1 张资源。";
        if (card.kind === "monopoly" && view.teams) effect = "选一种资源，收走所有对手手中这种资源的全部牌。";
        return <article key={card.id} className="development-card" data-card-kind={card.kind}>
          <div className="development-row">
            <DevelopmentArt kind={card.kind} />
            <div><h3>{label}</h3><p>{effect}</p></div>
            {playable ? <button className={open ? "secondary" : "primary"} type="button" disabled={locked}
              aria-label={`${open ? "收起" : "打出"}${label}`} aria-expanded={picker ? open : undefined}
              onClick={() => picker ? setSelected(open ? null : card.id) : send({ type: "play-development", cardId: card.id })}>
              {open ? "收起" : "打出"}
            </button> : <strong className="development-state">{availability(view, card)}</strong>}
          </div>
          {open && <CardForm {...props} card={card} send={action => {
            setAttempt({ version: view.version, hand, cardId: card.id });
            send(action);
          }} />}
        </article>;
      })}
    </>}
  </details>;
}
