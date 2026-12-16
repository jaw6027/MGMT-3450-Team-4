import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import { dateLabel, shiftDate, today } from "../src/model.js";
const port = 3107,
  base = `http://127.0.0.1:${port}`;
let browser, server;
const errors = [];
test.before(async () => {
  server = spawn(process.execPath, ["server.js"], {
    env: { ...process.env, PORT: String(port) },
    stdio: "pipe",
  });
  await new Promise((resolve, reject) => {
    server.stdout.once("data", resolve);
    server.once("error", reject);
    server.once("exit", (code) => reject(Error(`Server exited: ${code}`)));
  });
  const executablePath =
    process.env.CHROMIUM_PATH ||
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
  browser = await chromium.launch({
    headless: true,
    executablePath,
    args: ["--no-sandbox"],
  });
});
test.after(async () => {
  await browser?.close();
  server?.kill();
});
test("complete campaign → lead → outreach → won sale workflow persists and reports correctly", async () => {
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(base);
  await page
    .getByRole("heading", { name: "A little insight. A lot of potential." })
    .waitFor();
  await page.getByRole("link", { name: "Marketing", exact: true }).click();
  await page.getByRole("button", { name: "Add campaign" }).click();
  await page.getByLabel("Campaign name").fill("Test chef campaign");
  await page.getByLabel("Planned budget").fill("400");
  await page.getByRole("button", { name: "Save record" }).click();
  assert.equal(
    await page.getByRole("heading", { name: "Test chef campaign" }).count(),
    1,
  );
  await page
    .getByRole("link", { name: "Customers & leads", exact: true })
    .click();
  await page.getByRole("button", { name: "Add business" }).click();
  await page.getByLabel("Business name").fill("Test Bistro");
  await page.getByLabel("Contact person").fill("Test Buyer");
  await page.getByLabel("Email", { exact: true }).fill("buyer@example.com");
  await page.getByLabel("Team owner").fill("Victoria");
  await page.getByText("Research, sales, and follow-up details").click();
  await page.getByLabel("Sales stage").selectOption("Qualified");
  await page.getByLabel("Estimated deal value").fill("1800");
  await page
    .getByLabel("Source campaign")
    .selectOption({ label: "Test chef campaign" });
  await page.getByLabel("Inquiry / lead source").fill("Website inquiry");
  await page
    .getByLabel("Next step", { exact: true })
    .fill("Discuss sample order");
  await page.getByLabel("Next follow-up").fill(today());
  await page.getByRole("button", { name: "Save record" }).click();
  await page.getByRole("dialog", { name: "Test Bistro", exact: true })
    .getByRole("button", { name: "Log outreach" }).click();
  await page.getByRole("heading", { name: "Log outreach", exact: true }).waitFor();
  assert.equal(await page.getByLabel("Team owner").inputValue(), "Victoria");
  assert.equal(await page.getByLabel("Next follow-up").inputValue(), today());
  await page
    .getByLabel("Conversation notes")
    .fill("Buyer asked about domestic supply.");
  await page.getByLabel("Result").selectOption("Interested");
  await page
    .getByLabel("Next step", { exact: true })
    .fill("Prepare supply discussion");
  await page.getByRole("button", { name: "Save record" }).click();
  await page.getByRole("searchbox").fill("Test Bistro");
  assert.equal(await page.locator("#contact-results tbody tr").count(), 1);
  await page.getByRole("button", { name: "Test Bistro", exact: true }).click();
  assert.equal(
    await page
      .getByText("Buyer asked about domestic supply.", { exact: true })
      .count(),
    1,
  );
  assert.equal(
    await page.getByText("Prepare supply discussion", { exact: true }).count(),
    1,
  );
  await page.getByRole("button", { name: "Edit customer lead" }).click();
  await page.getByLabel("Phone").fill("555-0100");
  await page.getByRole("button", { name: "Save record" }).click();
  await page.getByRole("link", { name: "Sales pipeline", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Stage for Test Bistro", exact: true })
    .selectOption("Won");
  await page.getByRole("link", { name: "Marketing", exact: true }).click();
  const card = page
    .locator(".campaign")
    .filter({
      has: page.getByRole("heading", {
        name: "Test chef campaign",
        exact: true,
      }),
    });
  assert.match(await card.textContent(), /1Leads1Opportunities1Won/);
  const attribution = page
    .getByRole("row")
    .filter({
      has: page.getByRole("button", { name: "Test Bistro", exact: true }),
    });
  assert.match(await attribution.textContent(), /\$1,800/);
  await page.reload();
  assert.match(
    await page
      .locator(".campaign")
      .filter({
        has: page.getByRole("heading", {
          name: "Test chef campaign",
          exact: true,
        }),
      })
      .textContent(),
    /1Won/,
  );
  await page
    .getByRole("link", { name: "Outreach & follow-ups", exact: true })
    .click();
  assert.equal(
    await page
      .locator("#followup-results")
      .getByRole("button", { name: "Test Bistro" })
      .count(),
    0,
  );
  await page
    .getByRole("combobox", { name: "Filter follow-ups" })
    .selectOption("due");
  assert.equal(await page.locator("#followup-results tbody tr").count(), 0);
  await page
    .getByRole("link", { name: "Customers & leads", exact: true })
    .click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export backup" }).click();
  assert.match((await download).suggestedFilename(), /^wishbones-backup-/);
  assert.deepEqual(errors, []);
  await page.close();
});
test("quick prospect entry, searchable outreach, and standalone follow-ups stay linked", async () => {
  const page = await browser.newPage();
  await page.goto(base + "/#contacts");
  await page.getByRole("button", { name: "Add business" }).click();
  const dialog = page.getByRole("dialog");
  assert.equal(await dialog.getByLabel("Official website", { exact: true }).isVisible(), false);
  await page.getByLabel("Business name").fill("Sample Orchard Kitchen");
  await page.getByLabel("Location").fill("Sample City, CA");
  await page.getByRole("button", { name: "Save record" }).click();

  await dialog.getByRole("button", { name: "Update follow-up" }).click();
  await dialog.getByLabel("Next follow-up").fill(today());
  await dialog.getByLabel("Next step").fill("Ask about samples");
  await dialog.getByRole("button", { name: "Save follow-up" }).click();

  await page.getByRole("link", { name: "Outreach & follow-ups", exact: true }).click();
  const planner = page.locator("#followup-results");
  const row = planner.getByRole("row").filter({ hasText: "Sample Orchard Kitchen" });
  assert.match(await row.textContent(), /Ask about samples.*Due for follow-up/s);
  await page.locator(".heading-actions").getByRole("button", { name: "Log outreach" }).click();
  const prospect = dialog.getByLabel("Customer lead");
  assert.equal(await prospect.inputValue(), "");
  await dialog.getByLabel("Search prospects").fill("not-a-prospect");
  assert.deepEqual(await prospect.locator("option").allTextContents(), ["No matching prospects"]);
  await dialog.getByLabel("Search prospects").fill("sample city");
  assert.deepEqual(await prospect.locator("option").allTextContents(), [
    "Choose a prospect", "Sample Orchard Kitchen · Sample City, CA",
  ]);
  await prospect.selectOption({ label: "Sample Orchard Kitchen · Sample City, CA" });
  assert.equal(await dialog.getByLabel("Next step").inputValue(), "Ask about samples");
  assert.equal(await dialog.getByLabel("Next follow-up").inputValue(), today());
  await dialog.getByLabel("Conversation notes").fill("Requested details on sample sizes.");
  await dialog.getByRole("button", { name: "Save record" }).click();

  await row.getByRole("button", { name: "Update follow-up" }).click();
  const later = shiftDate(3);
  await dialog.getByLabel("Next follow-up").fill(later);
  await dialog.getByLabel("Next step").fill("Send sample sizes");
  await dialog.getByRole("button", { name: "Save follow-up" }).click();
  assert.match(await row.textContent(), /Send sample sizes/);
  assert.ok((await row.textContent()).includes(dateLabel(later)));
  await page.getByLabel("Filter follow-ups").selectOption("due");
  assert.match(await planner.textContent(), /No follow-ups are due/);
  await page.reload();
  await row.getByRole("button", { name: "Update follow-up" }).click();
  assert.equal(await dialog.getByLabel("Next follow-up").inputValue(), later);
  await dialog.getByLabel("Next follow-up").fill("");
  await dialog.getByRole("button", { name: "Save follow-up" }).click();
  assert.match(await planner.textContent(), /No follow-ups scheduled/);
  await page.reload();
  assert.match(await planner.textContent(), /No follow-ups scheduled/);
  const history = page.locator(".activity-list");
  assert.equal(await history.locator(".activity").count(), 1);
  assert.match(await history.textContent(), /Requested details on sample sizes/);
  await history.getByRole("button", { name: "Sample Orchard Kitchen", exact: true }).click();
  assert.match(await dialog.textContent(), /Send sample sizes/);
  await page.close();
});
test("company initials and partial names find businesses, and row editing updates their category", async () => {
  const page = await browser.newPage();
  await page.goto(base + "/#contacts");
  await page.getByRole("button", { name: "Add business" }).click();
  await page.getByLabel("Business name").fill("Grove Test Bistro");
  await page.getByLabel("Contact person").fill("Allison Buyer");
  await page.getByRole("button", { name: "Save record" }).click();
  await page.getByRole("button", { name: "Close dialog" }).click();
  const search = page.getByRole("searchbox");
  const company = page.getByRole("button", { name: "Grove Test Bistro", exact: true });
  for (const letter of ["A", "g"]) {
    await search.fill(letter);
    const names = await page.locator("#contact-results .business-button").allTextContents();
    assert.ok(names.length > 0);
    assert.ok(names.every((name) => name.toLowerCase().startsWith(letter.toLowerCase())));
  }
  await search.fill(" TEST BISTRO ");
  assert.equal(await page.locator("#contact-results tbody tr").count(), 1);
  await page.getByRole("button", { name: "Edit Grove Test Bistro", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Customer type").selectOption("Grocery");
  await page.getByLabel("Potential product category").selectOption("Culinary Ostrich Eggs");
  await page.getByRole("button", { name: "Save record" }).click();
  await page.reload();
  await search.fill("Allison Buyer");
  assert.equal(await company.count(), 0);
  await page.getByLabel("Search by").selectOption("details");
  const grocery = page.getByRole("region", { name: "Grocery stores" });
  assert.equal(await grocery.getByRole("button", { name: "Grove Test Bistro", exact: true }).count(), 1);
  assert.match(await grocery.getByRole("row").nth(1).textContent(), /Culinary Ostrich Eggs/);
  await page.close();
});

test("Outlook CSV imports only selected business contacts and skips duplicates", async () => {
  const page = await browser.newPage();
  await page.goto(base + "/#contacts");
  const importButton = page.getByRole("button", { name: "Import Outlook contacts", exact: true });
  const file = page.getByLabel("Outlook contacts CSV");
  const csv = [
    '\uFEFF"First Name","Last Name","Company","E-mail Address","Business Phone","Business City","Business State"',
    'Jess,Buyer,"Garden, Inc.",jess@example.com,555-0102,Ontario,CA',
    'Jess,Buyer,"Garden, Inc.",JESS@example.com,555-0102,Ontario,CA',
    'Personal,Friend,,friend@example.com,,,',
    'Chris,Buyer,"Orchard ""East""",chris@example.com,,,',
  ].join("\r\n");
  const upload = (contents) => file.setInputFiles({ name: "contacts.csv", mimeType: "text/csv", buffer: Buffer.from(contents) });
  await importButton.click();
  await upload("First Name,Last Name\nSomeone,Else");
  await page.getByRole("alert").filter({ hasText: "This CSV needs a Company column." }).waitFor();
  await upload(csv);
  const selected = page.getByRole("checkbox", { name: /Garden, Inc/ });
  await selected.waitFor();
  assert.match(await page.locator("#outlook-summary").textContent(), /2 ready to select.*1 without a company name and 1 duplicate/s);
  const save = page.getByRole("button", { name: "Import selected contacts" });
  assert.ok(await save.isDisabled());
  await selected.check();
  await save.click();
  await page.reload();
  await page.getByRole("searchbox").fill("garden, inc.");
  await page.getByRole("button", { name: "Garden, Inc.", exact: true }).click();
  const dialog = page.getByRole("dialog");
  assert.match(await dialog.textContent(), /Jess Buyer.*Uncategorized.*jess@example.com.*555-0102.*Ontario, CA.*Outlook contacts/s);
  await page.getByRole("button", { name: "Close dialog" }).click();
  await importButton.click();
  await upload(csv);
  await page.getByRole("checkbox", { name: /Orchard "East"/ }).waitFor();
  assert.equal(await selected.count(), 0);
  assert.match(await page.locator("#outlook-summary").textContent(), /1 ready to select.*2 duplicates/s);
  await page.close();
});

test("input is rendered as text, empty filters work, and mobile layout stays within viewport", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(base + "/#contacts");
  await page.getByRole("button", { name: "Add business" }).click();
  await page.getByLabel("Business name").fill("<img src=x onerror=alert(1)>");
  await page.getByRole("button", { name: "Save record" }).click();
  await page.getByRole("button", { name: "Close dialog" }).click();
  assert.equal(await page.locator("#main img").count(), 0);
  await page
    .getByRole("button", { name: "<img src=x onerror=alert(1)>", exact: true })
    .waitFor();
  await page.getByRole("searchbox").fill("no matches");
  assert.match(
    await page.locator("#contact-results").textContent(),
    /No customer leads match/,
  );
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.screenshot({ path: "/tmp/wishbones-mobile.png", fullPage: true });
  await page.close();
});
test("static server does not expose repository metadata or source-only files", async () => {
  for (const path of [
    "/.git/config",
    "/package.json",
    "/tests/model.test.js",
    "/server.js",
    "/src/../../package.json",
  ]) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
  assert.equal((await fetch(base + "/src/app.js")).status, 200);
});

test("dashboard loads under the GitHub Pages repository path", async () => {
  const page = await browser.newPage();
  const prefix = "/MGMT-3450-Team-4/";
  const missing = [];
  await page.route(base + "/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (!path.startsWith(prefix)) {
      missing.push(path);
      await route.fulfill({status: 404, body: "Outside the published project"});
      return;
    }
    const response = await route.fetch({url: base + path.slice(prefix.length - 1)});
    await route.fulfill({response});
  });
  await page.goto(base + prefix);
  await page.getByRole("heading", {name: "A little insight. A lot of potential."}).waitFor();
  assert.equal(await page.locator("body").evaluate(el => getComputedStyle(el).backgroundColor), "rgb(247, 246, 241)");
  await page.getByRole("link", {name: "Marketing", exact: true}).click();
  await page.getByRole("heading", {name: "Chef introduction series", exact: true}).waitFor();
  assert.deepEqual(missing, []);
  await page.close();
});

test("researched prospects expose product fit, official contacts, sources, and enforce two-sentence explanations", async () => {
  const page = await browser.newPage();
  await page.goto(base + '/#contacts');
  assert.equal(await page.locator('#contact-results tbody tr').count(), 100);
  await page.getByRole('combobox', { name: 'Filter by customer type' }).selectOption('Design & events');
  assert.equal(await page.locator('#contact-results tbody tr').count(), 4);
  await page.getByRole('combobox', { name: 'Filter by product category' }).selectOption('Feathers & Design');
  await page.getByRole('button', { name: 'Moonlight Feather', exact: true }).click();
  await page.getByRole('heading', { name: 'Public research sources' }).waitFor();
  assert.ok(await page.locator('#editor a[href="https://moonlightfeather.com/policies/contact-information"]').count());
  assert.match(await page.locator('#editor').textContent(), /supplementary feather source/);
  await page.getByRole('button', { name: 'Edit customer lead', exact: true }).click();
  const rationale = page.getByLabel('Why this business could be a customer (max 2 sentences)');
  await rationale.fill('First sentence. Second sentence. Third sentence.');
  await page.getByRole('button', { name: 'Save record', exact: true }).click();
  assert.match(await page.locator('#form-error').textContent(), /no more than two sentences/);
  await rationale.fill('It sells craft feathers. Wishbones could offer an additional supply option.');
  await page.getByLabel('Team owner').fill('Research team');
  await page.getByRole('button', { name: 'Save record', exact: true }).click();
  await page.reload();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('wishbones.workspace.v1')));
  const prospect = saved.contacts.find(c => c.business === 'Moonlight Feather');
  assert.equal(prospect.owner, 'Research team');
  assert.equal(prospect.whyPotential, 'It sells craft feathers. Wishbones could offer an additional supply option.');
  assert.ok(prospect.sourceUrls.length);
  assert.equal(saved.contacts.length, 100);
  // URL fields are user-editable; unsupported protocols must never create executable links.
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('wishbones.workspace.v1'));
    state.contacts.find(c => c.business === 'Moonlight Feather').website = 'javascript:alert(1)';
    localStorage.setItem('wishbones.workspace.v1', JSON.stringify(state));
  });
  await page.reload();
  assert.equal(await page.locator('a[href^="javascript:"]').count(), 0);
  await page.close();
});

