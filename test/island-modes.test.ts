import assert from "node:assert/strict";
import { test } from "node:test";
import templates from "../island-maps.json" with { type: "json" };
import { projectView } from "../src/game/projection";
import { nextComputerSeat, playComputer } from "../src/game/practice";
import { advanceRush, rushWake } from "../src/game/rush";
import { applyCommand, availableActions, createSnapshot, joinSnapshot, migrateIslandSnapshot } from "../src/game/rules";
import type { RuleInput, Snapshot } from "../src/game/rules";
import { geometry, mapsForSeats } from "../src/shared/maps";
import { beaconNeeds, BEACON_ROLLS, mapForMode } from "../src/shared/party";
import { supportsRoomSetup } from "../src/platform/games";
import { RESOURCES, countCards, emptyCounts } from "../src/shared/model";
import type { Bundle, IslandOptions, SeatId } from "../src/shared/model";
import { actionSchema, commandSchema, type Action, type ErrorCode } from "../src/shared/protocol";

let serial = 0;
function input(now = 1000, dice?: [number, number]): RuleInput {
  const values = dice?.map(face => face - 1) ?? [];
  return { now, random: { id: () => "mode-" + ++serial, int: () => values.shift() ?? 0 } };
}

function submit(state: Snapshot, seat: SeatId, action: Action, env: RuleInput) {
  return applyCommand(state, seat, commandSchema.parse({
    type: "command", id: env.random.id(), gameId: state.gameId, phaseId: state.phaseId, action,
  }), env);
}

function send(state: Snapshot, seat: SeatId, action: Action, env = input()) {
  const result = submit(state, seat, action, env);
  if (!result.ok) assert.fail(action.type + " failed: " + result.error);
  return result.state;
}

function reject(state: Snapshot, seat: SeatId, action: Action, error: ErrorCode) {
  const before = structuredClone(state);
  assert.deepEqual(submit(state, seat, action, input()), { ok: false, error });
  assert.deepEqual(state, before);
}

function start(options: IslandOptions) {
  let state = createSnapshot(mapsForSeats(4)[0], "Host", input(), 4, options);
  for (let i = 1; i < 4; i++) state = joinSnapshot(state, "Player " + i)!.state;
  return send(state, 0, { type: "start" });
}

function table(options: IslandOptions = { mode: "rush" }) {
  let state = start(options);
  const opening = templates.maps.find(map => map.id === state.map.id)!.checks.openingExample;
  for (const { vertexId, roadEdgeId } of opening.slice(0, 8)) {
    state = send(state, state.actor!, { type: "place-settlement", vertexId });
    state = send(state, state.actor!, { type: "place-road", edgeId: roadEdgeId });
  }
  return state;
}

function deal(state: Snapshot, seat: SeatId, cards: Bundle) {
  const next = { ...emptyCounts(), ...cards };
  for (const r of RESOURCES) {
    state.bank[r] += state.seats[seat].hand[r] - next[r];
    assert.ok(state.bank[r] >= 0);
  }
  state.seats[seat].hand = next;
}

function expire(state: Snapshot, dice?: [number, number]) {
  assert.notEqual(state.deadlineAt, null);
  const result = advanceRush(state, input(state.deadlineAt!, dice));
  assert.ok(result);
  assert.equal(result.state.version, state.version + 1);
  return result.state;
}

test("Rush resolves a contested road once without charging the second builder", () => {
  let state = table();
  assert.equal(state.actor, null);
  for (const seat of [0, 2] as const) deal(state, seat, { wood: 1, brick: 1 });
  const shared = availableActions(state, 0).roads.find(id => availableActions(state, 2).roads.includes(id));
  assert.ok(shared);
  const action = { type: "place-road", edgeId: shared } as const;
  const deadline = state.deadlineAt;
  const phaseId = state.phaseId;
  state = send(state, 2, action);
  assert.equal(state.roads[shared], 2);
  assert.equal(state.deadlineAt, deadline);
  assert.equal(state.phaseId, phaseId);
  assert.equal(countCards(state.seats[2].hand), 0);
  reject(state, 0, action, "invalid-location");
  assert.equal(countCards(state.seats[0].hand), 2);
  assert.ok(!availableActions(state, 0).roads.includes(shared));
});

