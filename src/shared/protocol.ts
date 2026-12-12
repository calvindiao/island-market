import { z } from "zod";
import { RESOURCES } from "./model";
import type { SeatId, View } from "./model";
import { NUMBER_COVE_MAX, NUMBER_COVE_MIN } from "./numberCove";
import type { NumberCoveView } from "./numberCove";

export type GameKind = "island" | "number-cove";
export type PlatformView = View | NumberCoveView;

export const UNSUPPORTED_ROOM_MESSAGE = "当前服务无法读取这张桌使用的规则或存档版本。";

const id = z.string().min(1).max(80);
const version = z.number().int().nonnegative();
const resource = z.enum(RESOURCES);
const amount = z.number().int().min(0).max(40).optional();
const bundle = z.strictObject({ wood: amount, brick: amount, wool: amount, grain: amount, ore: amount });
export const seatIdSchema = z.literal([0, 1, 2, 3, 4, 5, 6, 7]);
export const seatCountSchema = z.literal([4, 5, 6, 7, 8]);
export const numberPickSchema = z.number().int().min(NUMBER_COVE_MIN).max(NUMBER_COVE_MAX);
const tag = <T extends string>(type: T) => z.strictObject({ type: z.literal(type) });
const offerKey = z.strictObject({ offerId: id, revision: version });
const start = tag("start");
const pause = tag("pause");
const resume = tag("resume");
const submitNumber = tag("submit-number").extend({ value: numberPickSchema });

export const actionSchema = z.discriminatedUnion("type", [
  start, pause, resume, tag("roll"), tag("end-turn"),
  tag("place-settlement").extend({ vertexId: id }),
  tag("place-road").extend({ edgeId: id }),
  tag("upgrade-city").extend({ vertexId: id }),
  tag("discard").extend({ requestId: id, cards: bundle }),
  tag("move-robber").extend({ tileId: id }),
  tag("steal").extend({ targetSeatId: seatIdSchema }),
  tag("vote-roll").extend({ turn: version, ready: z.boolean() }),
  tag("swap-teams").extend({ first: seatIdSchema, second: seatIdSchema }),
  tag("gift").extend({ turn: version, targetSeatId: seatIdSchema, resource }),
  tag("supply").extend({ stage: z.literal([0, 1, 2]), resource }),
  tag("tide-trade").extend({ turn: version, want: resource }),
  tag("buy-development"), tag("celebrate").extend({ preview: bundle.optional() }),
  tag("play-development").extend({ cardId: id, resources: z.array(resource).max(2).optional(), resource: resource.optional() }),
  tag("skip-free-roads"),
  tag("bank-trade").extend({ give: resource, want: resource }),
  tag("offer-trade").extend({ targetSeatId: seatIdSchema.optional(), give: bundle, want: bundle, replace: offerKey.optional() }),
  tag("respond-trade").extend({ offerId: id, revision: version, response: z.enum(["accept", "decline", "pending", "cancel"]) }),
  tag("confirm-trade").extend({ ...offerKey.shape, partnerSeatId: seatIdSchema }),
]);
export type Action = z.infer<typeof actionSchema>;
const numberCoveActionSchema = z.discriminatedUnion("type", [start, pause, resume, submitNumber]);
export type NumberCoveAction = z.infer<typeof numberCoveActionSchema>;
const platformActionSchema = z.discriminatedUnion("type", [...actionSchema.options, submitNumber]);
export type PlatformAction = z.infer<typeof platformActionSchema>;

export const commandSchema = z.strictObject({
  type: z.literal("command"), id, gameId: id, phaseId: version, action: actionSchema,
});
export type Command = z.infer<typeof commandSchema>;
export type NumberCoveCommand = Omit<Command, "action"> & { action: NumberCoveAction };
const platformCommandSchema = commandSchema.extend({ action: platformActionSchema });
export type PlatformCommand = z.infer<typeof platformCommandSchema>;

