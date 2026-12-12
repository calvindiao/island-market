import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import templates from "../island-maps.json" with { type: "json" };
import { createTestTable, openTablePeers, openingAction, synchronized } from "../scripts/room-test-client.mjs";

test.use({ launchOptions: {
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
} });

// Compare rendered translations in die widths and the complete rotation matrix.
// A phone and the shared screen can use very different pixel sizes.
function dicePose(page: Page, phase: "shaking" | "landed") {
  return page.locator(`.table-throw[data-phase-dice="${phase}"] .throw-stage`).evaluate(stage => {
    const dice = Array.from(stage.querySelectorAll(".throw-cube"), cube => {
      const style = getComputedStyle(cube);
      const unit = parseFloat(style.width);
      const m = new DOMMatrixReadOnly(style.transform);
      if (!cube.getBoundingClientRect().width || !unit) throw Error("Die is not rendered");
      return [m.m41 / unit, m.m42 / unit, m.m11, m.m12, m.m13, m.m21, m.m22, m.m23, m.m31, m.m32, m.m33];
    });
    return { dice, result: document.querySelector(".throw-result")?.textContent };
  }, undefined, { timeout: 5000 });
}

test("a second phone and a landscape screen follow a hand throw through landing", async ({ browser, baseURL }) => {
  const map = templates.maps[0];
  const room = await createTestTable(baseURL!, { mapId: map.id }, 4);
  const peers = await openTablePeers(room);
  try {
    const screen = peers.at(-1)!;
    while (screen.view.phase !== "roll") {
      const turn = peers[screen.view.actor ?? 0];
      const { receipt } = await turn.submit(openingAction(turn.view, map));
      expect(receipt.ok, receipt.error).toBe(true);
      await synchronized(peers, receipt.version);
    }
  } finally {
    peers.forEach(peer => peer.close());
  }

  const contexts = await Promise.all([390, 430, 1280].map(width => browser.newContext({
    baseURL, viewport: { width, height: 844 }, hasTouch: width < 760, isMobile: width < 760,
    reducedMotion: "no-preference",
  })));
  try {
    let rolls = 0;
    const pages = await Promise.all(contexts.map(async (context, i) => {
      const phone = i < 2;
      if (phone) {
        const [name, value] = room.members[i].cookie.split("=");
        await context.addCookies([{ name, value, url: baseURL!, httpOnly: true, secure: baseURL!.startsWith("https:") }]);
      }
      const page = await context.newPage();
      await page.addInitScript(() => localStorage.setItem("island.dice.flat", "1"));
      page.on("websocket", socket => socket.on("framesent", ({ payload }) => {
        if (typeof payload === "string" && payload.startsWith("{") && JSON.parse(payload).action?.type === "roll") rolls++;
      }));
      await page.goto(`/room/${room.roomCode}${phone ? "" : "/screen"}`);
      await expect(page.locator(".island-dice")).toHaveAttribute("data-view", "2d");
      return page;
    }));
    const [host, guest, screen] = pages;
    await host.getByRole("button", { name: "骰盘", exact: true }).tap();
    const pad = host.getByRole("button", { name: "投骰", exact: true });
    await expect(pad).toBeInViewport({ ratio: 1 });
    const box = (await pad.boundingBox())!;
    const cdp = await contexts[0].newCDPSession(host);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", dx = 0, dy = 0) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" || type === "touchCancel"
        ? [] : [{ x: box.x + box.width / 2 + dx, y: box.y + box.height / 2 + dy }] });

    await touch("touchStart");
    await touch("touchMove", -115);
    for (const page of pages) await expect(page.locator(".table-throw")).toHaveAttribute("data-size", "small");
    const inline = (await screen.locator(".table-throw").boundingBox())!;
    const desktopPad = (await screen.locator(".island-dice__pad").boundingBox())!;
    expect(inline).toEqual(desktopPad);
    await guest.getByRole("button", { name: "全屏观看" }).tap();
    expect(await guest.locator(".table-throw").boundingBox()).toEqual({ x: 0, y: 0, ...guest.viewportSize() });
    await expect(host.locator(".table-throw")).toHaveAttribute("data-size", "small");
    await guest.getByRole("button", { name: "收起摇骰动画" }).tap();
    await touch("touchMove", 125);
    await expect.poll(async () => {
      const { dice } = await dicePose(screen, "shaking");
      return (dice[0][0] + dice[1][0]) / 2;
    }).toBeGreaterThan(.14);
    await expect(guest.locator(".table-throw")).toHaveCount(0);
    await touch("touchCancel");
    for (const page of pages) await expect(page.locator(".table-throw")).toHaveCount(0);
    expect(rolls).toBe(0);

    await guest.reload();
    await expect(guest.locator(".island-dice")).toHaveAttribute("data-view", "2d");
    await touch("touchStart");
    await expect(guest.locator(".table-throw")).toHaveAttribute("data-size", "full");
    for (const direction of [-1, 1]) {
      await touch("touchMove", 140 * direction);
      // Pause on each side so the interpolation buffer can catch up.
      await expect(async () => {
        const poses = await Promise.all(pages.map(page => dicePose(page, "shaking")));
        for (const { dice } of poses) {
          expect(dice).toHaveLength(2);
          expect(direction * (dice[0][0] + dice[1][0]) / 2).toBeGreaterThan(.14);
          const error = dice.flatMap((die, i) => die.map((v, j) => Math.abs(v - poses[0].dice[i][j])));
          expect(Math.max(...error)).toBeLessThan(.08);
        }
      }).toPass({ timeout: 5000 });
    }
    expect(rolls).toBe(0);
    await touch("touchMove", 10, -100);
    await touch("touchMove", -120, -220);
    await touch("touchEnd");
    const landed = await Promise.all(pages.map(page => dicePose(page, "landed")));
    expect(rolls).toBe(1);
    expect(landed[0].result).toMatch(/^\d \+ \d = \d+$/);
    for (const { dice, result } of landed) {
      expect(result).toBe(landed[0].result);
      expect(dice).toHaveLength(2);
      dice.forEach((die, i) => die.forEach((v, j) => expect(v).toBeCloseTo(landed[0].dice[i][j], 2)));
    }
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});