test("independent Rush listings keep replies private and competing confirmations cannot double spend", () => {
  let state = table();
  deal(state, 0, { wood: 1 });
  deal(state, 1, { brick: 1 });
  deal(state, 2, { grain: 1 });
  state = send(state, 0, { type: "offer-trade", give: { wood: 1 }, want: { grain: 1 } });
  state = send(state, 1, { type: "offer-trade", give: { brick: 1 }, want: { grain: 1 } });
  const [one, two] = state.rush!.listings.map(({ id, revision }) => ({ offerId: id, revision }));
  for (const key of [one, two]) state = send(state, 2, { type: "respond-trade", ...key, response: "accept" });
  const publicView = projectView(state, null, 1000);
  assert.equal(publicView.viewer, "public");
  assert.deepEqual(publicView.listings, [
    { from: 0, give: { wood: 1 }, want: { grain: 1 } },
    { from: 1, give: { brick: 1 }, want: { grain: 1 } },
  ]);
  const player = projectView(state, 0, 1000);
  assert.equal(player.viewer, "player");
  assert.deepEqual(player.you.listings!.map(offer => offer.responses), [{ 2: "accept" }, {}]);
  const confirm = { type: "confirm-trade", partnerSeatId: 2 } as const;
  reject(state, 0, { ...confirm, ...two }, "trade-unavailable");
  state = send(state, 1, { ...confirm, ...two });
  assert.equal(state.seats[2].hand.brick, 1);
  assert.equal(state.seats[1].hand.grain, 1);
  assert.equal(state.rush!.listings.length, 1);
  assert.deepEqual(state.rush!.listings[0].responses, {});
  reject(state, 0, { ...confirm, ...one }, "trade-unavailable");
  reject(state, 1, { ...confirm, ...two }, "trade-unavailable");
  assert.equal(state.seats[0].hand.wood, 1);
});

test("replacing a Rush quote invalidates the prior acceptance, spending its stock removes the quote", () => {
  let state = table();
  deal(state, 0, { wood: 1, brick: 1 });
  deal(state, 1, { ore: 2 });
  const quote = { type: "offer-trade", give: { wood: 1 }, want: { ore: 1 } } as const;
  state = send(state, 0, quote);
  const { id: offerId, revision } = state.rush!.listings[0];
  state = send(state, 1, { type: "respond-trade", offerId, revision, response: "accept" });
  state = send(state, 0, { ...quote, replace: { offerId, revision }, want: { ore: 2 } });
  assert.equal(state.rush!.listings[0].revision, revision + 1);
  reject(state, 0, { type: "confirm-trade", offerId, revision, partnerSeatId: 1 }, "trade-unavailable");
  reject(state, 0, { type: "confirm-trade", offerId, revision: revision + 1, partnerSeatId: 1 }, "trade-unavailable");
  state = send(state, 0, { type: "place-road", edgeId: availableActions(state, 0).roads[0] });
  assert.deepEqual(state.rush!.listings, []);
});

test("Rush votes can be revoked, cannot be counted twice and expire on early and scheduled rolls", () => {
  let state = table({ mode: "rush", interval: 8 });
  const vote = { type: "vote-roll", turn: state.turn, ready: true } as const;
  const phase = state.phaseId;
  reject(state, 0, { type: "roll" }, "not-allowed");
  reject(state, 2, { type: "end-turn" }, "not-allowed");
  state = send(state, 1, vote);
  state = send(state, 1, vote);
  assert.deepEqual(state.rush!.votes, [1]);
  state = send(state, 1, { ...vote, ready: false });
  for (const seat of [0, 2, 3] as const) state = send(state, seat, vote);
  assert.equal(state.roll, null);
  state = send(state, 1, vote, input(2000, [2, 3]));
  assert.deepEqual(state.roll!.dice, [2, 3]);
  assert.equal(state.phaseId, phase);
  assert.equal(state.deadlineAt, 10_000);
  assert.deepEqual(state.rush!.votes, []);
  reject(state, 1, vote, "stale-phase");
  const next = { ...vote, turn: state.turn };
  state = send(state, 0, next, input(3000));
  assert.equal(advanceRush(state, input(9999)), null);
  state = expire(state, [5, 6]);
  assert.equal(state.turn, vote.turn + 2);
  assert.equal(state.deadlineAt, 18_000);
  assert.deepEqual(state.rush!.votes, []);
  reject(state, 0, next, "stale-phase");
});

