function csvRows(text) {
  const rows = [];
  let row = [];
  const cell = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\r|\n|$)/y;
  while (cell.lastIndex < text.length) {
    const match = cell.exec(text);
    if (!match) throw new Error("This CSV could not be read. Export the contacts again from Outlook.");
    const [, quoted, plain, separator] = match;
    row.push(quoted === undefined ? plain : quoted.replaceAll('""', '"'));
    if (separator !== ",") {
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
    }
  }
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

export function outlookLeads(csv) {
  const [headers = [], ...rows] = csvRows(csv.replace(/^\uFEFF/, ""));
  const columns = headers.map((header) => header.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const companyColumns = ["company", "companyname", "organization", "organizationname"];
  if (!companyColumns.some((name) => columns.includes(name))) {
    throw new Error("This CSV needs a Company column. Use an English-language Outlook contacts export.");
  }
  const leads = [];
  let missingCompany = 0;
  for (const row of rows) {
    const get = (...names) => names
      .map((name) => row[columns.indexOf(name)]?.trim())
      .find(Boolean) || "";
    const business = get(...companyColumns);
    if (!business) {
      missingCompany++;
      continue;
    }
    const person = get("fullname", "displayname") ||
      ["firstname", "middlename", "lastname"].map((name) => get(name)).filter(Boolean).join(" ");
    const city = get("businesscity", "workcity");
    const region = get("businessstate", "businessstateprovince", "workstate");
    leads.push({
      business,
      person,
      email: get("emailaddress", "email", "email2address", "email3address"),
      phone: get("businessphone", "workphone", "mobilephone"),
      location: [city, region].filter(Boolean).join(", "),
      type: "Uncategorized",
      owner: "",
      product: "Other",
      stage: "New",
      value: 0,
      campaignId: "",
      source: "Outlook contacts",
      nextStep: "",
      followUp: "",
      notes: "",
    });
  }
  return { leads, missingCompany };
}

export function newOutlookLeads(leads, contacts) {
  function nameKey(contact) {
    const person = contact.person.trim().toLowerCase();
    if (!person && contact.email.trim()) return "";
    return JSON.stringify([contact.business.trim().toLowerCase(), person]);
  }
  const names = new Set(contacts.map(nameKey));
  const emails = new Set(contacts.map((contact) => contact.email.trim().toLowerCase()));
  return leads.filter((lead) => {
    const name = nameKey(lead);
    const email = lead.email.toLowerCase();
    if ((name && names.has(name)) || (email && emails.has(email))) return false;
    if (name) names.add(name);
    if (email) emails.add(email);
    return true;
  });
}
