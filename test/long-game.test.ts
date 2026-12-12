import assert from "node:assert/strict";
import { test } from "node:test";
import templates from "../island-maps.json" with { type: "json" };
import { playComputer } from "../src/game/practice";
import { projectView } from "../src/game/projection";
import { applyCommand, availableActions, createSnapshot, joinSnapshot, publicScore } from "../src/game/rules";
import type { RuleInput, Snapshot } from "../src/game/rules";
import { createGame, restoreGame, supportsRoomSetup } from "../src/platform/games";
import { geometry, mapsForSeats } from "../src/shared/maps";
import { countCards, emptyCounts, festivalCost, PIECE_LIMITS, RESOURCES, SCORE_GOALS } from "../src/shared/model";
import type { Bundle, IslandOptions, ScoreGoal, SeatCount, SeatId } from "../src/shared/model";
import { clientMessageSchema, commandSchema, type Action, type ErrorCode } from "../src/shared/protocol";

let serial = 0;
const input: RuleInput = { now: 1_000, random: { id: () => "goals-" + ++serial, int: () => 0 } };
const celebrate = { type: "celebrate" } as const;

function command(state: Snapshot, action: Action) {
  return commandSchema.parse({ type: "command", id: input.random.id(), gameId: state.gameId, phaseId: state.phaseId, action });
}

function send(state: Snapshot, action: Action, seat = state.actor ?? 0) {
  const result = applyCommand(state, seat, command(state, action), input);
  if (!result.ok) assert.fail(action.type + " failed with " + result.error);
  return result.state;
}

function reject(state: Snapshot, seat: SeatId, error: ErrorCode = "not-allowed") {
  const before = structuredClone(state);
  assert(!availableActions(state, seat).canCelebrate);
  assert.deepEqual(applyCommand(state, seat, command(state, celebrate), input), { ok: false, error });
  assert.deepEqual(state, before);
}

function table(options: IslandOptions = {}, size: SeatCount = 4) {
  const map = mapsForSeats(size)[0];
  let state = createSnapshot(map, "Host", input, size, options);
  for (let i = 1; i < size; i++) state = joinSnapshot(state, "Player " + i)!.state;
  state = send(state, { type: "start" });
  const opening = templates.maps.find(t => t.id === map.id)!.checks.openingExample;
  for (const { vertexId, roadEdgeId } of opening.slice(0, 2 * size)) {
    state = send(state, { type: "place-settlement", vertexId });
    state = send(state, { type: "place-road", edgeId: roadEdgeId });
  }
  return state;
}

function stock(state: Snapshot, seat: SeatId, cards: Bundle) {
  const hand = state.seats[seat].hand;
  for (const item of RESOURCES) {
    state.bank[item] += hand[item] - (cards[item] ?? 0);
    hand[item] = cards[item] ?? 0;
    assert(state.bank[item] >= 0);
  }
}

test("only supported goals reach new tables, practice, and restored public and private views", () => {
  const setup = { gameKind: "island", mapId: mapsForSeats(4)[0].id, seatCount: 4 } as const;
  for (const goal of SCORE_GOALS) {
    for (const practice of [true, false]) {
      const room = createGame({ ...setup, goal, practice }, "Host", input)!;
      const restored = restoreGame(JSON.parse(JSON.stringify(room.snapshot)));
      for (const seat of [0, null] as const) {
        const view = restored.project(seat, input.now);
        assert(view.gameKind === "island");
        assert.equal(view.goal, goal);
        assert.equal(view.seats[0].festivals, goal === 10 ? undefined : 0);
      }
    }
  }
  const base = createGame(setup, "Host", input)!;
  for (const bad of [0, 9, 11, 14, 18, 15.5, "17", null]) {
    const invalid = { ...setup, goal: bad as ScoreGoal };
    assert.equal(supportsRoomSetup(invalid), false);
    assert.equal(createGame(invalid, "Host", input), null);
    assert.throws(() => restoreGame({ ...base.snapshot, goal: bad }), /Unsupported room snapshot/);
  }
});

