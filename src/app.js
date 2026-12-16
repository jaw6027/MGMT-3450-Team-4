import {
  crmEnabled, hasCrmSession, closeCrmSession, crmSnapshot, saveCrm, saveCrmMember,
} from "./crm-client.js";
import { crmRoles, renderCrmSignIn, renderCrmTeam } from "./crm-view.js";
import { disconnectOutlook } from "./outlook-mail.js";
import { outlookAddresses } from "./outlook-mail.js";
import { mountOutlook } from "./outlook-view.js";
import { outlookLeads, newOutlookLeads } from "./outlook.js";
import { addCaliforniaProspects } from "./prospects.js";
import {
  TYPES,
  STAGES,
  PRODUCTS,
  PRODUCT_CATEGORIES,
  validRationale,
  money,
  today,
  dateLabel,
  metrics,
  campaignStats,
  seed,
  validateState,
  isDue,
} from "./model.js";
const KEY = "wishbones.workspace.v1";
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        ch
      ],
  );
const $ = (s) => document.querySelector(s);
let state,
  workspace,
  workspaceEpoch = 0,
  saving = false,
  storageError = false;
const role = () => workspace?.role;
const canWrite = () => !crmEnabled || Boolean(role() && role() !== "viewer");
const canManageRecords = () => !crmEnabled || ["admin", "manager"].includes(role());
const canExport = () => !crmEnabled || role() === "admin";
const canUseOutlook = () => !crmEnabled || role() === "admin";
try {
  const saved = crmEnabled ? null : localStorage.getItem(KEY);
  state = saved ? JSON.parse(saved) : seed();
  if (!validateState(state)) throw Error("Invalid saved data");
} catch {
  storageError = true;
  state = seed();
}
let page = "overview",
  search = "",
  searchFields = "company",
  typeFilter = "",
  productFilter = "",
  stageFilter = "",
  contactReviewFilter = "",
  followFilter = "",
  toastTimer;
const names = {
  overview: "Overview",
  contacts: "Customers & leads",
  pipeline: "Sales pipeline",
  outreach: "Outreach & follow-ups",
  marketing: "Marketing",
};
function toast(message) {
  $("#toast").textContent = message;
  $("#toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("#toast").classList.remove("show"), 4500);
}
function applyCrmSnapshot(snapshot) {
  if (!Object.hasOwn(crmRoles, snapshot?.role) || !validateState(snapshot.state, { validateRationale: false })) {
    throw new Error("The shared workspace contains invalid records.");
  }
  workspace = snapshot;
  state = snapshot.state;
}

function lockCrm(message) {
  workspaceEpoch++;
  workspace = undefined;
  state = seed();
  if ($("#editor").open) $("#editor").close();
  closeOutlookView?.();
  $("#form-fields").replaceChildren();
  document.querySelector("nav").hidden = true;
  $(".demo-banner").hidden = true;
  $(".local-pill").textContent = "Invite-only CRM";
  $("#crm-account").hidden = true;
  $("#breadcrumb").textContent = "Sign in";
  renderCrmSignIn($("#main"), loadCrm, message);
}

async function loadCrm(initial = true) {
  const epoch = workspaceEpoch;
  try {
    const snapshot = await crmSnapshot();
    if (epoch !== workspaceEpoch || (!initial && saving)) return;
    const permissionChanged = role() !== snapshot.role || workspace?.email !== snapshot.email;
    const revisionChanged = snapshot.revision !== workspace?.revision;
    if (!initial && $("#editor").open && !permissionChanged) return;
    if (initial || permissionChanged || revisionChanged) {
      if ($("#editor").open) $("#editor").close();
      if (permissionChanged && workspace && snapshot.role !== "admin") void disconnectOutlook().catch(() => {});
      applyCrmSnapshot(snapshot);
      document.querySelector("nav").hidden = false;
      $("#crm-account").hidden = false;
      $("#crm-user").textContent = `${snapshot.email} · ${crmRoles[snapshot.role]}`;
      $("#crm-team").hidden = snapshot.role !== "admin";
      $(".local-pill").textContent = "Shared CRM";
      navigate();
    }
  } catch (error) {
    if (epoch !== workspaceEpoch) return;
    if ([401, 403].includes(error.status) || error.code === "42501") {
      void closeCrmSession();
      void disconnectOutlook().catch(() => {});
      lockCrm("Ask Jessica to invite this email address before signing in.");
    } else if (initial) {
      lockCrm(error.message);
    }
  }
}

async function commit(next) {
  if (crmEnabled) {
    if (!canWrite() || saving) return false;
    const epoch = workspaceEpoch;
    saving = true;
    try {
      const snapshot = await saveCrm(next, workspace.revision);
      if (epoch !== workspaceEpoch) return false;
      applyCrmSnapshot(snapshot);
      return true;
    } catch (error) {
      if (epoch !== workspaceEpoch) return false;
      toast(error.message);
      if ([401, 403].includes(error.status)) void loadCrm(false);
      return false;
    } finally {
      saving = false;
    }
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
    state = next;
    return true;
  } catch {
    toast(
      "Could not save. Browser storage may be full or disabled. No changes were applied.",
    );
    return false;
  }
}
function safeWebLink(value, label) {
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol)) return esc(label || value);
    return `<a class="external-link" href="${esc(url.href)}" target="_blank" rel="noopener noreferrer" aria-label="${esc((label || url.href) + " (opens in a new tab)")}">${esc(label || value)}</a>`;
  } catch { return esc(value || "Not recorded"); }
}
const badge = (stage) =>
  `<span class="badge ${esc(stage.toLowerCase())}">${esc(stage)}</span>`;
const empty = (text = "No records yet. Add one to get started.") =>
  `<div class="empty">${esc(text)}</div>`;
const contactButton = (c) =>
  `<button class="business-button" data-detail="${esc(c.id)}">${esc(c.business)}</button>`;
function heading(title, subtitle, actions = "") {
  return `<div class="page-heading"><div><p class="eyebrow">WISHBONES · GROWTH WORKSPACE</p><h1>${title}</h1><p class="subtitle">${subtitle}</p></div><div class="heading-actions">${actions}</div></div>`;
}
const addContactButton = () => canManageRecords() ?
  '<button class="button" data-add="contact">＋ Add business</button>' : "";
const addActivityButton = () => canWrite() ?
  '<button class="button" data-add="activity">＋ Log outreach</button>' : "";
