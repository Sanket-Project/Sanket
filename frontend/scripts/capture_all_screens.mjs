import { chromium } from '@playwright/test';
import path from 'path';
import fs from 'fs';

async function captureAll() {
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

  console.log('1. Capturing login...');
  await page.goto('http://127.0.0.1:5173/login', { waitUntil: 'networkidle' });
  await page.screenshot({ path: path.join(outDir, '01-login-screen.png') });

  // Log in
  console.log('Logging in...');
  await page.fill('#signin-workspace', 'sanket-dev');
  await page.fill('#signin-email', 'owner@sanket-dev.com');
  await page.fill('#signin-password', 'Dev@Sanket2024!');
  await page.click('form[aria-label="Sign in form"] button[type="submit"]');
  await page.waitForURL('**/workspace', { timeout: 10000 });
  await page.waitForTimeout(1500);

  // 2. Dashboard overview (top)
  console.log('2. Dashboard overview...');
  await page.screenshot({ path: path.join(outDir, '02-dashboard-overview.png') });

  // 3. Dashboard widgets (scroll down)
  console.log('3. Dashboard widgets & cards...');
  await page.evaluate(() => {
    const main = document.querySelector('main') || document.documentElement;
    main.scrollTop = 480;
  });
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(outDir, '03-dashboard-widgets.png') });

  // Helper for navigating and capturing
  const screens = [
    { url: '/workspace/buying-sheet', file: '04-buying-sheet.png', name: 'Buying sheet' },
    { url: '/workspace/decisions', file: '05-decisions-engine.png', name: 'Decisions engine' },
    { url: '/workspace/forecasts', file: '06-forecasts-engine.png', name: 'Forecasts engine' },
    { url: '/workspace/forecasts/hybrid', file: '07-hybrid-forecasts.png', name: 'Hybrid forecasts' },
    { url: '/workspace/products', file: '08-products-catalog.png', name: 'Products catalog' },
    { url: '/workspace/skus', file: '09-skus-catalog.png', name: 'SKUs catalog' },
    { url: '/workspace/inventory', file: '10-inventory-management.png', name: 'Inventory management' },
    { url: '/workspace/alerts', file: '11-shortage-alerts.png', name: 'Shortage alerts' },
    { url: '/workspace/trends', file: '12-trend-analysis.png', name: 'Trend analysis' },
    { url: '/workspace/sales-analytics', file: '13-sales-analytics.png', name: 'Sales analytics' },
    { url: '/workspace/roi', file: '14-roi-dashboard.png', name: 'ROI dashboard' },
    { url: '/workspace/data-quality', file: '15-data-quality.png', name: 'Data quality' },
    { url: '/workspace/integrations', file: '16-integrations-hub.png', name: 'Integrations hub' },
    { url: '/workspace/notifications', file: '17-whatsapp-digest.png', name: 'WhatsApp digest top' },
    { url: '/workspace/settings', file: '19-workspace-settings.png', name: 'Settings' },
    { url: '/workspace/billing', file: '20-billing-subscriptions.png', name: 'Billing' },
    { url: '/workspace/webhooks', file: '21-webhooks-stream.png', name: 'Webhooks' },
    { url: '/workspace/profile', file: '22-user-profile.png', name: 'Profile' },
  ];

  for (const s of screens) {
    console.log(`Navigating to ${s.name} (${s.url})...`);
    await page.goto(`http://127.0.0.1:5173${s.url}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(outDir, s.file) });

    if (s.url === '/workspace/notifications') {
      // Also capture scrolled preview
      console.log('Capturing WhatsApp preview & email config...');
      await page.evaluate(() => {
        const main = document.querySelector('main') || document.documentElement;
        main.scrollTop = 620;
      });
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(outDir, '18-whatsapp-preview-email.png') });
    }
  }

  await browser.close();
  console.log('All screenshots captured successfully!');
}

captureAll().catch(err => {
  console.error('Error during capture:', err);
  process.exit(1);
});
