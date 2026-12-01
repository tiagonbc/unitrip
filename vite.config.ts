import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// No GitHub Pages o app fica em /unitrip/. Em dev, na raiz.
export default defineConfig(({ command }) => ({
  plugins: [react()],
  base: command === "build" ? (process.env.UNITRIP_BASE ?? "/unitrip/") : "/",
  server: { port: 5180, host: true },
}));
