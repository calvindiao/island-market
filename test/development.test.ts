import assert from "node:assert/strict";
import { test } from "node:test";
import templates from "../island-maps.json" with { type: "json" };
import { playComputer } from "../src/game/practice";
import { projectView } from "../src/game/projection";
import { applyCommand, availableActions, createSnapshot, joinSnapshot, migrateIslandSnapshot, rollOnDeadline } from "../src/game/rules";
import type { RuleInput, Snapshot } from "../src/game/rules";
import { geometry, mapsForSeats } from "../src/shared/maps";
import { COSTS, emptyCounts, PIECE_LIMITS, RESOURCES } from "../src/shared/model";
import type { Bundle, DevelopmentKind, IslandMode, SeatCount, SeatId } from "../src/shared/model";
import { commandSchema } from "../src/shared/protocol";
import type { Action, ErrorCode } from "../src/shared/protocol";

let serial = 0;
const input: RuleInput = { now: 1_000, random: { id: () => "card-test-" + ++serial, int: () => 0 } };

function command(state: Snapshot, action: Action) {
  return { type: "command" as const, id: input.random.id(), gameId: state.gameId, phaseId: state.phaseId, action };
}

function send(state: Snapshot, action: Action, seat = state.actor ?? 0): Snapshot {
  const result = applyCommand(state, seat, command(state, action), input);
  if (!result.ok) assert.fail(action.type + " failed with " + result.error);
  return result.state;
}

function reject(state: Snapshot, action: Action, error: ErrorCode, seat = state.actor ?? 0) {
  const before = structuredClone(state);
  assert.deepEqual(applyCommand(state, seat, command(state, action), input), { ok: false, error });
  assert.deepEqual(state, before);
}

function table(size: SeatCount = 4, mode: IslandMode = "classic") {
  const map = mapsForSeats(size)[0];
  let state = createSnapshot(map, "Host", input, size, { mode });
  for (let i = 1; i < size; i++) state = joinSnapshot(state, "Player " + i)!.state;
  state = send(state, { type: "start" });
  const placements = templates.maps.find(template => template.id === map.id)!.checks.openingExample;
  for (const { vertexId, roadEdgeId } of placements.slice(0, size * 2)) {
    state = send(state, { type: "place-settlement", vertexId });
    state = send(state, { type: "place-road", edgeId: roadEdgeId });
  }
  assert.equal(state.phase, mode === "rush" ? "action" : "roll");
  return state;
}

function deal(state: Snapshot, kind: DevelopmentKind, seat = state.actor!) {
  const id = input.random.id();
  state.seats[seat].development.push({ id, kind, boughtTurn: 0 });
  return id;
}

function eightPoints(state: Snapshot) {
  for (const building of Object.values(state.buildings)) {
    if (building.seat === 0) building.kind = "city";
  }
  for (let i = 0; i < 4; i++) deal(state, "victory-point");
}

function leaveInBank(state: Snapshot, stock: Bundle) {
  for (const item of RESOURCES) {
    state.seats[3].hand[item] += state.bank[item] - (stock[item] ?? 0);
    state.bank[item] = stock[item] ?? 0;
  }
}

test("a third knight at eight points ends a four-seat game immediately, before or after rolling", () => {
  const start = table();
  for (const state of [start, send(start, { type: "roll" })]) {
    eightPoints(state);
    state.seats[0].knights = 2;
    const cardId = deal(state, "knight");
    const won = send(state, { type: "play-development", cardId });
    assert.equal(won.awards.largestArmy, 0);
    assert.equal(won.phase, "finished");
    assert.deepEqual(won.winner, { seatId: 0, score: 10 });
    assert.equal(won.returnPhase, null);
    assert.equal(won.deadlineAt, null);
    assert.deepEqual(availableActions(won, 0).robberTiles, []);
    reject(won, { type: "move-robber", tileId: state.map.tiles[0].id }, "not-allowed");
  }
});

