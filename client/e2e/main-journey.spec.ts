import { test, expect } from '@playwright/test';

test.describe('DeskOps Main User Journey (NFR-10, AC-1.3)', () => {
  test('Resident creates request -> Admin triages & assigns -> Technician progresses & resolves -> Resident closes', async ({ page }) => {
    await page.goto('/');

    // 1. Switch to Resident & create a maintenance request
    await page.getByRole('button', { name: /Rachel Resident/i }).click();
    await expect(page.getByText(/Resident Maintenance Portal/i)).toBeVisible();

    await page.getByRole('button', { name: /\+ New Request/i }).click();
    const ticketTitle = `E2E Leaking tap ${Date.now()}`;
    await page.getByPlaceholder(/Leaking kitchen faucet/i).fill(ticketTitle);
    await page.getByPlaceholder(/Provide details/i).fill('Automated Playwright journey test request.');
    await page.getByRole('button', { name: /Submit Request/i }).click();

    await expect(page.getByText(ticketTitle)).toBeVisible();

    // 2. Switch to Admin -> Triage & Assign to Bob Tech (Hazard)
    await page.getByRole('button', { name: /Alice Admin/i }).click();
    await expect(page.getByText(/Admin Service Desk/i)).toBeVisible();

    const ticketRow = page.locator('tr', { hasText: ticketTitle });
    await expect(ticketRow).toBeVisible();
    await ticketRow.getByRole('button', { name: /Triage/i }).click();
    await page.getByRole('button', { name: /Confirm Triage/i }).click();

    await ticketRow.getByRole('button', { name: /Assign/i }).click();
    await page.getByRole('button', { name: /Assign Technician/i }).click();

    // 3. Switch to Technician -> Start Work -> Resolve
    await page.getByRole('button', { name: /Bob Tech/i }).click();
    const techRow = page.locator('tr', { hasText: ticketTitle });
    await expect(techRow).toBeVisible();
    await techRow.getByRole('button', { name: /Start/i }).click();
    await techRow.getByRole('button', { name: /Resolve/i }).click();
    await page.getByRole('button', { name: /Confirm Resolution/i }).click();

    // 4. Switch back to Resident -> Confirm & Close
    await page.getByRole('button', { name: /Rachel Resident/i }).click();
    const resRow = page.locator('tr', { hasText: ticketTitle });
    await expect(resRow).toBeVisible();
    await resRow.getByRole('button', { name: /Close/i }).click();
    await expect(resRow.getByText(/CLOSED/i)).toBeVisible();
  });
});
