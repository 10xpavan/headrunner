# Credits

Every third-party library, model and asset used by Nod Runner, with its licence.

## Shipped with the game

| Item | Used for | Source | Licence |
| --- | --- | --- | --- |
| MediaPipe Tasks Vision (`@mediapipe/tasks-vision`) | Face tracking in the browser | https://github.com/google-ai-edge/mediapipe | Apache-2.0 |
| Three.js (`three` 0.188) | 3D engine | https://github.com/mrdoob/three.js | MIT |
| Orbitron font (`@fontsource/orbitron` 6.0.0) | Title and score font | https://fontsource.org/fonts/orbitron | SIL Open Font License 1.1 |
| Synth stand-in track (plays only while the first music file loads) | Music | Original, made in code (`src/game3d/music.ts`) | Part of this project |
| "Digital Lemonade" by Kevin MacLeod (incompetech.com) | Game music | https://incompetech.com/music/royalty-free/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Re-encoded to 96 kbps; no other changes |
| "Delightful D" by Kevin MacLeod (incompetech.com) | Game music | https://incompetech.com/music/royalty-free/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Re-encoded to 96 kbps; no other changes |
| "Voltaic" by Kevin MacLeod (incompetech.com) | Game music | https://incompetech.com/music/royalty-free/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Re-encoded to 96 kbps; no other changes |
| "Voxel Revolution" by Kevin MacLeod (incompetech.com) | Game music | https://incompetech.com/music/royalty-free/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Re-encoded to 96 kbps; no other changes |
| "Raving Energy" by Kevin MacLeod (incompetech.com) | Game music | https://incompetech.com/music/royalty-free/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Re-encoded to 96 kbps; no other changes |
| "Brain Dance" by Kevin MacLeod (incompetech.com) | Game music | https://incompetech.com/music/royalty-free/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Re-encoded to 96 kbps; no other changes |
| "Pookatori and Friends" by Kevin MacLeod (incompetech.com) | Game music | https://incompetech.com/music/royalty-free/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Re-encoded to 96 kbps; no other changes |
| "Werq" by Kevin MacLeod (incompetech.com) | Game music | https://incompetech.com/music/royalty-free/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Re-encoded to 96 kbps; no other changes |
| "Realizer" by Kevin MacLeod (incompetech.com) | Game music | https://incompetech.com/music/royalty-free/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Re-encoded to 96 kbps; no other changes |
| "Special Spotlight" by Kevin MacLeod (incompetech.com) | Game music | https://incompetech.com/music/royalty-free/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Re-encoded to 96 kbps; no other changes |
| "Laserpack" by Kevin MacLeod (incompetech.com) | Game music | https://incompetech.com/music/royalty-free/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Re-encoded to 96 kbps; no other changes |
| "Disco Medusae" by Kevin MacLeod (incompetech.com) | Game music | https://incompetech.com/music/royalty-free/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Re-encoded to 96 kbps; no other changes |
| "Newer Wave" by Kevin MacLeod (incompetech.com) | Game music | https://incompetech.com/music/royalty-free/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Re-encoded to 96 kbps; no other changes |
| "Glitter Blast" by Kevin MacLeod (incompetech.com) | Game music | https://incompetech.com/music/royalty-free/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Re-encoded to 96 kbps; no other changes |
| "Aerosol of my Love" by Kevin MacLeod (incompetech.com) | Game music | https://incompetech.com/music/royalty-free/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Re-encoded to 96 kbps; no other changes |
| "Vadodora" by Kevin MacLeod (incompetech.com) | Game music | https://incompetech.com/music/royalty-free/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Re-encoded to 96 kbps; no other changes |
| "Naraina" by Kevin MacLeod (incompetech.com) | Game music | https://incompetech.com/music/royalty-free/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Re-encoded to 96 kbps; no other changes |
| "Jalandhar" by Kevin MacLeod (incompetech.com) | Game music | https://incompetech.com/music/royalty-free/ | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Re-encoded to 96 kbps; no other changes |
| Face Landmarker model (`face_landmarker.task`) | Face tracking model | https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker (model card: https://huggingface.co/litert-community/MediaPipe-FaceLandmarker) | Apache-2.0 |

## Development tools only (not shipped)

| Item | Used for | Source | Licence |
| --- | --- | --- | --- |
| Vite | Dev server and build | https://github.com/vitejs/vite | MIT |
| TypeScript | Language | https://github.com/microsoft/TypeScript | Apache-2.0 |
| Playwright | Headless browser tests | https://github.com/microsoft/playwright | Apache-2.0 |
| MediaPipe test photo (`portrait.jpg`) | Fake webcam video for automated tests; downloaded locally, never committed or shipped | https://storage.googleapis.com/mediapipe-assets/portrait.jpg | Test asset in the MediaPipe repository |
| Wrangler (`wrangler`) | Deploys to Cloudflare | https://github.com/cloudflare/workers-sdk | MIT or Apache-2.0 |
| @vitejs/plugin-basic-ssl (`@vitejs/plugin-basic-ssl`) | Local https for `bun run share`, so friends on the same Wi-Fi can use their webcam | https://github.com/vitejs/vite-plugin-basic-ssl | MIT |