test("default and pre-goal saves still win at ten and do not accept celebrations", () => {
  const state = send(table(), { type: "roll" });
  stock(state, 0, { ore: 6, grain: 2 });
  state.seats[0].development = Array.from({ length: 5 }, () =>
    ({ id: input.random.id(), kind: "victory-point", boughtTurn: 0 }));
  state.awards.largestArmy = 0;
  state.seats[0].knights = 3;
  const { goal, ...old } = state;
  assert.equal(goal, 10);
  for (const raw of [state, old]) {
    const room = restoreGame(raw);
    const view = room.project(0, input.now);
    assert(view.gameKind === "island" && view.viewer === "player");
    assert.equal(view.goal, 10);
    assert.equal(view.you.actions.canCelebrate, undefined);
    assert.deepEqual(room.apply(0, command(state, celebrate), input), { ok: false, error: "not-allowed" });
    const build = { type: "upgrade-city", vertexId: view.you.actions.cities[0] } as const;
    const result = room.apply(0, command(state, build), input);
    assert(result.ok);
    const screen = result.state.project(null, input.now);
    assert(screen.gameKind === "island");
    assert.deepEqual(screen.winner, { seatId: 0, score: 10 });
  }
});

test("a festival previews and charges the six largest remaining stacks with stable tie breaks", () => {
  let state = send(table({ goal: 17 }), { type: "roll" });
  const hand = { wood: 4, brick: 3, wool: 2, grain: 1, ore: 1 };
  stock(state, 0, hand);
  const cost = { wood: 3, brick: 2, wool: 1, grain: 0, ore: 0 };
  assert.deepEqual(festivalCost(Object.freeze(hand)), cost);
  assert.deepEqual(festivalCost({ wood: 2, brick: 2, wool: 2, grain: 2, ore: 2 }),
    { wood: 2, brick: 1, wool: 1, grain: 1, ore: 1 });
  const before = state;
  assert(availableActions(state, 0).canCelebrate);
  const message = command(state, celebrate);
  assert(clientMessageSchema.safeParse(message).success);
  assert(!clientMessageSchema.safeParse({ ...message, action: { ...celebrate, cost } }).success);
  const changed = { ...cost, wood: 2, ore: 1 };
  assert.deepEqual(applyCommand(state, 0, command(state, { ...celebrate, preview: changed }), input),
    { ok: false, error: "festival-changed" });
  assert.deepEqual(state.seats[0].hand, hand);
  state = send(state, { ...celebrate, preview: cost });
  assert.equal(state.deadlineAt, before.deadlineAt);
  assert.equal(state.phaseId, before.phaseId);
  for (const item of RESOURCES) {
    assert.equal(state.bank[item], before.bank[item] + cost[item]);
    assert.equal(state.seats[0].hand[item], hand[item] - cost[item]);
  }
  assert.deepEqual(state.event, { kind: "celebrate", seatId: 0 });
  for (const id of [0, 1, null] as const) {
    const screen = projectView(state, id, input.now);
    assert.equal(screen.seats[0].score, 3);
    assert.equal(screen.seats[0].festivals, 1);
    assert.equal(screen.seats[0].resourceCount, 5);
    assert(!("hand" in screen.seats[0] || "cost" in screen.event!));
  }
  assert.deepEqual(festivalCost(state.seats[0].hand), state.seats[0].hand);
  reject(state, 0, "insufficient-resources");
});

test("celebrations respect building windows, pause, pending cards, and market affordability", () => {
  let state = table({ goal: 15, mode: "tide" });
  for (const id of [0, 1] as const) stock(state, id, { wood: 6 });
  reject(state, 0);
  state = send(state, { type: "roll" });
  reject(state, 1);
  reject(send(state, { type: "pause" }), 0);
  stock(state, 0, { wood: 6 });
  state = send(state, { type: "offer-trade", give: { wood: 1 }, want: { wool: 1 } });
  assert(state.marketOffer);
  assert.equal(send(state, celebrate).marketOffer, undefined);

  state = table({ goal: 15, mode: "rush" });
  for (const id of [0, 1, 2, 3] as const) stock(state, id, { [RESOURCES[id]]: 6 });
  for (const [id, kind] of [[0, "knight"], [1, "road-building"]] as const) {
    const cardId = input.random.id();
    state.seats[id].development.push({ id: cardId, kind, boughtTurn: 0 });
    state = send(state, { type: "play-development", cardId }, id);
    reject(state, id);
  }
  const pending = structuredClone(state.rush);
  state = send(send(state, celebrate, 2), celebrate, 3);
  assert.deepEqual(state.rush, pending);
  assert.deepEqual(state.seats.map(seat => seat.festivals ?? 0), [0, 0, 1, 1]);
});