function stat(label, value, note, icon = "→", emphasis = false) {
  return `<div class="stat"><span class="stat-label">${label}</span><span class="stat-icon" aria-hidden="true">${icon}</span><strong class="stat-value">${value}</strong><span class="stat-note ${emphasis ? "emphasis" : ""}">${note}</span></div>`;
}
function panel(title, subtitle, body, link = "") {
  return `<section class="panel"><div class="panel-head"><div><h2>${title}</h2>${subtitle ? `<p>${subtitle}</p>` : ""}</div>${link}</div>${body}</section>`;
}
function contactReviewLabel(contact) {
  return contact.contactVerifiedOn ? "Contact reviewed" : "Contact review pending";
}
function contactTable(contacts) {
  if (!contacts.length)
    return empty("No customer leads match. Add a lead or change your filters.");
  return `<div class="table-wrap"><table><thead><tr><th>Business / contact</th><th>Customer type</th><th>Potential product</th><th>Why this business could be a customer</th><th>Stage</th><th>Owner</th><th>Next follow-up</th><th>Action</th></tr></thead><tbody>${contacts.map((c) => `<tr><td>${contactButton(c)}<small>${contactReviewLabel(c)}</small><small>${esc(c.person || "Contact not identified")}</small><small>${esc(c.location || "Location not recorded")}</small>${c.website ? `<small>${safeWebLink(c.website, "Official website ↗")}</small>` : ""}${c.email ? `<small>${esc(c.email)}</small>` : ""}${c.phone ? `<small>${esc(c.phone)}</small>` : ""}${c.contactUrl ? `<small>${safeWebLink(c.contactUrl, "Public business contact")}</small>` : ""}</td><td>${esc(c.type)}<small>${esc(c.fitCategory || "Fit not assessed")}</small></td><td>${esc(c.productCategory || "Not assessed")}<small>Proposed fit · unconfirmed</small></td><td class="prospect-rationale">${esc(c.whyPotential || "Not assessed")}</td><td>${badge(c.stage)}</td><td>${esc(c.owner || "Unassigned")}</td><td class="${isDue(c) ? "due" : ""}">${esc(dateLabel(c.followUp))}${isDue(c) ? "<small>Due for follow-up</small>" : ""}</td><td><div class="row-actions"><button class="row-action" data-edit-contact="${esc(c.id)}" aria-label="Edit ${esc(c.business)}">Edit</button><button class="row-action" data-log="${esc(c.id)}">Log outreach</button></div></td></tr>`).join("")}</tbody></table></div>`;
}

function followupTable(contacts) {
  if (!contacts.length)
    return empty(followFilter === "due" && page === "outreach"
      ? "No follow-ups are due today or overdue."
      : "No follow-ups scheduled.");
  return `<div class="table-wrap"><table><thead><tr><th>Business</th><th>Owner</th><th>Next step</th><th>Next follow-up</th><th>Actions</th></tr></thead><tbody>${contacts.map((c) => `
    <tr>
      <td>${contactButton(c)}<small>${esc(c.person || "Contact not identified")}</small></td>
      <td>${esc(c.owner || "Unassigned")}</td>
      <td class="prospect-rationale">${esc(c.nextStep || "No next step recorded")}</td>
      <td class="${isDue(c) ? "due" : ""}">${esc(dateLabel(c.followUp))}${isDue(c) ? "<small>Due for follow-up</small>" : ""}</td>
      <td><div class="row-actions"><button class="row-action" data-follow-up="${esc(c.id)}">Update follow-up</button><button class="row-action" data-log="${esc(c.id)}">Log outreach</button></div></td>
    </tr>`).join("")}</tbody></table></div>`;
}

