import adapter from "@sveltejs/adapter-vercel";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

export default defineConfig({
  assetsInclude: ["**/*.csv", "**/*.xlsx"],
  plugins: [sveltekit({ adapter: adapter({ runtime: "nodejs22.x" }) })],
});
