// Run with node --import tsx scripts/check-island-modes.ts.
// Deterministic full games against the room rules and each player's own view.
import assert from "node:assert/strict";
import { practiceAction } from "../src/game/practice";
import { projectView } from "../src/game/projection";
import { advanceRush } from "../src/game/rush";
import { applyCommand, createSnapshot, joinSnapshot, migrateIslandSnapshot } from "../src/game/rules";
import type { RuleInput, Snapshot } from "../src/game/rules";
import { harvestKey } from "../src/game/strategy";
import { mapsForSeats } from "../src/shared/maps";
import { countCards, FESTIVAL_PRICE, RESOURCES, SCORE_GOALS, WINNING_SCORE } from "../src/shared/model";
import type { DevelopmentKind, IslandMap, IslandMode, PublicSeat, ScoreGoal, SeatCount, SeatId } from "../src/shared/model";
import { commandSchema, type Action } from "../src/shared/protocol";
import { BEACON_ROLLS, beaconNeeds } from "../src/shared/party";

function clock(seed: number): RuleInput {
  let serial = 0;
  return { now: 1_000, random: { id: () => "game-check-" + ++serial, int(limit) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor(seed * limit / 0x100000000);
  } } };
}

function audit(state: Snapshot, played: number, goal: ScoreGoal, festivals: number[]) {
  for (const item of RESOURCES) {
    const quantities = [state.bank[item], ...state.seats.map(player => player.hand[item])];
    assert(quantities.every(n => Number.isInteger(n) && n >= 0));
    assert.equal(quantities.reduce((sum, n) => sum + n, 0), state.rules.bankSize, item);
  }
  assert.equal(state.deckCursor, played + state.seats.reduce((sum, s) => sum + s.development.length, 0));
  const screen = projectView(state, null, 0);
  assert.equal(screen.viewer, "public");
  assert.equal(screen.goal, state.beacon ? undefined : goal);
  for (const name of ["you", "deck", "deckCursor", "bank", "lastTheft", "offers"]) {
    assert(!Object.hasOwn(screen, name), name);
  }
  const points = [...festivals];
  for (const { seat, kind } of Object.values(state.buildings)) points[seat] += kind === "city" ? 2 : 1;
  for (const owner of Object.values(state.awards)) if (owner !== null) points[owner] += 2;
  for (const { id, hand, development } of state.seats) {
    const seat: PublicSeat = screen.seats[id];
    assert.equal(seat.score, points[id]);
    assert.equal(seat.festivals, goal === WINNING_SCORE ? undefined : festivals[id]);
    assert.equal(seat.resourceCount, countCards(hand));
    assert.equal(seat.developmentCount, development.length);
    assert(!("hand" in seat || "development" in seat || "hiddenPoints" in seat));
    points[id] += development.filter(card => card.kind === "victory-point").length;
  }
  if (state.teams) {
    const { sides, winner } = state.teams;
    assert.equal(state.winner, null);
    assert.equal(state.phase === "finished", winner !== null);
    for (const side of [0, 1] as const) {
      const players = screen.seats.filter(s => sides[s.id] === side);
      assert.equal(players.length, state.seatCount / 2);
      const full = players.reduce((total, s) => total + points[s.id], 0);
      const visible = players.reduce((total, s) => total + s.score, 0);
      assert.equal(screen.teams!.scores[side], winner === side ? full : visible);
      if (winner === side) assert(full >= goal);
      else if (winner === null) assert(full < goal);
    }
  } else if (state.beacon) {
    const { needs, stage, outcome, rollsLeft } = state.beacon;
    const quota = beaconNeeds(stage, state.seatCount);
    assert(RESOURCES.every(r => needs[r] >= 0 && needs[r] <= quota[r]));
    assert(rollsLeft >= 0 && rollsLeft <= BEACON_ROLLS);
    assert.equal(state.winner, null);
    assert.equal(state.phase === "finished", outcome !== null);
    assert.equal(outcome === "lit", stage === 3);
    if (outcome === "storm") assert.equal(rollsLeft, 0);
  } else if (state.winner) {
    assert.equal(state.phase, "finished");
    assert.equal(state.deadlineAt, null);
    assert.equal(state.winner.score, points[state.winner.seatId]);
    assert(state.winner.score >= goal);
    assert.deepEqual(screen.winner, state.winner);
  } else if (state.turn) {
    const eligible = state.rush ? points : [points[state.actor!]];
    assert(eligible.every(score => score < goal), "Unclaimed win");
  }
}

