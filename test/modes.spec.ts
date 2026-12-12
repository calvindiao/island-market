import { expect, test } from "@playwright/test";
import type { Browser } from "@playwright/test";
import { createTestTable, openTablePeers, openingAction, synchronized } from "../scripts/room-test-client.mjs";
import templates from "../island-maps.json" with { type: "json" };
import { chooseAction, chooseDiscard } from "../src/game/strategy";

const map = templates.maps[0];

async function openTable(origin: string, rush: boolean) {
  const room = await createTestTable(origin, {
    mapId: map.id, goal: 17, ...(rush ? { mode: "rush", interval: 12 } : { mode: "tide" }),
  }, 4);
  const peers = await openTablePeers(room);
  try {
    const screen = peers.at(-1)!;
    for (let step = 0; step < 160; step++) {
      const view = screen.view;
      if (view.phase === "action") {
        if (rush) {
          const { receipt } = await peers[0].submit({ type: "pause" });
          expect(receipt.ok).toBe(true);
          await synchronized(peers, receipt.version);
          return { room, index: 1 };
        }
        const guest = peers.slice(0, 4).findIndex(peer =>
          peer.view.you.actions.canShip && peer.view.you.seatId !== view.actor);
        if (guest >= 0) return { room, index: guest };
      }
      const player = peers[view.discarding[0] ?? view.actor ?? 0];
      const discard = player.view.you.actions.discard;
      const action = openingAction(player.view, map) ?? (discard
        ? { type: "discard", requestId: discard.id, cards: chooseDiscard(player.view) }
        : view.phase === "action" ? { type: "end-turn" } : chooseAction(player.view, new Set()));
      const { receipt } = await player.submit(action);
      expect(receipt.ok, receipt.error).toBe(true);
      await synchronized(peers, receipt.version);
    }
    throw Error("No off-turn ship customer");
  } finally {
    peers.forEach(peer => peer.close());
  }
}

async function display(browser: Browser, room: Awaited<ReturnType<typeof createTestTable>>, seat?: number) {
  const mobile = seat !== undefined;
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 820 },
    hasTouch: mobile, isMobile: mobile, reducedMotion: "no-preference",
  });
  if (mobile) {
    const [name, value] = room.members[seat].cookie.split("=");
    await context.addCookies([{ name, value, url: room.origin, httpOnly: true, secure: room.origin.startsWith("https:") }]);
  }
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem("island.dice.flat", "1");
    localStorage.setItem("island.dice.full", "1");
  });
  await page.goto(room.origin + "/room/" + room.roomCode + (mobile ? "" : "/screen"));
  await expect(page.locator(".table-shell")).toHaveAttribute("data-connection", "ready");
  return page;
}

test("phone can keep the default game or start an extended Rush table in one screen", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 667 }, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    await page.goto(baseURL!);
    await expect(page.getByRole("radio", { name: "经典", exact: true })).toBeChecked();
    const goal = page.getByLabel("获胜分数");
    await expect(goal).toHaveValue("10");
    await expect(goal.locator("option")).toHaveText(["10 分", "15 分", "16 分", "17 分"]);
    await page.getByRole("radio", { name: "极速" }).check();
    await page.getByRole("radio", { name: "8 秒" }).check();
    await goal.selectOption("16");
    const play = page.getByRole("button", { name: "单人试玩" });
    await expect(play).toBeInViewport({ ratio: 1 });
    await play.tap();
    await expect(page.locator(".table-shell[data-mode=rush]")).toHaveAttribute("data-phase", "setup-settlement");
    await expect(page.locator("#table-roster .seat-score").first()).toHaveAccessibleName(/目标 16 分/);
    await page.getByRole("button", { name: "暂停对局" }).tap();
  } finally { await context.close(); }
});

test("Rush lets both phones act and vote while a shared automatic roll stays compact", async ({ browser, baseURL }) => {
  const { room, index } = await openTable(baseURL!, true);
  const pages = await Promise.all([0, index, undefined].map(i => display(browser, room, i)));
  const [host, guest, screen] = pages;
  try {
    await host.getByRole("button", { name: "继续对局" }).tap();
    await expect(screen.getByText("提前投 0/4")).toBeVisible();
    for (const page of [host, guest]) {
      await page.getByRole("button", { name: "建造", exact: true }).tap();
      await expect(page.locator(".festival")).toBeVisible();
      await expect(page.getByRole("button", { name: "结束回合" })).toHaveCount(0);
      await page.getByRole("button", { name: "棋盘", exact: true }).tap();
      await page.locator(".rush-vote").tap();
      await expect(page.locator(".rush-vote")).toHaveAttribute("aria-pressed", "true");
    }
    await expect(screen.getByText("提前投 2/4")).toBeVisible();
    await expect(screen.locator("#table-roster .vote-check")).toHaveCount(2);
    await guest.locator(".rush-vote").tap();
    await expect(screen.getByText("提前投 1/4")).toBeVisible();
    await host.getByRole("button", { name: "建造", exact: true }).tap();
    await host.getByRole("button", { name: "建路", exact: true }).tap();
    await host.getByRole("button", { name: "取消建造" }).tap();
    await host.getByRole("button", { name: "快捷建路" }).tap();
    const edges = host.locator('[data-edge-id][data-pickable="true"]');
    await edges.first().tap();
    await expect(edges).toHaveCount(0);
    await expect(guest.locator("#table-roster .score-seat").first().locator(".resource-count b")).toHaveText("1");
    await Promise.all(pages.map(page =>
      expect(page.locator(".table-throw")).toHaveAttribute("data-size", "small", { timeout: 16_000 })));
    await expect(screen.locator("#table-roster .vote-check")).toHaveCount(0);
    const dice = screen.locator(".island-dice");
    await expect(dice).not.toHaveAttribute("data-roll-id", "");
    const rollId = await dice.getAttribute("data-roll-id");
    expect(rollId).toBeTruthy();
    await expect(guest.locator(".island-dice")).toHaveAttribute("data-roll-id", rollId!);
    await host.getByRole("button", { name: "暂停对局" }).tap();
    await expect(screen.getByRole("heading", { name: "对局暂停" })).toBeVisible();
  } finally { await Promise.all(pages.map(p => p.context().close())); }
});

test("a guest can visit the tide ship on someone else's turn once, even across a reload", async ({ browser, baseURL }) => {
  const { room, index } = await openTable(baseURL!, false);
  const pages = await Promise.all([index, undefined].map(i => display(browser, room, i)));
  const [guest, screen] = pages;
  try {
    await expect(screen.locator(".tide-header")).toContainText("0 人已换货");
    const visit = guest.getByRole("button", { name: "商船", exact: true });
    await visit.tap();
    await expect(guest.locator(".tide-want button")).toHaveCount(3);
    await guest.locator(".tide-want button").first().tap();
    await expect(screen.locator(".tide-header")).toContainText("1 人已换货");
    await expect(screen.locator(".tide-want, .private-hand")).toHaveCount(0);
    await guest.reload();
    await visit.tap();
    await expect(guest.locator(".tide-header")).toContainText("已换货");
    await expect(guest.locator(".tide-want button")).toHaveCount(0);
  } finally { await Promise.all(pages.map(p => p.context().close())); }
});
