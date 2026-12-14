import { crmProjectUrl, crmPublishableKey } from "./crm-config.js";

export const crmEnabled = Boolean(crmProjectUrl || crmPublishableKey);
const crmConfigured = /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(crmProjectUrl)
  && /^sb_publishable_[a-z0-9_-]+$/i.test(crmPublishableKey);
const sessionKey = `wishbones.crm.v1:${crmProjectUrl}`;
let session;
let refreshing;

if (crmConfigured) {
  try {
    session = JSON.parse(sessionStorage.getItem(sessionKey));
  } catch {
    session = null;
  }
}

function setSession(value) {
  session = value;
  try {
    if (session) sessionStorage.setItem(sessionKey, JSON.stringify(session));
    else sessionStorage.removeItem(sessionKey);
  } catch {
    // The current page can still use the session in memory.
  }
}

async function request(path, { body, token } = {}) {
  if (!crmConfigured) throw new Error("The shared CRM needs its public Supabase URL and publishable key.");
  const headers = { apikey: crmPublishableKey };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(new URL(path, crmProjectUrl), {
    method: "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    redirect: "error",
  });
  const result = response.status === 204 ? null : await response.json();
  if (!response.ok) {
    const error = new Error(result?.message || result?.msg || "The shared workspace could not be reached.");
    error.code = result?.code;
    error.status = response.status;
    throw error;
  }
  return result;
}

export function hasCrmSession() {
  return Boolean(session?.access_token && session?.refresh_token);
}

export async function requestCrmCode(email) {
  try {
    await request("/auth/v1/otp", { body: { email, create_user: true } });
  } catch (error) {
    if (error.status !== 400 && error.status !== 500) throw error;
    // Supabase returns signup errors for uninvited addresses. Keep that response private.
  }
}

export async function verifyCrmCode(email, token) {
  setSession(await request("/auth/v1/verify", { body: { email, token, type: "email" } }));
}

async function accessToken() {
  if (!hasCrmSession()) throw Object.assign(new Error("Sign in to open the shared workspace."), { status: 401 });
  if (Number(session.expires_at) * 1000 > Date.now() + 60_000) return session.access_token;
  if (!refreshing) {
    const prior = session;
    refreshing = request("/auth/v1/token?grant_type=refresh_token", { body: { refresh_token: prior.refresh_token } })
      .then((value) => {
        if (session === prior) setSession(value);
        return session?.access_token;
      }).catch((error) => {
        if (session === prior && [400, 401, 403].includes(error.status)) setSession(null);
        throw error;
      }).finally(() => { refreshing = undefined; });
  }
  return refreshing;
}

export async function closeCrmSession() {
  const token = session?.access_token;
  setSession(null);
  if (token) await request("/auth/v1/logout?scope=local", { token }).catch(() => {});
}

async function rpc(name, body = {}) {
  return request(`/rest/v1/rpc/${name}`, { body, token: await accessToken() });
}
export const crmSnapshot = () => rpc("crm_snapshot");
export const saveCrm = (state, revision) => rpc("crm_save", {
  next_data: state, expected_revision: revision,
});
export const saveCrmMember = (email, role, active) => rpc("crm_manage_member", {
  target_email: email, target_role: role, enabled: active,
});
