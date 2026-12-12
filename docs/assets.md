# Art and audio assets

The same terrain, pieces, ports, and dice are shared by the 19-, 30-, and 37-tile boards. The 2D and 3D boards use the same map coordinates.

| Path | Contents |
| --- | --- |
| [`art/blender/`](../art/blender/) | Editable Blender models and board and dice demos |
| [`public/assets/island/glb/`](../public/assets/island/glb/) | Web-ready meshes including the unit-size `harbor_die.glb` |
| [`public/assets/island/beacon/`](../public/assets/island/beacon/) | Four transparent 512 × 512 WebP renders, from the landing to the lit lighthouse |
| [`public/assets/island/svg/`](../public/assets/island/svg/) | 2D terrain, pieces, cards, and player markers |
| [`public/assets/island/audio/`](../public/assets/island/audio/) | Archived WAV and Ogg samples for older builds |
| [`public/assets/island/anchors.json`](../public/assets/island/anchors.json) | Terrain attachment points for number tokens and the robber |

See the [terrain preview](../art/terrain-anchors.png), [dice-face preview](../art/dice-faces.png), and [Chinese asset notes](assets.zh-CN.md) for reference images and Blender guidance.

## Rebuilding the miniatures

Run these commands from the repository root with Blender 5.3. They overwrite the corresponding Blender, GLB and WebP files.

```sh
blender -b --factory-startup -P art/blender/build_island.py
blender -b --factory-startup -P scripts/build-harbor-die.py
blender -b --factory-startup -P art/blender/build_beacon.py
python3 scripts/check-island-assets.py
node scripts/check-dice-browser.mjs
```

The six terrains share the same anchor conventions. The board rotates each miniature and its traveler anchor together. City walls are part of the city mesh. Roads and buildings use a seat-colored material.

The Blender exporter stores each moving part's Y-up pivot in glTF extras. [IslandLife.ts](../src/components/IslandLife.ts) uses it to animate trees, sheep, crops and windmill sails across tile instances. [IslandHarvest.ts](../src/components/IslandHarvest.ts) and [HarvestProps.ts](../src/components/HarvestProps.ts) build the temporary 3D models for a harvest. [HarvestSvg.tsx](../src/components/HarvestSvg.tsx) draws the 2D version. Both views use the room's list of producing tiles and start when the dice overlay closes.

The two dice share one rounded mesh with recessed enamel pips. The positive and negative Y faces are 1 and 6, X faces are 2 and 5, and Z faces are 3 and 4. The browser animates the throw and aligns the top faces to the room result. The original die and tray with baked animation clips are retained for the Blender demo.

[HarborScore.ts](../src/components/HarborScore.ts) synthesizes the score, surf and buoy bell with Web Audio. The music switch controls them together. [IslandDiceSound.ts](../src/components/IslandDiceSound.ts) generates each impact from short decaying resonances and filtered noise. Dice impacts have a separate mute setting.

[DiceParticles.ts](../src/components/DiceParticles.ts) draws a bounded pool of glints with a custom shader. [IslandClouds.worker.ts](../src/components/IslandClouds.worker.ts) integrates light through three-dimensional noise in a worker. The board has a fixed camera angle, so the browser can reuse four projections while drifting them across the water. Browsers without worker canvas support skip the clouds.
