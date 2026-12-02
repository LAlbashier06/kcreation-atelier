import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const workerSource = await readFile(new URL('./src/worker.js', import.meta.url), 'utf8');
const { verifyTurnstile, sendAppsScriptEmail, buildCustomerEmail } = await import(
  `data:text/javascript;base64,${Buffer.from(`${workerSource}\nexport { verifyTurnstile, sendAppsScriptEmail, buildCustomerEmail };`).toString('base64')}`
);

test('Turnstile requires the matching action and an allowed hostname', async (t) => {
  const host = 'studio.example.com';
  const request = new Request(`https://${host}/request`);
  const env = { TURNSTILE_SECRET_KEY: 'test-secret', TURNSTILE_HOSTNAMES: host };
  const payload = { 'cf-turnstile-response': 'test-token' };
  let result = { success: true, hostname: host };
  const siteverify = t.mock.method(globalThis, 'fetch', async () => Response.json(result));

  await verifyTurnstile(request, {}, {}, 'rental_request');
  assert.equal(siteverify.mock.callCount(), 0);
  await assert.rejects(verifyTurnstile(request, env, {}, 'rental_request'), { status: 403 });
  await assert.rejects(verifyTurnstile(request, { TURNSTILE_SECRET_KEY: 'test-secret' }, payload, 'rental_request'), { status: 403 });
  assert.equal(siteverify.mock.callCount(), 0);
  await assert.rejects(verifyTurnstile(request, env, payload, 'rental_request'), { status: 403 });
  result.action = 'makeup_request';
  await assert.rejects(verifyTurnstile(request, env, payload, 'rental_request'), { status: 403 });
  await verifyTurnstile(request, env, payload, 'makeup_request');
  result.action = 'rental_request';
  await verifyTurnstile(request, env, payload, 'rental_request');
  result.hostname = 'other.example.com';
  await assert.rejects(verifyTurnstile(request, env, payload, 'rental_request'), { status: 403 });
  result.hostname = host;
  result.success = false;
  await assert.rejects(verifyTurnstile(request, env, payload, 'rental_request'), { status: 403 });
});

test('Apps Script sends to a single validated recipient after authentication', async () => {
  const sent = [];
  const source = await readFile(new URL('./apps-script/Code.gs', import.meta.url), 'utf8');
  const doPost = runInNewContext(`${source}\ndoPost`, {
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => key === 'KCREATION_SECRET' ? 'test-secret' : null }) },
    GmailApp: { sendEmail: to => sent.push(to) },
    MailApp: { getRemainingDailyQuota: () => 99 },
    ContentService: { createTextOutput: value => ({ setMimeType: () => JSON.parse(value) }), MimeType: { JSON: 'json' } },
  });
  const send = (secret, to) => doPost({ postData: { contents: JSON.stringify({ secret, to, subject: 'Test', html: '<p>Test</p>' }) } });

  assert.equal(send('wrong-secret', 'qa@example.com').ok, false);
  assert.equal(send('test-secret', 'qa@example.com,other.test').ok, false);
  assert.equal(doPost({ postData: { contents: ' '.repeat(450001) } }).ok, false);
  assert.deepEqual(sent, []);
  assert.equal(send('test-secret', 'qa@example.com').ok, true);
  assert.deepEqual(sent, ['qa@example.com']);
});

test('Apps Script must positively acknowledge an email send', async (t) => {
  let body = '<html>Sign in</html>';
  t.mock.method(globalThis, 'fetch', async () => new Response(body));
  const env = { APPS_SCRIPT_URL: 'https://script.google.com/mock/exec', APPS_SCRIPT_SECRET: 'test-secret' };
  const email = { to: 'customer@example.com', subject: 'Test', html: '<p>Test</p>', text: 'Test' };

  assert.equal((await sendAppsScriptEmail(env, email)).ok, false);
  body = '{}';
  assert.equal((await sendAppsScriptEmail(env, email)).ok, false);
  body = '{"ok":false}';
  assert.equal((await sendAppsScriptEmail(env, email)).ok, false);
  body = '{"ok":true}';
  assert.equal((await sendAppsScriptEmail(env, email)).ok, true);
});

test('Customer makeup emails format times in 12-hour PHT', () => {
  const catalog = new Map();
  const origin = 'https://kcreation.kcreation-atelier.workers.dev';
  const received = buildCustomerEmail(catalog, origin, 'makeup', 3, {
    name: 'Luis',
    guests: 1,
    slot: '2026-12-05T14:30',
  }, 'received');
  assert.match(received.html, /2026-12-05 at 2:30 PM/);
  assert.match(received.text, /2026-12-05 at 2:30 PM/);
  assert.doesNotMatch(received.html, /14:30/);

  const confirmed = buildCustomerEmail(catalog, origin, 'makeup', 4, {
    name: 'Luis',
    guests: 2,
    slot: '2026-12-05T00:15',
    until: '2026-12-05T12:00',
  }, 'confirmed');
  assert.match(confirmed.html, /2026-12-05 at 12:15 AM until 12:00 PM/);
  assert.match(confirmed.text, /2026-12-05 at 12:15 AM until 12:00 PM/);
});