test("saved Ohio businesses are removed while California edits and outreach survive reload", async () => {
  const { sampleWorkspace } = await import('./fixtures/sample-workspace.js');
  const { californiaProspects } = await import('../src/prospects.js');
  const old = sampleWorkspace();
  const retained = { ...californiaProspects[0], owner: 'Saved California owner' };
  old.contacts.push(retained);
  old.activities.push({ id: 'saved-ca-activity', contactId: retained.id, date: '2026-11-19', channel: 'Other', result: 'Awaiting reply', notes: 'Saved California activity', owner: 'Saved California owner' });
  const page = await browser.newPage();
  await page.addInitScript(state => {
    if (!localStorage.getItem('wishbones.workspace.v1')) localStorage.setItem('wishbones.workspace.v1', JSON.stringify(state));
  }, old);
  await page.goto(base + '/#contacts');
  assert.equal(await page.locator('#contact-results tbody tr').count(), 100);
  await page.reload();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('wishbones.workspace.v1')));
  assert.equal(saved.contacts.length, 100);
  assert.equal(saved.contacts.find(c => c.id === retained.id).owner, 'Saved California owner');
  assert.deepEqual(saved.activities.map(a => a.id), ['saved-ca-activity']);
  assert.ok(saved.contacts.every(c => !old.contacts.slice(0, 6).some(o => o.id === c.id)));
  await page.close();
});

