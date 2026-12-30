import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir:'./tests',
  testMatch:'**/*.spec.mjs',
  use:{ locale:'pt-BR', reducedMotion:'reduce' },
  workers:3,
  projects:[
    {name:'chromium',use:{browserName:'chromium',channel:process.env.PW_CHANNEL}},
    {name:'firefox',use:{browserName:'firefox'}},
    {name:'webkit',use:{browserName:'webkit'}}
  ],
  reporter:'list'
});
