import { test, expect } from '../../fixtures/diagnostics.js';
import { exec } from 'child_process';
import path from 'path';
import fs from 'fs';

test.describe.serial('AICA Headless CLI Client E2E Verification', () => {
  // Leverage the same authenticated context or credentials
  test.use({ storageState: '.auth/user.json' });

  const aicaBin = path.resolve(__dirname, '../../../scripts/aica-cli.cjs');

  test('should successfully run aica connect handshake', async () => {
    const stdout = await runCliCommand(`${aicaBin} connect`);

    expect(stdout).toContain('Connecting to AICA Microservice');
    expect(stdout).toContain('Handshake Successful');
    expect(stdout).toContain('Connected to Liferay');
  });

  let latestSessionId;

  test('should execute aica generate --demo to completion', async ({
    page,
  }) => {
    test.setTimeout(600000); // Allow up to 10 minutes for full generation and polling

    // Person accounts, because nothing in the stack sets the channel's
    // commerce site type. Liferay then treats it as B2C, which refuses business
    // accounts - the default - and the run is rejected before it starts. That
    // refusal is correct and covered by its own tests; this spec is about the
    // CLI driving a run to completion (#1445).
    const stdout = await runCliCommand(
      `${aicaBin} generate --demo --products 1 --accounts 1 --account-type person --orders 3`
    );

    expect(stdout).toContain('Initializing Data Generation');
    expect(stdout).toContain('Generation Workflow Started');
    // Non-TTY logs output single line "Progress" statements
    expect(stdout).toContain('Progress:');
    expect(stdout).toContain('Success! Session successfully completed');

    const match = stdout.match(/Session ID:\s*(AICA-SESSION-[a-zA-Z0-9-]+)/);
    if (match) {
      latestSessionId = match[1];
    }
  });

  test('should successfully export the latest dataset to JSON', async () => {
    // 1. The session id the generate step printed. Not read from the
    // microservice's SQLite file: that is on the stack's filesystem, which is
    // a remote node's whenever the nightly runs there (#1405).
    const sessionId = latestSessionId;
    expect(sessionId).toBeDefined();
    expect(sessionId.startsWith('AICA-SESSION')).toBe(true);

    // 2. Export dataset using the CLI
    const tempExportPath = path.resolve(
      __dirname,
      `../../../test-results/cli-export-latest.json`
    );
    const stdout = await runCliCommand(
      `${aicaBin} export ${sessionId} ${tempExportPath}`
    );

    expect(stdout).toContain('Exporting session dataset');
    expect(stdout).toContain('Dataset successfully written to disk');
    expect(fs.existsSync(tempExportPath)).toBe(true);

    // 3. Verify JSON content is a valid dataset
    const dataContent = fs.readFileSync(tempExportPath, 'utf8');
    const parsed = JSON.parse(dataContent);
    expect(parsed.products).toBeDefined();
    expect(parsed.accounts).toBeDefined();
  });

  test('should execute aica delete --all to teardown generated data (pre-import clean)', async () => {
    test.setTimeout(120000);

    const stdout = await runCliCommand(`${aicaBin} delete --all`);

    expect(stdout).toContain('Initializing All Commerce Data Deletion');
    expect(stdout).toContain('Deletion Workflow Started');
    expect(stdout).toContain('Progress:');
    expect(stdout).toContain('Success! Session successfully completed');

    // COOLDOWN: Wait 15 seconds to allow Liferay's Elasticsearch index queue to catch up
    console.log(
      '>>> [Cooldown] Waiting 15s for Elasticsearch index queue to clear after bulk delete...'
    );
    await new Promise((r) => setTimeout(r, 15000));
  });

  test('should successfully import and re-scaffold a dataset using config import', async ({
    page,
  }) => {
    test.setTimeout(600000);

    const tempExportPath = path.resolve(
      __dirname,
      `../../../test-results/cli-export-latest.json`
    );
    expect(fs.existsSync(tempExportPath)).toBe(true);

    const stdout = await runCliCommand(`${aicaBin} import ${tempExportPath}`);

    // The CLI's own wording since #905, which validates the file and sends it
    // in one step. This step never ran on a node until #1445, so the old
    // "Reading dataset from" went unnoticed (#1456).
    expect(stdout).toContain('Uploading dataset (');
    expect(stdout).toContain('Import Scaffolding Started');
    expect(stdout).toContain('Progress:');
    expect(stdout).toContain('Success! Session successfully completed');
  });

  test('should successfully retrieve current configuration using config get', async () => {
    const stdout = await runCliCommand(`${aicaBin} config get`);

    expect(stdout).toContain('Retrieving active configuration parameters');

    // Extract and parse JSON block
    const jsonStart = stdout.indexOf('{');
    const jsonStr = stdout.slice(jsonStart);
    const parsed = JSON.parse(jsonStr);

    expect(parsed.config).toBeDefined();
    expect(parsed.generationConfig).toBeDefined();
    expect(parsed.batchSizes).toBeDefined();
  });

  test('should successfully import bulk configuration using config set', async () => {
    const configPath = path.resolve(
      __dirname,
      '../../../resources/sample-config-import.json'
    );
    expect(fs.existsSync(configPath)).toBe(true);

    const setStdout = await runCliCommand(
      `${aicaBin} config set ${configPath}`
    );
    expect(setStdout).toContain('Reading configuration from');
    expect(setStdout).toContain('Configuration updated successfully');

    // Retrieve and verify that products target count was updated to 10
    const getStdout = await runCliCommand(`${aicaBin} config get`);
    const jsonStart = getStdout.indexOf('{');
    const parsed = JSON.parse(getStdout.slice(jsonStart));
    expect(parsed.generationConfig.productCount).toBe(10);
  });

  test('should successfully update single key-value property using config set', async () => {
    const setStdout = await runCliCommand(
      `${aicaBin} config set --key productCount --value 15`
    );
    expect(setStdout).toContain('Updating single property "productCount"');
    expect(setStdout).toContain('Configuration updated successfully');

    // Retrieve and verify that products target count was updated to 15
    const getStdout = await runCliCommand(`${aicaBin} config get`);
    const jsonStart = getStdout.indexOf('{');
    const parsed = JSON.parse(getStdout.slice(jsonStart));
    expect(parsed.generationConfig.productCount).toBe(15);
  });

  // Live only. Orders are generated in chunks of 10, and each chunk was offered
  // the first 10 accounts and products and nothing else, so a run of any size
  // spread its orders over at most 10 accounts (#1474). This run is the
  // smallest that tells the two apart: 30 orders is three chunks, and with 15
  // accounts the chunks' windows between them reach all 15.
  test('spreads live orders beyond the first ten accounts', async () => {
    test.skip(
      !(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY),
      'Live only: no AI API key is defined in the environment.'
    );
    test.setTimeout(1200000);

    const stdout = await runCliCommand(
      `${aicaBin} generate --products 12 --accounts 15 --account-type person --orders 30 --images none --pdfs none`
    );
    expect(stdout).toContain('Success! Session successfully completed');

    const sessionId = stdout.match(
      /Session ID:\s*(AICA-SESSION-[a-zA-Z0-9-]+)/
    )?.[1];
    expect(sessionId).toBeDefined();

    const exportPath = path.resolve(
      __dirname,
      `../../../test-results/cli-export-live-orders.json`
    );
    await runCliCommand(`${aicaBin} export ${sessionId} ${exportPath}`);
    const { accounts, orders } = JSON.parse(
      fs.readFileSync(exportPath, 'utf8')
    );

    // The export holds the model's own orders, and the order schema names the
    // account by `accountId`. Reading `accountExternalReferenceCode`, which the
    // model never fills, counted every order as one account.
    const orderAccounts = new Set(
      (orders || []).map(
        (order) => order.accountId ?? order.accountExternalReferenceCode
      )
    );
    console.log(
      `>>> ${orders?.length} live orders over ${orderAccounts.size} of ${accounts?.length} accounts`
    );
    expect(accounts.length).toBeGreaterThan(10);
    expect(orderAccounts.size).toBeGreaterThan(10);
  });

  test('should execute aica delete --all to teardown generated data (final cleanup)', async () => {
    test.setTimeout(120000);

    const stdout = await runCliCommand(`${aicaBin} delete --all`);

    expect(stdout).toContain('Initializing All Commerce Data Deletion');
    expect(stdout).toContain('Deletion Workflow Started');
    expect(stdout).toContain('Progress:');
    expect(stdout).toContain('Success! Session successfully completed');
  });
});

// Async exec helper
function runCliCommand(cmd) {
  return new Promise((resolve, reject) => {
    // Unverified TLS, as the browser specs have it (ignoreHTTPSErrors). A
    // node's proxy need not serve a certificate this machine's CA signed, and
    // the routed URL is not loopback, so the CLI must go through it (#1405).
    const env = { ...process.env, NODE_TLS_REJECT_UNAUTHORIZED: '0' };
    exec(cmd, { env }, (error, stdout, stderr) => {
      if (error) {
        reject(
          new Error(
            `Command failed: ${cmd}\nError: ${error.message}\nStderr: ${stderr}\nStdout: ${stdout}`
          )
        );
        return;
      }
      resolve(stdout);
    });
  });
}
