import { chromium } from '@playwright/test';
import path from 'path';
import fs from 'fs';

async function capture() {
  const outDir = path.resolve(import.meta.dirname, '../../output/pdf/source/screenshots');
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1.5,
  });
  const page = await context.newPage();

  console.log('Navigating to login...');
  await page.goto('http://127.0.0.1:5173/login', { waitUntil: 'networkidle' });
  await page.screenshot({ path: path.join(outDir, '01-login-screen.png') });
  console.log('Captured 01-login-screen.png');

  // Fill login
  await page.fill('#signin-workspace', 'sanket-dev');
  await page.fill('#signin-email', 'owner@sanket-dev.com');
  await page.fill('#signin-password', 'Dev@Sanket2024!');
  await page.click('form[aria-label="Sign in form"] button[type="submit"]');
  await page.waitForURL('**/workspace', { timeout: 10000 });
  console.log('Logged in successfully to workspace');

  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(outDir, '02-dashboard-overview.png') });
  console.log('Captured 02-dashboard-overview.png');

  await browser.close();
  console.log('Done test');
}

capture().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
