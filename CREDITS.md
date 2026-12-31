# Credits

Every third-party library, model and asset used by Nod Runner, with its licence.

## Shipped with the game

| Item | Used for | Source | Licence |
| --- | --- | --- | --- |
| MediaPipe Tasks Vision (`@mediapipe/tasks-vision`) | Face tracking in the browser | https://github.com/google-ai-edge/mediapipe | Apache-2.0 |
| Three.js (`three` 0.188) | 3D engine | https://github.com/mrdoob/three.js | MIT |
| Orbitron font (`@fontsource/orbitron` 6.0.0) | Title and score font | https://fontsource.org/fonts/orbitron | SIL Open Font License 1.1 |
| Music: Island Hop, Sunset Drive, Lagoon Lights, Skyline Bloom | Background music and wall-pass hits | Original, composed for Nod Runner and synthesised in code (`src/game3d/music.ts`) | Part of this project, no third-party music |
| Face Landmarker model (`face_landmarker.task`) | Face tracking model | https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker (model card: https://huggingface.co/litert-community/MediaPipe-FaceLandmarker) | Apache-2.0 |

## Development tools only (not shipped)

| Item | Used for | Source | Licence |
| --- | --- | --- | --- |
| Vite | Dev server and build | https://github.com/vitejs/vite | MIT |
| TypeScript | Language | https://github.com/microsoft/TypeScript | Apache-2.0 |
| Playwright | Headless browser tests | https://github.com/microsoft/playwright | Apache-2.0 |
| MediaPipe test photo (`portrait.jpg`) | Fake webcam video for automated tests; downloaded locally, never committed or shipped | https://storage.googleapis.com/mediapipe-assets/portrait.jpg | Test asset in the MediaPipe repository |
