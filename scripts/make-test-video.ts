// Makes a fake webcam video (a photo of a face that tilts, leans, jumps and slides)
// so the head controls can be tested automatically in a headless browser.
// The photo is MediaPipe's own public test image; it is downloaded to tests/fixtures (not committed).
import { $ } from "bun";
import { existsSync, mkdirSync } from "node:fs";

const dir = "tests/fixtures";
mkdirSync(dir, { recursive: true });
const img = `${dir}/portrait.jpg`;
const out = `${dir}/head-moves.mjpeg`;
if (!existsSync(img)) await $`curl -sSfL -o ${img} https://storage.googleapis.com/mediapipe-assets/portrait.jpg`;

// Timeline (seconds). Raw camera view, so the player's left is the image's right.
//  3-4 rotate clockwise   = tilt LEFT        5-6 anticlockwise = tilt RIGHT
//  7-8 face moves right   = lean LEFT        9-10 face moves left = lean RIGHT
// 11-11.4 face moves up   = JUMP            13-13.4 face moves down = SLIDE
const rot = "if(between(t,3,4),0.35,if(between(t,5,6),-0.35,0))";
const dx = "if(between(t,7,8),-50,if(between(t,9,10),50,0))";
const dy = "if(between(t,11,11.4),45,if(between(t,13,13.4),-45,0))";
const vf = [
  "pad=820:1224:0:200",
  `crop=640:480:x='80+${dx}':y='160+${dy}'`,
  `rotate='${rot}':fillcolor=black`,
  "format=yuvj420p",
].join(",");
await $`ffmpeg -y -loglevel error -loop 1 -framerate 30 -i ${img} -t 18 -vf ${vf} -q:v 4 -f mjpeg ${out}`;
console.log("made", out);

// A dim copy, like a room with the lights low, to check tracking and the "bit dark" tip.
const dim = `${dir}/head-moves-dim.mjpeg`;
await $`ffmpeg -y -loglevel error -f mjpeg -framerate 30 -i ${out} -vf eq=brightness=-0.42:contrast=0.5,format=yuvj420p -q:v 4 -f mjpeg ${dim}`;
console.log("made", dim);
