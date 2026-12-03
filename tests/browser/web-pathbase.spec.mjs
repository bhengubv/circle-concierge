import { test, expect } from '@playwright/test';

// Run against an isolated host with Web__PathBase=/concierge.
test.skip(process.env.CONCIERGE_WEB_TEST_PATH_BASE !== '/concierge',
  'This suite requires a host mounted at /concierge.');

test('mounted Web keeps its assets and navigation under /concierge', async ({ page }) => {
  const outside = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin === new URL(process.env.CONCIERGE_WEB_TEST_URL).origin &&
        !url.pathname.startsWith('/concierge/')) outside.push(url.pathname);
  });

  await page.goto('/concierge/');
  await expect(page.locator('base')).toHaveAttribute('href', '/concierge/');
  await expect(page.locator('.ws-brand-lockup')).toContainText('Concierge');
  await page.locator('.work-destinations summary').click();
  await page.locator('a[href="library"]').first().click();
  await expect(page).toHaveURL(/\/concierge\/library$/);
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.locator('a[href="./"]').first().click();
  await expect(page).toHaveURL(/\/concierge\/$/);
  await page.locator('a[href="projects"]').first().click();
  await expect(page).toHaveURL(/\/concierge\/projects$/);
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
  expect(outside).toEqual([]);
});

test('phone-width mounted Web opens its app settings without leaving the prefix', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/concierge/');
  await expect(page.locator('.ws-brand-lockup')).toContainText('Concierge');
  await page.getByRole('button', { name: 'Open the menu' }).click();
  await page.getByRole('button', { name: 'Open AI engine and app settings' }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  await expect(page).toHaveURL(/\/concierge\/$/);
});