test("Outlook connects, matches company mail, reads messages as text, and disconnects", async () => {
  const page = await browser.newPage();
  const fixtureId = "82a0e4c7-904d-42ff-a2ad-c9267e094d1c";
  await page.route("**/src/outlook-config.js", (route) => route.fulfill({
    contentType: "text/javascript",
    body: `export const outlookClientId = "${fixtureId}";`,
  }));
  await page.route("**/src/vendor/msal-browser.min.js", (route) => route.fulfill({
    contentType: "text/javascript",
    body: `const account = { username: "jessica@example.com" };
      globalThis.msal = {
        PublicClientApplication: class {
          async initialize() {}
          getActiveAccount() { return this.active; }
          async loginPopup(request) {
            if (request.scopes.join() !== "Mail.Read") throw Error("Expected read-only scope");
            return { account };
          }
          setActiveAccount(value) { this.active = value; }
          async acquireTokenSilent() { return { accessToken: "test-token" }; }
          async clearCache() {}
        },
      };`,
  }));
  const address = (value) => ({ emailAddress: { address: value } });
  let listRequests = 0;
  const sender = address("buyer@example.com");
  const incoming = {
    id: "in-message", internetMessageId: "incoming", subject: "Sample order",
    from: sender, sentDateTime: "2026-12-11T12:00:00Z",
    webLink: "https://outlook.office.com/mail/deeplink/read/in-message",
  };
  await page.route("https://graph.microsoft.com/**", (route) => {
    const headers = route.request().headers();
    assert.equal(headers.authorization, "Bearer test-token");
    const url = new URL(route.request().url());
    const json = (payload) => route.fulfill({
      json: payload,
      headers: { "access-control-allow-origin": "*" },
    });
    if (url.pathname.endsWith("/in-message")) {
      assert.match(headers.prefer, /outlook.body-content-type="text"/);
      return json({ body: { contentType: "text", content: "<img src=x> Private email text" } });
    }
    listRequests++;
    if (url.searchParams.has("$skiptoken")) return json({ value: [
      incoming,
      { id: "sent", subject: "Our reply", from: address("jessica@example.com"), toRecipients: [sender], sentDateTime: "2026-12-12T12:00:00Z" },
    ] });
    assert.equal(url.searchParams.get("$search"), '"participants:buyer@example.com"');
    return json({
      value: [
        incoming,
        { id: "unrelated", subject: "Unrelated private message", from: address("other@example.com") },
        { id: "draft", subject: "Unsent draft", toRecipients: [sender], isDraft: true },
      ],
      "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/messages?$skiptoken=test",
    });
  });

  await page.goto(base + "/#contacts");
  await page.getByRole("button", { name: "Connect Outlook", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Connect Outlook", exact: true }).click();
  await dialog.getByText("Connected as jessica@example.com.", { exact: false }).waitFor();
  await dialog.getByRole("button", { name: "Close dialog" }).click();

  await page.getByRole("button", { name: "Add business" }).click();
  await page.getByLabel("Business name").fill("Outlook Test Bistro");
  await page.getByLabel("Email", { exact: true }).fill("BUYER@example.com");
  await page.getByRole("button", { name: "Save record" }).click();
  await dialog.getByText("2 matching emails", { exact: true }).waitFor();
  assert.deepEqual(await dialog.locator(".outlook-message summary strong").allTextContents(), ["Our reply", "Sample order"]);
  await dialog.getByText("Sample order", { exact: true }).click();
  await dialog.getByText("<img src=x> Private email text", { exact: true }).waitFor();
  assert.equal(await dialog.locator(".outlook-message img").count(), 0);
  assert.equal(listRequests, 2);
  await dialog.getByRole("button", { name: "Refresh emails" }).click();
  await page.waitForFunction(() => !document.querySelector('[data-outlook="refresh"]').disabled);
  assert.equal(listRequests, 4);
  assert.doesNotMatch(await page.evaluate(() => localStorage.getItem("wishbones.workspace.v1")), /Private email text|Sample order|test-token/);
  await dialog.getByRole("button", { name: "Disconnect Outlook" }).click();
  await dialog.getByRole("button", { name: "Connect Outlook", exact: true }).waitFor();
  assert.equal(await dialog.locator(".outlook-message").count(), 0);
  await page.close();
});

test("Connect Outlook uses Microsoft's authorization endpoint with PKCE and a project-local redirect", async () => {
  const page = await browser.newPage();
  const context = page.context();
  const clientId = "82a0e4c7-904d-42ff-a2ad-c9267e094d1c";
  const authority = "https://login.microsoftonline.com/common";
  const authorize = authority + "/oauth2/v2.0/authorize";
  await page.route("**/src/outlook-config.js", (route) => route.fulfill({
    contentType: "text/javascript",
    body: `export const outlookClientId = "${clientId}";`,
  }));
  let captureRequest;
  const requested = new Promise((resolve) => { captureRequest = resolve; });
  await context.route("https://login.microsoftonline.com/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/authorize")) {
      captureRequest(url);
      return route.fulfill({ contentType: "text/html", body: "<p>Test sign-in</p>" });
    }
    return route.fulfill({
      json: {
        authorization_endpoint: authorize,
        token_endpoint: authority + "/oauth2/v2.0/token",
        issuer: authority + "/v2.0",
        jwks_uri: authority + "/discovery/v2.0/keys",
      },
      headers: { "access-control-allow-origin": "*" },
    });
  });
  await page.goto(base + "/#contacts");
  await page.getByRole("button", { name: "Connect Outlook", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Connect Outlook", exact: true }).click();
  const url = await Promise.race([
    requested,
    page.waitForTimeout(5000).then(() => { throw Error("Microsoft authorization was never opened"); }),
  ]);
  assert.equal(url.origin + url.pathname, authorize);
  assert.equal(url.searchParams.get("client_id"), clientId);
  assert.equal(url.searchParams.get("redirect_uri"), base + "/outlook-auth.html");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.match(url.searchParams.get("scope"), /\bMail.Read\b/);
  await context.close();
});

test("the shared CRM gates forwarded links, lets Jessica invite by role, and shares saved records", async () => {
  const browserContext = await browser.newContext();
  const page = await browserContext.newPage();
  const team = [{ email: "jessica@example.com", role: "admin", active: true }];
  let state = { version: 1, contacts: [], campaigns: [], activities: [] };
  let revision = 0;
  await browserContext.route("**/src/crm-config.js", (route) => route.fulfill({
    contentType: "text/javascript",
    body: `export const crmProjectUrl = "https://testproject.supabase.co";
      export const crmPublishableKey = "sb_publishable_browser_test";`,
  }));
  const response = (member) => ({ ...member, team: member.role === "admin" ? team : [], state, revision });
  await browserContext.route("https://testproject.supabase.co/**", (route) => {
    const req = route.request();
    const cors = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "POST, OPTIONS",
    };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const path = new URL(req.url()).pathname;
    const body = req.postDataJSON();
    const send = (json, status = 200) => route.fulfill({ json, status, headers: cors });
    if (path.endsWith("/otp") || path.endsWith("/logout")) return send({});
    if (path.endsWith("/verify")) {
      return send({ access_token: body.email, refresh_token: "refresh", expires_at: 2000000000 });
    }
    const member = team.find((entry) => entry.email === req.headers().authorization?.split(" ")[1] && entry.active);
    if (!member) return send({ code: "42501", message: "An active invitation is required" }, 403);
    if (path.endsWith("/crm_manage_member")) {
      team.push({ email: body.target_email, role: body.target_role, active: body.enabled });
    } else if (path.endsWith("/crm_save")) {
      assert.equal(body.expected_revision, revision);
      state = body.next_data;
      revision++;
    }
    return send(response(member));
  });
  async function signIn(tab, email) {
    await tab.getByLabel("Email address", { exact: true }).fill(email);
    await tab.getByRole("button", { name: "Send sign-in code" }).click();
    await tab.getByLabel("Sign-in code").fill("123456");
    await tab.getByRole("button", { name: "Sign in", exact: true }).click();
  }

  await page.goto(base + "/#contacts");
  await page.getByRole("heading", { name: "Sign in to Wishbones" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Add business" }).count(), 0);
  await signIn(page, "jessica@example.com");
  await page.getByRole("button", { name: "Team access", exact: true }).click();
  const teamDialog = page.getByRole("dialog");
  await teamDialog.getByLabel("Invite by email").fill("employee@example.com");
  await teamDialog.getByLabel("Access level").selectOption("viewer");
  await teamDialog.getByRole("button", { name: "Invite", exact: true }).click();
  assert.match(await teamDialog.getByRole("link", { name: "Open invitation email" }).getAttribute("href"), /^mailto:employee%40example.com/);
  await teamDialog.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Add business" }).click();
  await page.getByLabel("Business name").fill("Shared Test Company");
  await page.getByRole("button", { name: "Save record" }).click();
  await page.getByRole("dialog", { name: "Shared Test Company" }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("wishbones.workspace.v1")), null);

  const viewer = await browserContext.newPage();
  await viewer.goto(base + "/#contacts");
  await signIn(viewer, "uninvited@example.com");
  await viewer.getByText("Ask Jessica to invite this email address before signing in.").waitFor();
  assert.equal(await viewer.getByRole("button", { name: "Shared Test Company" }).count(), 0);
  await signIn(viewer, "employee@example.com");
  await viewer.getByRole("button", { name: "Shared Test Company", exact: true }).click();
  const detail = viewer.getByRole("dialog");
  assert.equal(await detail.getByRole("button", { name: "Edit customer lead" }).count(), 0);
  assert.equal(await detail.getByRole("heading", { name: "Outlook email history" }).count(), 0);
  await detail.getByRole("button", { name: "Close dialog" }).click();
  assert.equal(await viewer.getByRole("button", { name: "Export backup" }).count(), 0);
  await browserContext.close();
});

test("contact review and campaign approvals persist and a backup transfers them into another browser", async () => {
  const source = await browser.newPage();
  await source.goto(base + "/#contacts");
  await source.getByRole("button", { name: "Handoff guide" }).click();
  const dialog = source.getByRole("dialog");
  await dialog.getByText("Each week.", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Close dialog" }).click();

  await source.getByRole("button", { name: "Add business", exact: false }).click();
  await dialog.getByLabel("Business name").fill("Handoff Test Bistro");
  await dialog.getByRole("button", { name: "Save record" }).click();
  await dialog.getByRole("button", { name: "Review public contact" }).click();
  await dialog.getByLabel("Public email").fill("hello@example.com");
  await dialog.getByLabel("Reviewed with").fill("Jessica");
  await dialog.getByRole("button", { name: "Save record" }).click();
  await dialog.getByText(/Jessica · /).waitFor();
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await source.getByLabel("Filter by contact review").selectOption("reviewed");
  await source.getByRole("button", { name: "Handoff Test Bistro", exact: true }).waitFor();

  await source.getByRole("link", { name: "Marketing" }).click();
  await source.getByText("Illustrative campaign").first().waitFor();
  await source.getByRole("button", { name: "Add campaign" }).click();
  await dialog.getByLabel("Campaign name").fill("Handoff Test Campaign");
  await dialog.getByLabel("Approved by").fill("Jessica");
  await dialog.getByRole("button", { name: "Save record" }).click();
  await dialog.getByText("Enter both the approver and the approval date, or leave both blank.").waitFor();
  await dialog.getByLabel("Approval date").fill("2026-12-15");
  await dialog.getByRole("button", { name: "Save record" }).click();
  await source.getByText(/Approved by Jessica on/).waitFor();
  await source.getByRole("link", { name: "Customers & leads" }).click();
  const downloading = source.waitForEvent("download");
  await source.getByRole("button", { name: "Export backup" }).click();
  const exported = await downloading;

  const destination = await browser.newPage();
  await destination.goto(base + "/#contacts");
  await destination.getByRole("button", { name: "Restore backup" }).click();
  const restore = destination.getByRole("dialog");
  const file = restore.getByLabel("Wishbones backup file");
  await file.setInputFiles({ name: "broken.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await restore.getByText(/Choose a valid JSON file/).waitFor();
  assert.equal(await restore.getByRole("button", { name: "Replace workspace" }).isEnabled(), false);
  await file.setInputFiles(await exported.path());
  await restore.getByText(/Backup ready.*Campaigns 4/).waitFor();
  await restore.getByRole("button", { name: "Replace workspace" }).click();
  await destination.reload();
  await destination.getByRole("button", { name: "Handoff Test Bistro", exact: true }).click();
  const restoredContact = destination.getByRole("dialog");
  await restoredContact.getByText(/Jessica · /).waitFor();
  await restoredContact.getByRole("button", { name: "Edit customer lead" }).click();
  await restoredContact.getByLabel("Email", { exact: true }).fill("new@example.com");
  await restoredContact.getByRole("button", { name: "Save record" }).click();
  await destination.getByRole("button", { name: "Handoff Test Bistro", exact: true }).click();
  await restoredContact.getByText("Pending review with Jessica").waitFor();
  await restoredContact.getByRole("button", { name: "Close dialog" }).click();
  await destination.getByRole("link", { name: "Marketing" }).click();
  await destination.getByText(/Approved by Jessica on/).waitFor();

  await destination.close();
  await source.close();
});