// Changing a hidden draw or reordering the deck cannot affect any other view.
function auditPurchase(state: Snapshot, buyer: SeatId) {
  const altered = structuredClone(state);
  const card = altered.seats[buyer].development.at(-1)!;
  card.id = "private-id";
  card.kind = card.kind === "knight" ? "victory-point" : "knight";
  altered.deck.reverse();
  for (const observer of [null, ...state.seats.map(player => player.id)]) {
    if (observer === buyer) continue;
    assert.equal(JSON.stringify(projectView(state, observer, 0)), JSON.stringify(projectView(altered, observer, 0)));
  }
}

function player(state: Snapshot, seat: SeatId) {
  const view = projectView(state, seat, 0);
  assert(view.viewer === "player" && view.you.seatId === seat);
  const theft = state.lastTheft;
  assert.deepEqual(view.you.lastTheft, theft && [theft.to, theft.from].includes(seat) ? theft : null);
  return view;
}

function game(map: IslandMap, size: SeatCount, mode: IslandMode, index: number, goal: ScoreGoal) {
  const input = clock(10000 + size * 100 + index);
  const interval = ([5, 8, 12] as const)[index % 3];
  let state = createSnapshot(map, "Host", input, size, {
    mode, ...(mode !== "beacon" && { goal }), ...(["rush", "beacon", "teams"].includes(mode) && { interval }),
  });
  for (let i = 1; i < size; i++) state = joinSnapshot(state, "Player " + i)!.state;
  const ids = state.seats.map(seat => seat.id);
  const used = new Set<string>();
  const played: DevelopmentKind[] = [];
  const shipped = new Set<string>();
  const festivals = ids.map(() => 0);
  const counts = { commands: 0, rolls: 0, timed: 0, purchases: 0, plays: 0, shipments: 0, festivals: 0 };
  const waiting = new Set<SeatId>();
  for (let step = 0; state.phase !== "finished" && step < 4000; step++) {
    input.now += 650;
    const before = state;
    if (state.rush && state.deadlineAt !== null && input.now >= state.deadlineAt) {
      const move = advanceRush(state, input);
      assert(move);
      state = move.state;
      counts.timed++;
    } else {
      let seat = state.seats.find(s => state.discards[s.id])?.id ?? state.actor ?? 0;
      let ship: Action | undefined;
      if (state.rush && state.phase === "action") {
        const pending = ids.filter(id => !state.rush!.votes.includes(id) && !waiting.has(id));
        if (!pending.length) continue;
        seat = pending[step % pending.length];
      }
      if (state.tide && state.phase === "action") {
        // Exercise off-turn play using only the public cargo and each candidate's controls.
        const buyer = ids.find(id => id !== state.actor && !shipped.has(state.turn + ":" + id)
          && player(state, id).you.actions.canShip);
        if (buyer !== undefined) {
          seat = buyer;
          shipped.add(state.turn + ":" + seat);
          const want = RESOURCES.find(item => !state.tide!.cargo.includes(item))!;
          ship = { type: "tide-trade", want, turn: state.turn };
        }
      }
      const view = player(state, seat);
      const denied = new Set<string>();
      for (;;) {
        const action: Action = ship ?? (state.phase === "lobby" ? { type: "start" } : practiceAction(view, denied));
        if (action.type === "end-turn" && state.beacon?.rollsLeft === 0) {
          waiting.add(seat);
          break;
        }
        const command = commandSchema.parse({
          type: "command", id: input.random.id(), gameId: state.gameId, phaseId: state.phaseId, action,
        });
        const result = applyCommand(state, seat, command, input);
        if (!result.ok) {
          assert.equal(result.error, "bank-unavailable", JSON.stringify({ seat, action, error: result.error }));
          if (ship) break;
          const key = action.type === "bank-trade" ? action.give + ":" + action.want
            : action.type === "tide-trade" ? "tide:" + action.want
            : action.type === "play-development" && action.resources ? harvestKey(action.resources) : null;
          assert(key && !denied.has(key));
          denied.add(key);
          continue;
        }
        state = result.state;
        counts.commands++;
        if (action.type === "celebrate") {
          assert(goal > WINNING_SCORE && view.you.actions.canCelebrate);
          assert.equal(countCards(view.you.hand) - countCards(state.seats[seat].hand), FESTIVAL_PRICE);
          festivals[seat]++;
          counts.festivals++;
        }
        if (action.type === "tide-trade") counts.shipments++;
        if (action.type === "buy-development") {
          // The winning team's final total deliberately includes hidden points.
          if (!state.teams || state.phase !== "finished") auditPurchase(state, seat);
          counts.purchases++;
        }
        if (action.type === "play-development") {
          const card = view.you.development.find(c => c.id === action.cardId)!;
          assert(view.you.actions.playCardIds.includes(action.cardId));
          assert.notEqual(card.boughtTurn, before.turn);
          assert.notEqual(card.kind, "victory-point");
          const opportunity = before.turn + ":" + seat;
          assert(!used.has(opportunity), "Second card in one opportunity");
          used.add(opportunity);
          played.push(card.kind);
          counts.plays++;
        }
        break;
      }
    }
    if (state === before) continue;
    assert.equal(state.version, before.version + 1);
    if (state.roll?.id !== before.roll?.id) counts.rolls++;
    if (step % 71 === 0) state = migrateIslandSnapshot(JSON.parse(JSON.stringify(state)));
    audit(state, played.length, goal, festivals);
  }
  assert.equal(state.phase, "finished", "No result within 4000 steps");
  assert.equal(state.deadlineAt, null);
  const kept = state.seats.flatMap(player => player.development.map(card => card.kind));
  assert.deepEqual([...played, ...kept].sort(), state.deck.slice(0, state.deckCursor).sort());
  return { ...counts, lit: Number(state.beacon?.outcome === "lit") };
}

