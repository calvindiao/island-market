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

![The practice lobby with Moonring Lagoon selected for four seats](docs/practice-lobby.webp)

## How to play

| Game | What players do |
| --- | --- |
| **Island Market** | Place villages and roads, roll for resources, trade, and build toward 10 points. Four-player rooms use 19 tiles, 5–6 use 30, and 7–8 use 37. Each group has eight maps. |
| **Number Cove** | Secretly pick an integer from 0 to 10. The closest guesses to the group average each earn a point. Highest score after three rounds wins, with ties allowed. |

On your turn, open **集市** (Market), choose what you give and what you want, and send the offer to the table. Phones and the public screen show who is offering which resources and what they want in return. Other players can accept or decline directly on the offer. Each player sees their own five resource counts. The scoreboard shows everyone’s total. The player who made the offer can see each response. Several players can accept, and anyone can reconsider before you confirm. Choose one willing player to exchange cards. Changing the offer clears the previous responses.

On phones, the bottom bar takes you to the board, hand or market. Its last button changes with the phase, for example to roll the dice or open your turn actions. Island Market starts in 2D. Select **3D** to switch views. Players at one table can use either view. To browse the maps, open `island-map-atlas.html` directly in a browser after cloning.

To open, tap a highlighted circle on the board to place a village, then tap a highlighted edge to build a road. If your tap lands between sites, choose the matching number on the board. You can also use Tab to focus a site and Enter to select it.

Tap the dice tray or the **掷骰子** button to roll immediately. Hold either one and move your finger or mouse to keep shaking. Flick and release to carry your momentum into the throw. A gentle release gives a shorter bounce. Press Escape to cancel a drag. Other players and the shared screen see the same movements, spin and bounces with a slight network delay. The server determines the result on release. Reduced motion skips the animation.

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
