import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  timeout: 90_000,
  use: {
    baseURL: "http://127.0.0.1:4173/document-to-markdown/",
  },
  projects: [
    {
      name: "mobile-chromium",
      use: {
        ...devices["iPhone 13"],
        browserName: "chromium",
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE },
      },
    },
    { name: "mobile-webkit", use: devices["iPhone 13"] },
  ],
  webServer: {
    command: "node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4173 --strictPort --base /document-to-markdown/",
    url: "http://127.0.0.1:4173/document-to-markdown/",
    gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
  },
});
