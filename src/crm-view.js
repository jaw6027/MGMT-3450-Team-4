import { requestCrmCode, verifyCrmCode } from "./crm-client.js";

export const crmRoles = {
  admin: "Admin",
  manager: "Manager",
  rep: "Sales representative",
  viewer: "Viewer",
};

export function renderCrmSignIn(container, onSignIn, message = "") {
  container.innerHTML = `
    <section class="panel crm-sign-in">
      <div class="panel-head"><h1>Sign in to Wishbones</h1></div>
      <div class="panel-body">
        <p>Use the email address Jessica invited to the CRM.</p>
        <form id="crm-sign-in">
          <label class="field">Email address <input type="email" name="email" autocomplete="email" required></label>
          <label class="field" data-crm-code hidden>Sign-in code
            <input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" disabled>
          </label>
          <div class="detail-actions crm-form-actions">
            <button class="button" type="submit">Send sign-in code</button>
            <button class="button secondary" type="button" data-crm-restart hidden>Use another email</button>
          </div>
          <p role="status" aria-live="polite" data-crm-sign-in-status></p>
        </form>
      </div>
    </section>`;
  const form = container.querySelector("form");
  const email = form.elements.email;
  const code = form.elements.code;
  const status = form.querySelector("[data-crm-sign-in-status]");
  const submit = form.querySelector("button[type=submit]");
  const restart = form.querySelector("[data-crm-restart]");
  status.textContent = message;
  let sentTo = "";
  restart.addEventListener("click", () => renderCrmSignIn(container, onSignIn));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    submit.disabled = true;
    try {
      if (sentTo) {
        await verifyCrmCode(sentTo, code.value.trim());
        await onSignIn();
      } else {
        sentTo = email.value.trim().toLowerCase();
        await requestCrmCode(sentTo);
        status.textContent = "If your email is invited, check your inbox for a sign-in code.";
        email.readOnly = true;
        code.closest("label").hidden = false;
        code.disabled = false;
        code.required = true;
        submit.textContent = "Sign in";
        restart.hidden = false;
        code.focus();
      }
    } catch (error) {
      if (code.disabled) sentTo = "";
      status.textContent = code.disabled ? error.message : "We couldn’t verify that code. Check it or request another.";
    } finally {
      submit.disabled = false;
    }
  });
}

export function renderCrmTeam(container, workspace, escape, changeMember) {
  const roleOptions = (role) => Object.entries(crmRoles)
    .map(([value, label]) => `<option value="${value}" ${role === value ? "selected" : ""}>${label}</option>`).join("");
  container.innerHTML = `
    <div id="crm-invite" class="crm-team-form">
      <label class="field">Invite by email <input type="email" name="email" required></label>
      <label class="field">Access level <select name="role">${roleOptions("viewer")}</select></label>
      <button class="button" type="button" data-crm-invite-submit>Invite</button>
    </div>
    <p class="help-text" role="status" data-crm-team-status></p>
    <div data-crm-invite-draft></div>
    <div class="table-wrap"><table>
      <thead><tr><th>Email</th><th>Role</th><th>Access</th><th>Actions</th></tr></thead>
      <tbody>${workspace.team.map((member) => `
        <tr><td>${escape(member.email)}</td>
        <td>${member.email === workspace.email ? crmRoles[member.role] : `
          <select aria-label="Role for ${escape(member.email)}" data-crm-role="${escape(member.email)}">
            ${roleOptions(member.role)}
          </select>`}</td>
        <td>${member.active ? "Invited" : "Revoked"}</td>
        <td>${member.email === workspace.email ? "Your account" : `
          <button class="row-action" type="button" data-crm-toggle="${escape(member.email)}">
            ${member.active ? "Revoke access" : "Reinstate invitation"}</button>`}</td></tr>`).join("")}</tbody>
    </table></div>`;
  const status = container.querySelector("[data-crm-team-status]");
  async function update(email, role, active, announceInvite = false) {
    const controls = [...container.querySelectorAll("button, select")];
    controls.forEach((element) => { element.disabled = true; });
    try {
      const nextWorkspace = await changeMember(email, role, active);
      if (!container.isConnected) return;
      renderCrmTeam(container, nextWorkspace, escape, changeMember);
      const nextStatus = container.querySelector("[data-crm-team-status]");
      if (announceInvite) {
        const draft = document.createElement("a");
        const link = new URL(location.pathname, location.origin).href;
        draft.href = `mailto:${encodeURIComponent(email)}?subject=Wishbones%20CRM%20invitation&body=${encodeURIComponent(
          `You’ve been invited to the Wishbones CRM. Open ${link} and sign in with ${email} using the code sent to your inbox.`,
        )}`;
        draft.textContent = "Open invitation email";
        container.querySelector("[data-crm-invite-draft]").replaceChildren(draft);
        nextStatus.textContent = `${email} is invited. Open the invitation email to send them the dashboard link.`;
      } else {
        nextStatus.textContent = "Team access updated.";
      }
    } catch (error) {
      status.textContent = error.message;
      controls.forEach((element) => { element.disabled = false; });
    }
  }
  const form = container.querySelector("#crm-invite");
  form.querySelector("[data-crm-invite-submit]").addEventListener("click", () => {
    const field = form.querySelector("[name=email]");
    if (!field.reportValidity()) return;
    const email = field.value.trim().toLowerCase();
    if (workspace.team.some((member) => member.email === email)) {
      status.textContent = "This email is already listed. Update their role or reinstate access below.";
      return;
    }
    update(email, form.querySelector("[name=role]").value, true, true);
  });
  container.onchange = (event) => {
    const email = event.target.dataset.crmRole;
    if (!email) return;
    const member = workspace.team.find((entry) => entry.email === email);
    update(email, event.target.value, member.active);
  };
  container.onclick = (event) => {
    const email = event.target.closest("button")?.dataset.crmToggle;
    if (!email) return;
    const member = workspace.team.find((entry) => entry.email === email);
    update(email, member.role, !member.active);
  };
}