test("Rush resolves a stalled opening, preserves a paused clock and resumes once", () => {
  let state = start({ mode: "rush", interval: 12 });
  for (let i = 0; i < 16; i++) {
    assert.equal(state.phase, i % 2 === 0 ? "setup-settlement" : "setup-road");
    assert.equal(rushWake(state, 1000), state.deadlineAt);
    state = expire(state);
  }
  assert.equal(state.phase, "action");
  assert.equal(state.actor, null);
  const deadline = state.deadlineAt!;
  state = send(state, 0, { type: "pause" }, input(deadline - 400));
  assert.equal(rushWake(state, deadline), null);
  assert.equal(advanceRush(state, input(deadline)), null);
  state = send(state, 0, { type: "resume" }, input(deadline + 1000));
  assert.equal(state.deadlineAt, deadline + 1400);
  state = expire(state);
  assert.equal(state.turn, 2);
  assert.equal(state.deadlineAt, deadline + 1400 + 12_000);
});

test("a Rush seven spares nine cards, discards five of ten, times out all effects and rotates the robber", () => {
  let state = table();
  deal(state, 0, { wood: 9 });
  deal(state, 1, { brick: 10 });
  deal(state, 2, { ore: 10 });
  deal(state, 3, { grain: 1 });
  state = send(state, 0, { type: "offer-trade", give: { wood: 1 }, want: { grain: 1 } });
  state = expire(state, [3, 4]);
  assert.equal(state.phase, "discard");
  assert.deepEqual(state.rush!.listings, []);
  assert.equal(state.actor, 0);
  assert.deepEqual(Object.keys(state.discards), ["1", "2"]);
  assert.equal(state.discards[1]!.count, 5);
  assert.equal(availableActions(state, 0).canVote, false);
  const deadline = state.deadlineAt;
  state = expire(state);
  assert.equal(state.deadlineAt, deadline);
  state = expire(state);
  assert.equal(state.phase, "robber");
  assert.deepEqual(state.seats.map(s => countCards(s.hand)), [9, 5, 5, 1]);
  state = expire(state);
  assert.equal(state.phase, "steal");
  state = expire(state);
  assert.equal(state.lastTheft?.to, 0);
  assert.equal(state.actor, null);
  assert.equal(state.phase, "action");
  assert.equal(countCards(state.seats[0].hand), 10);
  state = expire(state, [6, 1]);
  assert.equal(state.actor, 1);
  assert.equal(state.discards[0]?.count, 5);
  assert.equal(state.rush!.nextRobber, 2);
});

test("a non-active Tide player exchanges once per arrival, with no charge for invalid or stale cargo", () => {
  let state = table({ mode: "tide" });
  const trade = { type: "tide-trade", turn: state.turn, want: "ore" } as const;
  deal(state, 2, { wood: 2, brick: 2 });
  reject(state, 2, trade, "not-allowed");
  state = send(state, 0, { type: "roll" }, input(2000, [1, 1]));
  assert.deepEqual(state.tide!.cargo, ["wood", "brick"]);
  assert.equal(availableActions(state, 2).canShip, true);
  reject(state, 2, { ...trade, want: "wood" }, "not-allowed");
  const before = state.seats[2].hand;
  const bank = state.bank;
  state = send(state, 2, trade);
  assert.equal(state.actor, 0);
  assert.equal(state.seats[2].hand.wood, before.wood - 1);
  assert.equal(state.seats[2].hand.brick, before.brick - 1);
  assert.equal(state.seats[2].hand.ore, before.ore + 1);
  assert.equal(state.bank.ore, bank.ore - 1);
  assert.deepEqual(state.tide!.served, [2]);
  assert.equal(availableActions(state, 2).canShip, false);
  reject(state, 2, trade, "not-allowed");
  state = send(state, 0, { type: "end-turn" });
  state = send(state, 1, { type: "roll" }, input(3000, [1, 1]));
  assert.equal(availableActions(state, 2).canShip, true);
  reject(state, 2, trade, "not-allowed");
  state = send(state, 2, { ...trade, turn: state.turn });
  assert.equal(state.seats[2].hand.ore, before.ore + 2);
});

