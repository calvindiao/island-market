import assert from "node:assert/strict";
import { test } from "node:test";
import templates from "../island-maps.json" with { type: "json" };
import { projectView } from "../src/game/projection";
import { advanceRush, rushWake } from "../src/game/rush";
import { applyCommand, availableActions, createSnapshot, joinSnapshot } from "../src/game/rules";
import type { RuleInput, Snapshot } from "../src/game/rules";
import { mapsForSeats } from "../src/shared/maps";
import { RESOURCES, countCards, emptyCounts } from "../src/shared/model";
import type { Bundle, IslandOptions, SeatId } from "../src/shared/model";
import { commandSchema, type Action, type ErrorCode } from "../src/shared/protocol";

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
