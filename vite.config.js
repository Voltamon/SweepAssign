import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "data");

const CONTENT_TYPES = {
  ".geojson": "application/geo+json; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".pbf": "application/x-protobuf",
  ".png": "image/png",
};

function serveDataDirPlugin() {
  return {
    name: "serve-data-dir",
    configureServer(server) {
      server.middlewares.use("/data", (req, res, next) => {
        const reqPath = decodeURIComponent((req.url || "/").split("?")[0]);
        const safeRel = reqPath.replace(/^\/+/, "");
        let target = path.resolve(DATA_DIR, safeRel);

        if (target !== DATA_DIR && !target.startsWith(`${DATA_DIR}${path.sep}`)) {
          res.statusCode = 403;
          res.end("Forbidden");
          return;
        }

        if (!fs.existsSync(target) && safeRel.startsWith("basemap/fonts/") && safeRel.includes(",")) {
          const parts = safeRel.split("/");
          const firstFont = parts[2].split(",")[0].trim();
          const fallback = path.resolve(DATA_DIR, "basemap/fonts", firstFont, ...parts.slice(3));
          if (fallback.startsWith(`${DATA_DIR}${path.sep}`) && fs.existsSync(fallback)) {
            target = fallback;
          }
        }

        if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
          if (safeRel.startsWith("basemap/")) {
            res.statusCode = 404;
            res.end();
            return;
          }
          next();
          return;
        }

        const ext = path.extname(target).toLowerCase();
        if (CONTENT_TYPES[ext]) {
          res.setHeader("Content-Type", CONTENT_TYPES[ext]);
        }
        fs.createReadStream(target).pipe(res);
      });
    },
    closeBundle() {
      const distDataDir = path.resolve(__dirname, "dist", "data");
      if (!fs.existsSync(DATA_DIR)) return;
      fs.cpSync(DATA_DIR, distDataDir, { recursive: true });
    },
  };
}

export default defineConfig({
  plugins: [react(), serveDataDirPlugin()],
  server: {
    host: "localhost",
    port: 5173,
    proxy: {
      "/api": "http://localhost:3001",
    },
  },
});