test("the first free road can finish the game without building or skipping the second", () => {
  let state = table();
  eightPoints(state);
  const board = geometry(state.map);
  const ring = [...board.tileVertices.values()].find(vertices => vertices.every(id => !state.buildings[id]))!;
  const edges = ring.map((id, i) => board.vertices.get(id)!.edges.find(edge =>
    board.edges.get(edge)!.vertices.includes(ring[(i + 1) % ring.length]))!);
  state.roads = Object.fromEntries(edges.slice(0, 4).map(id => [id, 0]));
  state = send(state, { type: "play-development", cardId: deal(state, "road-building") });
  state = send(state, { type: "place-road", edgeId: edges[4] });
  assert.equal(state.awards.longestRoad, 0);
  assert.deepEqual(state.winner, { seatId: 0, score: 10 });
  assert.equal(state.freeRoadsRemaining, 0);
  assert.equal(state.returnPhase, null);
  reject(state, { type: "skip-free-roads" }, "not-allowed");
});

test("free road allowance respects the last physical piece, then rejects another road card", () => {
  let state = table();
  const edges = [...geometry(state.map).edges.keys()];
  state.roads = Object.fromEntries(edges.slice(0, PIECE_LIMITS.road - 1).map(id => [id, 0]));
  const cardId = deal(state, "road-building");
  const hand = state.seats[0].hand;
  state = send(state, { type: "play-development", cardId });
  assert.equal(state.freeRoadsRemaining, 1);
  state = send(state, { type: "place-road", edgeId: availableActions(state, 0).roads[0] });
  assert.equal(state.phase, "roll");
  assert.deepEqual(state.seats[0].hand, hand);
  state.turn += 4;
  const blocked = deal(state, "road-building");
  assert.deepEqual(availableActions(state, 0).playCardIds, []);
  reject(state, { type: "play-development", cardId: blocked }, "card-unavailable");
});

test("Year of Plenty signals the drawable quantity privately and charges only a valid choice", () => {
  const state = table();
  const cardId = deal(state, "year-of-plenty");
  const play = { type: "play-development" as const, cardId };
  leaveInBank(state, { grain: 1, wood: 1 });
  assert.equal(availableActions(state, 0).plentyCount, 2);
  reject(state, { ...play, resources: ["grain", "grain"] }, "bank-unavailable");
  reject(state, { ...play, resources: ["grain"] }, "bank-unavailable");
  const hand = state.seats[0].hand;
  const paid = send(state, { ...play, resources: ["grain", "wood"] });
  assert.deepEqual(paid.bank, emptyCounts());
  assert.deepEqual(paid.seats[0].hand, { ...hand, grain: hand.grain + 1, wood: hand.wood + 1 });
  assert.equal(availableActions(paid, 0).developmentPlayed, true);
  assert.equal(availableActions(paid, 0).plentyCount, undefined);

  leaveInBank(state, { wood: 1 });
  assert.equal(availableActions(state, 0).plentyCount, 1);
  assert.equal(availableActions(state, 1).plentyCount, undefined);
  assert.ok(!JSON.stringify(projectView(state, null, 0)).includes("plentyCount"));
  reject(state, { ...play, resources: ["wood", "wood"] }, "bank-unavailable");
  reject(state, { ...play, resources: ["grain"] }, "bank-unavailable");
  const last = send(state, { ...play, resources: ["wood"] });
  assert.deepEqual(last.bank, emptyCounts());
  assert.deepEqual(last.seats[0].hand, { ...hand, wood: hand.wood + 1 });
  leaveInBank(state, {});
  assert.equal(availableActions(state, 0).plentyCount, 0);
  assert.deepEqual(availableActions(state, 0).playCardIds, []);
  reject(state, { ...play, resources: [] }, "bank-unavailable");
});

