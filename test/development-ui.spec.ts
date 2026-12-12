import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { applyCommand, createSnapshot, joinSnapshot } from "../src/game/rules";
import { projectView } from "../src/game/projection";
import { geometry, mapsForSeats } from "../src/shared/maps";
import { emptyCounts } from "../src/shared/model";
import type { DevelopmentKind } from "../src/shared/model";
import { commandSchema } from "../src/shared/protocol";

// Deterministic private hands. Only the socket transport is simulated: every
// command goes through the same schema, rules and player projection as a room.
async function table(page: Page, cards: DevelopmentKind[], supply?: 0 | 1 | 2, rush = false) {
  const input = { now: Date.now(), random: { int: () => 0, id: randomUUID } };
  const map = mapsForSeats(4)[0];
  let state = createSnapshot(map, "岛主", input, 4, { mode: rush ? "rush" : "classic" });
  for (const name of ["白帆", "青松", "赤陶"]) state = joinSnapshot(state, name)!.state;
  state.turn = 2;
  state.phase = "action";
  state.primarySeatId = state.actor = rush ? null : 0;
  if (state.rush) state.rush.votes = [1, 2, 3];
  state.deadlineAt = input.now + 90000;
  state.buildings = { "v:-1,-1": { kind: "settlement", seat: 0 }, "v:2,2": { kind: "settlement", seat: 1 } };
  state.seats[0].development = cards.map(kind => ({ id: randomUUID(), kind, boughtTurn: 1 }));
  state.deck = ["year-of-plenty", "victory-point"];
  state.seats[0].hand = { wood: 2, grain: 2, wool: 3, ore: 4, brick: 1 };
  state.seats[1].hand.wood = 3;
  if (supply !== undefined) state.bank = { ...emptyCounts(), ore: supply };
  const code = "DEVCARDS";
  await page.addInitScript(() => localStorage.setItem("island.dice.flat", "1"));
  await page.route("**/api/rooms/" + code + "/session", route => route.fulfill({
    json: { kind: "player", gameKind: "island", host: true, seatId: 0, roomCode: code, gameId: state.gameId },
  }));
  await page.routeWebSocket("**/api/rooms/" + code + "/ws", socket => {
    const send = (message: object) => socket.send(JSON.stringify(message));
    const view = () => projectView(state, 0, Date.now());
    socket.onMessage(raw => {
      if (raw === "ping") return socket.send("pong");
      const msg = JSON.parse(String(raw));
      if (msg.type === "hello") send({ type: "sync", view: view(), receipts: [], control: { write: true, generation: 1 } });
      if (msg.type !== "command") return;
      const result = applyCommand(state, 0, commandSchema.parse(msg), input);
      if (result.ok) state = result.state;
      send({ type: "receipt", receipt: { id: msg.id, version: state.version, ok: result.ok, ...(!result.ok && { error: result.error }) } });
      if (result.ok) send({ type: "snapshot", view: view() });
    });
  });
  await page.goto("/room/" + code);
  await expect(page.locator("main[data-phase=action]")).toHaveAttribute("data-connection", "ready");
  return () => state;
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("a phone hand can take two identical resources, then no other card that turn", async ({ page }) => {
  const state = await table(page, ["knight", "year-of-plenty", "victory-point", "monopoly", "road-building"]);
  await button(page, "手牌").tap();
  await expect(page.locator(".development-art")).toHaveCount(5);
  await button(page, "打出丰收").tap();
  await button(page, "选择矿石").tap();
  await expect(button(page, "确认丰收")).toBeDisabled();
  await button(page, "选择矿石").tap();
  await expect(page.getByLabel("第二张资源")).toHaveValue("ore");
  await expect(button(page, "确认丰收")).toBeInViewport({ ratio: 0.98 });
  await button(page, "确认丰收").tap();
  await expect(page.getByText("获得 2 张矿石", { exact: true })).toBeVisible();
  expect(state().seats[0].hand.ore).toBe(6);
  await expect(page.getByText("已出过牌")).toHaveCount(3);
  await expect(button(page, "打出骑士")).toHaveCount(0);
});

test("an unavailable resource leaves the card intact and the last bank card can be taken", async ({ page }) => {
  const state = await table(page, ["year-of-plenty"], 1);
  await button(page, "手牌").tap();
  await expect(page.getByText(/银行仅剩 1 张/)).toBeVisible();
  await button(page, "打出丰收").tap();
  await expect(page.getByLabel("第二张资源")).toHaveCount(0);
  await page.getByLabel("第一张资源").selectOption("wood");
  await button(page, "确认丰收").tap();
  await expect(page.locator(".development-picker [role=alert]")).toBeVisible();
  expect(state().seats[0].development).toHaveLength(1);
  await page.getByLabel("第一张资源").selectOption("ore");
  await button(page, "确认丰收").tap();
  await expect(page.getByText("获得 1 张矿石", { exact: true })).toBeVisible();
  expect(state().bank.ore).toBe(0);
  expect(state().seats[0].development).toHaveLength(0);
});

test("an empty bank keeps the harvest card in the hand", async ({ page }) => {
  await table(page, ["year-of-plenty"], 0);
  await button(page, "手牌").tap();
  await expect(page.getByText("银行已空")).toBeVisible();
  await expect(button(page, "打出丰收")).toHaveCount(0);
});

test("the youngest copy stays locked after a purchase and reload, victory points count immediately", async ({ page }) => {
  const state = await table(page, ["year-of-plenty"]);
  await button(page, "回合操作").tap();
  await button(page, "买发展卡").tap();
  await expect(page.getByText("抽到丰收")).toBeVisible();
  await expect(page.locator(".development-receipt")).toContainText("你的下回合可用");
  await button(page, "买发展卡").tap();
  await expect(page.getByText("抽到胜利点")).toBeVisible();
  await page.reload();
  await button(page, "手牌").tap();
  await expect(button(page, "打出丰收")).toHaveCount(1);
  await expect(page.getByText("下回合", { exact: true })).toBeVisible();
  await expect(page.locator(".hidden-score")).toHaveText("暗分 +1");
  await expect(button(page, "打出胜利点")).toHaveCount(0);
  expect(state().seats[0].hand).toEqual({ wood: 2, grain: 0, wool: 1, ore: 2, brick: 1 });
});

test("monopoly allows changes before confirmation in a narrow hand", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 660 });
  const state = await table(page, ["monopoly"]);
  await button(page, "手牌").tap();
  await button(page, "打出垄断").tap();
  await button(page, "选择砖块").tap();
  await page.getByLabel("指定资源").selectOption("wood");
  expect(state().seats[1].hand.wood).toBe(3);
  await expect(button(page, "确认垄断")).toBeInViewport({ ratio: 0.98 });
  await button(page, "确认垄断").tap();
  await expect(page.getByText("获得 3 张木材", { exact: true })).toBeVisible();
  expect(state().seats[1].hand.wood).toBe(0);
  expect(state().seats[0].hand.wood).toBe(5);
});