function check(mode: IslandMode, goal: ScoreGoal) {
  const totals = { games: 0, commands: 0, rolls: 0, timed: 0, purchases: 0, plays: 0, shipments: 0, festivals: 0, lit: 0 };
  for (const size of [4, 5, 6, 7, 8] as const) {
    if (mode === "teams" && size % 2) continue;
    for (const [index, map] of mapsForSeats(size).entries()) {
      try {
        const counts = game(map, size, mode, index, goal);
        for (const key of Object.keys(counts) as (keyof typeof counts)[]) totals[key] += counts[key];
        totals.games++;
      } catch (cause) {
        throw new Error([mode, goal, size, map.id].join(" / "), { cause });
      }
    }
  }
  assert.equal(totals.games, mode === "teams" ? 24 : 40);
  assert(totals.rolls);
  if (mode === "beacon") assert(totals.lit > 0 && totals.plays === 0);
  else assert(totals.plays);
  if (mode === "rush") assert(totals.timed > 0);
  if (mode === "tide") assert(totals.shipments > 0);
  assert.equal(totals.festivals > 0, goal > WINNING_SCORE);
  console.log(mode, mode === "beacon" ? BEACON_ROLLS + " rolls" : goal, JSON.stringify(totals));
}

check("beacon", WINNING_SCORE);
for (const goal of SCORE_GOALS) if (goal > WINNING_SCORE) check("teams", goal);
if (process.argv.includes("--party")) process.exit(0);
for (const goal of SCORE_GOALS) {
  for (const mode of ["classic", "tide", "rush"] as const) check(mode, goal);
}
