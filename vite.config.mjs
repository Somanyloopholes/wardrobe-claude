import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { wardrobeImportApi } from "./scripts/import-job-api.mjs";
import { responsiveImageApi } from "./scripts/responsive-image-api.mjs";

// This computer only. The gallery holds personal photos and has no login.
const host = "127.0.0.1";

export default defineConfig({
  optimizeDeps: { include: ["react", "react-dom/client"] },
  server: { host, port: 5173, warmup: { clientFiles: ["./src/main.jsx"] } },
  preview: { host, port: 4173 },
  plugins: [react(), responsiveImageApi(), wardrobeImportApi()],
});
