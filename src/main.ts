import { installErrorReporter, addReportInfo, reportError } from "./ui/errors";
installErrorReporter();

import Phaser from "phaser";
import { GameScene } from "./game/scene";

try {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: "game",
    backgroundColor: "#0b0d1f",
    pixelArt: true,
    scale: { mode: Phaser.Scale.RESIZE, width: "100%", height: "100%" },
    scene: [GameScene],
    banner: false,
  });

  const scene = () => game.scene.getScene("game") as GameScene | null;
  addReportInfo(() => {
    const s = scene();
    const w = s?.world;
    return {
      game: {
        state: s?.state,
        runs: s?.runs,
        fps: Math.round(game.loop.actualFps),
        renderer: game.renderer?.type === Phaser.WEBGL ? "WebGL" : "Canvas",
        size: `${game.scale.width}x${game.scale.height}`,
        controls: s?.controls?.lastSource,
        tutorialStep: s?.tutorial?.stepId ?? null,
        score: w?.score,
        distance: w ? Math.round(w.distance) : null,
        speed: w ? Number(w.speed.toFixed(1)) : null,
      },
    };
  });
  // For automated tests.
  (window as unknown as Record<string, unknown>).__game = { game, scene };
} catch (e) {
  reportError(e, "The game could not start.");
}
