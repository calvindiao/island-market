import { countCards, WINNING_SCORE } from "../shared/model";
import type { MarketOffer, PublicState, SeatId, View } from "../shared/model";
import { availableActions, hiddenScore, publicScore, teamScores } from "./rules";
import type { Snapshot } from "./rules";

export function projectView(state: Snapshot, seatId: SeatId | null, now: number): View {
  const goal = state.goal ?? WINNING_SCORE;
  const publicState: PublicState = {
    ...(!state.beacon && { goal }),
    ...(state.teams && { teams: { ...structuredClone(state.teams), scores: teamScores(state) } }),
    ...(state.beacon && { beacon: structuredClone(state.beacon) }),
    ...(state.rush && { rush: {
      interval: state.rush.interval, votes: [...state.rush.votes], nextRobber: state.rush.nextRobber,
    } }),
    ...(state.tide && { tide: structuredClone(state.tide) }),
    protocolVersion: 1,
    gameKind: state.gameKind,
    gameId: state.gameId,
    version: state.version,
    mapId: state.map.id,
    templateVersion: state.map.templateVersion,
    seatCount: state.seatCount,
    rulesId: state.rulesId,
    phase: state.phase,
    phaseId: state.phaseId,
    turn: state.turn,
    actor: state.actor,
    primarySeatId: state.primarySeatId,
    secondarySeatId: state.secondarySeatId,
    turnRole: state.turnRole,
    setupStep: state.setupStep,
    deadlineAt: state.deadlineAt,
    pausedRemainingMs: state.pausedRemainingMs,
    serverNow: now,
    seats: state.seats.map((seat) => ({
      id: seat.id,
      name: seat.name,
      score: publicScore(state, seat.id),
      ...(goal > WINNING_SCORE && { festivals: seat.festivals ?? 0 }),
      resourceCount: countCards(seat.hand),
      developmentCount: seat.development.length,
      knights: seat.knights,
      roadLength: seat.roadLength,
    })),
    buildings: Object.fromEntries(Object.entries(state.buildings).map(([id, building]) => [
      id, { seat: building.seat, kind: building.kind },
    ])),
    roads: { ...state.roads },
    robberTileId: state.robberTileId,
    roll: state.roll ? {
      ...(state.roll.production && { production: structuredClone(state.roll.production) }),
      id: state.roll.id, dice: [state.roll.dice[0], state.roll.dice[1]], seatId: state.roll.seatId, turn: state.roll.turn,
    } : null,
    awards: { longestRoad: state.awards.longestRoad, largestArmy: state.awards.largestArmy },
    discarding: state.seats.filter(({ id }) => state.discards[id]).map(({ id }) => id),
    freeRoadsRemaining: state.freeRoadsRemaining,
    winner: state.winner ? { seatId: state.winner.seatId, score: state.winner.score } : null,
    event: state.event
      ? { kind: state.event.kind, seatId: state.event.seatId, targetSeatId: state.event.targetSeatId,
          ...(state.event.pieceId && { pieceId: state.event.pieceId }) } : null,
  };
  const market = state.marketOffer;
  if (seatId === null || !state.seats[seatId]) return {
    ...publicState, viewer: "public",
    ...(state.rush && { listings: state.rush.listings.map(({ from, give, want }) =>
      ({ from, give: { ...give }, want: { ...want } })) }),
    ...(market && { tableOffer: { from: market.from, give: { ...market.give }, want: { ...market.want } } }),
  };
  const seat = state.seats[seatId];
  const theft = state.lastTheft;
  function visibleOffer(offer: MarketOffer): MarketOffer {
    const response = offer.responses[seat.id];
    return {
      ...offer, give: { ...offer.give }, want: { ...offer.want },
      responses: offer.from === seat.id ? { ...offer.responses } : response ? { [seat.id]: response } : {},
    };
  }
  return {
    ...publicState,
    viewer: "player",
    ...(state.rush && { freeRoadsRemaining: state.rush.roads[seatId] ?? 0 }),
    you: {
      ...(state.tradeReply?.from === seatId && state.tradeReply.phaseId === state.phaseId
        && { tradeReply: { seatId: state.tradeReply.to, accepted: state.tradeReply.accepted } }),
      seatId,
      host: seatId === 0,
      hand: { ...seat.hand },
      development: seat.development.map(({ id, kind, boughtTurn }) => ({ id, kind, boughtTurn })),
      hiddenPoints: hiddenScore(state, seatId),
      offers: state.offers.filter(({ from, to }) => from === seatId || to === seatId)
        .map(({ id, revision, phaseId, from, to, give, want }) => ({ id, revision, phaseId, from, to, give: { ...give }, want: { ...want } })),
      ...(market && { marketOffer: visibleOffer(market) }),
      ...(state.rush && { listings: state.rush.listings.map(visibleOffer) }),
      lastTheft: theft && (seatId === theft.from || seatId === theft.to)
        ? { id: theft.id, from: theft.from, to: theft.to, resource: theft.resource } : null,
      actions: availableActions(state, seatId),
    },
  };
}
