import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

/** Runs the same API code as AWS on this computer, at /api, with trips kept in memory. */
function localApi(): Plugin {
  return {
    name: "local-api",
    configureServer(server) {
      let deps: Promise<import("./server/http").ApiDeps> | undefined;
      server.middlewares.use("/api", async (req, res) => {
        try {
          const http = (await server.ssrLoadModule("/server/http.ts")) as typeof import("./server/http");
          deps ??= server.ssrLoadModule("/server/localDeps.ts").then((m) => m.localDeps());
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk as Buffer);
          const result = await http.handleApi(
            { method: req.method ?? "GET", path: (req.url ?? "/").split("?")[0]!, headers: {}, body: Buffer.concat(chunks).toString("utf8") },
            await deps,
          );
          res.statusCode = result.status;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(result.body));
        } catch (error) {
          console.error(error);
          res.statusCode = 500;
          res.end(JSON.stringify({ error: "The local API crashed. See the terminal." }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), localApi()],
  server: { port: 5173 },
  test: { include: ["tests/**/*.test.ts"] },
});
