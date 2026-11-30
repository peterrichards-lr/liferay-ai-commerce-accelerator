import { test, expect } from '../../fixtures/diagnostics.js';
import path from 'path';
import { activityLog, injectAndConnectApp } from './test-helper.js';

test.describe.serial('AICA Import & Export Verification', () => {
  test.use({ storageState: '.auth/user.json' });

  test.beforeEach(async ({ page }) => {
    await injectAndConnectApp(page);
  });

  test('should import a commerce dataset and verify import log message', async ({
    page,
  }) => {
    // 1. Locate the hidden file input element for dataset import
    const fileInput = page.locator('input#datasetImport');
    await expect(fileInput).toBeAttached();

    // 2. Upload the sample JSON
    const samplePath = path.resolve(
      __dirname,
      '../../../resources/sample-import.json'
    );
    await fileInput.setInputFiles(samplePath);

    // 3. Verify the activity log shows that the import started
    const progressOutput = activityLog(page);
    await expect(progressOutput).toContainText(
      /Import started for sample-import\.json/,
      {
        timeout: 15000,
      }
    );
  });

  // The import above, read back from Liferay. An address without `primary`
  // failed the postal-address batch with a NullPointerException while the run
  // stayed green, because nothing checked the address arrived. #1510.
  test('stores the imported account with its address', async ({ request }) => {
    const baseUrl = process.env.BASE_URL || 'http://localhost:8080';
    const username = process.env.LIFERAY_API_USERNAME || 'test@liferay.com';
    const password = process.env.LIFERAY_API_PASSWORD || 'test';
    const headers = {
      Authorization:
        'Basic ' + Buffer.from(`${username}:${password}`).toString('base64'),
    };
    const accountsApi = `${baseUrl}/o/headless-admin-user/v1.0/accounts`;

    await expect
      .poll(
        async () => {
          const account = await request.get(
            `${accountsApi}/by-external-reference-code/IMP-ACC-TECH`,
            { headers }
          );
          if (!account.ok()) return [];
          const { id } = await account.json();
          const addresses = await request.get(
            `${accountsApi}/${id}/postal-addresses`,
            { headers }
          );
          if (!addresses.ok()) return [];
          return ((await addresses.json()).items || []).map(
            (address) => address.streetAddressLine1
          );
        },
        { timeout: 180000, intervals: [5000] }
      )
      .toContain('123 Import St');
  });

  test('should export current configuration parameters successfully', async ({
    page,
  }) => {
    // 1. Target the Params Export button (which exports the configuration)
    const exportBtn = page
      .getByRole('button', {
        name: 'Export',
        exact: true,
      })
      .first();
    await expect(exportBtn).toBeVisible();

    // 2. Click the export button and intercept the file download
    const downloadPromise = page.waitForEvent('download');
    await exportBtn.click();
    const download = await downloadPromise;

    // 3. Verify download was initiated and check filename
    const pathValue = await download.path();
    expect(pathValue).toBeDefined();
    expect(download.suggestedFilename()).toMatch(
      /(ai-commerce-accelerator-config|aica-config)-.*\.json/
    );
  });

  test('should import a valid configuration file successfully', async ({
    page,
  }) => {
    // 1. Locate the hidden file input element for config import
    const fileInput = page.locator('input#configImport');
    await expect(fileInput).toBeAttached();

    // 2. Prepare a mock configuration file to import
    const mockConfigPath = path.resolve(
      __dirname,
      '../../../resources/sample-config-import.json'
    );

    await fileInput.setInputFiles(mockConfigPath);

    // 3. Check for the clay notification with configuration import success text
    const alert = page
      .getByText(/Configuration imported successfully/i)
      .first();
    await expect(alert).toBeVisible({ timeout: 15000 });
  });

  test('should export a successful generation run dataset from the SessionSelectorModal', async ({
    page,
  }) => {
    // 1. Locate and click the Dataset Export Button in the navbar
    const exportTriggerBtn = page
      .getByRole('button', {
        name: 'Export',
        exact: true,
      })
      .last(); // The second export button is for datasets
    await expect(exportTriggerBtn).toBeVisible();
    await exportTriggerBtn.click();

    // 2. Verify that the Session Selector Modal is visible
    const modalHeader = page
      .locator('.modal-content')
      .getByText(/Export AI Dataset/i);
    await expect(modalHeader).toBeVisible({ timeout: 15000 });

    // 3. Select the first successful session row and click Export, intercepting download
    const rowExportBtn = page
      .locator('.modal-content')
      .getByTitle('Export this dataset')
      .first();
    await expect(rowExportBtn).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await rowExportBtn.click();
    const download = await downloadPromise;

    // 4. Verify download initiated successfully and matches format
    const pathValue = await download.path();
    expect(pathValue).toBeDefined();
    expect(download.suggestedFilename()).toMatch(/aica-dataset-.*\.json/);
  });
});
