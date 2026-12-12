<div align="center">

# Island Market

**A browser board game for solo practice or 4–8 people at the same table.**

Scan a QR code to join from your phone, keep your hand private, and put the shared board on a TV.

[Play online](https://island-market.diaochenhao.workers.dev/) · [Quick start](#quick-start) · [How to play](#how-to-play) · [Contributing](CONTRIBUTING.md) · [简体中文](README.zh-CN.md)

[![CI](https://github.com/calvindiao/island-market/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/calvindiao/island-market/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

## Play online

1. [Open Island Market](https://island-market.diaochenhao.workers.dev/). Pick a game, set the number of seats, and enter a nickname. Select **创建房间** (Create room).
2. Ask each player to scan the room's QR code and take a seat on their phone. Select **开始游戏** (Start game) when every seat is filled.
3. For a TV or tablet, choose **打开公共屏** (Open public screen) from the room menu. Players use their own phones to act.

For solo play, select **单人试玩** (Solo practice) on the home screen. Three computer players join you immediately. The hosted demo uses Simplified Chinese.

## Quick start

Install Git and Node.js 26 with npm. The local server uses its own SQLite storage and runs without a Cloudflare account.

```sh
git clone https://github.com/calvindiao/island-market.git
cd island-market
npm ci
npm run dev
```

Open [http://127.0.0.1:8787](http://127.0.0.1:8787). For solo practice, choose Island Market, four seats and a map, then select **单人试玩**. Three computer opponents play at the same table. To manually control several seats on one computer, use a separate browser profile per seat. Ordinary tabs in the same profile share a seat. For solo practice on a phone, use your own HTTPS instance. The Chinese guide also covers trusted HTTPS on the same Wi-Fi.

![A two-on-two game on Moonring Lagoon, set to 15 points](docs/practice-lobby.webp)

## How to play

| Game | What players do |
| --- | --- |
| **Island Market** | Build villages and roads, roll for resources, then compete for points or work together to light a lighthouse. Four-player rooms use 19 tiles, 5–6 use 30, and 7–8 use 37. Each group has eight maps. |
| **Number Cove** | Secretly pick an integer from 0 to 10. The closest guesses to the group average each earn a point. Highest score after three rounds wins, with ties allowed. |

### Pick a mode

Start with **经典** (Classic) and 10 points for a first game. Place two villages and roads in turn order, reversing the order for the second pair. Each village earns one point. Upgrade it to a city for another point and twice the production.

| Mode | What changes after setup |
| --- | --- |
| **经典** · Classic | Take turns rolling, trading and building. At 5–8 seats, a second player gets a building step after each main turn. |
| **极速** · Rush | Everyone can build, trade and play cards at the same time. The server rolls every 5, 8 or 12 seconds. Tap **提前投** to vote for an early roll. Tap again to withdraw. A unanimous vote rolls immediately. |
| **潮汐航线** · Tide | Play Classic with a visiting ship. After each roll except 7, anyone can give the ship one card of each pictured resource and take one different resource. Each player can visit once per roll, even on someone else’s turn. |
| **双队赛** · Teams | Play 2v2, 3v3 or 4v4. Tap **送队友** to give a teammate one resource between rolls. The first team to reach 15, 16 or 17 points wins. |
| **灯塔救援** · Lighthouse Rescue | Everyone wins together if the lighthouse lights up before the storm. Tap either requested resource to contribute one card. A 7 supplies a free card. |

Teams and Lighthouse Rescue use simultaneous play. Rolls come every 8 seconds by default. Choose 5 or 12 seconds to change the pace. Both modes support four-seat solo practice.

**Teams.** Seats alternate between the sun and wave teams. Before starting, the host can swap two players by selecting one from each team. Teammates keep their hands private. The robber and Monopoly can only take cards from opponents. The scoreboard shows public points during play. Hidden victory points count toward the target and appear in the winning team’s final total.

**Lighthouse Rescue.** Supply wood and brick, then grain and wool, then ore and wood. Each stage needs one of each listed resource per seat, contributed by anyone. Two identical cards buy any other resource at the bank. The robber and development cards sit this game out. After roll 22, you have one last interval to deliver supplies.

In Rush, a normal roll leaves your offers and building selection open. If two players claim a site, the first legal build accepted by the server wins. Only that player pays. A 7 pauses building and clears offers. Players with more than nine resources discard half, rounded down. The job of moving the robber rotates. The computer completes timed-out opening, discard and robber choices. A knight lets its owner move the robber without pausing the table and steals from a random eligible neighbor.

In Classic, Rush and Tide, use the trophy beside your nickname to choose **10, 15, 16 or 17 points**. In all games with a target of at least 15, choose **办庆典** (Host a festival) to spend six cards for one public point. The game picks from your largest piles first and shows the exact cards before you spend them.

Open **手牌** to read the five development cards in competitive modes. You may play one action card per turn, or once between rolls in Rush and Teams. Newly bought cards unlock at the next opportunity. Victory points count immediately.

### Play at the table

When trading is available, open **集市** (Market), choose what you give and what you want, and send the offer to the table. Phones and the public screen show who is offering which resources and what they want in return. Other players can accept or decline directly on the offer. Each player sees their own five resource counts. The scoreboard shows everyone’s total. The player who made the offer can see each response. Several players can accept, and anyone can reconsider before you confirm. Choose one willing player to exchange cards. Changing the offer clears the previous responses.

On phones, the bottom bar takes you to the board, hand or market. Its last button changes with the phase, for example to roll the dice or open your turn actions. Island Market starts in 2D. Select **3D** to switch views. Players at one table can use either view. To browse the maps, open `island-map-atlas.html` directly in a browser after cloning.

To open, tap a highlighted circle on the board to place a village, then tap a highlighted edge to build a road. If your tap lands between sites, choose the matching number on the board. You can also use Tab to focus a site and Enter to select it.

Dice stay in a small tray by default. In Classic and Tide, use **全屏** or **小窗** on the dice panel. Each device remembers its choice. Modes with automatic rolls keep the compact tray so everyone can keep playing.

For a manual roll, tap the dice tray or the **掷骰子** button to roll immediately. Hold either one and move your finger or mouse to keep shaking. Flick and release to carry your momentum into the throw. A gentle release gives a shorter bounce. Press Escape to cancel a drag. Other players and the shared screen see the same movements, spin and bounces with a slight network delay. The server determines the result on release. Reduced motion skips the animation.

Switch the board to **3D** to see sheep grazing, windmills turning and waves washing ashore. After a roll, watch the tiles that paid out. A lamb hops into the pasture, a tree falls, wheat is bundled, crystals break loose or bricks stack up. The 2D board shows lighter animations. With reduced motion enabled, both boards highlight the producing tiles.

On both boards, resource cards fly from the tiles to each recipient when you place your second village or a roll pays out. You see the faces of your own cards. Everyone else sees card backs and counts. The robber jumps to the chosen tile, then a face-down card moves between players if someone steals.

Turn on **音乐** for a synthesized melody, waves and a distant buoy bell. The dice tray has its own sound switch.

Reopening the same room in the same browser restores your seat. Save a one-time recovery code from the room menu before switching devices or clearing site data.

## Repository layout

| Path | Contents |
| --- | --- |
| [`src/worker/`](src/worker/) | Cloudflare Worker and one SQLite-backed Durable Object per room |
| [`src/game/`](src/game/) and [`src/platform/`](src/platform/) | Game rules, room integration, and private and public views |
| [`src/client/`](src/client/) and [`src/components/`](src/components/) | React UI, WebSocket sync, and Three.js board and dice |
| [`island-maps.json`](island-maps.json) | Twenty-four playable maps and their coordinates |
| [`public/assets/island/`](public/assets/island/) and [`art/blender/`](art/blender/) | Web assets and editable Blender sources |
| [`test/`](test/) and [`scripts/`](scripts/) | Rules and room tests, browser scenarios, and release checks |

See [contributing](CONTRIBUTING.md) for test commands, [hosting](docs/hosting.md) for Cloudflare deployment, and the [asset guide](docs/assets.md) for models and audio.

## License

The project code and bundled original art, models, and audio are available under the [MIT License](LICENSE). Third-party dependencies retain their respective licenses.
