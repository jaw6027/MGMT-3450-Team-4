# Wishbones growth dashboard

A working marketing and customer relationship management prototype for Wishbones Ostrich Farm. It focuses on restaurant, specialty butcher, grocery, and distribution prospects, including domestic supply and private-label opportunities.

## Run the dashboard

Requires Node.js 22 or newer. No runtime dependencies, account, API key, or database are needed.

```sh
cd MGMT-3450-Team-4
npm start
```

Open `http://localhost:3000` in a browser on the same computer. Use `PORT=4000 npm start` if port 3000 is occupied. The server binds to `0.0.0.0` for development environments. In a managed environment, use its supported browser access or port forwarding. This is a development server, not a production hosting setup.

## What to try

1. Open **Marketing** and add a campaign, including channel and planned budget.
2. In **Customers & leads**, select **Add business**. Expand **Research, sales, and follow-up details** to link a campaign, enter the inquiry source, or schedule a reminder. Saving opens the prospect's details.
3. Select **Log outreach** on the prospect or search for the business from **Outreach & follow-ups**. Record the conversation, result, and any next step. Logging an activity does **not** contact prospects.
4. Select **Update follow-up** on the prospect or in the follow-up planner to change the date and next step. Clear the date to remove the reminder. Open the business name to see its outreach history.
5. Use **Sales pipeline** to move a lead through New, Contacted, Qualified, Proposal, Won, or Lost.
6. Return to **Marketing** to see the campaign's attributed leads and opportunities. The overview and follow-up planner update from the same records.

In **Customers & leads**, type a company name or its first letter to find its record. Choose **Company and details** to search by contact, location, or product too. Select **Edit** on a row to change its customer type, product category, or other details.

To bring in Outlook contacts, export contacts from Outlook as an English-language CSV. Select **Import Outlook contacts** and choose the contacts to add. The dashboard skips entries without a company name and duplicates matched by email or company and contact name. It saves selected contacts as new, uncategorized leads in the current browser.

### Connect Outlook to company profiles

Once configured, **Customers & leads → Connect Outlook** opens Microsoft sign-in. The user can approve read-only mailbox access with a work or personal Microsoft account. Opening a company automatically looks for past mail by exact saved contact email addresses, including addresses on other records with the same company name. The history refreshes while the profile is open and visible. Microsoft returns at most 1,000 results per address search. Expand a message to read its text or choose **Open in Outlook** to view the original.

Outlook messages are fetched directly in the signed-in browser. They stay out of CRM storage and backups. The public demo has no mailbox connection until configured. The feature has no shared email history or background synchronization while the site is closed.

