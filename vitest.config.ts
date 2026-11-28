import { defineConfig } from "vitest/config";
// Separate from vite.config.ts so the engine tests don't load SvelteKit.
export default defineConfig({ test: { include: ["test/**/*.test.ts"] } });