test("partners and simultaneous players can win with a festival and a private point", () => {
  for (const [mode, goal, size] of [["classic", 15, 5], ["tide", 16, 8], ["rush", 17, 7]] as const) {
    let state = table({ mode, goal }, size);
    if (!state.rush) {
      state = send(send(state, { type: "roll" }), { type: "end-turn" });
      assert.equal(state.turnRole, "partner");
    }
    const seat = state.actor ?? 6;
    state.seats[seat].development.push({ id: input.random.id(), kind: "victory-point", boughtTurn: 0 });
    state.seats[seat].festivals = goal - 5;
    stock(state, seat, { wool: 12 });
    state = send(state, celebrate, seat);
    assert.equal(state.winner, null);
    assert.equal(publicScore(state, seat), goal - 2);
    assert(availableActions(state, seat).canCelebrate);
    const restored = restoreGame(JSON.parse(JSON.stringify(state)));
    const result = restored.apply(seat, command(state, celebrate), input);
    assert(result.ok);
    const screen = result.state.project(null, input.now);
    assert(screen.gameKind === "island");
    assert.equal(screen.phase, "finished");
    assert.equal(screen.seats[seat].score, goal - 1);
    assert.deepEqual(screen.winner, { seatId: seat, score: goal });
    assert.equal(screen.deadlineAt, null);
    assert.deepEqual(result.state.apply(seat, command(result.state.snapshot as Snapshot, celebrate), input),
      { ok: false, error: "not-allowed" });
  }
});

test("a computer invests in production early and takes a guaranteed last point over a trade", () => {
  const state = send(table({ goal: 16 }), { type: "roll" });
  state.practice = true;
  state.actor = state.primarySeatId = 1;
  stock(state, 1, { wood: 4, grain: 2, ore: 2 });
  const trade = playComputer(state, input)!;
  assert.deepEqual(trade.action, { type: "bank-trade", give: "wood", want: "ore" });
  assert.equal(playComputer(trade.state, input)?.action.type, "upgrade-city");
  state.seats[1].festivals = 12;
  state.seats[1].development.push({ id: input.random.id(), kind: "victory-point", boughtTurn: 0 });
  const win = playComputer(state, input)!;
  assert.deepEqual(win.action, celebrate);
  assert.deepEqual(win.state.winner, { seatId: 1, score: 16 });
});

test("a computer can finish at 17 with no pieces or cards left, repeating festivals in one turn", () => {
  let state = send(table({ goal: 17 }), { type: "roll" });
  state.practice = true;
  state.actor = state.primarySeatId = 1;
  state.deckCursor = state.deck.length;
  const board = geometry(state.map);
  const spots = [...board.vertices.keys()];
  state.buildings = {};
  for (let i = 0; i < PIECE_LIMITS.city + PIECE_LIMITS.settlement; i++) {
    state.buildings[spots[i]] = { seat: 1, kind: i < PIECE_LIMITS.city ? "city" : "settlement" };
  }
  state.roads = Object.fromEntries([...board.edges.keys()].slice(0, PIECE_LIMITS.road).map(id => [id, 1]));
  stock(state, 1, { wood: 12, wool: 12 });
  assert.equal(publicScore(state, 1), 13);
  for (let i = 1; i <= 4; i++) {
    const move = playComputer(state, input);
    assert(move && move.seat === 1);
    assert.deepEqual(move.action, celebrate);
    state = move.state;
    assert.equal(publicScore(state, 1), 13 + i);
    assert.equal(countCards(state.seats[1].hand), 24 - 6 * i);
  }
  assert.deepEqual(state.seats[1].hand, emptyCounts());
  assert.deepEqual(state.winner, { seatId: 1, score: 17 });
  assert.equal(playComputer(state, input), null);
});