1. In [Microsoft Entra](https://entra.microsoft.com/), register an app with **Accounts in any organizational directory and personal Microsoft accounts**.
2. Under **Authentication**, add a **Single-page application** platform. Register the exact dashboard URL ending in `/outlook-auth.html`. For example, a dashboard at `https://crm.example.com/` uses `https://crm.example.com/outlook-auth.html`. For local testing, add `http://localhost:3000/outlook-auth.html` and open the dashboard on that origin. The redirect page must be served without a Cross-Origin-Opener-Policy header.
3. Under **API permissions**, add Microsoft Graph **Delegated permissions → Mail.Read**. Work accounts may require their Microsoft administrator to allow consent. Do not create a client secret for this app.
4. Set the public **Application (client) ID** in `src/outlook-config.js` and deploy. Use a Wishbones-controlled deployment for live customer information. Have the mailbox owner verify sign-in, sent and received mail, and disconnect.

The pinned Microsoft Authentication Library 5.31.2 browser and redirect-bridge bundles in `src/vendor/` come from the `@azure/msal-browser` npm distribution. Its MIT license is included.

### Enable the invite-only shared CRM

The dashboard runs in demo mode while both settings in `src/crm-config.js` are blank. A shared deployment uses a Wishbones-owned Supabase project for sign-in and shared storage. The database checks access on every read, write, and team change. A forwarded link cannot grant access.

1. Create a Supabase project and run `supabase/migrations/001_invite_only_crm.sql` in its SQL editor. Use a project dedicated to this CRM because the migration restricts account creation to invited email addresses.
2. In the SQL editor, substitute Jessica's own sign-in address and run the following once. This is the first admin invitation. Keep the actual address out of the public repository.

   ```sql
   insert into crm_private.members (email, role)
   values (lower('owner@example.com'), 'admin');
   ```

3. Enable email sign-in, user signup, and email confirmations under Supabase Authentication. In both **Confirm signup** and **Magic link** templates, include the OTP using `{{ .Token }}`. Configure [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) so sign-in codes can reach employees outside the Supabase project team. Keep SMTP and database credentials in Supabase.
4. Set the Project URL and its **publishable key** in `src/crm-config.js` and deploy. Supply no secret key to the browser. Check sign-in as Jessica and verify that another, uninvited address cannot open the workspace.
5. To preserve existing records, export the browser workspace before turning shared mode on. After signing in as admin, select **Customers & leads → Manage CRM records → Restore backup**. Restore is available in an empty shared workspace.
6. In the shared CRM, **Team access → Invite** assigns an email a role. **Open invitation email** opens a message Jessica can send with the dashboard link. The recipient signs in with a one-time code sent to their invited email. Changing a role or revoking an invitation applies on the next server request.

Admins can export, restore and clear CRM records and manage invitations. Managers see and edit team records and can reassign leads. Sales representatives see and edit only their assigned companies and deals and can log outreach for those companies. Viewers get read-only CRM profiles and reports. The shared app shows Outlook only in the admin workspace, and mailbox access still requires the person's own Microsoft sign-in. Supabase billing stays in the Supabase organization account.

The initial marketing campaigns are illustrative. The six former Ohio sample businesses and their linked outreach have been removed; new workspaces start with researched California prospects and no recorded outreach or sales.

## Hand off the CRM to Jessica

Use **Customers & leads → Handoff guide** for the routine inside the dashboard.

| When | What Jessica does |
| --- | --- |
| Before contacting a prospect | Filter by **Review pending**. Open the company, check its official contact page, and use **Review public contact** to record the public email, phone, or form, who reviewed it, and the date. Choose the leads to pursue and give each an owner and a next step. |
| Before launching a campaign | Open **Marketing → Add campaign**. Enter the campaign Jessica approved, its channel, planned start and budget, approver, and approval date. Put the audience and offer in **Notes**. Keep it **Planned** until it starts, and link relevant leads through **Source campaign**. Starter campaigns are labeled illustrative. |
| After each interaction | Use **Log outreach** to record the outcome and next action. Update the sales stage and set the next follow-up date. |
| Once a week | Check **Outreach & follow-ups** for due items, resolve stale or unassigned leads, and export a dated backup to a location Jessica approves. |

For the first review, open [Golden Gate’s Richmond and Santa Rosa wholesale contacts](https://www.goldengatemeatcompany.com/contact) and the [Gelson’s new vendor inquiry](https://www.gelsons.com/about-us/new-suppliers). Check with Jessica which company or branch to approach, and whether the listed route is right for that outreach. A date in **Public sources reviewed** tracks the desk research. **Contact review** records Jessica’s separate check before outreach.

### Transfer records to another browser or computer

1. In the source browser, select **Customers & leads → Export backup** and save the JSON file securely.
2. In the destination browser, select **Customers & leads → Restore backup**. If it has its own records, use **Export current workspace** in the restore dialog first.
3. Select the source JSON. Check the preview counts and confirm **Replace workspace**. The import replaces the entire destination workspace. The usual catalog updates apply to older backups.
4. Reload in the destination browser and check a known lead, its campaign, and its outreach history. Keep the original backup and use the new browser as your working copy.

Email history from Outlook stays in Outlook. Keep backups that contain contact details and outreach notes out of GitHub.

## Demo data and reporting

- Records are saved in `localStorage` in the current browser, under `wishbones.workspace.v1`, after an edit. Refreshing preserves saved edits. Tabs on the same origin synchronize saved changes; an open edit dialog closes when another tab changes the data.
- Different browsers, devices, and hosted addresses do **not** share data. Clearing browser storage removes saved records. There is no login, backend database, or automatic cloud backup.
- **Export backup** downloads the workspace as JSON. **Restore backup** transfers that file into another browser.
- A lead can have one source campaign. Source and inquiry details are entered manually. The Outlook connection reads email history without sending emails or changing these details.
- **Open opportunities** are leads in Qualified or Proposal. **Open pipeline value** is the sum of their estimated USD values.
- Campaign opportunity counts include Qualified, Proposal, and Won. **Won value** is the sum of recorded Won deal values, not verified revenue, payments, or profit.
- Campaign budgets are planned amounts, not recorded expenditure. The dashboard does not claim marketing ROI.
- Due reminders include today and overdue dates in the browser's local calendar, excluding Won and Lost leads.

Before entering live nonpublic information, agree on confidentiality and access with Jessica and add authentication, authorization, secure shared storage, backup/restore, and an appropriate hosting arrangement. Keep private customer data and credentials out of this repository. Public research and fictional data are sufficient for reviewing this prototype.

## Tests

Model tests use Node's built-in runner and require no installation:

```sh
npm test
```

Browser tests use Playwright with Chromium:

```sh
npm ci
npx playwright install chromium
npm run test:e2e
```

If Chromium is installed at `/usr/bin/chromium`, the tests automatically use it and the browser download is unnecessary. Alternatively set `CHROMIUM_PATH` to the Chromium executable. The browser tests start their own isolated server on port 3107 and use fresh browser contexts without altering a user's saved workspace.

Tests cover campaign attribution, pipeline calculations, date reminders, complete lead/outreach/campaign editing and persistence, backup download, input escaping, empty search results, mobile overflow, and development-server file restrictions.

## Team development

Read [AGENTS.md](AGENTS.md) before making changes. Fetch and incorporate the latest shared work, preserve other students' changes, test, commit, and fetch again before pushing. Never force-push. Each cloud task is already isolated; use the existing checkout instead of creating a worktree unless requested.

Application files:

- `index.html`: accessible application shell and form dialog
- `src/app.js`: screens, interactions, browser storage, and forms
- `src/model.js`: sample records and reporting rules
- `src/style.css`: responsive Wishbones-inspired visual design
- `server.js`: dependency-free local development server

## View online with GitHub Pages

A repository administrator can publish this static prototype without installing anything:

1. Open the repository on GitHub and select **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Choose **main** and **/ (root)**, then select **Save**.
4. Wait for the Pages deployment to finish. Refresh the Pages settings and select **Visit site** using the URL GitHub displays.

Asset paths support GitHub Pages project URLs. Committing the code alone does not enable Pages; an administrator must save the setting. The public site contains publicly researched prospect records and illustrative marketing campaigns. Edits stay in each visitor’s browser, and no private records should be committed to the public repository.

## Researched California prospects

The dashboard includes **100 public-research prospect records**: 80 food-related prospects and 20 nonfood prospects, with no Ohio sample businesses. The list includes the previous nine records. Some records represent related brands or regional operations, including the two Golden Gate operations; these are 100 business/venue prospects, not a claim of 100 unrelated corporate purchasing teams. Check for centralized purchasing before outreach.

| Business category | Prospects |
| --- | ---: |
| Restaurants | 50 |
| Specialty butcher shops | 13 |
| Grocery stores | 10 |
| Food distributors | 7 |
| Pet retailers / pet-food businesses | 8 |
| Leather-goods makers | 2 |
| Feather suppliers / event design | 4 |
| Body-care manufacturers | 3 |
| Gift and décor retailers | 3 |

Each record has an official website, location, public business contact route (phone, inbox, or contact page), potential product category, business fit category, and a separate **Why this business could be a customer** field. Explanations are limited to two sentences and explain a proposed benefit; they do not claim the business wants to buy. Website and source links are clickable in the directory and detail dialog. The customer directory groups leads under customer-type headings with counts and alphabetizes businesses within each group. The Company and details search includes category and fit explanations; filters support business type, potential product category, and sales stage, and update the groups and counts. The explanation field also enforces the two-sentence / 600-character limit when edited.

Product proposals cover premium ostrich meats (72 records), culinary eggs (8), pet products (8), leather goods (2), feathers and design (4), oils and body care (3), and decorative eggshells (3). The screenshot's research/commercial line and coming-soon merchandise do not have assigned buyers: no unsupported research demand or live merchandise availability is implied. Manufacturers are conditional leads; check whether Wishbones can supply the required ingredient or material format rather than assuming it offers raw leather or cosmetic-grade oil.

Public websites were reviewed **November 19, 2026 (Pacific)**. Source URLs and limitations appear in Notes and the source list. Pages returning access errors, unrelated parked domains, and explicit closure notices were excluded from new additions. A working website is evidence of the published business offering, not an independent confirmation of current operations, buyer identity, available budget, or acceptance of new suppliers. Public telephone numbers, generic inboxes, and forms are general business routes and may need to refer you to purchasing; no messages were sent and forms were not submitted. Blank email/phone fields mean that detail was not confirmed; use the linked public contact page where provided. Some official pages disagree on details, which is noted rather than silently resolved.

All researched records start at **New**, with zero estimated value and no invented outreach, owner, follow-up, campaign attribution, or named buyer. Product interest remains **Other**; **Potential product category** records the research hypothesis separately. Check sourcing eligibility first, especially the California Foodshed policy at Marin Sun Farms and local/organic standards at other businesses. Pet, cosmetic, leather, and feather products require appropriate specifications and buyer approval; the catalog does not assess therapeutic effects or promise product suitability.

The app continues to use browser localStorage, not a shared database. Loading the updated app adds missing prospects by stable ID or matching business name, and fills only previously absent research fields on existing researched records. It preserves retained businesses’ saved decisions, edits, explicit blank research fields, campaigns, and activity. Ohio business records (locations ending in OH or Ohio, optionally with a ZIP code/country) and only their linked outreach are removed when a valid saved workspace is loaded. Matching uses the current location rather than old sample IDs, so a business relocated outside Ohio is preserved. Unreadable or invalid browser storage is not overwritten. A previously downloaded standalone demo must be downloaded again to receive catalog and interface changes.

The public prospect spreadsheet is [data/california-prospects.csv](data/california-prospects.csv). It contains the 100 researched California records, ordered by customer type and then business name. Opening or editing that spreadsheet does not update browser storage automatically.