test("a practice opponent can draw the last resource or a mixed pair when ore runs out", () => {
  for (const stock of [{ wood: 1 }, { wood: 1, brick: 1 }]) {
    let state = send(table(), { type: "roll" });
    state = send(state, { type: "end-turn" });
    state = send(state, { type: "roll" });
    state.practice = true;
    const cardId = deal(state, "year-of-plenty");
    leaveInBank(state, stock);
    const result = playComputer(state, input)!;
    assert.equal(result.action.type, "play-development");
    assert.equal(result.action.cardId, cardId);
    assert.deepEqual(result.state.bank, emptyCounts());
  }
});

function fundCard(state: Snapshot, seat: SeatId = 0) {
  for (const item of RESOURCES) {
    const cost = (COSTS.development as Bundle)[item] ?? 0;
    state.bank[item] -= cost;
    state.seats[seat].hand[item] += cost;
  }
}

for (const size of [4, 5, 6, 7, 8] as const) {
  test(size + " seats: purchase stays private, survives recovery and unlocks at the next personal turn", () => {
    let state = table(size);
    reject(state, { type: "buy-development" }, "card-unavailable");
    state = send(state, { type: "roll" });
    state.deck = ["year-of-plenty"];
    state.seats[0].hand.ore = 0;
    reject(state, { type: "buy-development" }, "insufficient-resources");
    const initialHand = { ...state.seats[0].hand };
    fundCard(state);
    const before = structuredClone(state);
    state = send(state, { type: "buy-development" });
    const cardId = state.seats[0].development[0].id;
    const play: Action = { type: "play-development", cardId, resources: ["ore", "ore"] };
    assert.equal(state.deckCursor, 1);
    assert.deepEqual(state.seats[0].hand, initialHand);
    assert.ok(!availableActions(state, 0).canBuyDevelopment);
    assert.equal(availableActions(state, 0).plentyCount, undefined);
    reject(state, { type: "buy-development" }, "card-unavailable");
    reject(state, play, "card-unavailable");
    // Change only the hidden draw. Public and opposing projections must match byte for byte.
    before.deck = ["victory-point"];
    const alternate = send(before, { type: "buy-development" });
    for (const peer of [null, ...state.seats.slice(1).map(player => player.id)]) {
      const view = projectView(state, peer, 0);
      assert.equal(view.seats[0].developmentCount, 1);
      assert.equal(JSON.stringify(view), JSON.stringify(projectView(alternate, peer, 0)));
    }
    state = migrateIslandSnapshot(JSON.parse(JSON.stringify(state)));
    state = send(state, { type: "end-turn" });
    for (let i = 0; state.actor !== 0 && i < 3 * size; i++) {
      state = send(state, state.phase === "roll" ? { type: "roll" } : { type: "end-turn" });
    }
    assert.equal(state.actor, 0);
    assert.equal(state.turnRole, size === 4 ? "primary" : "partner");
    assert.deepEqual(availableActions(state, 0).playCardIds, [cardId]);
    const ore = state.seats[0].hand.ore;
    state = send(state, play);
    assert.equal(state.seats[0].hand.ore, ore + 2);
    assert.equal(state.seats[0].development.length, 0);
    assert.equal(availableActions(state, 0).developmentPlayed, true);
    assert.equal(availableActions(state, 1).developmentPlayed, undefined);
  });
}

test("the final victory card scores even after playing an ordinary card in the same opportunity", () => {
  let state = send(table(), { type: "roll" });
  eightPoints(state);
  const village = [...geometry(state.map).vertices.values()].find(vertex =>
    !state.buildings[vertex.id] && vertex.neighbors.every(id => !state.buildings[id]))!;
  state.buildings[village.id] = { seat: 0, kind: "settlement" };
  state.deck = ["victory-point"];
  state = send(state, { type: "play-development", cardId: deal(state, "monopoly"), resource: "ore" });
  fundCard(state);
  assert.equal(availableActions(state, 0).developmentPlayed, true);
  assert.equal(availableActions(state, 0).canBuyDevelopment, true);
  state = send(state, { type: "buy-development" });
  const view = projectView(state, null, 0);
  assert.equal(view.phase, "finished");
  assert.equal(view.seats[0].score, 5);
  assert.deepEqual(view.winner, { seatId: 0, score: 10 });
  assert.deepEqual(availableActions(state, 0).playCardIds, []);
});