test("a 3D seat builds on Twin Ridges and drag-rolls the same dice seen on three SVG seats", async ({ browser, baseURL }) => {
  const map = templates.maps.find(candidate => candidate.name === "双岭隘口")!;
  const contexts = await Promise.all([0, 1, 2, 3].map(i => browser.newContext({
    baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
    reducedMotion: i === 0 ? "no-preference" : "reduce",
  })));
  const pages = await Promise.all(contexts.map(context => context.newPage()));
  const host = pages[0];
  const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
  const names = ["山岬", "白帆", "松林", "红陶"];
  try {
    let url = baseURL!;
    for (const [seat, page] of pages.entries()) {
      await page.goto(url);
      await page.getByLabel("昵称", { exact: true }).fill(names[seat]);
      if (seat === 0) await page.getByRole("radio", { name: map.name, exact: true }).check();
      await button(page, seat === 0 ? "创建房间" : "入座").tap();
      await expect(page.locator('[data-phase="lobby"]')).toBeVisible();
      if (seat === 0) url = await page.getByLabel("邀请链接", { exact: true }).inputValue();
    }
    await button(host, "开始游戏").tap();
    await host.getByRole("group", { name: "棋盘视图" }).getByRole("button", { name: "3D", exact: true }).tap();
    await expect(host.locator(".island-board3d")).toHaveAttribute("data-status", "ready", { timeout: 25000 });
    const order = [0, 1, 2, 3, 3, 2, 1, 0];
    for (const [step, spot] of map.checks.openingExample.entries()) {
      const seat = order[step];
      const page = pages[seat];
      for (const [kind, id, phase] of [
        ["vertex", spot.vertexId, "setup-settlement"], ["edge", spot.roadEdgeId, "setup-road"],
      ]) {
        await test.step(`step ${step + 1}, seat ${seat + 1}, ${kind}`, async () => {
          const table = page.locator("[data-phase]");
          await expect(table).toHaveAttribute("data-phase", phase);
          await expect(table).toHaveAttribute("data-actor", String(seat));
          const version = await table.getAttribute("data-version");
          if (seat === 0) {
            const option = page.locator(`[data-pick-kind="${kind}"][data-pick-id="${id}"]`);
            await expect(option).toBeVisible();
            await option.tap();
            const alternatives = page.getByRole("group", { name: "选择落点", exact: true });
            if (await alternatives.isVisible()) {
              const number = Number(await option.textContent());
              expect(number).toBeGreaterThan(0);
              await alternatives.getByRole("button").nth(number - 1).tap();
            }
          } else {
            await page.locator(`[data-${kind}-id="${id}"][data-pickable="true"]`).click();
          }
          await expect(table).not.toHaveAttribute("data-version", version!);
        });
      }
    }
    await expect(host.locator("[data-phase]")).toHaveAttribute("data-phase", "roll");
    await expect(host.locator(".island-board3d__mark--seat")).toHaveCount(16);
    await expect(host.locator(".island-dice")).toHaveAttribute("data-view", "3d");
    await button(host, "骰盘").tap();
    await button(host, "切换到全屏投骰").tap();
    const pad = button(host, "投骰");
    await expect(pad).toBeInViewport({ ratio: 1 });
    const rect = (await pad.boundingBox())!;
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    const cdp = await contexts[0].newCDPSession(host);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + 34, y: y - 18 }] });
    await expect(pad).toHaveAttribute("data-pressed", "true");
    await expect(host.locator('.table-throw[data-phase-dice="shaking"] .throw-stage canvas')).toBeVisible();
    // A reduced-motion seat receives the gesture without an animated overlay.
    await expect(pages[1].locator(".island-dice")).toHaveAttribute("data-motion", "shaking");
    await expect(pages[1].locator(".table-throw")).toHaveCount(0);
    await expect(host.locator(".island-dice")).toHaveAttribute("data-roll-id", "");
    // Observe the first rendered frame on the page, before the drag is released.
    // A software-rendered WebGL frame can outlast a round trip to the test runner.
    const throwFrame = host.waitForFunction(() => {
      const overlay = document.querySelector('.table-throw[data-phase-dice="rolling"]');
      const canvas = overlay?.querySelector(".throw-stage canvas");
      if (!overlay || !canvas) return false;
      const rect = canvas.getBoundingClientRect();
      return {
        total: document.querySelector('[data-testid="roll-total"]')?.textContent,
        roller: overlay.querySelector(".throw-roller")?.textContent,
        fullScreen: rect.width === innerWidth && rect.height === innerHeight,
      };
    }, undefined, { timeout: 8000 });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const dice = host.locator(".island-dice");
    await expect(dice).not.toHaveAttribute("data-roll-id", "");
    expect(await (await throwFrame).jsonValue()).toEqual({ total: "滚动中", roller: "山岬 投骰", fullScreen: true });
    const rollId = (await dice.getAttribute("data-roll-id"))!;
    await expect(dice).toHaveAttribute("data-motion", "rest");
    const total = await host.getByTestId("roll-total").innerText();
    for (const page of pages.slice(1)) {
      await expect(page.locator(".island-dice")).toHaveAttribute("data-roll-id", rollId);
      await button(page, "骰盘").tap();
      expect(await page.getByTestId("roll-total").innerText()).toBe(total);
    }
    await host.reload();
    await expect(host.locator(".island-dice")).toHaveAttribute("data-roll-id", rollId);
    await expect(host.locator(".island-dice")).toHaveAttribute("data-motion", "rest");
    await expect(host.locator(".table-throw")).toHaveCount(0);
    await button(host, "骰盘").tap();
    expect(await host.getByTestId("roll-total").innerText()).toBe(total);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});
