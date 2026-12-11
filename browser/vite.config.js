import { createRequire } from "node:module";
import { defineConfig } from "vite";

const require = createRequire(import.meta.url);

export default defineConfig({
  build: { license: { fileName: "third-party-licenses.txt" } },
  resolve: {
    alias: [{ find: /^(node:)?buffer$/, replacement: require.resolve("buffer/") }],
  },
});
