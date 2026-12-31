import { installErrorReporter, addReportInfo, reportError } from "./ui/errors";
installErrorReporter();

import { Game } from "./game3d/game";

try {
  const game = new Game(document.getElementById("game")!);
  const canvas = document.querySelector<HTMLCanvasElement>("#game canvas")!;
  addReportInfo(() => {
    const w = game.world;
    return {
      game: {
        state: game.state,
        runs: game.runs,
        fps: Math.round(game.fps),
        size: `${innerWidth}x${innerHeight}`,
        controls: game.controls.lastSource,
        tutorialStep: game.tutorial?.stepId ?? null,
        score: w.score,
        distance: Math.round(w.distance),
        speed: Number(w.speed.toFixed(1)),
      },
    };
  });
  // For automated tests.
  (window as unknown as Record<string, unknown>).__game = {
    scene: () => game,
    fps: () => Math.round(game.fps),
    size: () => `${canvas.clientWidth}x${canvas.clientHeight}`,
  };
} catch (e) {
  reportError(e, "The game could not start. Your browser may not support 3D graphics (WebGL).");
}
