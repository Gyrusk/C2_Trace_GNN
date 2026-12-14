import { defineConfig } from '@playwright/test'

// Runs against the already-started local app (.\run.ps1 or uvicorn on 127.0.0.1:8765).
export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: process.env.C2_URL ?? 'http://127.0.0.1:8765', trace: 'off' },
  projects: [
    { name: 'laptop-1366', use: { viewport: { width: 1366, height: 768 } } },
    { name: 'desktop-1600', use: { viewport: { width: 1600, height: 900 } } },
    { name: 'desktop-1920', use: { viewport: { width: 1920, height: 1080 } } },
    { name: 'mobile-390', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
})
