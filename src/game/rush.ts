import type { GameSnapshot, RuleInput } from "../platform/contracts";
import { DICE_ROLL_MS, RESULT_HOLD_MS } from "../shared/islandTiming";
import { nextComputerSeat, playComputer } from "./practice";
import { projectView } from "./projection";
import { applyCommand, rollOnDeadline, type Snapshot } from "./rules";
import { chooseAction, chooseDiscard } from "./strategy";

export function isRush(state: GameSnapshot): state is Snapshot & { rush: NonNullable<Snapshot["rush"]> } {
  return state.gameKind === "island" && !!(state as Snapshot).rush;
}

// One alarm covers both the table's absolute deadline and practice moves.
// Never push an existing wake-up back just because a player sent a command.
export function rushWake(state: Snapshot, now: number, previous?: number) {
  if (state.deadlineAt === null || state.pausedRemainingMs !== null) return null;
  if (nextComputerSeat(state) === null) return state.deadlineAt;
  const delay = state.phase === "action" ? 340 : 570;
  const due = Math.min(previous ?? Infinity, now + delay);
  // Give the human first pick of the outstanding supplies, including on
  // the opening hand. A bot shouldn't finish a stage under the dice tray.
  if (state.beacon && state.rush && state.phase === "action") {
    const start = state.deadlineAt - state.rush.interval * 1000;
    return Math.min(state.deadlineAt, Math.max(due, start + DICE_ROLL_MS + RESULT_HOLD_MS + 600));
  }
  return Math.min(state.deadlineAt, due);
}

export function advanceRush(state: Snapshot, input: RuleInput) {
  if (!state.rush || state.deadlineAt === null || state.pausedRemainingMs !== null) return null;
  if (state.deadlineAt > input.now) return playComputer(state, input);
  if (state.phase === "action") {
    const rolled = rollOnDeadline(state, input);
    const type = state.beacon?.rollsLeft === 0 ? "storm" : "roll";
    return rolled && { state: rolled, seat: state.rush.nextRobber, action: { type } as const };
  }

  // The opening and a seven are bounded. A disconnected seat can't strand
  // the other players. Apply the same legal choices as a normal seat.
  const seat = state.phase === "discard" ? state.seats.find(s => state.discards[s.id])?.id : state.actor;
  if (seat == null) return null;
  const view = projectView(state, seat, input.now);
  if (view.viewer !== "player") return null;
  const request = view.you.actions.discard;
  const action = request ? { type: "discard" as const, requestId: request.id, cards: chooseDiscard(view) }
    : chooseAction(view, new Set());
  const result = applyCommand(state, seat, {
    type: "command", id: input.random.id(), gameId: state.gameId, phaseId: state.phaseId, action,
  }, input);
  if (!result.ok) throw new Error("Rush timeout action failed: " + result.error);
  return { state: result.state, seat, action };
}