test("Tide has ten distinct cargo pairs and the ship stays away after a seven", () => {
  const initial = table({ mode: "tide" });
  const pairs = new Set<string>();
  for (let total = 2; total <= 12; total++) {
    const first = Math.min(6, total - 1);
    let state = send(initial, 0, { type: "roll" }, input(2000, [first, total - first]));
    const [a, b] = state.tide!.cargo;
    assert.notEqual(a, b);
    deal(state, 1, { [a]: 1, [b]: 1 });
    if (total === 7) {
      state = send(state, 0, { type: "move-robber", tileId: availableActions(state, 0).robberTiles[0] });
      if (state.phase === "steal") state = send(state, 0, { type: "steal", targetSeatId: availableActions(state, 0).victims[0] });
      assert.equal(state.phase, "action");
      deal(state, 1, { [a]: 1, [b]: 1 });
      assert.equal(availableActions(state, 1).canShip, false);
      reject(state, 1, { type: "tide-trade", turn: state.turn, want: "ore" }, "not-allowed");
      continue;
    }
    pairs.add([a, b].sort().join("-"));
    assert.equal(availableActions(state, 1).canShip, true);
    const want = RESOURCES.find(r => r !== a && r !== b)!;
    state.seats[3].hand[want] += state.bank[want];
    state.bank[want] = 0;
    reject(state, 1, { type: "tide-trade", turn: state.turn, want }, "bank-unavailable");
  }
  assert.equal(pairs.size, 10);
});

test("party room options reject uneven teams, unsupported targets and forged actions", () => {
  for (const size of [4, 5, 6, 7, 8] as const) {
    const setup = { seatCount: size, mapId: mapsForSeats(size)[0].id, gameKind: "island" as const };
    assert.equal(supportsRoomSetup({ ...setup, mode: "teams", goal: 17 }), size % 2 === 0);
    assert(!supportsRoomSetup({ ...setup, mode: "teams", goal: 10 }));
    assert(supportsRoomSetup({ ...setup, mode: "beacon", interval: 12 }));
    assert(!supportsRoomSetup({ ...setup, mode: "beacon", goal: 15 }));
  }
  assert.throws(() => createSnapshot(mapsForSeats(5)[0], "H", input(), 5, { mode: "teams" }));
  assert(!actionSchema.safeParse({ type: "supply", stage: 3, resource: "wood" }).success);
  assert(!actionSchema.safeParse({ type: "gift", targetSeatId: 2, turn: 1, resource: "ore", count: 5 }).success);
  const ordinary = table();
  reject(ordinary, 0, { type: "supply", stage: 0, resource: "wood" }, "not-allowed");
  reject(ordinary, 0, { type: "gift", targetSeatId: 2, turn: 1, resource: "grain" }, "not-allowed");
});

test("only the host can exchange two seated opponents before setup", () => {
  let state = createSnapshot(mapsForSeats(4)[0], "Host", input(), 4, { mode: "teams" });
  assert.equal(state.goal, 15);
  assert.equal(state.rush!.interval, 8);
  const swap = { type: "swap-teams", first: 1, second: 2 } as const;
  reject(state, 0, swap, "not-allowed");
  for (let i = 1; i < 4; i++) state = joinSnapshot(state, "P" + i)!.state;
  reject(state, 1, swap, "not-allowed");
  reject(state, 0, { ...swap, first: 0 }, "not-allowed");
  const phase = state.phaseId;
  state = send(state, 0, swap);
  assert.equal(state.phaseId, phase + 1);
  assert.deepEqual(projectView(state, null, 0).teams!.sides, [0, 0, 1, 1]);
  state = send(state, 0, { type: "start" });
  reject(state, 0, swap, "not-allowed");
});

test("saved party games cannot be mistaken for a Rush room after a restart or rollback", () => {
  const teams = table({ mode: "teams" });
  const rescue = table({ mode: "beacon" });
  assert.equal(table().rulesVersion, 1);
  for (const saved of [teams, rescue]) {
    assert.equal(saved.rulesVersion, 2);
    assert.deepEqual(migrateIslandSnapshot(JSON.parse(JSON.stringify(saved))), saved);
    assert.throws(() => migrateIslandSnapshot({ ...saved, rulesVersion: 1 }));
    assert.throws(() => migrateIslandSnapshot({ ...saved, rush: undefined }));
  }
  assert.throws(() => migrateIslandSnapshot({ ...teams, beacon: rescue.beacon }));
  teams.teams!.sides[1] = 0;
  rescue.beacon!.rollsLeft = -1;
  assert.throws(() => migrateIslandSnapshot(teams));
  assert.throws(() => migrateIslandSnapshot(rescue));
});

