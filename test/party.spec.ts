import { expect, test } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";
import { createTestTable, openTestPeer, synchronized } from "../scripts/room-test-client.mjs";
import templates from "../island-maps.json" with { type: "json" };
import type { Action } from "../src/shared/protocol";

// On Twin Capes this order gives every seat wood and brick on its second
// settlement. Both scenarios can finish before the first automatic roll.
const map = templates.maps.find(m => m.id === "twin-capes-19")!;
const opening = [1, 2, 5, 6, 4, 3, 0, 7].map(i => map.checks.openingExample[i]);
type Peer = Awaited<ReturnType<typeof openTestPeer>>;
type Party = { host: Page; guest: Page; screen: Page; peers: Peer[]; start: () => Promise<void> };

async function submit(peers: Peer[], player: Peer, action: Action) {
  const { receipt } = await player.submit(action);
  expect(receipt.ok, receipt.error).toBe(true);
  await synchronized(peers, receipt.version);
}

async function atTable(browser: Browser, origin: string, mode: "teams" | "beacon", play: (party: Party) => Promise<void>) {
  const room = await createTestTable(origin, { mapId: map.id, mode, interval: 12 }, 4);
  const contexts = await Promise.all([390, 375, 1280].map(width => browser.newContext({
    viewport: { width, height: 844 }, isMobile: width < 500, hasTouch: width < 500, reducedMotion: "reduce",
  })));
  const peers: Peer[] = [];
  try {
    // The other two players use real room connections without extra browsers.
    for (const member of room.members.slice(2)) peers.push(await openTestPeer(room, member));
    const pages = await Promise.all(contexts.map(async (context, i) => {
      if (i < 2) {
        const [name, value] = room.members[i].cookie.split("=");
        await context.addCookies([{ name, value, url: origin, httpOnly: true, secure: origin.startsWith("https:") }]);
      }
      const page = await context.newPage();
      await page.addInitScript(() => localStorage.setItem("island.dice.flat", "1"));
      await page.goto(origin + "/room/" + room.roomCode + (i < 2 ? "" : "/screen"));
      await expect(page.locator(".lobby-shell[data-party=" + mode + "]")).toHaveAttribute("data-connection", "ready");
      return page;
    }));
    const [host, guest, screen] = pages;
    async function start() {
      await host.getByRole("button", { name: "开始游戏" }).tap();
      for (const [step, spot] of opening.entries()) {
        const seat = Math.min(step, 7 - step);
        if (seat < 2) {
          const board = pages[seat].locator("#table-board");
          await board.locator(`[data-vertex-id="${spot.vertexId}"][data-pickable=true]`).press("Enter");
          await board.locator(`[data-edge-id="${spot.roadEdgeId}"][data-pickable=true]`).press("Enter");
        } else {
          const peer = peers[seat - 2];
          await expect.poll(() => peer.view.setupStep).toBe(step);
          await submit(peers, peer, { type: "place-settlement", vertexId: spot.vertexId });
          await submit(peers, peer, { type: "place-road", edgeId: spot.roadEdgeId });
        }
      }
      await Promise.all(pages.map(page => expect(page.locator(".table-shell")).toHaveAttribute("data-phase", "action")));
      await expect.poll(() => peers.every(peer => peer.view.phase === "action")).toBe(true);
    }
    await play({ host, guest, screen, peers, start });
  } finally {
    peers.forEach(peer => peer.close());
    await Promise.all(contexts.map(context => context.close()));
  }
}

test("swapping teammates updates both phones and the screen, but only the pair sees the gifted card", async ({ browser, baseURL }) => {
  await atTable(browser, baseURL!, "teams", async ({ host, guest, screen, peers, start }) => {
    const first = host.locator('.team-lobby [data-team="1"] .team-seat[data-seat="1"]');
    await first.tap();
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await host.locator('.team-lobby [data-team="0"] .team-seat[data-seat="2"]').tap();
    for (const page of [host, guest, screen]) {
      await expect(page.locator('.team-lobby [data-team="0"] .team-seat strong')).toHaveText(["彩排1", "彩排2"]);
      await expect(page.locator('.team-lobby [data-team="1"] .team-seat strong')).toHaveText(["彩排3", "彩排4"]);
    }
    for (const page of [guest, screen]) await expect(page.locator("button.team-seat")).toHaveCount(0);
    await start();
    const wood = (page: Page) => page.locator(".pocket-resource.hand-card--wood b");
    const totals = screen.locator("#table-roster .resource-count b");
    await expect(totals).toHaveText(["3", "3", "3", "2"]);
    await expect(screen.locator(".team-score strong")).toHaveText(["4", "4"]);
    for (const phone of [host, guest]) {
      await expect(phone.locator('.team-score[data-team="0"]')).toHaveAttribute("data-mine", "true");
      await expect(wood(phone)).toHaveText("1");
    }
    await expect(host.locator(".gift-open")).toBeInViewport({ ratio: 1 });
    await host.locator(".gift-open").tap();
    await expect(host.locator(".gift-target")).toHaveCount(1);
    await expect(host.locator('.gift-target[data-seat="1"]')).toHaveAttribute("aria-pressed", "true");
    await host.locator('.gift-card[data-resource="wood"]').tap();
    await Promise.all([
      expect(host.locator(".gift-receipt")).toHaveText("你送给彩排2 1 张木材"),
      expect(guest.locator(".gift-receipt")).toHaveText("彩排1送给你 1 张木材"),
    ]);
    await expect(wood(host)).toHaveText("0");
    await expect(wood(guest)).toHaveText("2");
    await expect(host.locator(".gift-open")).toHaveText("本轮已送");
    await expect(host.locator(".gift-open")).toBeDisabled();
    await expect(guest.locator(".gift-open")).toBeEnabled();
    await expect(totals).toHaveText(["2", "4", "3", "2"]);
    await expect(screen.locator(".gift-open, .gift-receipt, .private-hand, .pocket-hand")).toHaveCount(0);
    for (const peer of peers) {
      await expect.poll(() => peer.view.event).toEqual({ kind: "gift", seatId: 0, targetSeatId: 1 });
    }
  });
});

