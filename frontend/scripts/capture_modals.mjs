import { chromium } from '@playwright/test';
import path from 'path';

async function captureModals() {
  const outDir = path.resolve(import.meta.dirname, '../../output/pdf/source/screenshots');
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1.5,
  });
  const page = await context.newPage();

  // Login
  await page.goto('http://127.0.0.1:5173/login', { waitUntil: 'networkidle' });
  await page.fill('#signin-workspace', 'sanket-dev');
  await page.fill('#signin-email', 'owner@sanket-dev.com');
  await page.fill('#signin-password', 'Dev@Sanket2024!');
  await page.click('form[aria-label="Sign in form"] button[type="submit"]');
  await page.waitForURL('**/workspace', { timeout: 10000 });

  // 1. Products import modal
  await page.goto('http://127.0.0.1:5173/workspace/products', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  const addBtn = page.locator('button:has-text("New Product"), button:has-text("Add Product"), button:has-text("Import")').first();
  if (await addBtn.isVisible()) {
    await addBtn.click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(outDir, '23-product-import-modal.png') });
    console.log('Captured 23-product-import-modal.png');
  }

  // 2. Webhooks modal
  await page.goto('http://127.0.0.1:5173/workspace/webhooks', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  const webhookBtn = page.locator('button:has-text("Add endpoint"), button:has-text("New Endpoint"), button:has-text("Create webhook")').first();
  if (await webhookBtn.isVisible()) {
    await webhookBtn.click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(outDir, '24-webhook-create-modal.png') });
    console.log('Captured 24-webhook-create-modal.png');
  }

  // 3. WhatsApp Digest recipient interaction
  await page.goto('http://127.0.0.1:5173/workspace/notifications', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  const phoneInput = page.locator('input[placeholder*="Phone"], textbox[name="Phone"], #phone, input[type="tel"]').first();
  if (await phoneInput.isVisible()) {
    await phoneInput.fill('+91 98765 43210');
    const nameInput = page.locator('input[placeholder*="Name"], textbox[name*="Name"]').first();
    if (await nameInput.isVisible()) {
      await nameInput.fill('Ananya Sharma (Head of Merchandising)');
    }
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(outDir, '25-whatsapp-recipient-active.png') });
    console.log('Captured 25-whatsapp-recipient-active.png');
  }

  await browser.close();
  console.log('Modals capture complete.');
}

captureModals().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