// Only the rendered dice travel over the socket, never device readings or pointer coordinates.
const coordinate = z.number().min(-8).max(8);
const unit = z.number().min(-1).max(1);
const diePose = z.tuple([
  coordinate, z.number().min(0).max(3), coordinate, unit, unit, unit, unit, z.number().min(0).max(1),
]).refine(([, , , x, y, z, w]) => Math.abs(Math.hypot(x, y, z, w) - 1) < .01);
const shakeFrame = z.strictObject({
  t: z.number().min(0).max(Number.MAX_SAFE_INTEGER),
  aspect: z.number().min(.3).max(3),
  dice: z.tuple([diePose, diePose]),
});
const speed = z.number().min(-64).max(64);
const velocity = z.tuple([speed, speed, speed, speed, speed, speed]);
const diceLaunch = shakeFrame.extend({ velocity: z.tuple([velocity, velocity]) });
export type DicePose = z.infer<typeof diePose>;
export type ShakeFrame = z.infer<typeof shakeFrame>;
export type DiceLaunch = z.infer<typeof diceLaunch>;

export const clientMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("hello"), gameId: id.optional(), seenVersion: version.optional(), tabId: id,
    pendingIds: z.array(id).max(24), takeControl: z.boolean().optional(),
  }),
  z.strictObject({ type: z.literal("seen"), version }),
  z.strictObject({
    type: z.literal("shake"), gameId: id, phaseId: version, active: z.boolean(), frame: shakeFrame.optional(),
  }).refine(message => message.active || !message.frame),
  platformCommandSchema.extend({ launch: diceLaunch.optional() })
    .refine(message => !message.launch || message.action.type === "roll"),
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;

export const ERROR_MESSAGES = {
  "stale-phase": "局面已进入下一步，请按最新画面操作。",
  "not-allowed": "当前不能执行这项操作。",
  "not-ready": "所有席位入座后可以开局。",
  "already-submitted": "这一轮已经提交数字。",
  "invalid-location": "这个位置当前不可选。",
  "insufficient-resources": "你的资源不足。",
  "festival-changed": "资源已变化，本次没有扣牌。请查看新的庆典消耗。",
  "supply-changed": "这份材料已经收齐了。请看看灯塔现在还缺什么。",
  "bank-unavailable": "银行目前无法完成这次交换。",
  "invalid-discard": "请按要求选择要弃掉的资源。",
  "trade-unavailable": "这份报价目前无法执行。",
  "card-unavailable": "当前无法使用这张牌。",
  "command-conflict": "这项操作的编号已被使用。",
  "no-control": "当前由同一席位的另一个页面控制。",
  "wrong-game": "当前对局已变更，请重新连接。",
} as const;
export type ErrorCode = keyof typeof ERROR_MESSAGES;

export type Receipt =
  | { id: string; version: number; ok: true }
  | { id: string; version: number; ok: false; error: ErrorCode };
export interface Control {
  write: boolean;
  generation: number;
}
export type ServerMessage =
  | { type: "sync"; view: PlatformView; control: Control; receipts: Receipt[]; supportsShake?: boolean; supportsDiceMotion?: boolean }
  | { type: "snapshot"; view: PlatformView; launch?: DiceLaunch }
  | (Extract<ClientMessage, { type: "shake" }> & { seatId: SeatId })
  | { type: "receipt"; receipt: Receipt }
  | { type: "control"; control: Control }
  | { type: "retry" }
  | { type: "error"; message: string };

export interface GuestSession {
  kind: "guest";
  roomCode: string;
  gameKind?: GameKind;
}
export interface SeatSession {
  kind: "player";
  roomCode: string;
  gameId: string;
  seatId: SeatId;
  host: boolean;
  invite?: string;
  gameKind?: GameKind;
}
export type Session = GuestSession | SeatSession;
export type JoinedSession = SeatSession & { recoveryKey: string };