test("a knight keeps tied army ownership, steals privately, then allows a seven with a separate robber move", () => {
  let state = table();
  const tileId = state.map.tiles.find(tile => tile.id !== state.robberTileId)!.id;
  const vertices = geometry(state.map).tileVertices.get(tileId)!;
  state.buildings = {
    [vertices[0]]: { seat: 1, kind: "settlement" },
    [vertices[2]]: { seat: 2, kind: "settlement" },
    [vertices[4]]: { seat: 3, kind: "settlement" },
  };
  state.seats[1].hand = { ...emptyCounts(), grain: 1 };
  state.seats[2].hand = { ...emptyCounts(), wood: 1 };
  state.seats[3].hand = emptyCounts();
  state.seats[0].knights = 2;
  state.seats[2].knights = 3;
  state.awards.largestArmy = 2;
  const second = deal(state, "knight");
  state = send(state, { type: "play-development", cardId: deal(state, "knight") });
  assert.equal(state.awards.largestArmy, 2);
  assert.equal(state.phase, "robber");
  reject(state, { type: "roll" }, "not-allowed");
  reject(state, { type: "move-robber", tileId: state.robberTileId }, "invalid-location");
  state = send(state, { type: "move-robber", tileId });
  assert.deepEqual(availableActions(state, 0).victims, [1, 2]);
  reject(state, { type: "steal", targetSeatId: 3 }, "not-allowed");
  state = send(state, { type: "steal", targetSeatId: 1 });
  assert.equal(state.phase, "roll");
  for (const peer of [0, 1, 2, 3, null] as const) {
    const view = projectView(state, peer, 0);
    if (peer === 0 || peer === 1) {
      assert(view.viewer === "player" && view.you.lastTheft?.resource === "grain");
    } else assert.ok(!JSON.stringify(view).includes(state.lastTheft!.id));
  }
  reject(state, { type: "play-development", cardId: second }, "card-unavailable");
  const dice = [2, 3];
  const result = applyCommand(state, 0, command(state, { type: "roll" }),
    { ...input, random: { ...input.random, int: () => dice.shift()! } });
  assert(result.ok && result.state.phase === "robber");
  const empty = state.map.tiles.find(tile => tile.id !== tileId
    && geometry(state.map).tileVertices.get(tile.id)!.every(id => !state.buildings[id]))!;
  state = send(result.state, { type: "move-robber", tileId: empty.id });
  assert.equal(state.phase, "action");
  assert.equal(state.seats[0].knights, 3);
  reject(state, { type: "play-development", cardId: second }, "card-unavailable");
});

test("an eight-seat monopoly transfers only the declared resource and cannot repeat", () => {
  let state = table(8);
  state.bank.wood = 4;
  for (const player of state.seats) player.hand.wood = player.id + 1;
  const before = structuredClone(state);
  const cardId = deal(state, "monopoly");
  const play = { type: "play-development" as const, cardId, resource: "wood" as const };
  state = send(state, play);
  assert.equal(state.phase, "roll");
  assert.deepEqual(state.bank, before.bank);
  for (const { id, hand } of state.seats) {
    assert.deepEqual(hand, { ...before.seats[id].hand, wood: id ? 0 : 36 });
  }
  reject(state, play, "card-unavailable");
  state = send(state, { type: "roll" });
  reject(state, { ...play, cardId: deal(state, "knight"), resource: undefined }, "card-unavailable");
});

