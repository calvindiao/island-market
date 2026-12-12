import type { GameSnapshot, RuleInput } from "../platform/contracts";
import { canPay, countCards, RESOURCES } from "../shared/model";
import type { IslandMap, IslandOptions, PlayerView, SeatId } from "../shared/model";
import type { Action } from "../shared/protocol";
import { projectView } from "./projection";
import { applyCommand, createSnapshot, joinSnapshot } from "./rules";
import type { Snapshot } from "./rules";
import { chooseAction, chooseDiscard, harvestKey } from "./strategy";

export function createPractice(map: IslandMap, name: string, input: RuleInput, options: IslandOptions = {}): Snapshot {
  let state = createSnapshot(map, name, input, 4, options);
  state.practice = true;
  for (const name of ["电脑·白帆", "电脑·青松", "电脑·赤陶"]) {
    state = joinSnapshot(state, name)!.state;
  }
  const started = applyCommand(state, 0, {
    type: "command", id: input.random.id(), gameId: state.gameId, phaseId: state.phaseId, action: { type: "start" },
  }, input);
  if (!started.ok) throw Error("Cannot start a practice table");
  return started.state;
}

export function isPractice(state: GameSnapshot): state is Snapshot {
  return state.gameKind === "island" && state.practice === true;
}

export function nextComputerSeat(state: Snapshot): SeatId | null {
  if (!state.practice || state.pausedRemainingMs !== null || state.phase === "finished") return null;
  if (state.phase === "discard") return state.seats.find(({ id }) => id !== 0 && state.discards[id])?.id ?? null;
  if (state.rush && state.phase === "action") {
    const { votes, listings } = state.rush;
    const bots = state.seats.slice(1);
    const reply = bots.find(({ id }) => listings.some(offer => offer.from !== id && !offer.responses[id]));
    if (reply) return reply.id;
    const { beacon } = state;
    if (beacon) {
      // A new stage may need a card from someone who already voted.
      const helper = bots.find(({ hand }) => RESOURCES.some(r => hand[r] && beacon.needs[r]));
      if (helper) return helper.id;
      // With no more votes, only schedule a bank move if at least one
      // exchange can succeed. An idle table must still wake for the storm.
      if (beacon.rollsLeft === 0) {
        if (!RESOURCES.some(r => beacon.needs[r] && state.bank[r])) return null;
        return bots.find(({ hand }) => RESOURCES.some(r => hand[r] >= 2))?.id ?? null;
      }
    }
    return bots.find(({ id }) => !votes.includes(id))?.id ?? null;
  }
  if (state.marketOffer) {
    const market = state.marketOffer;
    const next = state.seats.find(({ id }) => id !== 0 && id !== market.from && !market.responses[id]);
    if (next) return next.id;
  }
  const offer = state.offers.find(offer => offer.to !== 0 && offer.phaseId === state.phaseId);
  return offer?.to ?? (state.actor === 0 ? null : state.actor);
}

export function practiceAction(view: PlayerView, denied = new Set<string>()): Action {
  const discard = view.you.actions.discard;
  if (discard) return { type: "discard", requestId: discard.id, cards: chooseDiscard(view) };
  const market = view.you.listings?.find(o => o.from !== view.you.seatId && !o.responses[view.you.seatId])
    ?? view.you.marketOffer;
  const offer = market && market.from !== view.you.seatId && !market.responses[view.you.seatId] ? market
    : view.you.offers.find(offer => offer.to === view.you.seatId);
  if (offer) {
    const accept = canPay(view.you.hand, offer.want) && countCards(offer.give) >= countCards(offer.want);
    return { type: "respond-trade", offerId: offer.id, revision: offer.revision, response: accept ? "accept" : "decline" };
  }
  const action = chooseAction(view, denied);
  if (view.you.actions.canVote && action.type === "end-turn") return { type: "vote-roll", ready: true, turn: view.turn };
  return action;
}

export function playComputer(state: Snapshot, input: RuleInput) {
  const seat = nextComputerSeat(state);
  if (seat === null) return null;
  const view = projectView(state, seat, input.now);
  if (view.viewer !== "player") throw Error("Missing computer seat");
  const command = { type: "command" as const, id: input.random.id(), gameId: state.gameId, phaseId: state.phaseId };
  const denied = new Set<string>();
  let action = practiceAction(view);
  for (;;) {
    const result = applyCommand(state, seat, { ...command, action }, input);
    if (result.ok) return { state: result.state, seat, action };
    if (action.type === "respond-trade" && action.response === "accept" && result.error === "trade-unavailable") {
      action = { ...action, response: "decline" };
      continue;
    }
    // A rejected harvest reveals only that this particular combination is unavailable.
    const key = action.type === "tide-trade" ? "tide:" + action.want
      : action.type === "bank-trade" ? action.give + ":" + action.want
      : action.type === "play-development" && action.resources ? harvestKey(action.resources) : null;
    if (result.error !== "bank-unavailable" || !key || denied.has(key)) throw Error("Illegal computer action: " + result.error);
    denied.add(key);
    action = practiceAction(view, denied);
  }
}