function overview() {
  const m = metrics(state),
    total = state.contacts.length;
  const followups = state.contacts
    .filter((c) => c.followUp && !["Won", "Lost"].includes(c.stage))
    .sort((a, b) => a.followUp.localeCompare(b.followUp))
    .slice(0, 4);
  const bars = STAGES.map((s) => ({
    stage: s,
    count: state.contacts.filter((c) => c.stage === s).length,
  }));
  const max = Math.max(...bars.map((b) => b.count), 1);
  return (
    heading(
      "A little insight. A lot of potential.",
      "Your relationships, next steps, and growth opportunities — in one place.",
      addContactButton(),
    ) +
    `<div class="stat-grid">${stat("Customer leads", m.leads, "Across food and nonfood customer groups", "♧")}${stat("Open pipeline", money(m.pipeline), `${m.open} qualified or proposal opportunities`, "▥")}${stat("Follow-ups due", m.due, "Due today or overdue", "◷", true)}${stat("Won opportunity value", money(m.won), "Recorded deals · not payments", "◎")}</div>` +
    `<div class="two-col">${panel("Your sales pipeline", "A snapshot of every stage of the conversation.", `<div class="panel-body"><div class="pipeline-bars" role="img" aria-label="${esc(bars.map((b) => b.stage + ": " + b.count).join(", "))}">${bars.map((b) => `<div class="pipeline-bar"><strong>${b.count}</strong><div class="bar" data-height="${Math.max((b.count / max) * 110, 5)}"></div><small>${b.stage}</small></div>`).join("")}</div><div class="panel-summary"><span>From first hello to a lasting partnership</span><strong>${m.open} open opportunities</strong></div></div>`, '<a href="#pipeline" class="subtle-link">View pipeline →</a>')}${panel(
      "Who you’re connecting with",
      "Customer leads by business type.",
      `<div class="panel-body">${TYPES.map((t) => {
        const count = state.contacts.filter((c) => c.type === t).length;
        return `<div class="segment"><div class="segment-label"><span>${t}</span><strong>${count}</strong></div><div class="track"><div data-width="${total ? (count / total) * 100 : 0}"></div></div></div>`;
      }).join("")}</div>`,
    )}</div>` +
    panel(
      "Next on your list",
      "Upcoming and overdue follow-ups, ordered by date.",
      followupTable(followups),
      '<a href="#outreach" class="subtle-link">All follow-ups →</a>',
    ) +
    panel(
      "Recent conversations",
      "The latest activity recorded by your team.",
      activityList(
        state.activities
          .slice()
          .sort((a, b) => b.date.localeCompare(a.date))
          .slice(0, 3),
      ),
      canWrite() ? '<button class="text-button" data-add="activity">Log outreach →</button>' : "",
    )
  );
}
function matchesDirectorySearch(c, term) {
  if (!term) return true;
  const company = c.business.toLowerCase();
  if (searchFields === "company") {
    return [...term].length === 1 ? company.startsWith(term) : company.includes(term);
  }
  return [c.business, c.person, c.email, c.location, c.owner, c.product, c.productCategory, c.fitCategory, c.whyPotential]
    .join(" ").toLowerCase().includes(term);
}
function filteredContacts() {
  const term = search.trim().toLowerCase();
  return state.contacts.filter(
    (c) =>
      matchesDirectorySearch(c, term) &&
      (!typeFilter || c.type === typeFilter) &&
      (!productFilter || c.productCategory === productFilter) &&
      (!stageFilter || c.stage === stageFilter) &&
      (!contactReviewFilter || Boolean(c.contactVerifiedOn) === (contactReviewFilter === "reviewed")),
  );
}
function groupedContactDirectory(contacts) {
  if (!contacts.length) return contactTable(contacts);
  const labels = { Restaurant: "Restaurants", "Specialty butcher": "Specialty butcher shops", Grocery: "Grocery stores", Distributor: "Distributors", "Pet retailer": "Pet retailers", "Leather goods": "Leather goods", "Design & events": "Design & events", "Body care": "Body care", "Gifts & decor": "Gifts & décor", Uncategorized: "Uncategorized" };
  return TYPES.map(type => {
    const group = contacts.filter(c => c.type === type).sort((a, b) => a.business.localeCompare(b.business));
    if (!group.length) return "";
    return `<section class="customer-type-group" aria-label="${esc(labels[type])}"><h3>${esc(labels[type])}<span>${group.length} ${group.length === 1 ? "lead" : "leads"}</span></h3>${contactTable(group)}</section>`;
  }).join("");
}
function searchPlaceholder() {
  return searchFields === "company" ? "Company name or first letter" : "Company, contact, location, or product";
}
function contacts() {
  const matches = filteredContacts();
  return (
    heading(
      "Good relationships start here.",
      "Browse prospects by customer type, alphabetized within each group.",
      `
        ${canExport() ? '<button class="button secondary" id="export-data" data-export-backup>↓ Export backup</button>' : ""}
        ${!crmEnabled ? '<button class="button secondary" data-add="local-backup">Restore backup</button>' : ""}
        <button class="button secondary" data-add="handoff">Handoff guide</button>
        ${canManageRecords() ? '<button class="button secondary" data-add="outlook">Import Outlook contacts</button>' : ""}
        ${canUseOutlook() ? '<button class="button secondary" data-add="outlook-connect">Connect Outlook</button>' : ""}
        ${crmEnabled && role() === "admin" ? '<button class="button secondary" data-add="crm-backup">Manage CRM records</button>' : ""}
        ${addContactButton()}`,
    ) +
    `<div class="toolbar"><input id="search" type="search" aria-label="Search customer leads" placeholder="${searchPlaceholder()}" value="${esc(search)}"><select id="search-fields" aria-label="Search by"><option value="company" ${searchFields === "company" ? "selected" : ""}>Company name</option><option value="details" ${searchFields === "details" ? "selected" : ""}>Company and details</option></select><select id="type-filter" aria-label="Filter by customer type"><option value="">All customer types</option>${options(TYPES, typeFilter)}</select><select id="product-filter" aria-label="Filter by product category"><option value="">All product categories</option>${options(PRODUCT_CATEGORIES, productFilter)}</select><select id="stage-filter" aria-label="Filter by stage"><option value="">All stages</option>${options(STAGES, stageFilter)}</select><select id="contact-review-filter" aria-label="Filter by contact review"><option value="">All contact reviews</option><option value="pending" ${contactReviewFilter === "pending" ? "selected" : ""}>Review pending</option><option value="reviewed" ${contactReviewFilter === "reviewed" ? "selected" : ""}>Contact reviewed</option></select></div><section class="panel"><div class="panel-head"><h2>Customer directory</h2><span class="subtitle" id="contact-count">${matches.length} leads</span></div><div id="contact-results">${groupedContactDirectory(matches)}</div></section><div class="callout">A lead is a potential customer. An opportunity is a qualified sales discussion. Use the sales stage to show how each relationship is progressing.</div>`
  );
}
function pipeline() {
  const m = metrics(state);
  return (
    heading(
      "From first hello to opportunity.",
      "Track each relationship as it moves toward a potential sale.",
      addContactButton(),
    ) +
    `<div class="stat-grid">${stat("Open opportunities", m.open, "Qualified and proposal stages")}${stat("Potential value", money(m.pipeline), "Estimated open opportunity value")}${stat("Won value", money(m.won), "Recorded deal values; not booked revenue")}${stat("Closed deals", state.contacts.filter((c) => c.stage === "Won").length, "Opportunities marked won")}</div><div class="board">${STAGES.map(
      (s) => {
        const cs = state.contacts.filter((c) => c.stage === s);
        return `<section class="column"><div class="column-title">${s}<span>${cs.length}</span></div><div class="column-total">${money(cs.reduce((n, c) => n + c.value, 0))} estimated value</div>${cs.map((c) => `<article class="deal-card">${contactButton(c)}<p>${esc(c.type)} · ${esc(c.product)}</p><strong>${money(c.value)}</strong><p>${esc(c.owner || "Unassigned")}</p><label>Sales stage<select data-stage="${esc(c.id)}" aria-label="Stage for ${esc(c.business)}">${options(STAGES, c.stage)}</select></label></article>`).join("")}${cs.length ? "" : '<p class="subtitle">No leads at this stage</p>'}</section>`;
      },
    ).join(
      "",
    )}</div><div class="callout">Values are planning estimates in USD. A won opportunity does not confirm payment, fulfillment, or available supply.</div>`
  );
}
function activityList(activities) {
  if (!activities.length)
    return empty(
      "No outreach recorded yet. Log a conversation to start a history.",
    );
  return `<div class="activity-list">${activities
    .map((a) => {
      const c = state.contacts.find((c) => c.id === a.contactId);
      return `<article class="activity"><span class="avatar" aria-hidden="true">${esc((a.owner || "W").slice(0, 1))}</span><div class="activity-content"><div class="activity-title"><strong>${c ? contactButton(c) : "Unknown customer"}</strong><span class="activity-meta">${esc(dateLabel(a.date))}</span></div><p>${esc(a.notes)}</p><span class="activity-meta">${esc(a.channel)} · ${esc(a.result)} · ${esc(a.owner || "Unassigned")}</span></div></article>`;
    })
    .join("")}</div>`;
}
function followups() {
  let cs = state.contacts.filter(
    (c) => c.followUp && !["Won", "Lost"].includes(c.stage),
  );
  if (followFilter === "due") cs = cs.filter((c) => isDue(c));
  return cs.sort((a, b) => a.followUp.localeCompare(b.followUp));
}
function outreach() {
  return (
    heading(
      "Every conversation counts.",
      "Keep a record of what happened — and what happens next.",
      addActivityButton(),
    ) +
    `<div class="toolbar"><select id="follow-filter" aria-label="Filter follow-ups"><option value="">All scheduled follow-ups</option><option value="due" ${followFilter === "due" ? "selected" : ""}>Due today & overdue</option></select></div><div id="followup-results">${followupPlanner()}</div>` +
    panel(
      "Outreach history",
      "Recording activity does not send messages or contact anyone.",
      activityList(
        state.activities.slice().sort((a, b) => b.date.localeCompare(a.date)),
      ),
    )
  );
}
function followupPlanner() {
  return panel("Follow-up planner", "Won and lost leads are excluded from reminders.", followupTable(followups()));
}
function marketing() {
  const attributed = state.contacts.filter((c) => c.campaignId),
    opportunities = attributed.filter((c) =>
      ["Qualified", "Proposal", "Won"].includes(c.stage),
    ),
    budget = state.campaigns.reduce((n, c) => n + c.budget, 0);
  return (
    heading(
      "Turn interest into opportunity.",
      "Connect marketing campaigns to customer inquiries and sales conversations.",
      canManageRecords() ? '<button class="button" data-add="campaign">＋ Add campaign</button>' : "",
    ) +
    `<div class="stat-grid">${stat("Campaigns", state.campaigns.length, `${state.campaigns.filter((c) => c.status === "Active").length} active campaigns`)}${stat("Attributed leads", attributed.length, "Leads linked to a campaign")}${stat("Sales opportunities", opportunities.length, "Qualified, proposal, and won leads")}${stat("Planned budget", money(budget), "Campaign budgets; not actual spend")}</div><div class="campaign-grid">${state.campaigns
      .map((c) => {
        const stats = campaignStats(state, c.id);
        return `<article class="campaign"><div class="campaign-top"><span class="badge">${esc(c.channel)}</span><span class="subtitle">${esc(c.status)}</span></div><h2>${esc(c.name)}</h2><p>${c.approvedOn ? `Approved by ${esc(c.approvedBy)} on ${esc(dateLabel(c.approvedOn))}` : ["m1", "m2", "m3"].includes(c.id) ? "Illustrative campaign" : "Approval pending"}</p><p>Start: ${esc(dateLabel(c.start))}</p><div class="campaign-numbers"><div><strong>${stats.leads}</strong><small>Leads</small></div><div><strong>${stats.opportunities}</strong><small>Opportunities</small></div><div><strong>${stats.won}</strong><small>Won</small></div></div><p>${esc(c.notes || "No campaign notes yet.")}</p><div class="campaign-foot"><span>Budget ${money(c.budget)}</span><button class="text-button" data-edit-campaign="${esc(c.id)}">Edit campaign</button></div></article>`;
      })
      .join("")}</div>` +
    panel(
      "Campaign attribution",
      "One source campaign per lead; attribution reflects team-entered records.",
      `<div class="table-wrap"><table><thead><tr><th>Customer lead</th><th>Campaign</th><th>Inquiry / source</th><th>Stage</th><th>Won value</th></tr></thead><tbody>${state.contacts.map((c) => `<tr><td>${contactButton(c)}</td><td>${esc(state.campaigns.find((m) => m.id === c.campaignId)?.name || "Unattributed")}</td><td>${esc(c.source || "Not recorded")}</td><td>${badge(c.stage)}</td><td>${c.stage === "Won" ? money(c.value) : "—"}</td></tr>`).join("")}</tbody></table></div>`,
    ) +
    `<div class="callout">Link a campaign when adding or editing a customer lead. These reports show attributed leads and deal values, not advertising-platform analytics or verified return on investment.</div>`
  );
}
function applyReadOnly() {
  if (canWrite()) return;
  $("#main").querySelectorAll("[data-edit-contact], [data-log], [data-follow-up]").forEach((button) => button.remove());
  $("#main").querySelectorAll("[data-stage]").forEach((select) => { select.disabled = true; });
}
function render() {
  if (crmEnabled && !workspace) return;
  $("#breadcrumb").textContent = names[page];
  document.title = `${names[page]} · Wishbones`;
  document.querySelectorAll("nav a").forEach((a) => {
    a.classList.toggle("active", a.dataset.page === page);
    if (a.dataset.page === page) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  $("#main").innerHTML = { overview, contacts, pipeline, outreach, marketing }[
    page
  ]();
  applyReadOnly();
  if (!canManageRecords()) {
    $("#main").querySelectorAll("[data-edit-campaign]").forEach((button) => button.remove());
  }
  document
    .querySelectorAll("[data-height]")
    .forEach((el) => (el.style.height = el.dataset.height + "px"));
  document
    .querySelectorAll("[data-width]")
    .forEach((el) => (el.style.width = el.dataset.width + "%"));
}
function navigate() {
  if (crmEnabled && !workspace) return;
  page = Object.hasOwn(names, location.hash.slice(1))
    ? location.hash.slice(1)
    : "overview";
  render();
}
function options(values, selected = "") {
  return values
    .map(
      (v) =>
        `<option value="${esc(v)}" ${v === selected ? "selected" : ""}>${esc(v)}</option>`,
    )
    .join("");
}
function field(
  label,
  name,
  value = "",
  type = "text",
  required = false,
  full = false,
) {
  return `<label class="field ${full ? "full" : ""}">${label}${required ? " *" : ""}<input name="${name}" type="${type}" value="${esc(value)}" ${required ? "required" : ""} ${type === "number" ? 'min="0" step="0.01" max="1000000000"' : ""} ${["text", "email", "tel"].includes(type) ? 'maxlength="300"' : ""}></label>`;
}
function select(label, name, values, value = "", required = false) {
  return `<label class="field">${label}${required ? " *" : ""}<select name="${name}" ${required ? "required" : ""}>${options(values, value)}</select></label>`;
}
function notes(value = "", label = "Notes", name = "notes") {
  return `<label class="field full">${label}<textarea name="${name}" maxlength="5000">${esc(value)}</textarea></label>`;
}
function campaignsSelect(value = "") {
  return `<label class="field">Source campaign<select name="campaignId"><option value="">No campaign / unattributed</option>${state.campaigns.map((m) => `<option value="${esc(m.id)}" ${value === m.id ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select></label>`;
}
function outreachContactOptions(query = "", selected = "") {
  const term = query.trim().toLowerCase();
  const contacts = state.contacts
    .filter((c) => [c.business, c.person, c.location].some((value) => value.toLowerCase().includes(term)))
    .sort((a, b) => a.business.localeCompare(b.business));
  return `<option value="">${contacts.length ? "Choose a prospect" : "No matching prospects"}</option>${contacts.map((c) => {
    const label = c.location ? `${c.business} · ${c.location}` : c.business;
    return `<option value="${esc(c.id)}" ${c.id === selected ? "selected" : ""}>${esc(label)}</option>`;
  }).join("")}`;
}
function assignmentField(contact) {
  const assigned = contact.assignedEmail || "";
  const team = workspace.team.filter((member) => member.active && member.role !== "viewer").map((member) => member.email);
  if (assigned && !team.includes(assigned)) team.push(assigned);
  return `<label class="field">Assigned employee<select name="assignedEmail">
    <option value="">Unassigned</option>${options(team, assigned)}
  </select></label>`;
}
function followupFields(c) {
  return field("Next follow-up", "followUp", c.followUp, "date") +
    field("Next step", "nextStep", c.nextStep, "text", false, true);
}
let formMode = "",
  editId = "",
  outlookPreview = [],
  backupPreview;
let closeOutlookView;
function openOutlookImport() {
  outlookPreview = [];
  $("#dialog-title").textContent = "Import Outlook contacts";
  $("#form-fields").innerHTML = `
    <p class="help-text">Export your Outlook contacts as a CSV file, then choose which contacts to add. Leads are saved in this browser.</p>
    <label class="field">Outlook contacts CSV<input type="file" name="outlookFile" accept=".csv,text/csv"></label>
    <p class="help-text" id="outlook-summary" role="status"></p>
    <div id="outlook-preview"></div>`;
  const submit = $("#editor-form button[type=submit]");
  submit.textContent = "Import selected contacts";
  submit.disabled = true;
  $("#editor").showModal();
}
async function previewOutlookContacts(input) {
  outlookPreview = [];
  const preview = $("#outlook-preview");
  const summary = $("#outlook-summary");
  const submit = $("#editor-form button[type=submit]");
  preview.replaceChildren();
  summary.textContent = "";
  $("#form-error").textContent = "";
  submit.disabled = true;
  const file = input.files[0];
  if (!file) return;
  try {
    const csv = await file.text();
    if (!input.isConnected || !$("#editor").open || input.files[0] !== file) return;
    const { leads, missingCompany } = outlookLeads(csv);
    outlookPreview = newOutlookLeads(leads, state.contacts);
    const duplicates = leads.length - outlookPreview.length;
    summary.textContent = `${outlookPreview.length} ready to select. Skipped ${missingCompany} without a company name and ${duplicates} ${duplicates === 1 ? "duplicate" : "duplicates"}.`;
    preview.innerHTML = outlookPreview.map((lead, index) => `
      <label class="import-contact">
        <input type="checkbox" name="outlookContact" value="${index}">
        <span><strong>${esc(lead.business)}</strong>
        <small>${esc([lead.person, lead.email].filter(Boolean).join(" · "))}</small></span>
      </label>`).join("");
  } catch (error) {
    if (!input.isConnected || !$("#editor").open || input.files[0] !== file) return;
    $("#form-error").textContent = error.message;
  }
}
async function saveOutlookContacts(form) {
  const selected = new FormData(form).getAll("outlookContact");
  const leads = newOutlookLeads(selected.map((index) => outlookPreview[index]), state.contacts);
  if (!leads.length) return;
  const next = {
    ...state,
    contacts: state.contacts.concat(leads.map((lead) => ({ ...lead, id: crypto.randomUUID() }))),
  };
  if (!validateState(next, { validateRationale: !crmEnabled }) || !await commit(next)) return;
  $("#editor").close();
  render();
  toast(`Imported ${leads.length} ${leads.length === 1 ? "lead" : "leads"} ${crmEnabled ? "to the shared CRM" : "to this browser"}.`);
}
function openLocalBackup() {
  backupPreview = undefined;
  $("#dialog-title").textContent = "Restore workspace backup";
  $("#form-fields").innerHTML = `
    <p>Restoring replaces this browser’s leads, campaigns, and outreach. Export a copy of this workspace first if you need to keep it.</p>
    <p><button type="button" class="button secondary" data-export-backup>Export current workspace</button></p>
    <label class="field">Wishbones backup file<input type="file" name="backupFile" accept=".json,application/json" required></label>
    <p id="backup-summary" role="status"></p>`;
  const submit = $("#editor-form button[type=submit]");
  submit.textContent = "Replace workspace";
  submit.disabled = true;
  $("#editor").showModal();
}

async function previewLocalBackup(input) {
  backupPreview = undefined;
  const summary = $("#backup-summary");
  const submit = $("#editor-form button[type=submit]");
  summary.textContent = "";
  $("#form-error").textContent = "";
  submit.disabled = true;
  const file = input.files[0];
  if (!file) return;
  try {
    const candidate = JSON.parse(await file.text());
    if (!input.isConnected || !$("#editor").open || input.files[0] !== file) return;
    if (!validBackup(candidate)) throw new Error("Invalid workspace");
    const next = addCaliforniaProspects(candidate);
    backupPreview = { next, original: localStorage.getItem(KEY) };
    summary.textContent = `Backup ready. Leads ${next.contacts.length} · Campaigns ${next.campaigns.length} · Outreach entries ${next.activities.length}`;
    submit.disabled = false;
  } catch {
    if (!input.isConnected || !$("#editor").open || input.files[0] !== file) return;
    $("#form-error").textContent = "Choose a valid JSON file created with Wishbones Export backup.";
  }
}

function validBackup(candidate) {
  return validateState(candidate) && [candidate.contacts, candidate.campaigns, candidate.activities]
    .every((records) => records.every((record) => record.id.trim()) &&
      new Set(records.map((record) => record.id)).size === records.length);
}

function openHandoffGuide() {
  formMode = "";
  $("#dialog-title").textContent = "Wishbones CRM handoff";
  $("#editor-form .dialog-actions").classList.add("hidden");
  $("#form-fields").innerHTML = `
    <ol>
      <li><strong>Before outreach.</strong> Open a company’s official contact page. Confirm the email, phone, or form with Jessica. Use <strong>Review public contact</strong> to record the reviewer and date. Assign an owner and a next step.</li>
      <li><strong>Before launching a campaign.</strong> Use <strong>Marketing → Add campaign</strong> to enter Jessica’s approved campaign, channel, approval date, and planned start. Link incoming leads to the campaign that generated them.</li>
      <li><strong>After each conversation.</strong> Log the outcome, update the sales stage, and schedule the next follow-up.</li>
      <li><strong>Each week.</strong> Review overdue follow-ups and export a dated backup to a location Jessica approves.</li>
    </ol>
    ${crmEnabled ? "" : '<p>To move to another browser or computer, export the JSON backup in the original browser. Open the dashboard in the new browser, choose <strong>Restore backup</strong>, review the counts, then choose <strong>Replace workspace</strong>. Reload and check a known lead and its outreach before switching your working copy.</p>'}`;
  $("#editor").showModal();
}

function openForm(mode, id = "") {
  if (mode !== "handoff" && (mode === "outlook-connect" ? !canUseOutlook() :
      mode === "crm-backup" ? role() !== "admin" :
      !canWrite() || (["outlook", "campaign"].includes(mode) && !canManageRecords())
        || (mode === "contact" && !id && !canManageRecords()))) return;
  closeOutlookView?.();
  formMode = mode;
  editId = id;
  $("#form-error").textContent = "";
  $("#editor-form .dialog-actions").classList.remove("hidden");
  $("#editor-form button[type=submit]").disabled = false;
  if (mode === "handoff") {
    openHandoffGuide();
    return;
  }
  if (mode === "local-backup" && !crmEnabled) {
    openLocalBackup();
    return;
  }
  if (mode === "crm-backup") {
    formMode = "";
    $("#dialog-title").textContent = "Manage CRM records";
    $("#editor-form .dialog-actions").classList.add("hidden");
    $("#form-fields").innerHTML = `
      <p class="help-text">Restore a Wishbones JSON backup into an empty workspace, or clear the CRM records while keeping team access.</p>
      <label class="field">Workspace backup<input type="file" id="crm-backup-file" accept=".json,application/json"></label>
      <button class="button secondary" type="button" id="crm-restore">Restore backup</button>
      <label class="field">Type DELETE to clear all companies, outreach and campaigns<input id="crm-delete-confirmation"></label>
      <button class="button secondary" type="button" id="crm-delete">Clear CRM records</button>`;
    $("#editor").showModal();
    return;
  }
  if (mode === "outlook-connect") {
    formMode = "";
    $("#dialog-title").textContent = "Connect Outlook";
    $("#editor-form .dialog-actions").classList.add("hidden");
    $("#form-fields").innerHTML = '<section id="outlook-panel" aria-label="Outlook connection"></section>';
    $("#editor").showModal();
    closeOutlookView = mountOutlook($("#outlook-panel"), null, esc);
    return;
  }
  if (mode === "outlook") {
    openOutlookImport();
    return;
  }
  let fields = "";
  if (mode === "contact") {
    const c = state.contacts.find((c) => c.id === id) || {};
    $("#dialog-title").textContent = id
      ? "Edit customer lead"
      : "Add business";
    fields =
      field("Business name", "business", c.business, "text", true, true) +
      select("Customer type", "type", TYPES, c.type || "Uncategorized") +
      field("Location", "location", c.location) +
      field("Contact person", "person", c.person) +
      field("Email", "email", c.email, "email") +
      field("Phone", "phone", c.phone, "tel") +
      (role() === "rep" ? "" : field("Team owner", "owner", c.owner)) +
      (crmEnabled && canManageRecords() ? assignmentField(c) : "") +
      `<details class="form-details full"${id ? " open" : ""}><summary>Research, sales, and follow-up details</summary><div class="form-grid">` +
      field("Official website", "website", c.website, "url") +
      field("Public business contact page", "contactUrl", c.contactUrl, "url") +
      `<label class="field">Potential product category<select name="productCategory"><option value="">Not assessed</option>${options(PRODUCT_CATEGORIES, c.productCategory)}</select></label>` +
      field("Business fit category", "fitCategory", c.fitCategory) +
      `<label class="field full">Why this business could be a customer (max 2 sentences)<textarea name="whyPotential" maxlength="600">${esc(c.whyPotential || "")}</textarea></label>` +
      select("Product interest", "product", PRODUCTS, c.product) +
      select("Sales stage", "stage", STAGES, c.stage) +
      field("Estimated deal value (USD)", "value", c.value ?? 0, "number") +
      (role() === "rep" ? "" : campaignsSelect(c.campaignId)) +
      field("Inquiry / lead source", "source", c.source) +
      followupFields(c) +
      notes(c.notes) +
      "</div></details>";
  } else if (mode === "contact-review") {
    const contact = state.contacts.find((entry) => entry.id === id);
    if (!contact) return;
    $("#dialog-title").textContent = "Review public contact";
    fields =
      `<div class="full"><strong>${esc(contact.business)}</strong><p class="help-text">Confirm the public business contact details with Jessica before recording the review.</p>${contact.contactUrl ? safeWebLink(contact.contactUrl, "Public business contact page") : ""} ${contact.website ? safeWebLink(contact.website, "Official website") : ""}</div>` +
      field("Public email", "email", contact.email, "email") +
      field("Public phone", "phone", contact.phone, "tel") +
      field("Public business contact page", "contactUrl", contact.contactUrl, "url") +
      field("Reviewed with", "contactVerifiedBy", contact.contactVerifiedBy || "", "text", true) +
      field("Review date", "contactVerifiedOn", today(), "date", true);
  } else if (mode === "campaign") {
    const c = state.campaigns.find((c) => c.id === id) || {};
    $("#dialog-title").textContent = id ? "Edit campaign" : "Add campaign";
    fields =
      field("Campaign name", "name", c.name, "text", true, true) +
      select(
        "Channel",
        "channel",
        [
          "Email",
          "Social media",
          "Website",
          "Trade event",
          "Referral",
          "Other",
        ],
        c.channel,
      ) +
      select("Status", "status", ["Planned", "Active", "Completed"], c.status) +
      field("Planned budget (USD)", "budget", c.budget ?? 0, "number") +
      field("Start date", "start", c.start || today(), "date", true) +
      field("Approved by", "approvedBy", c.approvedBy) +
      field("Approval date", "approvedOn", c.approvedOn, "date") +
      notes(c.notes);
  } else if (mode === "followup") {
    const c = state.contacts.find((c) => c.id === id);
    if (!c) return;
    $("#dialog-title").textContent = "Update follow-up";
    fields = `<div class="full"><strong>${esc(c.business)}</strong><p class="help-text">Clear the date to remove the reminder.</p></div>` +
      followupFields(c);
  } else {
    if (!state.contacts.length) {
      toast("Add a customer lead before logging outreach.");
      return;
    }
    const c = state.contacts.find((c) => c.id === id);
    $("#dialog-title").textContent = "Log outreach";
    fields =
      (c
        ? `<div class="full"><strong>${esc(c.business)}</strong><input type="hidden" name="contactId" value="${esc(c.id)}"></div>`
        : field("Search prospects", "prospectSearch", "", "search", false, true) +
          `<label class="field full">Customer lead *<select name="contactId" required>${outreachContactOptions()}</select></label>`) +
      field("Activity date", "date", today(), "date", true) +
      select("Contact method", "channel", [
        "Email",
        "Call",
        "Meeting",
        "Website inquiry",
        "Trade event",
        "Other",
      ]) +
      select("Result", "result", [
        "Awaiting reply",
        "Interested",
        "Meeting scheduled",
        "Not a fit",
        "Inquiry received",
        "Other",
      ]) +
      field("Team owner", "owner", c?.owner) +
      notes("", "Conversation notes *") +
      `<div class="full callout">Set the next step or change the reminder date. Clear the date to remove the reminder.</div>` +
      followupFields(c || {});
  }
  $("#form-fields").innerHTML =
    `<p class="help-text">* Required. ${crmEnabled ? "Saved to the shared CRM." : "Use fictional or approved business data. Saved to this browser only."}</p><div class="form-grid">${fields}</div>`;
  if (mode === "activity") $("#form-fields textarea").required = true;
  $("#editor-form button[type=submit]").textContent =
    mode === "followup" ? "Save follow-up" : "Save record";
  if (!$("#editor").open) $("#editor").showModal();
  $("#editor").scrollTop = 0;
  $("#form-fields input:not([type=hidden])")?.focus();
}
function showDetail(id) {
  const c = state.contacts.find((c) => c.id === id);
  if (!c) return;
  closeOutlookView?.();
  formMode = "";
  $("#dialog-title").textContent = c.business;
  $("#form-error").textContent = "";
  $("#editor-form .dialog-actions").classList.add("hidden");
  const attrs = [
    ["Official website", c.website],
    ["Public business contact page", c.contactUrl],
    ["Potential product category", c.productCategory],
    ["Business fit category", c.fitCategory],
    ["Why this business could be a customer", c.whyPotential],
    ["Public sources reviewed", c.reviewedOn],
    ["Contact review", c.contactVerifiedOn ? `${c.contactVerifiedBy} · ${dateLabel(c.contactVerifiedOn)}` : "Pending review with Jessica"],
    ["Contact person", c.person],
    ["Customer type", c.type],
    ["Email", c.email],
    ["Phone", c.phone],
    ["Location", c.location],
    ["Team owner", c.owner],
    ...(crmEnabled && canManageRecords() ? [["Assigned employee", c.assignedEmail]] : []),
    ["Product interest", c.product],
    ["Stage", c.stage],
    ["Estimated deal value", money(c.value)],
    [
      "Source campaign",
      state.campaigns.find((m) => m.id === c.campaignId)?.name ||
        "Unattributed",
    ],
    ["Inquiry / lead source", c.source],
    ["Next follow-up", dateLabel(c.followUp)],
    ["Next step", c.nextStep],
    ["Notes", c.notes],
  ];
  const actions = canWrite() ? `<div class="detail-actions">
    <button type="button" class="button" data-log="${esc(id)}">＋ Log outreach</button>
    <button type="button" class="button secondary" data-follow-up="${esc(id)}">Update follow-up</button>
    <button type="button" class="button secondary" data-edit-contact="${esc(id)}">Edit customer lead</button>
    <button type="button" class="button secondary" data-contact-review="${esc(id)}">Review public contact</button>
  </div>` : "";
  $("#form-fields").innerHTML =
    `${badge(c.stage)}${actions}<div class="details-grid">${attrs.map(([k, v]) => `<div class="detail-item ${["Notes", "Next step", "Why this business could be a customer"].includes(k) ? "detail-wide" : ""}"><small>${k}</small><span>${["Official website", "Public business contact page"].includes(k) ? safeWebLink(v) : esc(v || "Not recorded")}</span></div>`).join("")}</div>${c.sourceUrls?.length ? `<div class="research-sources"><h3>Public research sources</h3><ul>${c.sourceUrls.map(url => `<li>${safeWebLink(url)}</li>`).join("")}</ul></div>` : ""}${canUseOutlook() ? '<section class="detail-activity" aria-labelledby="outlook-history-title"><h3 id="outlook-history-title">Outlook email history</h3><div id="outlook-panel"></div></section>' : ""}<div class="detail-activity"><h3>Outreach history</h3>${activityList(state.activities.filter((a) => a.contactId === id).sort((a, b) => b.date.localeCompare(a.date)))}</div>`;
  if (!$("#editor").open) $("#editor").showModal();
  $("#editor").scrollTop = 0;
  $("#form-fields [data-log]")?.focus();
  if (!canUseOutlook()) return;
  const company = c.business.trim().toLowerCase();
  const addresses = outlookAddresses(state.contacts
    .filter((contact) => contact.business.trim().toLowerCase() === company)
    .map((contact) => contact.email));
  closeOutlookView = mountOutlook($("#outlook-panel"), addresses, esc);
}
$("#editor-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!formMode || !canWrite() || saving) return;
  const form = e.currentTarget;
  if (!form.reportValidity()) return;
  if (formMode === "local-backup") {
    if (crmEnabled || !backupPreview) return;
    if (backupPreview.original !== localStorage.getItem(KEY)) {
      $("#form-error").textContent = "This workspace changed. Reopen the restore dialog before replacing it.";
      return;
    }
    if (await commit(backupPreview.next)) {
      backupPreview = undefined;
      $("#editor").close();
      render();
      toast("Workspace restored in this browser.");
    }
    return;
  }
  if (formMode === "outlook") {
    await saveOutlookContacts(form);
    return;
  }
  const values = Object.fromEntries(new FormData(form));
  Object.keys(values).forEach((k) => (values[k] = values[k].trim()));
  if (
    (formMode === "contact" && !values.business) ||
    (formMode === "campaign" && !values.name) ||
    (formMode === "activity" && !values.notes)
  ) {
    $("#form-error").textContent =
      "Please complete all required fields with text.";
    return;
  }
  const next = structuredClone(state);
  let newContactId;
  let message = crmEnabled ? "Record saved to the shared CRM." : "Record saved to this browser.";
  if (formMode === "contact") {
    if (!validRationale(values.whyPotential || "")) {
      $("#form-error").textContent = "Explain the potential fit in no more than two sentences (600 characters maximum).";
      return;
    }
    values.value = Number(values.value);
    if (!Number.isFinite(values.value) || values.value < 0) return;
    const record = { ...values, id: editId || crypto.randomUUID() };
    const index = next.contacts.findIndex((c) => c.id === editId);
    if (index >= 0) {
      const previous = next.contacts[index];
      const updated = { ...previous, ...record };
      if (["business", "location", "person", "email", "phone", "website", "contactUrl"]
        .some((key) => (previous[key] || "") !== (updated[key] || ""))) {
        delete updated.contactVerifiedBy;
        delete updated.contactVerifiedOn;
      }
      next.contacts[index] = updated;
    }
    else {
      next.contacts.push(record);
      newContactId = record.id;
      message = crmEnabled ? "Prospect added to the shared CRM." : "Prospect added to this browser.";
    }
  } else if (formMode === "contact-review") {
    if (!values.contactVerifiedBy || !values.contactVerifiedOn || !(values.email || values.phone || values.contactUrl)) {
      $("#form-error").textContent = "Enter a reviewer, a date, and at least one public email, phone number, or contact page.";
      return;
    }
    const contact = next.contacts.find((entry) => entry.id === editId);
    if (!contact) return;
    Object.assign(contact, values);
    newContactId = contact.id;
    message = "Public contact review recorded.";
  } else if (formMode === "campaign") {
    if (Boolean(values.approvedBy) !== Boolean(values.approvedOn)) {
      $("#form-error").textContent = "Enter both the approver and the approval date, or leave both blank.";
      return;
    }
    values.budget = Number(values.budget);
    const record = { ...values, id: editId || crypto.randomUUID() };
    const index = next.campaigns.findIndex((c) => c.id === editId);
    if (index >= 0) next.campaigns[index] = record;
    else next.campaigns.push(record);
  } else {
    const c = next.contacts.find((c) => c.id === (formMode === "activity" ? values.contactId : editId));
    if (!c) {
      $("#form-error").textContent = "Choose an existing customer lead.";
      return;
    }
    if (formMode === "activity") {
      const { date, channel, result, owner, notes } = values;
      next.activities.push({ id: crypto.randomUUID(), contactId: c.id, date, channel, result, owner, notes });
      message = crmEnabled ? "Outreach logged to the shared CRM." : "Outreach logged to this browser.";
    } else {
      message = values.followUp ? "Follow-up updated." : "Next step saved without a reminder.";
    }
    c.followUp = values.followUp;
    c.nextStep = values.nextStep;
  }
  if (!validateState(next, { validateRationale: !crmEnabled })) {
    $("#form-error").textContent =
      "The record could not be validated. Please check the fields.";
    return;
  }
  if (await commit(next)) {
    if (!newContactId) $("#editor").close();
    render();
    if (newContactId) showDetail(newContactId);
    toast(message);
  }
});
$("#editor-form").addEventListener("invalid", (e) => {
  const section = e.target.closest(".form-details");
  if (section) section.open = true;
}, true);
$("#editor-form").addEventListener("input", (e) => {
  if (e.target.name === "prospectSearch") {
    const select = e.currentTarget.elements.contactId;
    select.innerHTML = outreachContactOptions(e.target.value, select.value);
  }
});
$("#editor-form").addEventListener("change", (e) => {
  if (formMode === "local-backup" && e.target.name === "backupFile") void previewLocalBackup(e.target);
  if (formMode === "outlook") {
    if (e.target.name === "outlookFile") previewOutlookContacts(e.target);
    if (e.target.name === "outlookContact") {
      e.currentTarget.querySelector("button[type=submit]").disabled =
        !e.currentTarget.querySelector("[name=outlookContact]:checked");
    }
  }
  if (formMode === "activity" && e.target.name === "contactId") {
    const c = state.contacts.find((c) => c.id === e.target.value);
    const { owner, nextStep, followUp } = e.currentTarget.elements;
    owner.value = c?.owner || "";
    nextStep.value = c?.nextStep || "";
    followUp.value = c?.followUp || "";
  }
});
$("#close-dialog").onclick = $("#cancel-dialog").onclick = () =>
  $("#editor").close();
$("#editor").addEventListener("close", () => {
  if ($("#editor").open) return;
  closeOutlookView?.();
  closeOutlookView = undefined;
});
$("#about-demo").onclick = () => {
  formMode = "";
  $("#dialog-title").textContent = "About this prototype";
  $("#form-error").textContent = "";
  $("#editor-form .dialog-actions").classList.add("hidden");
  $("#form-fields").innerHTML =
    "<p>This is a student-built sales and marketing prototype for Wishbones Ostrich Farm. Initial marketing campaigns are illustrative. Ohio sample businesses and their linked sample outreach have been removed. California records labeled Public website research are real, uncontacted business prospects with source URLs and qualification notes. Their interest and purchasing requirements are unconfirmed.</p><p>Edits are saved only in this browser on this device. There are no shared accounts, shared database, advertising integrations, or payment records. Outlook access requires Microsoft sign-in when configured. Email history is read from Outlook and stays out of workspace backups. Clearing browser data removes saved edits.</p><p>Use <strong>Export backup</strong> in Customers &amp; leads to download a JSON copy. In another browser, choose <strong>Restore backup</strong> to transfer the records. Keep nonpublic business and customer details out of the GitHub repository. Before using live data, agree on access and confidentiality and add a secure shared backend.</p><p>Refresh the page to see saved changes. No outreach is sent when an activity is logged.</p>";
  $("#editor").showModal();
};
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.add) openForm(b.dataset.add);
  if (b.dataset.detail) showDetail(b.dataset.detail);
  if (b.dataset.log) openForm("activity", b.dataset.log);
  if (b.dataset.followUp) openForm("followup", b.dataset.followUp);
  if (b.dataset.editContact) openForm("contact", b.dataset.editContact);
  if (b.dataset.contactReview) openForm("contact-review", b.dataset.contactReview);
  if (b.dataset.editCampaign) openForm("campaign", b.dataset.editCampaign);
  if (b.id === "crm-team" && role() === "admin") openCrmTeam();
  if (b.id === "crm-sign-out") {
    lockCrm("You signed out.");
    void closeCrmSession();
    void disconnectOutlook().catch(() => {});
  }
  if (b.id === "crm-restore" || b.id === "crm-delete") await manageCrmRecords(b.id);
  if (b.hasAttribute("data-export-backup") && canExport()) {
    const blob = new Blob([JSON.stringify(state, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `wishbones-backup-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(
      "Backup exported. Store it securely; it may include contact details.",
    );
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    search = e.target.value;
    updateContacts();
  }
});
function updateContacts() {
  const matches = filteredContacts();
  $("#contact-results").innerHTML = groupedContactDirectory(matches);
  $("#contact-count").textContent = `${matches.length} leads`;
  applyReadOnly();
}
document.addEventListener("change", async (e) => {
  if (e.target.id === "search-fields") {
    searchFields = e.target.value;
    $("#search").placeholder = searchPlaceholder();
    updateContacts();
  }
  if (e.target.id === "type-filter") {
    typeFilter = e.target.value;
    updateContacts();
  }
  if (e.target.id === "product-filter") {
    productFilter = e.target.value;
    updateContacts();
  }
  if (e.target.id === "contact-review-filter") {
    contactReviewFilter = e.target.value;
    updateContacts();
  }
  if (e.target.id === "stage-filter") {
    stageFilter = e.target.value;
    updateContacts();
  }
  if (e.target.id === "follow-filter") {
    followFilter = e.target.value;
    $("#followup-results").innerHTML = followupPlanner();
    applyReadOnly();
  }
  if (e.target.dataset.stage && canWrite()) {
    const next = structuredClone(state);
    next.contacts.find((c) => c.id === e.target.dataset.stage).stage =
      e.target.value;
    if (await commit(next)) {
      render();
      toast("Sales stage updated.");
    } else render();
  }
});
window.addEventListener("hashchange", navigate);
window.addEventListener("storage", (e) => {
  if (!crmEnabled && e.key === KEY) {
    try {
      const next = JSON.parse(e.newValue);
      if (validateState(next)) {
        state = next;
        render();
        if ($("#editor").open) $("#editor").close();
        toast("Workspace updated from another tab.");
      }
    } catch {
      /* Keep the last valid state. */
    }
  }
});
function openCrmTeam() {
  closeOutlookView?.();
  formMode = "";
  $("#dialog-title").textContent = "Team access";
  $("#form-error").textContent = "";
  $("#editor-form .dialog-actions").classList.add("hidden");
  $("#editor").showModal();
  const container = document.createElement("div");
  $("#form-fields").replaceChildren(container);
  renderCrmTeam(container, workspace, esc, async (email, memberRole, active) => {
    const epoch = workspaceEpoch;
    const snapshot = await saveCrmMember(email, memberRole, active);
    if (epoch !== workspaceEpoch) throw new Error("Sign in again to manage team access.");
    applyCrmSnapshot(snapshot);
    render();
    return workspace;
  });
}

async function manageCrmRecords(action) {
  if (role() !== "admin" || saving) return;
  const error = $("#form-error");
  const epoch = workspaceEpoch;
  error.textContent = "";
  let next = { version: 1, contacts: [], campaigns: [], activities: [] };
  if (action === "crm-delete") {
    if ($("#crm-delete-confirmation").value !== "DELETE") {
      error.textContent = "Type DELETE to confirm that you want to clear the CRM records.";
      return;
    }
  } else {
    if (state.contacts.length || state.campaigns.length || state.activities.length) {
      error.textContent = "Restore is available only when the shared workspace is empty.";
      return;
    }
    try {
      const file = $("#crm-backup-file").files[0];
      next = JSON.parse(await file.text());
      if (!validateState(next)) throw new Error("Invalid backup");
    } catch {
      error.textContent = "Choose a valid Wishbones JSON backup.";
      return;
    }
  }
  if (epoch !== workspaceEpoch || !error.isConnected || !$("#editor").open) return;
  if (await commit(next)) {
    $("#editor").close();
    render();
    toast(action === "crm-delete" ? "CRM records cleared." : "Workspace backup restored.");
  }
}

if (crmEnabled) {
  if (!hasCrmSession()) lockCrm();
  else void loadCrm();
  setInterval(() => {
    if (workspace && !saving && !document.hidden) void loadCrm(false);
  }, 15000);
} else {
  // Do not write over storage that could not be read or validated.
  if (!storageError) {
    const populated = addCaliforniaProspects(state);
    if (populated !== state) void commit(populated);
  }
  navigate();
  if (storageError) toast(
    "Saved data could not be loaded. Showing the initial workspace; existing storage has not been changed.",
  );
}
