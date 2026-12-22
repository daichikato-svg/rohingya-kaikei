import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));
export default defineConfig({
  resolve: { alias: { "@": root, "server-only": `${root}tests/unit/server-only.ts` } },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    setupFiles: ["tests/unit/setup.ts"],
    coverage: { include: ["lib/**/*.ts"], exclude: ["lib/supabase/**", "lib/action-types.ts"], reporter: ["text"] },
  },
});