test("illegal payloads, borrowed IDs, paused turns and stale phases leave cards and hands untouched", () => {
  let state = table();
  const knight = deal(state, "knight");
  const rival = deal(state, "monopoly", 1);
  const play = { type: "play-development" as const, cardId: knight };
  const packet = command(state, play);
  for (const patch of [
    { cardId: "" }, { resource: "gold" }, { resources: ["grain", "wood", "ore"] }, { targetSeatId: 1 },
  ]) {
    assert(!commandSchema.safeParse({ ...packet, action: { ...play, ...patch } }).success);
  }
  reject(state, play, "card-unavailable", 1);
  reject(state, { ...play, cardId: rival, resource: "wood" }, "card-unavailable");
  reject(state, { ...play, cardId: deal(state, "victory-point") }, "card-unavailable");
  reject(state, { ...play, resource: "ore" }, "card-unavailable");
  reject(state, { ...play, cardId: deal(state, "monopoly") }, "card-unavailable");
  reject(state, { ...play, cardId: deal(state, "year-of-plenty") }, "card-unavailable");
  state = send(state, { type: "pause" });
  assert.deepEqual(availableActions(state, 0).playCardIds, []);
  assert.equal(availableActions(state, 0).plentyCount, undefined);
  reject(state, play, "not-allowed");
  state = send(state, { type: "resume" });
  state = send(state, { type: "roll" });
  assert.deepEqual(applyCommand(state, 0, packet, input), { ok: false, error: "stale-phase" });
  assert.ok(availableActions(state, 0).playCardIds.includes(knight));
});

test("Rush lets four players play different cards together and finish their own effects across a timed roll", () => {
  let state = table(4, "rush");
  const knight = deal(state, "knight", 0);
  const roads = deal(state, "road-building", 1);
  const plenty = deal(state, "year-of-plenty", 2);
  const monopoly = deal(state, "monopoly", 3);
  const next = state.seats.map(player => deal(state, "monopoly", player.id));
  const deadline = state.deadlineAt!;
  state = send(state, { type: "play-development", cardId: knight }, 0);
  state = send(state, { type: "play-development", cardId: roads }, 1);
  const ore = state.seats[2].hand.ore;
  state = send(state, { type: "play-development", cardId: plenty, resources: ["ore", "ore"] }, 2);
  assert.equal(state.seats[2].hand.ore, ore + 2);
  const circulating = state.rules.bankSize - state.bank.ore;
  state = send(state, { type: "play-development", cardId: monopoly, resource: "ore" }, 3);
  assert.equal(state.seats[3].hand.ore, circulating);
  assert.equal(state.deadlineAt, deadline);
  assert.equal(state.actor, null);
  for (const { id } of state.seats) {
    const actions = availableActions(state, id);
    assert.equal(actions.robberTiles.length > 0, id === 0);
    assert.equal(actions.canSkipRoads, id === 1);
    assert.deepEqual(actions.playCardIds, []);
    reject(state, { type: "play-development", cardId: next[id], resource: "ore" }, "card-unavailable", id);
  }

  const edgeId = availableActions(state, 1).roads[0];
  state = send(state, { type: "place-road", edgeId }, 1);
  state = rollOnDeadline(state, { ...input, now: deadline })!;
  assert.equal(state.roll?.turn, state.turn);
  assert.equal(state.rush!.roads[1], 1);
  assert.equal(state.rush!.knight[0], true);
  assert.deepEqual(availableActions(state, 0).playCardIds, []);
  assert.deepEqual(availableActions(state, 1).playCardIds, []);
  assert.deepEqual(availableActions(state, 2).playCardIds, [next[2]]);
  assert.deepEqual(availableActions(state, 3).playCardIds, [next[3]]);
  const tileId = availableActions(state, 0).robberTiles[0];
  state = send(state, { type: "move-robber", tileId }, 0);
  assert.equal(state.robberTileId, tileId);
  assert.equal(state.phase, "action");
  state = send(state, { type: "skip-free-roads" }, 1);
  assert.deepEqual(availableActions(state, 0).playCardIds, [next[0]]);
  assert.deepEqual(availableActions(state, 1).playCardIds, [next[1]]);
});