test("a tablet player can change a selection and take two different resources in the sidebar", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const state = await table(page, ["year-of-plenty", "monopoly", "knight", "road-building", "victory-point"]);
  await button(page, "打出丰收").tap();
  await button(page, "选择矿石").tap();
  await button(page, "收起丰收").tap();
  await button(page, "打出丰收").tap();
  await expect(page.getByLabel("第一张资源")).toHaveValue("");
  await button(page, "选择木材").tap();
  await button(page, "选择砖块").tap();
  const pane = page.locator(".development-cards");
  expect(await pane.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await expect(button(page, "确认丰收")).toBeInViewport({ ratio: 0.98 });
  await button(page, "确认丰收").tap();
  await expect(page.getByText("获得 1 张木材、1 张砖块", { exact: true })).toBeVisible();
  expect(state().seats[0].hand.wood).toBe(3);
  expect(state().seats[0].hand.brick).toBe(2);
});

test("monopoly still spends the card if nobody has that resource", async ({ page }) => {
  const state = await table(page, ["monopoly", "knight"]);
  await button(page, "手牌").tap();
  await button(page, "打出垄断").tap();
  await button(page, "选择矿石").tap();
  await button(page, "确认垄断").tap();
  await expect(page.getByText("其他玩家没有这种资源。")).toBeVisible();
  await expect(page.getByText("已出过牌")).toBeVisible();
  expect(state().seats[0].development).toHaveLength(1);
  expect(state().seats[0].hand.ore).toBe(4);
});

test("a rush hand unlocks on the next shared roll", async ({ page }) => {
  const state = await table(page, [], undefined, true);
  await button(page, "建造").tap();
  await button(page, "买发展卡").tap();
  await expect(page.locator(".development-receipt")).toContainText("下次自动掷骰后可用");
  await button(page, "手牌").tap();
  await expect(page.getByText("下次掷骰后", { exact: true })).toBeVisible();
  await expect(button(page, "打出丰收")).toHaveCount(0);
  await button(page, "棋盘").tap();
  await page.getByRole("button", { name: /提前投/ }).tap();
  await expect.poll(() => state().turn).toBe(3);
  await button(page, "手牌").tap();
  await expect(button(page, "打出丰收")).toBeEnabled();
});

for (const rush of [false, true]) {
  test(`road building in ${rush ? "rush" : "classic"} lets the player finish after one free road`, async ({ page }) => {
    const state = await table(page, ["road-building"], undefined, rush);
    await button(page, "手牌").tap();
    await button(page, "打出筑路").tap();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.locator("[data-edge-id][data-pickable=true]").first().press("Enter");
    await button(page, "铺路操作").tap();
    await expect(page.getByText(/还有 1 条免费道路/)).toBeVisible();
    await button(page, "结束铺路").tap();
    await expect.poll(() => state().rush?.roads[0] ?? state().freeRoadsRemaining).toBe(0);
    expect(Object.keys(state().roads)).toHaveLength(1);
    expect(state().seats[0].hand.wood).toBe(2);
    expect(state().seats[0].hand.brick).toBe(1);
  });

  test(`knight in ${rush ? "rush" : "classic"} uses the board, then steals only once`, async ({ page }) => {
    const state = await table(page, ["knight", "monopoly"], undefined, rush);
    await button(page, "手牌").tap();
    await button(page, "打出骑士").tap();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const tile = geometry(state().map).vertices.get("v:2,2")!.tiles.find(id => id !== state().robberTileId)!;
    await page.locator(`[data-tile-id="${tile}"][data-pickable=true]`).tap();
    if (!rush) await page.locator("[data-steal-seat-id='1']").tap();
    await expect.poll(() => state().seats[0].hand.wood).toBe(3);
    expect(state().phase).toBe("action");
    expect(state().seats[1].hand.wood).toBe(2);
    expect(state().seats[0].knights).toBe(1);
  });
}
