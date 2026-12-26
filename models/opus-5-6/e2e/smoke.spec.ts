import { expect, test, type Page } from '@playwright/test';

/** The production build, driven only through what a player can see and press. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
}

test('normal game: aim, charge, fire, then the AI answers', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?mode=other');
  await page.getByRole('button', { name: 'Start match' }).click();
  await expect(page.getByRole('status', { name: 'Generating planet' })).toBeVisible();
  const status = page.getByTestId('status');
  await expect(status).toHaveText('Your turn', { timeout: 60_000 });
  await expect(page.getByTestId('demo-tag')).toHaveCount(0);
  await expect(page.getByText('Debug')).toHaveCount(0);

  const bearing = page.getByTestId('bearing');
  const elevation = page.getByTestId('elevation');
  const b0 = await bearing.textContent();
  const e0 = parseFloat((await elevation.textContent())!);
  await page.keyboard.down('ArrowRight');
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(700);
  await page.keyboard.up('ArrowRight');
  await page.keyboard.up('ArrowUp');
  expect(await bearing.textContent()).not.toBe(b0);
  expect(parseFloat((await elevation.textContent())!)).toBeGreaterThan(e0);

  // Pausing mid-charge must abandon the shot.
  await page.keyboard.down('Space');
  await expect(status).toHaveText('Charging');
  await page.keyboard.press('Escape');
  await page.keyboard.up('Space');
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(status).toHaveText('Your turn');

  await page.keyboard.down('Space');
  await page.waitForTimeout(1300);
  await page.keyboard.up('Space');
  await expect(status).toHaveText('Your shot');
  await expect(page.getByTestId('readout')).toBeVisible({ timeout: 40_000 });
  await expect(status).toHaveText('AI is aiming');
  await expect(status).toHaveText('AI fires', { timeout: 15_000 });
  await expect(status).toHaveText('Your turn', { timeout: 60_000 });
  expect(errors).toEqual([]);
});

test('demo: ignores firing, holds while paused, plays to a winner, and restarts as a demo', async ({ page }) => {
  test.setTimeout(900_000);
  const errors = watchErrors(page);
  await page.goto('/?mode=demo');
  const status = page.getByTestId('status');
  await expect(page.getByTestId('demo-tag')).toBeVisible({ timeout: 60_000 });
  await expect(status).toHaveText('Blue is aiming', { timeout: 30_000 });
  await page.keyboard.press('Space');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Paused' })).toBeVisible();
  const held = [await status.textContent(), await page.getByTestId('bearing').textContent()];
  await page.waitForTimeout(6000);
  expect([await status.textContent(), await page.getByTestId('bearing').textContent()]).toEqual(held);
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(status).toHaveText('Blue fires', { timeout: 20_000 });
  const over = page.getByRole('dialog', { name: 'Match over' });
  await expect(over).toBeVisible({ timeout: 800_000 });
  await expect(over).toContainText(/(Blue|Red) wins/);
  await expect(over).toContainText('Demo');
  await over.getByRole('button', { name: 'New Match' }).click();
  await expect(status).toHaveText('Blue is aiming', { timeout: 60_000 });
  await expect(page.getByTestId('demo-tag')).toBeVisible();
  expect(errors).toEqual([]);
});
