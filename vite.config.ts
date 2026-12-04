import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import os from "node:os";
import path from "node:path";

// No GitHub Pages o app fica em /unitrip/. Em dev, na raiz.
export default defineConfig(({ command }) => ({
  plugins: [react()],
  base: command === "build" ? (process.env.UNITRIP_BASE ?? "/unitrip/") : "/",
  server: { port: 5180, host: true },
  // O projeto mora no Dropbox, que trava node_modules/.vite enquanto sincroniza (EBUSY no rename):
  // o cache do Vite fica na pasta temporária do sistema.
  cacheDir: path.join(os.tmpdir(), "unitrip-vite"),
}));