test("a team gift is private, invalidates a spent quote and resets at the next roll", () => {
  let state = table({ mode: "teams" });
  deal(state, 0, { wood: 1, wool: 1 });
  deal(state, 2, {});
  const gift = { type: "gift", targetSeatId: 2, resource: "wood", turn: state.turn } as const;
  for (const targetSeatId of [0, 1, 7] as const) reject(state, 0, { ...gift, targetSeatId }, "not-allowed");
  reject(state, 0, { ...gift, resource: "brick" }, "insufficient-resources");
  reject(send(state, 0, { type: "pause" }), 0, gift, "not-allowed");
  assert(availableActions(state, 0).canGift);
  const a = send(state, 0, gift);
  const b = send(state, 0, { ...gift, resource: "wool" });
  for (const id of [null, 1, 3] as const) assert.deepEqual(projectView(a, id, 0), projectView(b, id, 0));
  state = send(state, 0, { type: "offer-trade", give: { wood: 1 }, want: { ore: 1 } });
  state = send(state, 0, gift);
  assert.equal(state.seats[2].hand.wood, 1);
  assert.equal(state.seats[0].hand.wood, 0);
  assert.equal(state.rush!.listings.length, 0);
  assert.equal(availableActions(state, 0).canGift, false);
  reject(state, 0, { ...gift, resource: "wool" }, "not-allowed");
  state = expire(state, [3, 3]);
  assert(availableActions(state, 0).canGift);
  reject(state, 0, gift, "stale-phase");
});

test("teammates keep their resources during monopoly, knight and robber actions", () => {
  let state = table({ mode: "teams" });
  for (const { id } of state.seats) deal(state, id, { ore: 1 });
  state.seats[0].development.push({ id: "monopoly", kind: "monopoly", boughtTurn: 0 });
  state = send(state, 0, { type: "play-development", cardId: "monopoly", resource: "ore" });
  assert.deepEqual(state.seats.map(s => s.hand.ore), [3, 0, 1, 0]);
  const [vertex] = Object.keys(state.buildings).filter(key => state.buildings[key].seat === 2);
  const tileId = geometry(state.map).vertices.get(vertex)!.tiles.find(id => id !== state.robberTileId)!;
  state = expire(state, [3, 4]);
  state = send(state, 0, { type: "move-robber", tileId });
  assert.equal(state.phase, "action");
  assert.equal(state.lastTheft, null);
  const home = state.map.robberStartTileId;
  state.robberTileId = home;
  state.seats[0].development.push({ id: "knight", kind: "knight", boughtTurn: 0 });
  state = send(state, 0, { type: "play-development", cardId: "knight" });
  assert(!availableActions(state, 0).canGift);
  state = send(state, 0, { type: "move-robber", tileId });
  assert.equal(state.lastTheft, null);
  assert.equal(state.seats[2].hand.ore, 1);
});

test("team scores combine hidden points for victory and reveal only the winning total", () => {
  let state = table({ mode: "teams" });
  state.seats[2].festivals = 9;
  for (const id of [1, 2]) state.seats[id].development.push({ id: "private-" + id, kind: "victory-point", boughtTurn: 0 });
  deal(state, 0, { wood: 6 });
  assert.deepEqual(projectView(state, 0, 0).teams!.scores, [13, 4]);
  state = send(state, 0, { type: "celebrate" });
  assert.equal(state.phase, "finished");
  const screen = projectView(state, null, 0);
  assert.equal(screen.winner, null);
  assert.equal(screen.teams!.winner, 0);
  assert.deepEqual(screen.teams!.scores, [15, 4]);
  assert.equal(state.deadlineAt, null);
  assert.equal(advanceRush(state, input(99999)), null);
});

test("a rescue stage closes atomically and never charges a late contribution", () => {
  let state = table({ mode: "beacon" });
  const screen = projectView(state, null, 0);
  assert.equal(screen.goal, undefined);
  assert.equal(screen.robberTileId, "");
  assert.equal(screen.beacon!.rollsLeft, BEACON_ROLLS);
  assert.equal(mapForMode(state.map, "beacon").ports.length, 0);
  assert(state.map.ports.length > 0);
  assert.equal(state.deck.length, 0);
  reject(state, 0, { type: "buy-development" }, "card-unavailable");
  reject(state, 0, { type: "celebrate" }, "not-allowed");
  deal(state, 0, { ore: 2 });
  assert(!availableActions(state, 0).canSupply);
  state = send(state, 0, { type: "bank-trade", give: "ore", want: "wood" });
  assert.deepEqual(state.seats[0].hand, { ...emptyCounts(), wood: 1 });
  deal(state, 1, { wood: 1 });
  const supply = { type: "supply", stage: 0, resource: "wood" } as const;
  state.beacon!.needs = { ...emptyCounts(), wood: 1 };
  reject(state, 0, { ...supply, resource: "brick" }, "supply-changed");
  reject(send(state, 0, { type: "pause" }), 0, supply, "not-allowed");
  const bank = state.bank.wood;
  state = send(state, 0, supply);
  assert.equal(state.bank.wood, bank + 1);
  assert.equal(state.beacon!.stage, 1);
  assert.deepEqual(state.beacon!.needs, beaconNeeds(1, 4));
  reject(state, 1, supply, "supply-changed");
  state.beacon!.stage = 2;
  state.beacon!.needs = { ...emptyCounts(), wood: 1 };
  reject(state, 1, supply, "supply-changed");
  state = send(state, 1, { ...supply, stage: 2 });
  assert.equal(state.phase, "finished");
  assert.equal(state.beacon!.outcome, "lit");
  assert.equal(state.winner, null);
  assert.equal(state.deadlineAt, null);
});

