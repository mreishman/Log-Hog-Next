import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 25_000 },
  use: {
    baseURL: process.env.LOGHOG_TEST_URL ?? "http://127.0.0.1:1337",
    trace: "retain-on-failure",
  },
});
