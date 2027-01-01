import { defineConfig } from "vite";
import basicSsl from "@vitejs/plugin-basic-ssl";

// `bun run share` sets SHARE=1: serves the built game over https on the local network, so friends on the same
// Wi-Fi can play with their webcam (browsers only allow cameras on https). A self-made certificate is used,
// so their browser shows a one-time warning to click past.
const share = process.env.SHARE === "1";

export default defineConfig({
  plugins: share ? [basicSsl()] : [],
  preview: { host: share ? "0.0.0.0" : undefined, port: 4173 },
  build: {
    rollupOptions: {
      input: {
        main: "index.html",
        headtest: "headtest.html",
        privacy: "privacy.html",
        stats: "stats.html",
      },
    },
  },
});