test("a rescue seven adds free supplies and can light the beacon by timer or unanimous vote", () => {
  let state = table({ mode: "beacon" });
  deal(state, 1, { wool: 12 });
  const originalBank = structuredClone(state.bank);
  state = expire(state, [2, 5]);
  assert.equal(state.phase, "action");
  assert.equal(state.seats[1].hand.wool, 12);
  assert.equal(countCards(state.beacon!.needs), 7);
  assert.deepEqual(state.bank, originalBank);
  state.beacon!.stage = 2;
  state.beacon!.needs = { ...emptyCounts(), ore: 1 };
  state.beacon!.rollsLeft = 1;
  let early = state;
  for (const { id } of state.seats) early = send(early, id, { type: "vote-roll", turn: state.turn, ready: true }, input(10000, [4, 3]));
  for (const result of [early, expire(state, [1, 6])]) {
    assert.equal(result.phase, "finished");
    assert.equal(result.beacon!.stage, 3);
    assert.equal(result.beacon!.outcome, "lit");
    assert.equal(result.deadlineAt, null);
  }
});

test("the last production stays playable through pause and resume, with no extra roll", () => {
  let state = table({ mode: "beacon", interval: 12 });
  state.beacon!.rollsLeft = 1;
  const last = state.deadlineAt!;
  state = expire(state, [3, 3]);
  assert.equal(state.deadlineAt, last + 12000);
  assert.equal(state.beacon!.rollsLeft, 0);
  assert(!availableActions(state, 1).canVote);
  reject(state, 1, { type: "vote-roll", turn: state.turn, ready: true }, "not-allowed");
  state = send(state, 0, { type: "pause" }, input(last + 3000));
  assert.equal(advanceRush(state, input(last + 30000)), null);
  state = send(state, 0, { type: "resume" }, input(last + 30000));
  assert.equal(state.deadlineAt, last + 39000);
  const lost = expire(state, [3, 4]);
  assert.equal(lost.phase, "finished");
  assert.equal(lost.beacon!.outcome, "storm");
  assert.deepEqual(lost.roll, state.roll);
  assert.equal(lost.deadlineAt, null);
  state.practice = true;
  state.beacon!.stage = 2;
  state.beacon!.needs = { ...emptyCounts(), ore: 1 };
  for (const { id } of state.seats) deal(state, id, {});
  assert.equal(nextComputerSeat(state), null);
  assert.equal(rushWake(state, last + 31000), state.deadlineAt);
  deal(state, 3, { wool: 2 });
  deal(state, 0, { ore: state.rules.bankSize });
  assert.equal(nextComputerSeat(state), null);
  deal(state, 0, {});
  state = playComputer(state, input(last + 31500))!.state;
  assert.equal(state.seats[3].hand.ore, 1);
  assert.equal(nextComputerSeat(state), 3);
  assert.equal(playComputer(state, input(last + 32000))!.state.beacon!.outcome, "lit");
});

test("practice leaves the first choice of lighthouse supplies to the human each roll", () => {
  let state = table({ mode: "beacon", interval: 5 });
  state.practice = true;
  deal(state, 2, { wood: 1 });
  const wake = rushWake(state, 1000)!;
  assert(wake > 3000 && wake < state.deadlineAt!);
  assert.equal(rushWake(state, 2200, wake), wake);
  const start = state.deadlineAt!;
  state = expire(state, [1, 2]);
  assert.equal(rushWake(state, start), start + wake - 1000);
});