test("all four players supply the first lighthouse stage and the public screen follows without controls", async ({ browser, baseURL }) => {
  await atTable(browser, baseURL!, "beacon", async ({ host, guest, screen, peers, start }) => {
    await start();
    const supplies = (page: Page) => page.locator(".beacon-quest .supply-card strong");
    await expect(screen.locator(".beacon-quest")).toHaveAttribute("data-stage", "0");
    await expect(supplies(screen)).toHaveText(["0/4", "0/4"]);
    await expect(screen.locator("button.supply-card, .private-hand, .pocket-hand")).toHaveCount(0);
    for (const peer of peers) {
      for (const resource of ["wood", "brick"] as const) {
        await submit(peers, peer, { type: "supply", stage: 0, resource });
      }
    }
    for (const page of [host, guest, screen]) await expect(supplies(page)).toHaveText(["2/4", "2/4"]);
    for (const phone of [host, guest]) {
      const wood = phone.locator('button.supply-card[data-resource="wood"]');
      await expect(wood).toBeInViewport({ ratio: 1 });
      await wood.tap();
      await expect(phone.locator(".pocket-resource.hand-card--wood b")).toHaveText("0");
      await expect(wood).toBeDisabled();
      await phone.locator('button.supply-card[data-resource="brick"]').tap();
      if (phone === host) await expect(supplies(screen)).toHaveText(["3/4", "3/4"]);
    }
    for (const page of [host, guest, screen]) {
      await expect(page.locator(".beacon-quest")).toHaveAttribute("data-stage", "1");
      await expect(supplies(page)).toHaveText(["0/4", "0/4"]);
      await expect(page.locator(".supply-card span")).toHaveText(["谷物", "羊毛"]);
      await expect(page.locator(".beacon-art")).toHaveAttribute("src", "/assets/island/beacon/1.webp");
      await expect.poll(() => page.locator(".beacon-art").evaluate((art: HTMLImageElement) => art.naturalWidth))
        .toBeGreaterThan(0);
    }
    await guest.reload();
    await expect(guest.locator(".beacon-quest")).toHaveAttribute("data-stage", "1");
    await expect(guest.locator('button.supply-card[data-resource="grain"]')).toBeDisabled();
    await expect(host.locator('button.supply-card[data-resource="grain"]')).toBeEnabled();
  });
});

test("small phones can switch goals and start both party modes from the lobby", async ({ browser, baseURL }) => {
  for (const mode of ["teams", "beacon"]) {
    const context = await browser.newContext({ viewport: { width: 320, height: 667 }, isMobile: true, hasTouch: true });
    try {
      const page = await context.newPage();
      await page.goto(baseURL!);
      await page.getByRole("radio", { name: "5 人", exact: true }).check();
      await page.getByRole("radio", { name: "双队赛" }).check();
      await expect(page.locator('input[name="mode"][value="teams"]')).toBeChecked();
      const goal = page.getByLabel("全队获胜分数");
      await expect(goal).toHaveValue("15");
      await expect(goal.locator("option")).toHaveText(["15 分", "16 分", "17 分"]);
      await goal.selectOption("17");
      if (mode === "beacon") {
        await page.getByRole("radio", { name: "灯塔救援" }).check();
        await expect(goal).toHaveCount(0);
        await expect(page.getByRole("radio", { name: "5 人", exact: true })).toBeChecked();
      }
      await page.getByRole("radio", { name: "4 人", exact: true }).check();
      const play = page.getByRole("button", { name: "单人试玩" });
      await expect(play).toBeInViewport({ ratio: 1 });
      await play.tap();
      await expect(page.locator('.table-shell[data-party="' + mode + '"]')).toHaveAttribute("data-phase", "setup-settlement");
      if (mode === "teams") await expect(page.locator(".team-score").first()).toContainText("/17");
      else await expect(page.locator(".beacon-quest")).toHaveAttribute("data-stage", "0");
      await page.getByRole("button", { name: "暂停对局" }).tap();
    } finally {
      await context.close();
    }
  }
});
