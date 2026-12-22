// main.tsx
import { http as http2, settings as settings4, ui as ui8 } from "swarm";

// cli.ts
import { cliCommand, defineCli, PluginCliError } from "swarm";

// coolify.ts
var CoolifyError = class extends Error {
  constructor(message2, status) {
    super(message2);
    this.status = status;
  }
  status;
};
function baseOf(url) {
  let u = url.trim().replace(/\/+$/, "");
  if (u && !/^https?:\/\//i.test(u)) u = "https://" + u;
  return u.replace(/\/api(\/v1)?$/, "");
}
function urlProblem(url) {
  const u = baseOf(url);
  if (!u) return "Give Coolify's URL: the address you open its dashboard at.";
  try {
    new URL(u);
  } catch {
    return `${url.trim()} isn't a URL.`;
  }
  return "";
}
function describe(status, body) {
  let said2 = "";
  try {
    const j = JSON.parse(body);
    said2 = j.message || j.error || "";
  } catch {
  }
  if (status === 401) return "Coolify refused the token. Make one under Keys & Tokens, API tokens.";
  if (status === 403) return said2 ? `Coolify refused: ${said2}` : "The token may not do that: give it the permission in Coolify's Keys & Tokens.";
  if (status === 404 && !said2) return "Coolify has no such thing, or the URL isn't Coolify's.";
  if (said2) return said2;
  return `Coolify answered ${status}.`;
}
async function request(conn2, method, path, query, json2) {
  const qs = Object.entries(query ?? {}).filter(([, v]) => v !== void 0).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join("&");
  const url = `${baseOf(conn2.url)}/api/v1${path}${qs ? "?" + qs : ""}`;
  let res;
  try {
    const headers = { Authorization: `Bearer ${conn2.token}`, Accept: "application/json" };
    if (json2 !== void 0) headers["Content-Type"] = "application/json";
    res = await fetch(url, { method, headers, body: json2 === void 0 ? void 0 : JSON.stringify(json2) });
  } catch (e) {
    throw new CoolifyError(`Couldn't reach ${baseOf(conn2.url)}: ${e instanceof Error ? e.message : e}`, 0);
  }
  const body = await res.text();
  if (!res.ok) throw new CoolifyError(describe(res.status, body), res.status);
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}
async function act(conn2, path, query) {
  try {
    return await request(conn2, "POST", path, query);
  } catch (e) {
    if (e instanceof CoolifyError && e.status === 405) return request(conn2, "GET", path, query);
    throw e;
  }
}
async function version(conn2) {
  const v = await request(conn2, "GET", "/version");
  return String(v).trim();
}
var resources = (conn2) => request(conn2, "GET", "/resources");
async function places(conn2) {
  const out = /* @__PURE__ */ new Map();
  const projects = await request(conn2, "GET", "/projects");
  const each = await Promise.all(
    projects.map((p) => request(conn2, "GET", `/projects/${encodeURIComponent(p.uuid)}`).catch(() => ({ environments: [] })))
  );
  projects.forEach((p, i) => {
    for (const env of each[i]?.environments ?? []) out.set(env.id, { project: p.name, projectUuid: p.uuid, environment: env.name, environmentUuid: env.uuid });
  });
  return out;
}
async function deployments(conn2, app, take = 10) {
  const r = await request(conn2, "GET", `/deployments/applications/${encodeURIComponent(app)}`, { skip: 0, take });
  return Array.isArray(r) ? r : r.deployments ?? [];
}
var deployment = (conn2, uuid) => request(conn2, "GET", `/deployments/${encodeURIComponent(uuid)}`);
async function deploy(conn2, uuid, force = false) {
  const r = await act(conn2, "/deploy", { uuid, force });
  const d = r.deployments?.find((x) => x.resource_uuid === uuid) ?? r.deployments?.[0];
  return { message: d?.message ?? r.message ?? "Deployment queued.", deployment: d?.deployment_uuid || void 0 };
}
async function action(conn2, kind, uuid, what) {
  const r = await act(conn2, `/${kind}/${encodeURIComponent(uuid)}/${what}`);
  return { message: r.message ?? "Done.", deployment: r.deployment_uuid || void 0 };
}
async function logs(conn2, kind, uuid, lines = 200) {
  const r = await request(conn2, "GET", `/${kind}/${encodeURIComponent(uuid)}/logs`, { lines });
  return r.logs ?? "";
}
var cancel = (conn2, uuid) => request(conn2, "POST", `/deployments/${encodeURIComponent(uuid)}/cancel`);
function kindOf(type) {
  if (type === "application") return "applications";
  if (type === "service") return "services";
  return "databases";
}
function typeLabel(type) {
  if (type === "application") return "Application";
  if (type === "service") return "Service";
  const engine = type.replace(/^standalone-/, "");
  const names = { postgresql: "PostgreSQL", mysql: "MySQL", mariadb: "MariaDB", mongodb: "MongoDB", redis: "Redis", keydb: "KeyDB", dragonfly: "Dragonfly", clickhouse: "ClickHouse" };
  return names[engine] ?? engine.charAt(0).toUpperCase() + engine.slice(1);
}
function statusOf(status) {
  const [state2 = "", health = ""] = (status || "").toLowerCase().split(/[:(]/);
  if (state2.startsWith("running")) {
    if (health.startsWith("unhealthy")) return { label: "Unhealthy", tone: "amber", running: true };
    return { label: "Running", tone: "green", running: true };
  }
  if (state2.startsWith("restarting")) return { label: "Restarting", tone: "amber", running: true };
  if (state2.startsWith("starting")) return { label: "Starting", tone: "amber", running: true };
  if (state2.startsWith("degraded")) return { label: "Degraded", tone: "amber", running: true };
  if (state2.startsWith("exited") || state2.startsWith("stopped")) return { label: "Stopped", tone: "muted", running: false };
  if (!state2) return { label: "Unknown", tone: "muted", running: false };
  return { label: state2.charAt(0).toUpperCase() + state2.slice(1), tone: "muted", running: false };
}
var deploying = (d) => d.status === "queued" || d.status === "in_progress";
function news(status, last, deployingNow2) {
  if (deployingNow2 || last?.status === "failed") return true;
  const s = statusOf(status);
  return s.tone !== "green" && s.label !== "Unknown";
}
function deploymentStatus(status) {
  switch (status) {
    case "finished":
      return { label: "Finished", tone: "green" };
    case "failed":
      return { label: "Failed", tone: "red" };
    case "in_progress":
      return { label: "In progress", tone: "accent" };
    case "queued":
      return { label: "Queued", tone: "muted" };
    case "cancelled-by-user":
      return { label: "Cancelled", tone: "muted" };
    default:
      return { label: status, tone: "muted" };
  }
}
function logLines(logs2) {
  if (!logs2) return [];
  let rows;
  try {
    rows = JSON.parse(logs2);
  } catch {
    return logs2.split("\n").map((output) => ({ output, stderr: false }));
  }
  if (!Array.isArray(rows)) return [];
  return rows.filter((r) => !r.hidden && r.output).map((r) => ({ output: String(r.output).replace(/\s+$/, ""), stderr: r.type === "stderr", at: r.timestamp }));
}
function domains(fqdn) {
  return (fqdn ?? "").split(",").map((d) => d.trim()).filter(Boolean);
}
function dashboardUrl(conn2, r, place) {
  const base = baseOf(conn2.url);
  if (!place?.environmentUuid) return base;
  const seg = r.type === "application" ? "application" : r.type === "service" ? "service" : "database";
  return `${base}/project/${place.projectUuid}/environment/${place.environmentUuid}/${seg}/${r.uuid}`;
}
function find(list2, what, places2) {
  const w = what.trim().toLowerCase();
  const byUuid = list2.find((r) => r.uuid === what.trim());
  if (byUuid) return byUuid;
  const where2 = (r) => r.environment_id !== void 0 ? places2?.get(r.environment_id) : void 0;
  const names = (r) => [r.name.toLowerCase(), displayName(r).toLowerCase()];
  const slash = w.split("/");
  let pool = list2;
  let name = w;
  if (slash.length > 1 && places2) {
    name = slash[slash.length - 1];
    const project = slash[0];
    const env = slash.length > 2 ? slash[1] : "";
    pool = list2.filter((r) => {
      const p = where2(r);
      return p && p.project.toLowerCase() === project && (!env || p.environment.toLowerCase() === env);
    });
  }
  const exact = pool.filter((r) => names(r).includes(name));
  if (exact.length === 1) return exact[0];
  const near = exact.length ? exact : pool.filter((r) => names(r).some((n) => n.includes(name)));
  if (near.length === 1) return near[0];
  if (near.length === 0) throw new CoolifyError(`No resource is called ${what}. swarm coolify list shows them.`, 404);
  const label = (r) => {
    const p = where2(r);
    return `${p ? p.project + "/" : ""}${displayName(r)} (${r.uuid})`;
  };
  throw new CoolifyError(`${what} could be ${near.map(label).join(", ")}: give Project/name or the uuid.`, 400);
}
function parseTime(t) {
  if (!t) return NaN;
  let s = t.trim().replace(" ", "T").replace(/(\.\d{3})\d+/, "$1");
  if (!/(Z|[+-]\d\d:?\d\d)$/.test(s)) s += "Z";
  return Date.parse(s);
}
function ago(iso, now = Date.now()) {
  if (!iso) return "";
  const t = parseTime(iso);
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1e3));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}
function took(d, now = Date.now()) {
  const a = parseTime(d.created_at);
  const b = deploying(d) ? now : parseTime(d.updated_at);
  if (Number.isNaN(a) || Number.isNaN(b)) return "";
  const s = Math.max(0, Math.round((b - a) / 1e3));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor(s % 3600 / 60)}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor(s % 86400 / 3600)}h`;
}
async function mcpState(conn2) {
  let res;
  try {
    res = await fetch(`${baseOf(conn2.url)}/mcp`, {
      method: "POST",
      headers: { Authorization: `Bearer ${conn2.token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "swarm-coolify", version: "1.0.0" } } })
    });
  } catch (e) {
    return `Couldn't reach ${baseOf(conn2.url)}: ${e instanceof Error ? e.message : e}`;
  }
  await res.text();
  if (res.ok) return "on";
  if (res.status === 404) return "off";
  if (res.status === 401) return "Coolify refused the token.";
  if (res.status === 403) return "Coolify's MCP server is off for this team, or for the address Swarm calls from (Settings, Advanced, allowed IPs).";
  return `Coolify's MCP server answered ${res.status}.`;
}
var enableMcp = (conn2) => request(conn2, "POST", "/mcp/enable");
var MCP_IN = ["content-type", "accept", "mcp-session-id", "mcp-protocol-version", "last-event-id"];
var MCP_OUT = ["content-type", "mcp-session-id", "mcp-protocol-version", "www-authenticate"];
async function forwardMcp(conn2, req) {
  const lower = {};
  for (const [k, v] of Object.entries(req.headers)) lower[k.toLowerCase()] = v;
  const headers = { Authorization: `Bearer ${conn2.token}` };
  for (const h of MCP_IN) if (lower[h]) headers[h] = lower[h];
  let res;
  try {
    res = await fetch(`${baseOf(conn2.url)}/mcp`, { method: req.method, headers, body: req.method === "GET" || req.method === "DELETE" ? void 0 : req.body ?? "" });
  } catch (e) {
    return { status: 502, headers: { "content-type": "application/json" }, body: JSON.stringify({ error: `Couldn't reach ${baseOf(conn2.url)}: ${e instanceof Error ? e.message : e}` }) };
  }
  const out = {};
  for (const h of MCP_OUT) {
    const v = res.headers.get(h);
    if (v) out[h] = v;
  }
  return { status: res.status, headers: out, body: await res.text() };
}
async function running(conn2) {
  const r = await request(conn2, "GET", "/deployments");
  return Array.isArray(r) ? r : Object.values(r ?? {});
}
var servers = (conn2) => request(conn2, "GET", "/servers");
var serverResources = (conn2, uuid) => request(conn2, "GET", `/servers/${encodeURIComponent(uuid)}/resources`);
var envs = (conn2, kind, uuid) => request(conn2, "GET", `/${kind}/${encodeURIComponent(uuid)}/envs`);
async function rollbackImages(conn2, app) {
  const r = await request(conn2, "GET", `/applications/${encodeURIComponent(app)}/rollback-images`);
  return Array.isArray(r) ? r : r.images ?? [];
}
async function rollback(conn2, app, tag) {
  const r = await request(conn2, "POST", `/applications/${encodeURIComponent(app)}/rollback`, void 0, { commit: tag });
  return { message: r.message ?? "Rollback queued.", deployment: r.deployment_uuid || void 0 };
}
var sameCommit = (commit, tag) => !!commit && commit !== "HEAD" && (commit.startsWith(tag) || tag.startsWith(commit));
function displayName(r) {
  return r.name.endsWith("-" + r.uuid) ? r.name.slice(0, -r.uuid.length - 1) : r.name;
}
var SECRET = /password|secret|token|private_key|webhook|docker_compose|dockerfile$|custom_labels|custom_nginx|internal_db_url|external_db_url|_url$/i;
function withoutSecrets(r) {
  const out = {};
  for (const [k, v] of Object.entries(r)) if (!SECRET.test(k) || k === "fqdn") out[k] = v;
  return out;
}
function repoPath(url) {
  let u = (url ?? "").trim();
  if (!u) return "";
  u = u.replace(/\.git$/, "").replace(/\/+$/, "");
  const scp = /^[^@/\s]+@[^:/\s]+:(.+)$/.exec(u);
  if (scp) return scp[1].toLowerCase();
  const web = /^[a-z+]+:\/\/[^/]+\/(.+)$/i.exec(u);
  if (web) return web[1].toLowerCase();
  return u.toLowerCase();
}
function sourcesOf(r) {
  if (r.type !== "application") return {};
  if (r.build_pack === "dockerimage") {
    const img = (r.docker_registry_image_name ?? "").replace(/:[^/]*$/, "");
    const parts = img.split("/");
    const path = parts.length > 1 && /[.:]/.test(parts[0]) ? parts.slice(1).join("/") : img;
    return { image: path.toLowerCase() };
  }
  return { repo: repoPath(r.git_repository) || void 0 };
}
function builtFrom(r, path) {
  if (!path) return false;
  const s = sourcesOf(r);
  if (s.repo) return s.repo === path || s.repo.endsWith("/" + path) || path.endsWith("/" + s.repo);
  if (s.image) return s.image === path || s.image.startsWith(path + "/");
  return false;
}
function trouble(status) {
  const s = statusOf(status);
  return s.tone === "amber" || s.tone === "red" ? 2 : s.running ? 0 : 1;
}
function envBody(kind, v) {
  const out = { key: v.key, value: v.value };
  for (const k of ["is_literal", "is_multiline", "is_shown_once"]) if (v[k] !== void 0) out[k] = v[k];
  if (kind === "applications") {
    for (const k of ["is_buildtime", "is_runtime", "is_preview"]) if (v[k] !== void 0) out[k] = v[k];
    if (v.comment) out.comment = v.comment;
  }
  return out;
}
var envsPath = (kind, uuid) => `/${kind}/${encodeURIComponent(uuid)}/envs`;
var createEnv = (conn2, kind, uuid, v) => request(conn2, "POST", envsPath(kind, uuid), void 0, envBody(kind, v));
var updateEnv = (conn2, kind, uuid, v) => request(conn2, "PATCH", envsPath(kind, uuid), void 0, envBody(kind, v));
var deleteEnv = (conn2, kind, uuid, env) => request(conn2, "DELETE", `${envsPath(kind, uuid)}/${encodeURIComponent(env)}`);
var bulkEnvs = (conn2, kind, uuid, vs) => request(conn2, "PATCH", `${envsPath(kind, uuid)}/bulk`, void 0, { data: vs.map((v) => envBody(kind, v)) });
async function saveEnv(conn2, kind, uuid, v, was) {
  if (was && was.key === v.key) {
    await updateEnv(conn2, kind, uuid, v);
    return;
  }
  await createEnv(conn2, kind, uuid, v);
  if (was?.uuid) await deleteEnv(conn2, kind, uuid, was.uuid);
}
function envKeyProblem(key) {
  if (!key.trim()) return "Give it a name.";
  if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key.trim())) return "A name is letters, digits and underscores, and doesn't start with a digit.";
  return "";
}
function parseDotenv(text) {
  const out = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    let value = m[2];
    const q = value[0];
    if (q === '"' || q === "'" || q === "`") {
      let body = value.slice(1);
      while (!new RegExp(`(^|[^\\\\])${q}\\s*(#.*)?$`).test(body) && i + 1 < lines.length) body += "\n" + lines[++i];
      body = body.replace(new RegExp(`${q}\\s*(#.*)?$`), "");
      value = q === '"' ? body.replace(/\\n/g, "\n").replace(/\\"/g, '"') : body;
    } else value = value.replace(/\s+#.*$/, "").trim();
    const at = out.findIndex((v) => v.key === m[1]);
    if (at >= 0) out.splice(at, 1);
    out.push({ key: m[1], value });
  }
  return out;
}
function toDotenv(vars) {
  const quote = (v) => /^[A-Za-z0-9_./:@+-]*$/.test(v) ? v : `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;
  return vars.map((v) => `${v.key}=${quote(v.value)}`).join("\n") + "\n";
}
function mcpMessage(body) {
  try {
    return JSON.parse(body);
  } catch {
    for (const line2 of body.split("\n")) {
      if (!line2.startsWith("data:")) continue;
      try {
        return JSON.parse(line2.slice(5));
      } catch {
      }
    }
  }
  return null;
}
async function mcpTools(conn2) {
  const ask2 = (body, session2) => forwardMcp(conn2, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...session2 ? { "mcp-session-id": session2, "mcp-protocol-version": "2025-06-18" } : {} }, body: JSON.stringify(body) });
  const init = await ask2({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "swarm-coolify", version: "1.0.0" } } });
  if (init.status !== 200) return null;
  const session = init.headers["mcp-session-id"];
  await ask2({ jsonrpc: "2.0", method: "notifications/initialized" }, session);
  const list2 = await ask2({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }, session);
  const tools = mcpMessage(list2.body)?.result?.tools;
  return tools ? tools.map((t) => t.name) : null;
}
async function abilities(conn2, list2) {
  const out = { read: true, deploy: null, write: null, sensitive: null };
  const tools = await mcpTools(conn2).catch(() => null);
  if (tools) {
    out.deploy = tools.includes("deploy") || tools.includes("control");
    out.write = tools.some((t) => t.startsWith("manage_") || t.startsWith("create_"));
    out.sensitive = tools.includes("get_env_values");
    return out;
  }
  const app = list2.find((r) => r.type === "application");
  if (app) {
    try {
      const vars = await envs(conn2, "applications", app.uuid);
      if (vars.length) out.sensitive = vars.some((v) => v.value != null || v.real_value != null);
    } catch {
    }
    if (out.sensitive === null) {
      try {
        await logs(conn2, "applications", app.uuid, 1);
        out.sensitive = true;
      } catch (e) {
        if (e instanceof CoolifyError && (e.status === 403 || e.status === 401)) out.sensitive = false;
      }
    }
  }
  return out;
}
function logText(text, max = 3e4) {
  let t = text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r(?!\n)/g, "\n").replace(/\s+$/, "");
  if (t.length > max) {
    t = t.slice(t.length - max);
    const nl = t.indexOf("\n");
    if (nl >= 0) t = t.slice(nl + 1);
  }
  return t;
}

// store.ts
import { call, settings, ui } from "swarm";
var PAGE = "coolify";
var STALE = 3e4;
var POLL = { busy: 3e3, idle: 2e4 };
function conn() {
  const url = String(settings.get("url") ?? "").trim();
  const token2 = String(settings.get("token") ?? "").trim();
  return url && token2 ? { url, token: token2 } : null;
}
var message = (e) => e instanceof Error ? e.message : String(e);
var state = {
  list: void 0,
  places: /* @__PURE__ */ new Map(),
  err: "",
  reading: false,
  at: 0,
  opened: /* @__PURE__ */ new Map(),
  /** Deployments queued or in progress, by uuid, as Coolify last said. */
  live: /* @__PURE__ */ new Map(),
  /** Deployments started here: they're asked after at once, before Coolify lists them as running. */
  started: /* @__PURE__ */ new Map(),
  /** Each application's last deployments, newest first, as the overview and the threads show them. */
  recent: /* @__PURE__ */ new Map(),
  recentAt: 0,
  recentReading: false,
  servers: void 0,
  serversErr: "",
  serversAt: 0,
  serverRes: /* @__PURE__ */ new Map(),
  /** Swarm's projects, and when they were read. */
  projects: [],
  projectsAt: 0,
  /** Each thread's project, as Swarm said. */
  threads: /* @__PURE__ */ new Map(),
  threadsAt: 0
};
var looking = ui.store({ search: "", shown: "", panes: /* @__PURE__ */ new Map(), liveTimer: void 0, liveFor: "" }, { window: true, shallow: true });
var placeOf = (r) => r.environment_id !== void 0 ? state.places.get(r.environment_id) : void 0;
var resource = (uuid) => state.list?.find((r) => r.uuid === uuid);
var apps = () => (state.list ?? []).filter((r) => r.type === "application");
async function readList() {
  const c = conn();
  if (!c || state.reading) return;
  state.reading = true;
  state.at = Date.now();
  try {
    const [list2, places2] = await Promise.all([resources(c), places(c).catch(() => state.places)]);
    state.list = list2;
    state.places = places2;
    state.err = "";
  } catch (e) {
    state.err = message(e);
  }
  state.reading = false;
  syncNav();
  ui.update();
  if (state.list && Date.now() - state.recentAt > STALE) void readRecent();
  if (Date.now() - state.projectsAt > 5 * 6e4) void readProjects();
}
function fresh() {
  if (!conn()) return;
  if (!state.reading && (!state.list || Date.now() - state.at > STALE)) void readList();
}
async function readRecent() {
  const c = conn();
  if (!c || state.recentReading) return;
  state.recentReading = true;
  state.recentAt = Date.now();
  const queue = apps().map((r) => r.uuid);
  const work = async () => {
    for (let uuid = queue.shift(); uuid; uuid = queue.shift()) {
      try {
        state.recent.set(uuid, await deployments(c, uuid, 5));
      } catch {
      }
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  state.recentReading = false;
  ui.update();
}
function allRecent() {
  const out = [];
  for (const [app, deps] of state.recent) for (const d of deps) out.push({ ...d, app });
  for (const [uuid, d] of state.live) if (!out.some((x) => x.deployment_uuid === uuid)) out.push({ ...d, app: appOfDeployment(d) });
  return out.sort((a, b) => (parseTime(b.created_at) || 0) - (parseTime(a.created_at) || 0));
}
function appOfDeployment(d) {
  if (d.application_uuid) return d.application_uuid;
  const started = state.started.get(d.deployment_uuid);
  if (started) return started;
  const byId = d.application_id !== void 0 ? apps().find((r) => r.id !== void 0 && String(r.id) === String(d.application_id)) : void 0;
  if (byId) return byId.uuid;
  const byName = apps().filter((r) => r.name === d.application_name);
  return byName.length === 1 ? byName[0].uuid : "";
}
var lastDeployment = (app) => state.recent.get(app)?.[0];
async function readServers() {
  const c = conn();
  if (!c) return;
  state.serversAt = Date.now();
  try {
    state.servers = await servers(c);
    state.serversErr = "";
  } catch (e) {
    state.serversErr = message(e);
  }
  ui.update();
}
async function readServerResources(uuid) {
  const c = conn();
  if (!c) return;
  try {
    state.serverRes.set(uuid, await serverResources(c, uuid));
  } catch (e) {
    state.serverRes.set(uuid, message(e));
  }
  ui.update();
}
function openedOf(r) {
  let o = state.opened.get(r.uuid);
  if (!o) {
    o = { depsErr: "", depsReading: false, depLogs: /* @__PURE__ */ new Map(), logsErr: "", logsReading: false, lines: 500, envsErr: "", envsReading: false, failed: "" };
    state.opened.set(r.uuid, o);
    if (r.type === "application") void readDeployments(r.uuid, o);
  }
  return o;
}
function paneOf(r) {
  let p = looking.panes.get(r.uuid);
  if (!p) {
    p = { tab: "overview", expanded: "", auto: "", failed: state.opened.get(r.uuid)?.failed ?? "", live: false, filter: "", errorsOnly: false, confirmStop: false, busy: "", actErr: "" };
    looking.panes.set(r.uuid, p);
  }
  return p;
}
async function readDeployments(app, o) {
  const c = conn();
  if (!c) return;
  o.depsReading = true;
  try {
    o.deps = await deployments(c, app, 15);
    state.recent.set(app, o.deps.slice(0, 5));
    o.depsErr = "";
    for (const d of o.deps) {
      const had = o.depLogs.get(d.deployment_uuid);
      if (had === void 0) continue;
      if (d.logs) logRead(o, d.deployment_uuid, d);
      else if (typeof had !== "string" && deploying(had)) void readLog(d.deployment_uuid, o);
    }
  } catch (e) {
    o.depsErr = message(e);
  }
  o.depsReading = false;
  ui.update();
}
function logRead(o, uuid, d) {
  o.depLogs.delete(uuid);
  o.depLogs.set(uuid, d);
  if (o.depLogs.size > 4) o.depLogs.delete(o.depLogs.keys().next().value);
}
var readingLog = /* @__PURE__ */ new Set();
async function readLog(uuid, o) {
  const c = conn();
  if (!c || readingLog.has(uuid)) return;
  readingLog.add(uuid);
  try {
    logRead(o, uuid, await deployment(c, uuid));
  } catch (e) {
    logRead(o, uuid, message(e));
  }
  readingLog.delete(uuid);
  ui.update();
}
async function readLogs(r, o) {
  const c = conn();
  if (!c || r.type === "service" || o.logsReading) return;
  o.logsReading = true;
  try {
    o.logs = await logs(c, kindOf(r.type), r.uuid, o.lines);
    o.logsErr = "";
  } catch (e) {
    o.logsErr = message(e);
  }
  o.logsReading = false;
  ui.update();
}
async function readEnvs(r, o) {
  const c = conn();
  if (!c || o.envsReading) return;
  o.envsReading = true;
  try {
    o.envs = await envs(c, kindOf(r.type), r.uuid);
    o.envsErr = "";
  } catch (e) {
    o.envsErr = message(e);
  }
  o.envsReading = false;
  ui.update();
}
async function readImages(app, o) {
  const c = conn();
  if (!c) return;
  try {
    o.images = await rollbackImages(c, app);
  } catch {
    o.images = [];
  }
  ui.update();
}
var timer;
var stopped = false;
function watch(now = false) {
  if (stopped) return;
  if (timer !== void 0) clearTimeout(timer);
  const busy = state.live.size > 0 || state.started.size > 0;
  everyWindow(() => {
    timer = setTimeout(
      () => {
        timer = void 0;
        void tick().finally(() => watch());
      },
      now ? 0 : busy ? POLL.busy : POLL.idle
    );
  });
}
var everyWindow = (fn) => typeof ui.forEveryWindow === "function" ? ui.forEveryWindow(fn) : fn();
function stopWatching() {
  stopped = true;
  if (timer !== void 0) clearTimeout(timer);
}
async function tick() {
  const c = conn();
  if (!c) return;
  let running2;
  try {
    running2 = await running(c);
  } catch {
    return;
  }
  const was = /* @__PURE__ */ new Set([...state.live.keys(), ...state.started.keys()]);
  state.live = new Map(running2.map((d) => [d.deployment_uuid, d]));
  for (const d of running2) state.started.delete(d.deployment_uuid);
  const ended = [...was].filter((uuid) => !state.live.has(uuid));
  const endedFor = /* @__PURE__ */ new Set();
  for (const uuid of ended) {
    const app = state.started.get(uuid);
    state.started.delete(uuid);
    if (app) endedFor.add(app);
    let d;
    try {
      d = await deployment(c, uuid);
    } catch {
      continue;
    }
    if (deploying(d)) {
      state.started.set(uuid, app ?? "");
      continue;
    }
    const dep = { ...d, app: app || appOfDeployment(d) };
    endedFor.add(dep.app);
    finished(dep);
  }
  for (const [uuid, o] of state.opened) {
    if (!o.deps?.some(deploying) && !deployingNow(uuid) && !endedFor.has(uuid)) continue;
    if (resource(uuid)?.type === "application") await readDeployments(uuid, o);
  }
  if (ended.length) {
    state.at = 0;
    state.recentAt = 0;
    void readList();
  }
  syncNav();
  ui.update();
}
function finished(d) {
  const r = d.app ? resource(d.app) : void 0;
  const name = r ? displayName(r) : d.application_name || "A deployment";
  const word = d.status === "finished" ? "deployed" : d.status === "failed" ? "failed to deploy" : "stopped deploying";
  ui.toast(`${name} ${word}${d.commit && d.commit !== "HEAD" ? ` ${d.commit.slice(0, 7)}` : ""}.`, d.app ? { action: d.status === "failed" ? "See why" : "Open", href: `swarm://plugin/${PAGE}/deployments/r/${d.app}` } : void 0);
  if (d.app && d.status === "failed") {
    const o = state.opened.get(d.app);
    if (o) o.failed = d.deployment_uuid;
  }
}
var deployingNow = (uuid) => [...state.started.values()].includes(uuid) || [...state.live.values()].some((d) => appOfDeployment(d) === uuid);
async function run(c, r, what) {
  const res = what === "deploy" || what === "force" ? await deploy(c, r.uuid, what === "force") : await action(c, kindOf(r.type), r.uuid, what);
  if (res.deployment) {
    state.started.set(res.deployment, r.uuid);
    watch(true);
  }
  return res;
}
async function press(r, p, what) {
  const c = conn();
  if (!c || p.busy) return;
  p.busy = typeof what === "string" ? what : "rollback";
  p.actErr = "";
  ui.update();
  try {
    let res;
    if (typeof what === "string") res = await run(c, r, what);
    else {
      res = await rollback(c, r.uuid, what.rollback);
      if (res.deployment) {
        state.started.set(res.deployment, r.uuid);
        watch(true);
      }
    }
    ui.toast(res.message);
    if (res.deployment) {
      p.expanded = res.deployment;
      p.tab = "deployments";
    }
    if (r.type === "application") void readDeployments(r.uuid, openedOf(r));
    setTimeout(() => void readList(), 2e3);
  } catch (e) {
    p.actErr = message(e);
  }
  p.busy = "";
  ui.update();
}
async function cancelDeployment(d, p) {
  const c = conn();
  if (!c) return;
  try {
    ui.toast((await cancel(c, d.deployment_uuid)).message ?? "Cancelled.");
  } catch (e) {
    p.actErr = message(e);
  }
  watch(true);
}
async function readProjects() {
  state.projectsAt = Date.now();
  try {
    const ps = await call("Projects", {});
    const out = [];
    await Promise.all(
      ps.filter((p) => !p.noGit).map(async (p) => {
        let repo = "";
        try {
          repo = repoPath((await call("Repo", { project: p.id })).Origin);
        } catch {
        }
        out.push({ id: p.id, name: p.title || p.name, path: p.path, repo });
      })
    );
    state.projects = out;
    ui.update();
  } catch {
  }
}
function linkedTo(project) {
  const p = state.projects.find((x) => x.id === project);
  if (!p?.repo) return [];
  const prod = (r) => placeOf(r)?.environment === "production" ? 0 : 1;
  return apps().filter((r) => builtFrom(r, p.repo)).sort((a, b) => prod(a) - prod(b) || a.name.localeCompare(b.name));
}
var projectsOf = (r) => state.projects.filter((p) => p.repo && builtFrom(r, p.repo));
function projectAt(dir) {
  const norm = (s) => s.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const d = norm(dir);
  return state.projects.filter((p) => d === norm(p.path) || d.startsWith(norm(p.path) + "/")).sort((a, b) => b.path.length - a.path.length)[0];
}
async function threadProjectNow(thread) {
  if (!state.threads.has(thread)) {
    try {
      for (const t of await call("Threads", {})) state.threads.set(t.id, t.project);
    } catch {
    }
  }
  return state.threads.get(thread) ?? "";
}
function threadProject(thread) {
  const p = state.threads.get(thread);
  if (p === void 0 && Date.now() - state.threadsAt > 5e3) {
    state.threadsAt = Date.now();
    void call("Threads", {}).then((ts) => {
      for (const t of ts) state.threads.set(t.id, t.project);
      ui.update();
    }).catch(() => void 0);
  }
  return p ?? "";
}
function navItems() {
  const list2 = state.list ?? [];
  const unhealthy = list2.filter((r) => trouble(r.status) === 2).length;
  const projects = /* @__PURE__ */ new Map();
  for (const r of list2) {
    const p = placeOf(r);
    if (!p) continue;
    const e = projects.get(p.projectUuid) ?? { name: p.project, count: 0, bad: 0 };
    e.count++;
    if (trouble(r.status) === 2) e.bad++;
    projects.set(p.projectUuid, e);
  }
  const live = state.live.size + state.started.size;
  return [
    { id: "overview", title: "Overview", icon: "house", path: "", badge: unhealthy ? String(unhealthy) : void 0 },
    { id: "deployments", title: "Deployments", icon: "rocket", path: "deployments", badge: live ? String(live) : void 0 },
    ...[...projects].sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([uuid, p]) => ({ id: "p-" + uuid, title: p.name, icon: "folder", path: `p/${uuid}`, section: "Projects", badge: p.bad ? `${p.bad}!` : String(p.count) })),
    { id: "servers", title: "Servers", icon: "server", path: "servers", section: "Infrastructure" }
  ];
}
function syncNav() {
  try {
    ui.navItems(PAGE, conn() ? navItems() : []);
    const live = state.live.size + state.started.size;
    ui.navBadge(PAGE, live ? { text: String(live) } : null);
  } catch {
  }
}
function forget() {
  state.list = void 0;
  state.err = "";
  state.opened.clear();
  state.live.clear();
  state.started.clear();
  state.recent.clear();
  state.servers = void 0;
  state.serverRes.clear();
  syncNav();
}

// view.tsx
import { ui as ui2 } from "swarm";
import { jsx, jsxs } from "swarm/jsx-runtime";
var phone = { on: false };
var setPhone = (args) => void (phone.on = args.compact === "1");
var phoneCard = { backgroundColor: "color-mix(in srgb, text 5%, transparent)", borderRadius: "panel" };
var faint = { fontSize: "small", color: "text3", whiteSpace: "nowrap" };
var line = { flexShrink: 1, minWidth: 0, textOverflow: "ellipsis", whiteSpace: "nowrap" };
var desktopColumn = { maxWidth: 760, width: "100%", alignSelf: "center", paddingLeft: 32, paddingRight: 32 };
var phoneColumn = { width: "100%", paddingLeft: 16, paddingRight: 16 };
var columnStyle = () => phone.on ? phoneColumn : desktopColumn;
var top = { flexDirection: "row", height: 44, flexShrink: 0, alignItems: "center", gap: 6, paddingLeft: 12, paddingRight: 8 };
var heading = { fontSize: "small", fontWeight: 600, color: "text2" };
var desktopRow = { flexDirection: "row", width: "100%", gap: 10, alignItems: "center", padding: "s4 s5", hover: { backgroundColor: "hover" }, checked: { backgroundColor: "selected" }, transition: { duration: 120, colors: true } };
var phoneRow = { flexDirection: "row", width: "100%", gap: 12, alignItems: "center", minHeight: 56, padding: "10 14", active: { backgroundColor: "hover" }, checked: { backgroundColor: "selected" }, transition: { duration: 120, colors: true } };
var rowOf = () => phone.on ? phoneRow : desktopRow;
var fitted = (s) => phone.on ? { ...s, flexShrink: 1, minWidth: 0, textOverflow: "ellipsis", whiteSpace: "nowrap" } : s;
var badge = (tone, label) => /* @__PURE__ */ jsx(ui2.tag, { tone, style: { flexShrink: 0 }, children: label });
var dot = (tone, label, live = false) => /* @__PURE__ */ jsx(ui2.box, { label, style: { width: 6, height: 6, borderRadius: 3, flexShrink: 0, backgroundColor: tone === "muted" ? "text3" : tone, ...live ? { animation: { name: "pulse" } } : {} } });
function empty(icon, title, sub = "", action2) {
  return /* @__PURE__ */ jsxs(ui2.box, { style: { marginTop: "auto", marginBottom: "auto", alignSelf: "center", maxWidth: 340, padding: 16, gap: 6, alignItems: "center" }, children: [
    /* @__PURE__ */ jsx(ui2.icon, { icon, style: { width: 22, height: 22, color: "text3", marginBottom: 4 } }),
    /* @__PURE__ */ jsx(ui2.text, { style: { fontWeight: 500, textAlign: "center" }, children: title }),
    sub ? /* @__PURE__ */ jsx(ui2.text, { style: { fontSize: "small", color: "text2", textAlign: "center" }, children: sub }) : null,
    action2 ? /* @__PURE__ */ jsx(ui2.box, { style: { marginTop: 8 }, children: action2 }) : null
  ] });
}
function loading(what = "Loading…", big = false) {
  return /* @__PURE__ */ jsxs(ui2.box, { style: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", padding: big ? 48 : 20, ...big ? { flexGrow: 1 } : {} }, children: [
    /* @__PURE__ */ jsx(ui2.spinner, {}),
    /* @__PURE__ */ jsx(ui2.text, { style: { fontSize: "small", color: "text3" }, children: what })
  ] });
}
function stats(items) {
  if (phone.on) {
    const cell = (it) => /* @__PURE__ */ jsxs(ui2.box, { style: { ...phoneCard, flex: 1, minWidth: 0, padding: "12 14", gap: 2 }, children: [
      /* @__PURE__ */ jsx(ui2.text, { style: { fontSize: 20, fontWeight: 500, color: it.tone ?? "text" }, children: it.value }),
      /* @__PURE__ */ jsx(ui2.text, { style: { ...faint, ...line }, children: it.label })
    ] }, it.label);
    const rows = [];
    for (let i = 0; i < items.length; i += 2) rows.push(/* @__PURE__ */ jsx(ui2.box, { style: { flexDirection: "row", gap: 8 }, children: items.slice(i, i + 2).map(cell) }, `r${i}`));
    return /* @__PURE__ */ jsx(ui2.box, { style: { gap: 8 }, children: rows });
  }
  return /* @__PURE__ */ jsx(ui2.card, { padding: "s0", gap: "s0", style: { flexDirection: "row" }, children: items.flatMap((it, i) => [
    ...i ? [/* @__PURE__ */ jsx(ui2.box, { style: { width: 1, flexShrink: 0, alignSelf: "stretch", backgroundColor: "divider" } }, `line-${i}`)] : [],
    /* @__PURE__ */ jsxs(ui2.box, { style: { flex: 1, minWidth: 0, padding: "s4 s5", gap: 2 }, children: [
      /* @__PURE__ */ jsx(ui2.text, { style: { fontSize: 18, fontWeight: 500, color: it.tone ?? "text" }, children: it.value }),
      /* @__PURE__ */ jsx(ui2.text, { style: { ...faint, ...line }, children: it.label })
    ] }, it.label)
  ]) });
}
var bone = (width, height = 10, style) => /* @__PURE__ */ jsx(ui2.box, { style: { width, height, flexShrink: 0, borderRadius: 4, backgroundColor: "hover", animation: { name: "shimmer" }, ...style } });
function overviewBones() {
  const rows = (widths) => /* @__PURE__ */ jsx(ui2.card, { padding: "s0", gap: "s0", children: widths.map((w, i) => /* @__PURE__ */ jsxs(ui2.box, { style: { flexDirection: "row", gap: 10, alignItems: "center", padding: "s4 s5", minHeight: 51, borderTop: i ? "1px solid divider" : void 0 }, children: [
    bone(14, 14),
    /* @__PURE__ */ jsxs(ui2.box, { style: { flex: 1, minWidth: 0, gap: 7 }, children: [
      bone(`${w}%`),
      bone(`${w * 0.7}%`, 8)
    ] }),
    bone(52, 18)
  ] }, i)) });
  return /* @__PURE__ */ jsxs(ui2.box, { style: { ...columnStyle(), flexGrow: 1, minHeight: 0, overflow: "hidden", gap: 16 }, children: [
    bone("100%", 28, { marginBottom: -4 }),
    /* @__PURE__ */ jsx(ui2.card, { padding: "s0", gap: "s0", style: { flexDirection: "row" }, children: [0, 1, 2, 3].map((i) => [
      i ? /* @__PURE__ */ jsx(ui2.box, { style: { width: 1, flexShrink: 0, alignSelf: "stretch", backgroundColor: "divider" } }, `line-${i}`) : null,
      /* @__PURE__ */ jsxs(ui2.box, { style: { flex: 1, minWidth: 0, padding: "s4 s5", gap: 8 }, children: [
        bone(36, 16),
        bone(64, 8)
      ] }, i)
    ]) }),
    /* @__PURE__ */ jsxs(ui2.box, { style: { gap: 8 }, children: [
      bone(110),
      rows([34])
    ] }),
    /* @__PURE__ */ jsxs(ui2.box, { style: { gap: 8 }, children: [
      bone(130),
      rows([52, 44, 60, 38])
    ] })
  ] });
}
var refresh = (reading, run2) => /* @__PURE__ */ jsx(ui2.iconButton, { icon: "refresh", label: "Refresh", busy: reading, onClick: run2 });
var list = (items) => phone.on ? /* @__PURE__ */ jsx(ui2.box, { style: phoneCard, children: items.flatMap((row2, i) => i === 0 ? [row2] : [/* @__PURE__ */ jsx(ui2.box, { style: { height: 1, marginLeft: 14, backgroundColor: "divider" } }, `line-${i}`), row2]) }) : /* @__PURE__ */ jsx(ui2.card, { padding: "s0", gap: "s0", children: items.flatMap((row2, i) => i === 0 ? [row2] : [/* @__PURE__ */ jsx(ui2.divider, {}, `line-${i}`), row2]) });
function problem(text) {
  return /* @__PURE__ */ jsxs(ui2.box, { style: { flexDirection: "row", gap: "s4", alignItems: "flex-start", padding: "s4 s5", borderRadius: "card", backgroundColor: "redSoft" }, children: [
    /* @__PURE__ */ jsx(ui2.icon, { icon: "alert-circle", style: { width: 15, height: 15, color: "red", flexShrink: 0 } }),
    /* @__PURE__ */ jsx(ui2.text, { style: { flex: 1, minWidth: 0 }, selectable: true, children: text })
  ] });
}
var searchField = (key, value, placeholder, set) => /* @__PURE__ */ jsx(ui2.search, { value, placeholder, onChange: set }, key);
function iconOf(r) {
  if (r.type === "application") return "cube";
  if (r.type === "service") return "layers";
  return "database";
}
var phoneHeading = { fontSize: "small", fontWeight: 500, color: "text3", paddingLeft: 4 };
var sectionHead = (title, ...end) => /* @__PURE__ */ jsxs(ui2.box, { style: { flexDirection: "row", alignItems: "center", minHeight: phone.on ? 28 : 24, gap: 4 }, children: [
  /* @__PURE__ */ jsx(ui2.text, { style: phone.on ? phoneHeading : heading, children: title }),
  /* @__PURE__ */ jsx(ui2.spacer, {}),
  end
] });
var PHONE_LINES = 120;
function phoneLog(key, text, larger) {
  const all = text.split("\n");
  const shown = all.length > PHONE_LINES ? all.slice(-PHONE_LINES).join("\n") : text;
  return /* @__PURE__ */ jsxs(ui2.box, { style: { gap: 8, minWidth: 0 }, children: [
    all.length > PHONE_LINES ? /* @__PURE__ */ jsx(ui2.text, { style: { ...faint, whiteSpace: "normal" }, children: `The newest ${PHONE_LINES} of ${all.length.toLocaleString()} lines.` }) : null,
    /* @__PURE__ */ jsx(ui2.box, { style: { ...phoneCard, padding: "10 12" }, children: /* @__PURE__ */ jsx(ui2.text, { selectable: true, style: { fontFamily: "mono", fontSize: 11, lineHeight: 1.45, color: "text2", whiteSpace: "pre-wrap" }, children: shown || " " }) }),
    /* @__PURE__ */ jsxs(ui2.box, { style: { flexDirection: "row", gap: 8 }, children: [
      /* @__PURE__ */ jsx(ui2.button, { kind: "secondary", icon: "copy", onClick: () => {
        ui2.copy(text);
        ui2.toast("Copied the log.");
      }, style: { flex: 1 }, children: "Copy" }),
      larger ? /* @__PURE__ */ jsx(ui2.button, { kind: "secondary", icon: "maximize", onClick: () => openBigLog(larger.title, text), style: { flex: 1 }, children: "All of it" }) : null
    ] })
  ] }, key);
}
function logBox(key, text, height = 420, larger) {
  if (phone.on) return phoneLog(key, text, larger);
  return /* @__PURE__ */ jsxs(ui2.box, { style: { position: "relative", minWidth: 0 }, children: [
    /* @__PURE__ */ jsx(ui2.source, { text: text || " ", style: { maxHeight: height, minHeight: Math.min(height, 120) } }, "src"),
    /* @__PURE__ */ jsxs(ui2.box, { style: { position: "absolute", top: 6, right: 6, flexDirection: "row", gap: 2, padding: 2, borderRadius: "panel", backgroundColor: "overlay", border: "1px solid border", boxShadow: "0 8px 24px rgba(0,0,0,0.12), 0 2px 6px rgba(0,0,0,0.06)" }, children: [
      /* @__PURE__ */ jsx(ui2.iconButton, { icon: "copy", label: "Copy the log", onClick: () => {
        ui2.copy(text);
        ui2.toast("Copied the log.");
      }, style: { width: 24, height: 24 } }),
      larger ? /* @__PURE__ */ jsx(ui2.iconButton, { icon: "maximize", label: "Open the log larger", onClick: () => openBigLog(larger.title, text), style: { width: 24, height: 24 } }) : null
    ] })
  ] }, key);
}
var bigLog = ui2.store({ title: "", text: "" }, { window: true });
function openBigLog(title, text) {
  bigLog.title = title;
  bigLog.text = text;
  ui2.showOverlay("coolify-log");
}
function registerLogOverlay() {
  ui2.overlay({
    id: "coolify-log",
    width: 1100,
    onClose: () => void (bigLog.text = ""),
    render: () => /* @__PURE__ */ jsxs(ui2.box, { style: { gap: 10 }, children: [
      /* @__PURE__ */ jsxs(ui2.box, { style: { flexDirection: "row", alignItems: "center", gap: 8 }, children: [
        /* @__PURE__ */ jsx(ui2.text, { style: { fontWeight: 600, ...line }, children: bigLog.title }),
        /* @__PURE__ */ jsx(ui2.spacer, {}),
        /* @__PURE__ */ jsx(ui2.button, { size: "sm", kind: "ghost", icon: "copy", onClick: () => {
          ui2.copy(bigLog.text);
          ui2.toast("Copied the log.");
        }, children: "Copy" })
      ] }),
      /* @__PURE__ */ jsx(ui2.source, { text: bigLog.text || " ", style: { maxHeight: 640, minHeight: 200 } }, "big-log")
    ] })
  });
}
var errorLine = (s) => /\b(error|err!|fatal|panic|exception|traceback)\b/i.test(s);
var fact = (label, value) => phone.on ? /* @__PURE__ */ jsxs(ui2.box, { style: { gap: 4, padding: "10 14", minHeight: 52, justifyContent: "center" }, children: [
  /* @__PURE__ */ jsx(ui2.text, { style: faint, children: label }),
  /* @__PURE__ */ jsx(ui2.box, { style: { minWidth: 0, flexDirection: "row", gap: 6, alignItems: "center", flexWrap: "wrap" }, children: value })
] }, label) : /* @__PURE__ */ jsxs(ui2.box, { style: { flexDirection: "row", gap: 12, alignItems: "center", minHeight: 30, padding: "0 s5" }, children: [
  /* @__PURE__ */ jsx(ui2.text, { style: { ...faint, width: 120, flexShrink: 0 }, children: label }),
  /* @__PURE__ */ jsx(ui2.box, { style: { flex: 1, minWidth: 0, flexDirection: "row", gap: 6, alignItems: "center", flexWrap: "wrap", paddingTop: 4, paddingBottom: 4 }, children: value })
] }, label);
function sourceText(r) {
  if (r.type !== "application") return typeLabel(r.type);
  if (r.build_pack === "dockerimage") return `${r.docker_registry_image_name ?? "image"}${r.docker_registry_image_tag ? ":" + r.docker_registry_image_tag : ""}`;
  return r.git_repository ? `${r.git_repository}${r.git_branch ? " @ " + r.git_branch : ""}` : typeLabel(r.type);
}
var howDeployed = (d) => d.rollback ? "Rollback" : d.restart_only ? "Restart" : d.is_webhook ? "Push" : d.is_api ? "API" : "Manual";
function deploymentTitle(d, r) {
  const msg = d.commit_message?.split("\n")[0]?.trim();
  if (msg) return msg;
  if (d.rollback) return "Rollback";
  if (d.restart_only) return "Restart";
  if (r?.build_pack === "dockerimage") return `Deploy ${r.docker_registry_image_tag || "latest"}`;
  return "Deploy";
}

// cli.ts
async function hereOf(io) {
  if (!state.projects.length) await readProjects();
  const here = projectAt(io.cwd);
  if (here || !io.thread) return here;
  const id = await threadProjectNow(io.thread);
  return state.projects.find((p) => p.id === id);
}
function need() {
  const c = conn();
  if (!c) throw new PluginCliError("Coolify isn't connected.", { code: "not_connected", hint: "Connect it in Swarm: Settings, Coolify." });
  return c;
}
var json = { json: { type: "boolean", description: "Print JSON, for a script or another command to read." } };
async function resolve(c, what, io) {
  const [list2, places2] = await Promise.all([resources(c), places(c).catch(() => /* @__PURE__ */ new Map())]);
  if (what) return find(list2, what, places2);
  if (!state.projects.length) await readProjects();
  const project = await hereOf(io);
  if (!project) throw new PluginCliError("Name the resource: this folder isn't one of Swarm's projects.", { code: "no_resource", hint: "swarm coolify list" });
  state.list ??= list2;
  state.places = places2;
  const linked = list2.filter((r) => r.type === "application" && project.repo && builtFrom(r, project.repo));
  if (linked.length === 1) return linked[0];
  if (!linked.length) throw new PluginCliError(`No Coolify application is built from ${project.name}'s repository${project.repo ? ` (${project.repo})` : ""}: name the resource.`, { code: "not_linked", hint: "swarm coolify list" });
  const label = (r) => {
    const p = r.environment_id !== void 0 ? places2.get(r.environment_id) : void 0;
    return `${p ? p.project + "/" + (p.environment === "production" ? "" : p.environment + "/") : ""}${displayName(r)} (${r.uuid})`;
  };
  throw new PluginCliError(`${project.name} deploys to ${linked.length} applications: name one of ${linked.map(label).join(", ")}.`, { code: "ambiguous", hint: "swarm coolify deploy UUID" });
}
var target = [{ name: "resource", description: "A name, Project/name or uuid; the application of the project you're in when left out" }];
function guard(fn) {
  return async (...a) => {
    try {
      return await fn(...a);
    } catch (e) {
      if (e instanceof CoolifyError) throw new PluginCliError(e.message, { code: e.status === 401 ? "unauthorized" : e.status === 404 ? "not_found" : "coolify_error" });
      throw e;
    }
  };
}
async function follow(c, uuid, io) {
  let printed = 0;
  for (; ; ) {
    if (io.signal.aborted) return 130;
    const d = await deployment(c, uuid);
    const lines = logLines(d.logs);
    for (const l of lines.slice(printed)) io.print(l.output);
    printed = lines.length;
    if (!deploying(d)) {
      io.print(`Deployment ${uuid}: ${deploymentStatus(d.status).label.toLowerCase()} (${took(d)}).`);
      return d.status === "finished" ? 0 : 1;
    }
    await new Promise((done) => setTimeout(done, POLL.busy));
  }
}
function registerCli() {
  defineCli({
    summary: "Your Coolify's applications, services and databases: list them, deploy, start, stop, restart and roll them back, and read their deployments and logs. RESOURCE is a name, Project/name or uuid; left out, it's the application built from the project you're in.",
    commands: {
      status: cliCommand({
        summary: "Whether Coolify is connected, and its version",
        options: json,
        run: guard(async ({ options }, io) => {
          const c = conn();
          const v = c ? await version(c) : "";
          let here = [];
          if (c) {
            if (!state.projects.length) await readProjects();
            const project = await hereOf(io);
            if (project?.repo) here = (await resources(c)).filter((r) => r.type === "application" && builtFrom(r, project.repo));
          }
          if (options.json) return io.print(JSON.stringify({ connected: !!c, url: c ? baseOf(c.url) : null, version: v || null, thisProject: here.map((r) => ({ uuid: r.uuid, name: displayName(r), status: r.status })) }));
          io.print(c ? `Connected to ${baseOf(c.url)}, Coolify ${v}.` : "Not connected: connect it in Swarm, Settings, Coolify.");
          if (here.length) io.print(`This project deploys to ${here.map((r) => `${displayName(r)} (${r.uuid}, ${statusOf(r.status).label})`).join(", ")}: ${here.length === 1 ? "swarm coolify deploy --wait deploys it" : "swarm coolify deploy UUID --wait deploys one"}.`);
        })
      }),
      list: cliCommand({
        summary: "Every application, service and database, with its status and uuid",
        options: json,
        run: guard(async ({ options }, io) => {
          const c = need();
          const [list2, places2] = await Promise.all([resources(c), places(c).catch(() => /* @__PURE__ */ new Map())]);
          const rows = list2.map((r) => {
            const p = r.environment_id !== void 0 ? places2.get(r.environment_id) : void 0;
            return { uuid: r.uuid, name: displayName(r), type: r.type, status: r.status, project: p?.project ?? null, environment: p?.environment ?? null, domains: domains(r.fqdn) };
          });
          if (options.json) return io.print(JSON.stringify(rows));
          if (rows.length === 0) return io.print("Coolify has nothing this token may see.");
          for (const r of rows) {
            const where2 = r.project ? ` [${r.project}/${r.environment}]` : "";
            io.print(`${displayName(r)}  ${typeLabel(r.type)}  ${statusOf(r.status).label}  ${r.uuid}${where2}${r.domains.length ? "  " + r.domains.join(", ") : ""}`);
          }
        })
      }),
      show: cliCommand({
        summary: "A resource's status, domains, repository and last deployments",
        positionals: target,
        options: json,
        run: guard(async ({ positionals, options }, io) => {
          const c = need();
          const r = await resolve(c, positionals.resource, io);
          const deps = r.type === "application" ? await deployments(c, r.uuid, 5) : [];
          if (options.json) return io.print(JSON.stringify({ ...withoutSecrets(r), deployments: deps.map(({ logs: _, ...d }) => d) }));
          io.print(`${displayName(r)} (${typeLabel(r.type)}, ${r.uuid}): ${statusOf(r.status).label} [${r.status}]`);
          for (const d of domains(r.fqdn)) io.print(`  ${d}`);
          if (r.type === "application") io.print(`  ${sourceText(r)}`);
          if (deps.length) io.print("Last deployments:");
          for (const d of deps) io.print(`  ${d.deployment_uuid}  ${deploymentStatus(d.status).label}  ${d.commit?.slice(0, 7) ?? ""}  ${ago(d.created_at)}  ${d.commit_message?.split("\n")[0] ?? ""}`);
        })
      }),
      deploy: cliCommand({
        summary: "Deploy an application or service; --wait follows the deployment to its end and fails when it fails",
        positionals: target,
        options: {
          force: { type: "boolean", description: "Rebuild without the build cache." },
          wait: { type: "boolean", description: "Print the deployment's log as it comes, until it ends; exits 1 when it failed." },
          ...json
        },
        run: guard(async ({ positionals, options }, io) => {
          const c = need();
          const r = await resolve(c, positionals.resource, io);
          const res = await run(c, r, options.force ? "force" : "deploy");
          if (options.json && !options.wait) return io.print(JSON.stringify({ resource: r.uuid, deployment: res.deployment ?? null, message: res.message }));
          io.print(`${displayName(r)}: ${res.message}${res.deployment ? ` (deployment ${res.deployment})` : ""}`);
          if (options.wait && res.deployment) return follow(c, res.deployment, io);
        })
      }),
      ...Object.fromEntries(
        ["start", "stop", "restart"].map((what) => [
          what,
          cliCommand({
            summary: `${what.charAt(0).toUpperCase() + what.slice(1)} a resource`,
            positionals: target,
            options: json,
            run: guard(async ({ positionals, options }, io) => {
              const c = need();
              const r = await resolve(c, positionals.resource, io);
              const res = await run(c, r, what);
              if (options.json) io.print(JSON.stringify({ resource: r.uuid, deployment: res.deployment ?? null, message: res.message }));
              else io.print(`${displayName(r)}: ${res.message}`);
            })
          })
        ])
      ),
      deployments: cliCommand({
        summary: "An application's last deployments, newest first",
        positionals: target,
        options: { limit: { type: "number", default: 10, description: "How many, 100 at most." }, ...json },
        run: guard(async ({ positionals, options }, io) => {
          const c = need();
          const r = await resolve(c, positionals.resource, io);
          if (r.type !== "application") throw new PluginCliError(`${displayName(r)} is a ${typeLabel(r.type).toLowerCase()}: only applications have deployments.`, { code: "not_application" });
          const deps = await deployments(c, r.uuid, Math.min(100, Math.max(1, Number(options.limit) || 10)));
          if (options.json) return io.print(JSON.stringify(deps.map(({ logs: _, ...d }) => d)));
          if (deps.length === 0) return io.print(`${displayName(r)} was never deployed.`);
          for (const d of deps) io.print(`${d.deployment_uuid}  ${deploymentStatus(d.status).label}  ${d.commit?.slice(0, 7) ?? ""}  ${ago(d.created_at)}  ${took(d)}  ${d.commit_message?.split("\n")[0] ?? ""}`);
        })
      }),
      "deployment-log": cliCommand({
        summary: "A deployment's build log; --follow prints it as it comes until the deployment ends",
        positionals: [{ name: "deployment", description: "Its uuid, from deploy or deployments", required: true }],
        options: { follow: { type: "boolean", short: "f", description: "Wait for the deployment to end, printing its lines as they come." } },
        run: guard(async ({ positionals, options }, io) => {
          const c = need();
          const uuid = positionals.deployment;
          if (options.follow) return follow(c, uuid, io);
          const d = await deployment(c, uuid);
          if (d.logs == null) throw new PluginCliError("Coolify didn't send the log.", { code: "no_logs", hint: "Give the API token read:sensitive in Coolify's Keys & Tokens." });
          for (const l of logLines(d.logs)) io.print(l.output);
          io.print(`Deployment ${uuid}: ${deploymentStatus(d.status).label.toLowerCase()}.`);
        })
      }),
      rollback: cliCommand({
        summary: "Roll an application back to an image of before; without --to, lists them",
        positionals: target,
        options: { to: { type: "string", placeholder: "TAG", description: "The image tag (a commit) to roll back to, as the list shows." }, wait: { type: "boolean", description: "Follow the rollback to its end; exits 1 when it failed." }, ...json },
        run: guard(async ({ positionals, options }, io) => {
          const c = need();
          const r = await resolve(c, positionals.resource, io);
          if (r.type !== "application") throw new PluginCliError(`${displayName(r)} is a ${typeLabel(r.type).toLowerCase()}: only applications roll back.`, { code: "not_application" });
          if (!options.to) {
            const images = await rollbackImages(c, r.uuid);
            if (options.json) return io.print(JSON.stringify(images));
            if (!images.length) return io.print(`${displayName(r)} has no image to roll back to.`);
            for (const i of images) io.print(`${i.tag}  ${ago(i.created_at)}${i.is_current ? "  (running now)" : ""}`);
            return;
          }
          const res = await rollback(c, r.uuid, String(options.to));
          if (res.deployment) state.started.set(res.deployment, r.uuid);
          if (options.json && !options.wait) return io.print(JSON.stringify({ resource: r.uuid, deployment: res.deployment ?? null, message: res.message }));
          io.print(`${displayName(r)}: ${res.message}${res.deployment ? ` (deployment ${res.deployment})` : ""}`);
          if (options.wait && res.deployment) return follow(c, res.deployment, io);
        })
      }),
      env: cliCommand({
        summary: "A resource's environment variables: names and how they're used, never their values",
        options: { app: { type: "string", placeholder: "RESOURCE", description: "Name, Project/name or uuid; this project's application when left out." }, preview: { type: "boolean", description: "Preview deployments' variables instead." }, ...json },
        run: guard(async ({ options }, io) => {
          const c = need();
          const r = await resolve(c, options.app, io);
          const vars = (await envs(c, kindOf(r.type), r.uuid)).filter((v) => !!v.is_preview === !!options.preview).sort((a, b) => a.key.localeCompare(b.key));
          const rows = vars.map((v) => ({ key: v.key, buildtime: v.is_buildtime ?? null, runtime: v.is_runtime ?? null, literal: !!v.is_literal, multiline: !!v.is_multiline, hiddenOnceSaved: !!v.is_shown_once }));
          if (options.json) return io.print(JSON.stringify(rows));
          if (!rows.length) return io.print(`${displayName(r)} has no variables${options.preview ? " for previews" : ""}.`);
          for (const v of rows) {
            const how = [v.buildtime && !v.runtime ? "build only" : "", v.runtime && !v.buildtime ? "runtime only" : "", v.literal ? "literal" : "", v.multiline ? "multiline" : "", v.hiddenOnceSaved ? "hidden" : ""].filter(Boolean).join(", ");
            io.print(how ? `${v.key}  (${how})` : v.key);
          }
        })
      }),
      "env-set": cliCommand({
        summary: "Add or change environment variables, KEY=VALUE each; Coolify uses them from the next deploy",
        positionals: [{ name: "assignment", description: "KEY=VALUE", required: true, variadic: true }],
        options: {
          app: { type: "string", placeholder: "RESOURCE", description: "Name, Project/name or uuid; this project's application when left out." },
          "build-only": { type: "boolean", description: "Only while building (an application's)." },
          "runtime-only": { type: "boolean", description: "Only while running (an application's)." },
          literal: { type: "boolean", description: "No $VAR expansion in the value." },
          preview: { type: "boolean", description: "For preview deployments (an application's)." },
          ...json
        },
        run: guard(async ({ positionals, options }, io) => {
          const c = need();
          const pairs = positionals.assignment.map((a) => {
            const eq = a.indexOf("=");
            if (eq <= 0) throw new PluginCliError(`${a} isn't KEY=VALUE.`, { code: "bad_assignment" });
            const key = a.slice(0, eq).trim();
            const problem2 = envKeyProblem(key);
            if (problem2) throw new PluginCliError(`${key}: ${problem2}`, { code: "bad_key" });
            return { key, value: a.slice(eq + 1) };
          });
          if (options["build-only"] && options["runtime-only"]) throw new PluginCliError("Give --build-only or --runtime-only, not both.", { code: "both" });
          const r = await resolve(c, options.app, io);
          const app = r.type === "application";
          await bulkEnvs(c, kindOf(r.type), r.uuid, pairs.map((p) => ({ ...p, is_literal: !!options.literal, is_multiline: p.value.includes("\n"), ...app ? { is_buildtime: !options["runtime-only"], is_runtime: !options["build-only"], is_preview: !!options.preview } : {} })));
          if (options.json) return io.print(JSON.stringify({ resource: r.uuid, set: pairs.map((p) => p.key) }));
          io.print(`${displayName(r)}: set ${pairs.map((p) => p.key).join(", ")}. Coolify uses ${pairs.length === 1 ? "it" : "them"} from the next deploy: swarm coolify deploy ${r.uuid} --wait`);
        })
      }),
      "env-unset": cliCommand({
        summary: "Remove environment variables by name",
        positionals: [{ name: "key", required: true, variadic: true }],
        options: { app: { type: "string", placeholder: "RESOURCE", description: "Name, Project/name or uuid; this project's application when left out." }, preview: { type: "boolean", description: "Preview deployments' variables." }, ...json },
        run: guard(async ({ positionals, options }, io) => {
          const c = need();
          const r = await resolve(c, options.app, io);
          const kind = kindOf(r.type);
          const vars = (await envs(c, kind, r.uuid)).filter((v) => !!v.is_preview === !!options.preview);
          const keys = positionals.key;
          const missing = keys.filter((k) => !vars.some((v) => v.key === k));
          if (missing.length) throw new PluginCliError(`${displayName(r)} has no ${missing.join(", ")}.`, { code: "not_found", hint: `swarm coolify env --app ${r.uuid}` });
          for (const k of keys) await deleteEnv(c, kind, r.uuid, vars.find((v) => v.key === k).uuid);
          if (options.json) return io.print(JSON.stringify({ resource: r.uuid, removed: keys }));
          io.print(`${displayName(r)}: removed ${keys.join(", ")}. Coolify drops ${keys.length === 1 ? "it" : "them"} at the next deploy.`);
        })
      }),
      logs: cliCommand({
        summary: "An application's or database's containers' last lines",
        positionals: target,
        options: { lines: { type: "number", default: 100, description: "How many lines, 2000 at most." } },
        run: guard(async ({ positionals, options }, io) => {
          const c = need();
          const r = await resolve(c, positionals.resource, io);
          if (r.type === "service") throw new PluginCliError("A service's logs are its containers': read them in Coolify.", { code: "service_logs", hint: baseOf(c.url) });
          io.write(await logs(c, kindOf(r.type), r.uuid, Math.min(2e3, Math.max(1, Number(options.lines) || 100))));
        })
      })
    }
  });
}

// context.tsx
import { agents, ui as ui3 } from "swarm";
import { jsx as jsx2, jsxs as jsxs2 } from "swarm/jsx-runtime";
function stateOf(r) {
  if (deployingNow(r.uuid)) return { tone: "accent", label: "Deploying" };
  const last = lastDeployment(r.uuid);
  if (last?.status === "failed") return { tone: "red", label: "Deploy failed" };
  const s = statusOf(r.status);
  return { tone: s.tone, label: s.label };
}
var rank = { accent: 4, red: 3, amber: 2, green: 1, muted: 0 };
function worst(apps2) {
  let w = stateOf(apps2[0]);
  for (const r of apps2.slice(1)) {
    const s = stateOf(r);
    if (rank[s.tone] > rank[w.tone]) w = s;
  }
  return w;
}
var isNews = (r) => news(r.status, lastDeployment(r.uuid), deployingNow(r.uuid));
function headline(apps2) {
  let best;
  for (const r of apps2.filter(isNews)) if (!best || rank[stateOf(r).tone] > rank[stateOf(best).tone]) best = r;
  return best;
}
var RECENT = 60 * 60 * 1e3;
function said(r) {
  const s = stateOf(r);
  if (s.tone === "accent") return [/* @__PURE__ */ jsx2(ui3.text, { style: { color: "accent", flexShrink: 0 }, children: "Deploying…" }, "s")];
  const last = lastDeployment(r.uuid);
  const recent = !!last && Date.now() - parseTime(last.created_at) < RECENT;
  const out = [];
  if (s.tone !== "green") out.push(/* @__PURE__ */ jsx2(ui3.text, { style: { color: s.tone === "muted" ? "text2" : s.tone, flexShrink: 0, whiteSpace: "nowrap" }, children: s.label }, "s"));
  const failed = last?.status === "failed";
  if (recent && failed) out.push(/* @__PURE__ */ jsx2(ui3.text, { style: { ...faint, ...line }, children: ago(last.created_at) }, "w"));
  return out;
}
var nameOf = (r, all) => {
  const env = placeOf(r)?.environment;
  const twins = all.filter((x) => displayName(x) === displayName(r)).length > 1;
  return twins && env ? `${displayName(r)} (${env})` : displayName(r);
};
function deploy2(r) {
  const c = conn();
  if (!c) return;
  void press(r, paneOf(r), "deploy");
}
async function deployFrom(thread, named) {
  if (!conn()) return ui3.toast("Coolify isn't connected: Settings, Coolify.");
  const project = await threadProjectNow(thread);
  const apps2 = linkedTo(project);
  if (!apps2.length) return ui3.toast("Coolify doesn't deploy this thread's project.");
  const want = named.trim().toLowerCase();
  const r = apps2.length === 1 && !want ? apps2[0] : apps2.find((x) => [x.uuid, x.name, displayName(x), nameOf(x, apps2)].some((n) => n.toLowerCase() === want));
  if (!r) return ui3.toast(`Name one: ${apps2.map((x) => nameOf(x, apps2)).join(", ")}.`);
  if (deployingNow(r.uuid)) return ui3.toast(`${nameOf(r, apps2)} is deploying already.`);
  deploy2(r);
}
function single(r) {
  const last = lastDeployment(r.uuid);
  const doms = domains(r.fqdn);
  const commit = last?.commit && last.commit !== "HEAD" ? last.commit.slice(0, 7) : "";
  const how = last ? deploymentStatus(last.status) : null;
  return /* @__PURE__ */ jsxs2(ui3.box, { style: { flexDirection: "row", gap: 12, alignItems: "center" }, children: [
    /* @__PURE__ */ jsxs2(ui3.box, { style: { flex: 1, minWidth: 0, gap: 2 }, children: [
      last ? /* @__PURE__ */ jsxs2(ui3.box, { style: { flexDirection: "row", gap: 6, alignItems: "center", minWidth: 0 }, children: [
        commit ? /* @__PURE__ */ jsx2(ui3.text, { style: { fontFamily: "mono", fontSize: 12, color: "text2", flexShrink: 0 }, children: commit }) : null,
        /* @__PURE__ */ jsx2(ui3.text, { style: { ...line, fontWeight: 500 }, children: last.commit_message?.split("\n")[0] || "Deployed" })
      ] }) : /* @__PURE__ */ jsx2(ui3.text, { style: { ...line, color: "text2" }, children: "Not deployed yet" }),
      /* @__PURE__ */ jsx2(ui3.text, { style: { ...faint, ...line }, children: [last && how ? `${how.label} ${ago(last.updated_at ?? last.created_at)}` : "", doms[0]?.replace(/^https?:\/\//, "")].filter(Boolean).join(" · ") })
    ] }),
    doms[0] ? /* @__PURE__ */ jsx2(ui3.iconButton, { icon: "globe", label: `Open ${doms[0]}`, href: /^https?:\/\//.test(doms[0]) ? doms[0] : `https://${doms[0]}` }) : null,
    /* @__PURE__ */ jsx2(ui3.iconButton, { icon: "external", label: `${displayName(r)} in Coolify's page`, href: `swarm://plugin/${PAGE}/r/${r.uuid}` })
  ] });
}
function registerContext() {
  ui3.context({
    id: "coolify",
    title: "Coolify",
    icon: "coolify:logo",
    group: "coolify",
    summary: ({ thread }) => {
      if (!conn()) return null;
      const apps2 = linkedTo(threadProject(thread));
      const r = headline(apps2);
      if (!r) return null;
      return /* @__PURE__ */ jsxs2(ui3.box, { label: `${nameOf(r, apps2)}, ${stateOf(r).label}`, style: { flexDirection: "row", gap: 6, alignItems: "center", minWidth: 0 }, children: [
        /* @__PURE__ */ jsx2(ui3.text, { style: { ...line, fontWeight: 500 }, children: nameOf(r, apps2) }),
        said(r),
        apps2.length > 1 ? /* @__PURE__ */ jsx2(ui3.text, { style: { ...faint, flexShrink: 0 }, children: `+${apps2.length - 1}` }) : null
      ] });
    },
    badge: ({ thread }) => {
      if (!conn()) return null;
      const apps2 = linkedTo(threadProject(thread));
      if (!apps2.length) return null;
      const w = worst(apps2);
      if (w.label === "Unknown") return null;
      return dot(w.tone, apps2.length > 1 ? `${w.label}: ${apps2.filter((r) => stateOf(r).label === w.label).map((r) => nameOf(r, apps2)).join(", ")}` : w.label, w.tone === "accent");
    },
    action: ({ thread }) => {
      const apps2 = linkedTo(threadProject(thread));
      if (!apps2.length) return null;
      if (apps2.length === 1) return /* @__PURE__ */ jsx2(ui3.iconButton, { icon: "rocket", label: `Deploy ${displayName(apps2[0])}`, disabled: deployingNow(apps2[0].uuid), onClick: () => deploy2(apps2[0]) });
      return /* @__PURE__ */ jsx2(ui3.menu, { label: "Deploy", icon: "rocket", kind: "ghost", size: "sm", children: apps2.map((r) => /* @__PURE__ */ jsx2(ui3.item, { icon: "rocket", label: `Deploy ${nameOf(r, apps2)}`, disabled: deployingNow(r.uuid), onClick: () => deploy2(r) }, r.uuid)) });
    },
    details: ({ thread }) => {
      const apps2 = linkedTo(threadProject(thread));
      if (apps2.length === 1) return single(apps2[0]);
      return /* @__PURE__ */ jsx2(ui3.box, { style: { gap: 2 }, children: apps2.map((r) => {
        const s = stateOf(r);
        const last = lastDeployment(r.uuid);
        const doms = domains(r.fqdn);
        return /* @__PURE__ */ jsxs2(ui3.box, { style: { flexDirection: "row", gap: 8, alignItems: "center", minHeight: 30 }, children: [
          dot(s.tone, s.label, s.tone === "accent"),
          /* @__PURE__ */ jsx2(ui3.text, { style: { fontWeight: 500, flexShrink: 0 }, children: nameOf(r, apps2) }),
          s.tone !== "green" ? /* @__PURE__ */ jsx2(ui3.text, { style: { fontSize: "small", color: s.tone === "muted" ? "text2" : s.tone, flexShrink: 0 }, children: s.label }) : null,
          /* @__PURE__ */ jsx2(ui3.text, { style: { ...faint, ...line, flex: 1 }, children: [doms[0]?.replace(/^https?:\/\//, ""), last ? `${last.commit && last.commit !== "HEAD" ? last.commit.slice(0, 7) + " " : ""}${ago(last.created_at)}` : ""].filter(Boolean).join(" · ") }),
          doms[0] ? /* @__PURE__ */ jsx2(ui3.iconButton, { icon: "globe", label: `Open ${doms[0]}`, href: /^https?:\/\//.test(doms[0]) ? doms[0] : `https://${doms[0]}` }) : null,
          /* @__PURE__ */ jsx2(ui3.iconButton, { icon: "external", label: `${displayName(r)} in Coolify's page`, href: `swarm://plugin/${PAGE}/r/${r.uuid}` }),
          /* @__PURE__ */ jsx2(ui3.button, { size: "sm", icon: "rocket", disabled: deployingNow(r.uuid), onClick: () => deploy2(r), children: deployingNow(r.uuid) ? "Deploying…" : "Deploy" })
        ] }, r.uuid);
      }) });
    }
  });
  ui3.command({ id: "deploy", title: "Deploy to Coolify", detail: "This thread's project's application", icon: "rocket", hint: "[app]", palette: true, slash: true, thread: true, run: ({ thread, text }) => deployFrom(thread, text) });
  agents.instructions(({ project }) => {
    if (!conn()) return null;
    const apps2 = linkedTo(project);
    if (!apps2.length) return null;
    const list2 = apps2.map((r) => `${displayName(r)} (${r.uuid}${placeOf(r) ? `, ${placeOf(r).project}/${placeOf(r).environment}` : ""})`).join(", ");
    return `This project deploys to Coolify as ${list2}. ${apps2.length === 1 ? "`swarm coolify deploy --wait` deploys it" : "`swarm coolify deploy UUID --wait` deploys one"} after you push; the coolify skill says more.`;
  });
}

// page.tsx
import { ui as ui6 } from "swarm";

// env.tsx
import { ui as ui4 } from "swarm";
import { jsx as jsx3, jsxs as jsxs3 } from "swarm/jsx-runtime";
var editing = ui4.store(/* @__PURE__ */ new Map(), { window: true, shallow: true });
function editOf(r) {
  let e = editing.get(r.uuid);
  if (!e) editing.set(r.uuid, e = { deleting: "", busy: false, err: "", changed: false, previews: false, shown: /* @__PURE__ */ new Set() });
  return e;
}
var valueOf = (v) => v.real_value ?? v.value ?? null;
function draftOf(v, preview) {
  return {
    was: v,
    key: v?.key ?? "",
    value: v ? valueOf(v) ?? "" : "",
    literal: v?.is_literal ?? false,
    multiline: v?.is_multiline ?? false,
    shownOnce: v?.is_shown_once ?? false,
    buildtime: v?.is_buildtime ?? true,
    runtime: v?.is_runtime ?? true,
    preview: v?.is_preview ?? preview,
    reveal: !v
  };
}
var changing = Promise.resolve();
function change(r, o, e, fn, done) {
  const run2 = changing.then(() => changeNow(r, o, e, fn, done));
  changing = run2.catch(() => {
  });
  return run2;
}
async function changeNow(r, o, e, fn, done) {
  const c = conn();
  if (!c) return;
  e.busy = true;
  e.err = "";
  ui4.update();
  try {
    await fn();
    e.changed = true;
    e.draft = void 0;
    e.deleting = "";
    e.paste = void 0;
    ui4.toast(done);
    await readEnvs(r, o);
  } catch (err) {
    const m = message(err);
    e.err = /refused|may not|permission|403/i.test(m) ? `${m} Changing variables needs a token with write.` : m;
  }
  e.busy = false;
  ui4.update();
}
function save(r, o, e) {
  const d = e.draft;
  const problem2 = envKeyProblem(d.key);
  if (problem2) {
    e.err = problem2;
    return;
  }
  const key = d.key.trim();
  if ((o.envs ?? []).some((v) => v.key === key && v !== d.was && !!v.is_preview === d.preview)) {
    e.err = `${key} is set already: edit that one.`;
    return;
  }
  const app = r.type === "application";
  const input = { key, value: d.value, is_literal: d.literal, is_multiline: d.multiline || d.value.includes("\n"), is_shown_once: d.shownOnce, ...app ? { is_buildtime: d.buildtime, is_runtime: d.runtime, is_preview: d.preview } : {} };
  const c = conn();
  void change(r, o, e, () => saveEnv(c, kindOf(r.type), r.uuid, input, d.was), d.was ? `Saved ${key}.` : `Added ${key}.`);
}
var askFirst = ui4.format >= 26 ? ui4.confirm : void 0;
function askDelete(r, o, e, v) {
  if (!askFirst) return void (e.deleting = v.key);
  void askFirst({ title: `Delete ${v.key}?`, text: `Its value is gone for good, and ${displayName(r)} stops getting it from its next deploy.`, action: `Delete ${v.key}`, cancel: "Keep", danger: true }).then((yes) => yes && remove(r, o, e, v));
}
function remove(r, o, e, v) {
  if (!v.uuid) return;
  const c = conn();
  void change(r, o, e, () => deleteEnv(c, kindOf(r.type), r.uuid, v.uuid), `Deleted ${v.key}.`);
}
function importPaste(r, o, e) {
  const vars = parseDotenv(e.paste ?? "");
  if (!vars.length) {
    e.err = "No KEY=value lines in what's pasted.";
    return;
  }
  const app = r.type === "application";
  const c = conn();
  void change(r, o, e, () => bulkEnvs(c, kindOf(r.type), r.uuid, vars.map((v) => ({ ...v, is_multiline: v.value.includes("\n"), ...app ? { is_preview: e.previews } : {} }))), `Imported ${vars.length} variable${vars.length === 1 ? "" : "s"}.`);
}
function editor(r, o, e) {
  const d = e.draft;
  const app = r.type === "application";
  const multi = d.multiline || d.value.includes("\n");
  const label = (text) => /* @__PURE__ */ jsx3(ui4.text, { style: { fontSize: "small", fontWeight: 500, color: "text2" }, children: text });
  return /* @__PURE__ */ jsxs3(ui4.box, { style: { gap: 12, padding: phone.on ? 14 : "s5", backgroundColor: phone.on ? void 0 : "raised" }, children: [
    /* @__PURE__ */ jsxs3(ui4.box, { style: { gap: 6 }, children: [
      label("Name"),
      /* @__PURE__ */ jsx3(ui4.field, { value: d.key, placeholder: "MY_VARIABLE", autoFocus: !d.was, onChange: (v) => {
        d.key = v.toUpperCase().replace(/\s+/g, "_");
        e.err = "";
      }, onSubmit: () => save(r, o, e), style: { fontFamily: "mono" } }, "env-key")
    ] }),
    /* @__PURE__ */ jsxs3(ui4.box, { style: { gap: 6 }, children: [
      /* @__PURE__ */ jsxs3(ui4.box, { style: { flexDirection: "row", alignItems: "center" }, children: [
        label("Value"),
        /* @__PURE__ */ jsx3(ui4.spacer, {}),
        !multi ? /* @__PURE__ */ jsx3(ui4.iconButton, { icon: d.reveal ? "eye-off" : "eye", label: d.reveal ? "Hide the value" : "Show the value", onClick: () => void (d.reveal = !d.reveal), style: { width: 22, height: 22 } }) : null
      ] }),
      /* @__PURE__ */ jsx3(ui4.field, { value: d.value, placeholder: d.was && valueOf(d.was) == null ? "Hidden: type a new value to replace it" : "Its value", multiline: multi, secret: !multi && !d.reveal, autoFocus: !!d.was, onChange: (v) => {
        d.value = v;
        e.err = "";
      }, onSubmit: multi ? void 0 : () => save(r, o, e), style: { fontFamily: "mono", ...multi ? { minHeight: 80 } : {} } }, "env-value")
    ] }),
    /* @__PURE__ */ jsxs3(ui4.box, { style: { flexDirection: "row", flexWrap: "wrap", rowGap: 8, columnGap: 20 }, children: [
      app ? /* @__PURE__ */ jsx3(ui4.checkbox, { label: "Available while building", checked: d.buildtime, onChange: (v) => void (d.buildtime = v) }) : null,
      app ? /* @__PURE__ */ jsx3(ui4.checkbox, { label: "Available while running", checked: d.runtime, onChange: (v) => void (d.runtime = v) }) : null,
      /* @__PURE__ */ jsx3(ui4.checkbox, { label: "Multiline", checked: multi, onChange: (v) => void (d.multiline = v) }),
      /* @__PURE__ */ jsx3(ui4.checkbox, { label: "Literal, no $VAR expansion", checked: d.literal, onChange: (v) => void (d.literal = v) }),
      /* @__PURE__ */ jsx3(ui4.checkbox, { label: "Hide the value once saved", checked: d.shownOnce, onChange: (v) => void (d.shownOnce = v) }),
      app ? /* @__PURE__ */ jsx3(ui4.checkbox, { label: "For preview deployments", checked: d.preview, onChange: (v) => void (d.preview = v) }) : null
    ] }),
    e.err ? problem(e.err) : null,
    /* @__PURE__ */ jsxs3(ui4.box, { style: { flexDirection: "row", gap: 8, justifyContent: "flex-end" }, children: [
      /* @__PURE__ */ jsx3(ui4.button, { kind: phone.on ? "secondary" : "ghost", size: phone.on ? "md" : "sm", onClick: () => {
        e.draft = void 0;
        e.err = "";
      }, style: phone.on ? { flex: 1 } : void 0, children: "Cancel" }),
      /* @__PURE__ */ jsx3(ui4.button, { kind: "primary", size: phone.on ? "md" : "sm", disabled: e.busy, onClick: () => save(r, o, e), style: phone.on ? { flex: 1 } : void 0, children: e.busy ? "Saving…" : d.was ? "Save" : "Add" })
    ] })
  ] }, `edit-${d.was?.key ?? "new"}`);
}
function pastePanel(r, o, e) {
  const vars = parseDotenv(e.paste ?? "");
  const have = new Set((o.envs ?? []).filter((v) => !!v.is_preview === e.previews).map((v) => v.key));
  const updated = vars.filter((v) => have.has(v.key)).length;
  return /* @__PURE__ */ jsxs3(ui4.box, { style: { gap: 10, padding: phone.on ? 14 : "s5", backgroundColor: phone.on ? void 0 : "raised" }, children: [
    /* @__PURE__ */ jsx3(ui4.text, { style: { fontSize: "small", fontWeight: 500, color: "text2" }, children: "Paste a .env file" }),
    /* @__PURE__ */ jsx3(ui4.field, { value: e.paste ?? "", multiline: true, autoFocus: true, placeholder: "KEY=value, a line each", onChange: (v) => {
      e.paste = v;
      e.err = "";
    }, style: { fontFamily: "mono", minHeight: 120 } }, "env-paste"),
    /* @__PURE__ */ jsx3(ui4.text, { style: faint, children: vars.length ? `${vars.length} variable${vars.length === 1 ? "" : "s"}: ${vars.length - updated} new${updated ? `, ${updated} changed` : ""}. Those not in it stay as they are.` : "KEY=value lines; quotes, export and # comments are fine." }),
    e.err ? problem(e.err) : null,
    /* @__PURE__ */ jsxs3(ui4.box, { style: { flexDirection: "row", gap: 8, justifyContent: "flex-end" }, children: [
      /* @__PURE__ */ jsx3(ui4.button, { kind: phone.on ? "secondary" : "ghost", size: phone.on ? "md" : "sm", onClick: () => {
        e.paste = void 0;
        e.err = "";
      }, style: phone.on ? { flex: 1 } : void 0, children: "Cancel" }),
      /* @__PURE__ */ jsx3(ui4.button, { kind: "primary", size: phone.on ? "md" : "sm", disabled: e.busy || !vars.length, onClick: () => importPaste(r, o, e), style: phone.on ? { flex: 1 } : void 0, children: e.busy ? "Importing…" : `Import${vars.length ? ` ${vars.length}` : ""}` })
    ] })
  ] }, "paste");
}
function phoneRow2(r, o, e, v) {
  const value = valueOf(v);
  const shown = e.shown.has(v.key);
  const confirming = e.deleting === v.key;
  const app = r.type === "application";
  const marks = [app && v.is_buildtime && !v.is_runtime ? "Build" : "", app && v.is_runtime && !v.is_buildtime ? "Runtime" : "", v.is_literal ? "Literal" : ""].filter(Boolean);
  return /* @__PURE__ */ jsxs3(ui4.box, { style: { padding: "8 6 8 14", gap: 8 }, children: [
    /* @__PURE__ */ jsxs3(ui4.box, { style: { flexDirection: "row", gap: 4, alignItems: "center", minHeight: 40 }, children: [
      /* @__PURE__ */ jsxs3(ui4.box, { style: { flex: 1, minWidth: 0, gap: 3 }, children: [
        /* @__PURE__ */ jsx3(ui4.text, { style: { fontFamily: "mono", fontSize: 12, fontWeight: 500, ...line }, selectable: true, children: v.key }),
        /* @__PURE__ */ jsxs3(ui4.box, { style: { flexDirection: "row", gap: 6, alignItems: "center", minWidth: 0 }, children: [
          /* @__PURE__ */ jsx3(ui4.text, { style: { fontFamily: "mono", fontSize: 12, color: value == null ? "text3" : "text2", flex: 1, ...line }, selectable: shown, children: value == null ? v.is_shown_once ? "hidden once saved" : "hidden" : shown ? value || "(empty)" : "••••••••" }),
          marks.map((m) => /* @__PURE__ */ jsx3(ui4.box, { children: badge("muted", m) }, m))
        ] })
      ] }),
      value != null ? /* @__PURE__ */ jsx3(ui4.iconButton, { icon: shown ? "eye-off" : "eye", label: `${shown ? "Hide" : "Show"} ${v.key}`, onClick: () => void (shown ? e.shown.delete(v.key) : e.shown.add(v.key)) }) : null,
      /* @__PURE__ */ jsxs3(ui4.menu, { label: "", tooltip: `More for ${v.key}`, icon: "more", kind: "ghost", children: [
        value != null ? /* @__PURE__ */ jsx3(ui4.item, { icon: "copy", label: "Copy the value", onClick: () => {
          ui4.copy(value);
          ui4.toast(`Copied ${v.key}.`);
        } }) : null,
        /* @__PURE__ */ jsx3(ui4.item, { icon: "pencil", label: "Edit", onClick: () => {
          e.draft = draftOf(v, e.previews);
          e.err = "";
          e.paste = void 0;
        } }),
        /* @__PURE__ */ jsx3(ui4.separator, {}),
        /* @__PURE__ */ jsx3(ui4.item, { icon: "trash", label: "Delete…", danger: true, onClick: () => askDelete(r, o, e, v) })
      ] })
    ] }),
    confirming ? /* @__PURE__ */ jsxs3(ui4.box, { style: { flexDirection: "row", gap: 8, paddingRight: 8 }, children: [
      /* @__PURE__ */ jsx3(ui4.button, { kind: "secondary", onClick: () => void (e.deleting = ""), style: { flex: 1 }, children: "Keep" }),
      /* @__PURE__ */ jsx3(ui4.button, { kind: "danger", disabled: e.busy, onClick: () => remove(r, o, e, v), style: { flex: 1 }, children: "Delete" })
    ] }) : null
  ] }, v.uuid ?? v.key);
}
function row(r, o, e, v) {
  if (e.draft?.was === v) return editor(r, o, e);
  if (phone.on) return phoneRow2(r, o, e, v);
  const value = valueOf(v);
  const shown = e.shown.has(v.key);
  const confirming = e.deleting === v.key;
  const app = r.type === "application";
  return /* @__PURE__ */ jsxs3(ui4.box, { style: { flexDirection: "row", gap: 10, alignItems: "center", minHeight: 38, padding: "0 s3 0 s5" }, children: [
    /* @__PURE__ */ jsx3(ui4.text, { style: { fontFamily: "mono", fontSize: 12, fontWeight: 500, width: 200, flexShrink: 0, ...line }, selectable: true, children: v.key }),
    /* @__PURE__ */ jsx3(ui4.text, { style: { fontFamily: "mono", fontSize: 12, color: value == null ? "text3" : "text2", flex: 1, ...line }, selectable: shown, children: value == null ? v.is_shown_once ? "hidden once saved" : "hidden" : shown ? value || "(empty)" : "••••••••" }),
    app && v.is_buildtime && !v.is_runtime ? badge("muted", "Build") : null,
    app && v.is_runtime && !v.is_buildtime ? badge("muted", "Runtime") : null,
    v.is_literal ? badge("muted", "Literal") : null,
    confirming ? /* @__PURE__ */ jsxs3(ui4.box, { style: { flexDirection: "row", gap: 4, alignItems: "center", flexShrink: 0 }, children: [
      /* @__PURE__ */ jsx3(ui4.button, { kind: "ghost", size: "sm", onClick: () => void (e.deleting = ""), children: "Keep" }),
      /* @__PURE__ */ jsx3(ui4.button, { kind: "danger", size: "sm", disabled: e.busy, onClick: () => remove(r, o, e, v), children: `Delete ${v.key}` })
    ] }) : /* @__PURE__ */ jsxs3(ui4.box, { style: { flexDirection: "row", gap: 2, alignItems: "center", flexShrink: 0 }, children: [
      value != null ? /* @__PURE__ */ jsx3(ui4.iconButton, { icon: shown ? "eye-off" : "eye", label: `${shown ? "Hide" : "Show"} ${v.key}`, onClick: () => void (shown ? e.shown.delete(v.key) : e.shown.add(v.key)) }) : null,
      value != null ? /* @__PURE__ */ jsx3(ui4.iconButton, { icon: "copy", label: `Copy ${v.key}`, onClick: () => {
        ui4.copy(value);
        ui4.toast(`Copied ${v.key}.`);
      } }) : null,
      /* @__PURE__ */ jsx3(ui4.iconButton, { icon: "pencil", label: `Edit ${v.key}`, onClick: () => {
        e.draft = draftOf(v, e.previews);
        e.err = "";
        e.paste = void 0;
      } }),
      /* @__PURE__ */ jsx3(ui4.iconButton, { icon: "trash", label: `Delete ${v.key}`, onClick: () => askDelete(r, o, e, v) })
    ] })
  ] }, v.uuid ?? v.key);
}
function phoneHead(r, o, e, count, previews, readable, app) {
  return /* @__PURE__ */ jsxs3(ui4.box, { style: { gap: 10 }, children: [
    sectionHead(
      `${count} variable${count === 1 ? "" : "s"}`,
      readable.length ? /* @__PURE__ */ jsx3(ui4.iconButton, { icon: "copy", label: "Copy as .env", onClick: () => {
        ui4.copy(toDotenv(readable.map((v) => ({ key: v.key, value: valueOf(v) }))));
        ui4.toast(`Copied ${readable.length} variable${readable.length === 1 ? "" : "s"} as .env.`);
      } }, "copyall") : null,
      refresh(o.envsReading, () => void readEnvs(r, o))
    ),
    /* @__PURE__ */ jsxs3(ui4.box, { style: { flexDirection: "row", gap: 8 }, children: [
      /* @__PURE__ */ jsx3(ui4.button, { kind: "secondary", icon: "plus", onClick: () => {
        e.draft = draftOf(void 0, e.previews);
        e.paste = void 0;
        e.err = "";
      }, style: { flex: 1 }, children: "Add variable" }),
      /* @__PURE__ */ jsx3(ui4.button, { kind: "secondary", icon: "paperclip", onClick: () => {
        e.paste = e.paste === void 0 ? "" : void 0;
        e.draft = void 0;
        e.err = "";
      }, style: { flex: 1 }, children: "Paste .env" })
    ] }),
    app && (previews || e.previews) ? /* @__PURE__ */ jsx3(ui4.segmented, { label: "Which variables", style: { alignSelf: "stretch" }, value: e.previews ? "preview" : "production", options: [{ value: "production", label: "Production" }, { value: "preview", label: `Previews${previews ? ` ${previews}` : ""}` }], onChange: (v) => {
      e.previews = v === "preview";
      e.draft = void 0;
    } }, "which") : null
  ] });
}
function environmentTab(r, o) {
  if (o.envs === void 0 && !o.envsErr && !o.envsReading) void readEnvs(r, o);
  if (o.envsErr && !o.envs) return problem(o.envsErr);
  if (!o.envs) return loading("Reading variables…");
  const e = editOf(r);
  const app = r.type === "application";
  const previews = o.envs.filter((v) => v.is_preview).length;
  const vars = o.envs.filter((v) => !!v.is_preview === e.previews).sort((a, b) => a.key.localeCompare(b.key));
  const readable = vars.filter((v) => valueOf(v) != null);
  const hidden = vars.length > readable.length;
  const items = [];
  if (e.draft && !e.draft.was) items.push(editor(r, o, e));
  if (e.paste !== void 0) items.push(pastePanel(r, o, e));
  for (const v of vars) items.push(row(r, o, e, v));
  const redeploy = () => {
    e.changed = false;
    void press(r, paneOf(r), r.type.startsWith("standalone-") ? "restart" : "deploy");
  };
  return /* @__PURE__ */ jsxs3(ui4.box, { style: { gap: 8 }, children: [
    e.changed ? /* @__PURE__ */ jsxs3(ui4.box, { style: { flexDirection: "row", gap: "s4", alignItems: "flex-start", padding: "s4 s5", borderRadius: "card", backgroundColor: "accentSoft" }, children: [
      /* @__PURE__ */ jsx3(ui4.icon, { icon: "info", style: { width: 15, height: 15, color: "accent", flexShrink: 0 } }),
      /* @__PURE__ */ jsxs3(ui4.box, { style: { flex: 1, minWidth: 0, gap: 8 }, children: [
        /* @__PURE__ */ jsx3(ui4.text, { children: `Coolify uses the new variables from the next ${r.type.startsWith("standalone-") ? "restart" : "deploy"}.` }),
        /* @__PURE__ */ jsxs3(ui4.box, { style: { flexDirection: "row", gap: 6 }, children: [
          /* @__PURE__ */ jsx3(ui4.button, { kind: "primary", size: "sm", icon: r.type.startsWith("standalone-") ? "refresh" : "rocket", onClick: redeploy, children: r.type.startsWith("standalone-") ? "Restart now" : "Redeploy now" }),
          /* @__PURE__ */ jsx3(ui4.button, { kind: "ghost", size: "sm", onClick: () => void (e.changed = false), children: "Later" })
        ] })
      ] })
    ] }) : null,
    phone.on ? phoneHead(r, o, e, vars.length, previews, readable, app) : null,
    phone.on ? null : sectionHead(
      `${vars.length} variable${vars.length === 1 ? "" : "s"}`,
      app && (previews || e.previews) ? /* @__PURE__ */ jsx3(ui4.segmented, { label: "Which variables", value: e.previews ? "preview" : "production", options: [{ value: "production", label: "Production" }, { value: "preview", label: `Previews${previews ? ` ${previews}` : ""}` }], onChange: (v) => {
        e.previews = v === "preview";
        e.draft = void 0;
      } }, "which") : null,
      readable.length ? /* @__PURE__ */ jsx3(ui4.iconButton, { icon: "copy", label: "Copy as .env", onClick: () => {
        ui4.copy(toDotenv(readable.map((v) => ({ key: v.key, value: valueOf(v) }))));
        ui4.toast(`Copied ${readable.length} variable${readable.length === 1 ? "" : "s"} as .env.`);
      } }, "copyall") : null,
      /* @__PURE__ */ jsx3(ui4.button, { kind: "ghost", size: "sm", icon: "paperclip", onClick: () => {
        e.paste = e.paste === void 0 ? "" : void 0;
        e.draft = void 0;
        e.err = "";
      }, children: "Paste .env…" }, "paste"),
      /* @__PURE__ */ jsx3(ui4.button, { size: "sm", icon: "plus", onClick: () => {
        e.draft = draftOf(void 0, e.previews);
        e.paste = void 0;
        e.err = "";
      }, children: "Add variable" }, "add"),
      refresh(o.envsReading, () => void readEnvs(r, o))
    ),
    items.length ? list(items) : /* @__PURE__ */ jsx3(ui4.text, { style: { color: "text3", padding: 12 }, children: e.previews ? "No variables for previews." : "No variables yet." }),
    e.err && !e.draft && e.paste === void 0 ? problem(e.err) : null,
    hidden ? /* @__PURE__ */ jsx3(ui4.text, { style: phone.on ? { ...faint, whiteSpace: "normal" } : faint, children: "Values Coolify doesn't send need a token with read:sensitive; those set to hide once saved stay hidden." }) : null
  ] });
}

// agent.ts
import { settings as settings2, ui as ui5 } from "swarm";
var fence = (lines) => "```\n" + lines.join("\n") + "\n```";
function tail(lines, n = 40) {
  const last = lines.slice(-200);
  const first = last.findIndex((l) => /\b(error|err!|failed|fatal|exception)\b/i.test(l));
  const from = first >= 0 ? Math.max(0, Math.min(first - 5, last.length - n)) : last.length - n;
  return last.slice(Math.max(0, from), Math.max(0, from) + n);
}
function where(r) {
  const p = placeOf(r);
  return p ? ` (Coolify project ${p.project}, ${p.environment})` : "";
}
function fixPrompt(r, d, log) {
  const lines = logLines((log ?? d).logs).map((l) => l.output);
  const commit = d.commit && d.commit !== "HEAD" ? ` of commit ${d.commit.slice(0, 7)}${d.commit_message ? ` ("${d.commit_message.split("\n")[0]}")` : ""}` : "";
  return [
    `The Coolify deployment${commit} of ${displayName(r)}${where(r)} failed ${ago(d.created_at)}. Its uuid is ${r.uuid}; the deployment's is ${d.deployment_uuid}.`,
    lines.length ? `The end of its build log:

${fence(tail(lines))}` : "",
    `Read the whole log with \`swarm coolify deployment-log ${d.deployment_uuid}\`, find the cause and fix it. If it's in the code, commit and push the fix; if it's Coolify's setup (env vars, build pack, ports), say what to change, and change it with Coolify's tools if you have them. Then deploy again with \`swarm coolify deploy ${r.uuid} --wait\` and tell me whether it worked.`
  ].filter(Boolean).join("\n\n");
}
function lookPrompt(r) {
  const s = statusOf(r.status);
  return [
    `${displayName(r)}${where(r)} on Coolify is ${s.label.toLowerCase()} (${r.status}). Its uuid is ${r.uuid}.`,
    r.type === "service" ? "" : `Read its containers' logs with \`swarm coolify logs ${r.uuid} --lines 300\`, and its last deployments with \`swarm coolify show ${r.uuid}\`.`,
    "Find out why, and tell me what you found before changing anything on the server. If it's the code, fix it, push, and deploy with `swarm coolify deploy " + r.uuid + " --wait`."
  ].filter(Boolean).join(" ");
}
function setupPrompt() {
  const c = conn();
  const host = c ? baseOf(c.url).replace(/^https?:\/\//, "") : "my Coolify";
  return [
    `Put this project on my Coolify (${host}) as a new application, with the coolify MCP tools.`,
    "Start with its coolify_help tool (topic deploy_app_from_git), and look at how this repository builds and runs.",
    "Before creating anything, ask me which Coolify project and environment it goes in, its domain, and the secrets it needs; I'll give secrets through the Secrets plugin, never in the chat.",
    "Then create it, set its env vars, deploy with `swarm coolify deploy <uuid> --wait`, and check the site answers."
  ].join(" ");
}
function ask(r, prompt) {
  const project = r ? projectsOf(r)[0]?.id : void 0;
  ui5.prefill({ project, prompt });
}
var agentsCanSetUp = () => String(settings2.get("mcpAgents") ?? "") !== "";

// page.tsx
import { jsx as jsx4, jsxs as jsxs4 } from "swarm/jsx-runtime";
function parsePath(path) {
  const m = /^(.*?)(?:^|\/)r\/([^/]+)$/.exec(path);
  const base = m ? m[1] : path;
  const open = m ? decodeURIComponent(m[2]) : "";
  const parts = base.split("/").filter(Boolean);
  let view = { kind: "overview" };
  if (parts[0] === "deployments") view = { kind: "deployments" };
  else if (parts[0] === "servers") view = { kind: "servers" };
  else if (parts[0] === "p" && parts[1]) view = { kind: "project", uuid: decodeURIComponent(parts[1]) };
  return { view, base: parts.join("/"), open };
}
var join = (base, open) => open ? base ? `${base}/r/${open}` : `r/${open}` : base;
var openIn = (base, uuid) => {
  const r = uuid ? resource(uuid) : void 0;
  ui6.navTo(PAGE, join(base, uuid), r ? { title: displayName(r) } : void 0);
};
function resourceRow(r, base, open, why) {
  const s = statusOf(r.status);
  const going = deployingNow(r.uuid);
  const sub = why ?? (domains(r.fqdn)[0]?.replace(/^https?:\/\//, "") || sourceText(r));
  const linked = projectsOf(r);
  return /* @__PURE__ */ jsxs4(ui6.pressable, { label: `${displayName(r)}, ${going ? "Deploying" : s.label}`, checked: open === r.uuid, onClick: () => openIn(base, open === r.uuid ? "" : r.uuid), style: rowOf(), children: [
    /* @__PURE__ */ jsx4(ui6.icon, { icon: iconOf(r), style: { width: 15, height: 15, color: "text2", flexShrink: 0, alignSelf: "flex-start", marginTop: 2 } }),
    /* @__PURE__ */ jsxs4(ui6.box, { style: { flex: 1, minWidth: 0, gap: 2 }, children: [
      /* @__PURE__ */ jsx4(ui6.text, { style: { fontWeight: 500, ...line }, children: displayName(r) }),
      /* @__PURE__ */ jsx4(ui6.text, { style: { ...faint, ...line, color: why ? "amber" : "text3" }, children: sub })
    ] }),
    linked.length && !phone.on ? /* @__PURE__ */ jsxs4(ui6.box, { tooltip: `Built from ${linked.map((p) => p.name).join(", ")}`, style: { flexDirection: "row", gap: 4, alignItems: "center", flexShrink: 0 }, children: [
      /* @__PURE__ */ jsx4(ui6.icon, { icon: "folder", style: { width: 12, height: 12, color: "text3" } }),
      /* @__PURE__ */ jsx4(ui6.text, { style: faint, children: linked[0].name })
    ] }) : null,
    going ? badge("accent", "Deploying") : badge(s.tone, s.label)
  ] }, r.uuid);
}
function feedRow(d, base, open) {
  const r = resource(d.app);
  const s = deploymentStatus(d.status);
  const go = () => {
    if (!r) return;
    const p = paneOf(r);
    p.tab = "deployments";
    p.expanded = d.deployment_uuid;
    openIn(base, r.uuid);
  };
  return /* @__PURE__ */ jsxs4(ui6.pressable, { label: `${r ? displayName(r) : d.application_name ?? ""}: ${deploymentTitle(d, r)}, ${s.label}`, checked: open === d.app && !!r && looking.panes.get(r.uuid)?.expanded === d.deployment_uuid, onClick: go, style: rowOf(), children: [
    /* @__PURE__ */ jsx4(ui6.icon, { icon: deploying(d) ? "rocket" : d.status === "failed" ? "alert-circle" : "check-circle", style: { width: 15, height: 15, color: deploying(d) ? "accent" : d.status === "failed" ? "red" : "text3", flexShrink: 0, alignSelf: "flex-start", marginTop: 2 } }),
    /* @__PURE__ */ jsxs4(ui6.box, { style: { flex: 1, minWidth: 0, gap: 2 }, children: [
      /* @__PURE__ */ jsxs4(ui6.box, { style: { flexDirection: "row", gap: 6, alignItems: "baseline", minWidth: 0 }, children: [
        /* @__PURE__ */ jsx4(ui6.text, { style: phone.on ? { fontWeight: 500, ...line, flexShrink: 0, maxWidth: "60%" } : { fontWeight: 500, flexShrink: 0 }, children: r ? displayName(r) : d.application_name ?? "" }),
        d.commit && d.commit !== "HEAD" ? /* @__PURE__ */ jsx4(ui6.text, { style: { fontFamily: "mono", fontSize: 12, color: "text2", flexShrink: 0 }, children: d.commit.slice(0, 7) }) : null,
        /* @__PURE__ */ jsx4(ui6.text, { style: { ...line, color: "text2" }, children: deploymentTitle(d, r) })
      ] }),
      /* @__PURE__ */ jsx4(ui6.text, { style: fitted(faint), children: [r ? placeOf(r)?.project : "", howDeployed(d), ago(d.created_at), took(d)].filter(Boolean).join(" · ") })
    ] }),
    badge(s.tone, s.label)
  ] }, d.deployment_uuid);
}
function titleBar(title, count, ...end) {
  const c = conn();
  return /* @__PURE__ */ jsxs4(ui6.box, { style: { flex: 1, minWidth: 0, height: "100%", flexDirection: "row", gap: 6, alignItems: "center", paddingLeft: 16, paddingRight: 16 }, children: [
    /* @__PURE__ */ jsx4(ui6.text, { style: { fontSize: "prose", fontWeight: 600, ...line }, children: title }),
    count ? /* @__PURE__ */ jsx4(ui6.text, { style: { fontSize: "prose", color: "text3", flexShrink: 0 }, children: count }) : null,
    /* @__PURE__ */ jsx4(ui6.spacer, {}),
    end,
    c ? /* @__PURE__ */ jsx4(ui6.iconButton, { icon: "external", label: "Open Coolify", href: baseOf(c.url) }) : null,
    /* @__PURE__ */ jsx4(ui6.iconButton, { icon: "settings", label: "Coolify settings", href: `swarm://settings/${PAGE}/${PAGE}` })
  ] });
}
function phoneHead2(end) {
  const c = conn();
  const setup = agentsCanSetUp();
  return /* @__PURE__ */ jsxs4(ui6.box, { style: { flexDirection: "row", gap: 2, alignItems: "center", flexShrink: 0 }, children: [
    c ? end : null,
    c && setup ? (
      // New app as phones' apps have their action: a plus at the bar's end.
      /* @__PURE__ */ jsx4(ui6.pressable, { label: "New app", tooltip: "Set up a new app with an agent", onClick: () => ask(void 0, setupPrompt()), style: { width: 36, height: 36, alignItems: "center", justifyContent: "center", flexShrink: 0, borderRadius: "button", color: "text", active: { backgroundColor: "hover" } }, children: /* @__PURE__ */ jsx4(ui6.icon, { icon: "plus", style: { width: 22, height: 22, color: "currentColor" } }) })
    ) : null,
    /* @__PURE__ */ jsxs4(ui6.menu, { label: "", icon: "more", kind: "ghost", tooltip: "More", children: [
      c ? /* @__PURE__ */ jsx4(ui6.item, { icon: "external", label: "Open Coolify", href: baseOf(c.url) }) : null,
      /* @__PURE__ */ jsx4(ui6.item, { icon: "settings", label: "Coolify settings", href: `swarm://settings/${PAGE}/${PAGE}` })
    ] })
  ] });
}
var matches = (r, q) => {
  const p = placeOf(r);
  return [r.name, r.fqdn ?? "", sourceText(r), p?.project ?? "", r.uuid].some((s) => s.toLowerCase().includes(q));
};
function overview(base, open) {
  const all = state.list ?? [];
  const q = looking.search.trim().toLowerCase();
  if (q) {
    const hits = all.filter((r) => matches(r, q));
    return /* @__PURE__ */ jsxs4(ui6.box, { style: { gap: 6 }, children: [
      sectionHead(`${hits.length} found`),
      hits.length ? list(hits.map((r) => resourceRow(r, base, open))) : /* @__PURE__ */ jsx4(ui6.text, { style: { color: "text3", textAlign: "center", padding: 24 }, children: `Nothing matches ${looking.search.trim()}.` })
    ] });
  }
  const running2 = all.filter((r) => statusOf(r.status).running).length;
  const failedApps = all.filter((r) => r.type === "application" && lastDeployment(r.uuid)?.status === "failed");
  const attention = [
    ...all.filter((r) => trouble(r.status) === 2).map((r) => ({ r, why: `${statusOf(r.status).label}: ${r.status}` })),
    ...failedApps.filter((r) => trouble(r.status) !== 2).map((r) => ({ r, why: `Last deployment failed ${ago(lastDeployment(r.uuid)?.created_at)}` }))
  ];
  const recent = allRecent();
  const live = recent.filter(deploying);
  const done = recent.filter((d) => !deploying(d)).slice(0, 8);
  const day = Date.now() - 864e5;
  const failedToday = recent.filter((d) => d.status === "failed" && (parseTime(d.created_at) || 0) > day).length;
  return /* @__PURE__ */ jsxs4(ui6.box, { style: { gap: 18 }, children: [
    stats([
      { value: `${running2}/${all.length}`, label: "Running", tone: running2 === all.length ? "green" : void 0 },
      { value: String(attention.length), label: "Attention", tone: attention.length ? "amber" : void 0 },
      { value: String(live.length), label: "Deploying", tone: live.length ? "accent" : void 0 },
      { value: String(failedToday), label: "Failed today", tone: failedToday ? "red" : void 0 }
    ]),
    attention.length ? /* @__PURE__ */ jsxs4(ui6.box, { style: { gap: 6 }, children: [
      sectionHead("Needs attention"),
      list(attention.map(({ r, why }) => resourceRow(r, base, open, why)))
    ] }) : null,
    live.length ? /* @__PURE__ */ jsxs4(ui6.box, { style: { gap: 6 }, children: [
      sectionHead("Deploying now"),
      list(live.map((d) => feedRow(d, base, open)))
    ] }) : null,
    /* @__PURE__ */ jsxs4(ui6.box, { style: { gap: 6 }, children: [
      sectionHead("Recent deployments", /* @__PURE__ */ jsx4(ui6.link, { label: "All deployments", onClick: () => ui6.navTo(PAGE, "deployments", { title: "Deployments" }), style: { fontSize: "small" } }, "all")),
      done.length ? list(done.map((d) => feedRow(d, base, open))) : state.recentReading ? loading("Reading deployments…") : /* @__PURE__ */ jsx4(ui6.text, { style: { color: "text3", padding: 12 }, children: "No deployments yet." })
    ] }),
    linkedSection(base, open)
  ] });
}
function linkedSection(base, open) {
  const rows = state.projects.map((p) => ({ p, apps: (state.list ?? []).filter((r) => r.type === "application" && p.repo && builtFrom(r, p.repo)) })).filter((x) => x.apps.length).sort((a, b) => a.p.name.localeCompare(b.p.name));
  if (!rows.length) return null;
  return /* @__PURE__ */ jsxs4(ui6.box, { style: { gap: 6 }, children: [
    sectionHead("Your projects on Coolify"),
    list(
      rows.map(({ p, apps: apps2 }) => /* @__PURE__ */ jsxs4(ui6.box, { style: phone.on ? { flexDirection: "row", gap: 10, alignItems: "flex-start", padding: "12 14", flexWrap: "wrap" } : { flexDirection: "row", gap: 10, alignItems: "center", padding: "s4 s5" }, children: [
        /* @__PURE__ */ jsx4(ui6.projectIcon, { project: p.id }),
        /* @__PURE__ */ jsx4(ui6.text, { style: { fontWeight: 500, flexShrink: 0 }, children: p.name }),
        /* @__PURE__ */ jsx4(ui6.box, { style: { flex: 1, minWidth: 0, flexDirection: "row", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }, children: apps2.map((r) => /* @__PURE__ */ jsxs4(ui6.pressable, { label: `${displayName(r)}, ${statusOf(r.status).label}`, onClick: () => openIn(base, r.uuid), style: { flexDirection: "row", gap: 6, alignItems: "center", padding: phone.on ? "6 8" : "2 6", minHeight: phone.on ? 36 : void 0, borderRadius: "control", hover: { backgroundColor: "hover" } }, children: [
          /* @__PURE__ */ jsx4(ui6.text, { style: { fontSize: "small" }, children: displayName(r) }),
          badge(deployingNow(r.uuid) ? "accent" : statusOf(r.status).tone, deployingNow(r.uuid) ? "Deploying" : statusOf(r.status).label)
        ] }, r.uuid)) })
      ] }, p.id))
    )
  ] });
}
function shownDeployments() {
  const q = looking.search.trim().toLowerCase();
  return allRecent().filter((d) => {
    if (!q) return true;
    const r = resource(d.app);
    return [r?.name ?? d.application_name ?? "", d.commit ?? "", d.commit_message ?? "", r ? placeOf(r)?.project ?? "" : ""].some((s) => s.toLowerCase().includes(q));
  });
}
function phoneDeployments(base, open) {
  const all = shownDeployments();
  const q = looking.search.trim();
  if (!all.length) return state.recentReading ? loading("Reading deployments…") : /* @__PURE__ */ jsx4(ui6.text, { style: { color: "text3", textAlign: "center", padding: 24 }, children: q ? `Nothing matches ${q}.` : "No deployments yet." });
  const live = all.filter(deploying);
  const rest = all.filter((d) => !deploying(d));
  const rows = [];
  const headers = [];
  const section = (head, ds) => {
    if (!ds.length) return;
    headers.push(rows.length);
    rows.push({ head });
    ds.forEach((d, i) => rows.push({ d, last: i === ds.length - 1 }));
  };
  section("Now", live);
  section("Each application's last five", rest);
  return /* @__PURE__ */ jsx4(
    ui6.list,
    {
      count: rows.length,
      rowHeight: 60,
      headers,
      rowKey: (i) => {
        const x = rows[i];
        return "head" in x ? "h-" + x.head : x.d.deployment_uuid;
      },
      row: (i) => {
        const x = rows[i];
        if ("head" in x) return /* @__PURE__ */ jsx4(ui6.box, { style: { width: "100%", padding: "14 16 6", backgroundColor: "bg" }, children: sectionHead(x.head) });
        return /* @__PURE__ */ jsxs4(ui6.box, { style: { width: "100%", paddingLeft: 2, paddingRight: 2 }, children: [
          feedRow(x.d, base, open),
          x.last ? null : /* @__PURE__ */ jsx4(ui6.box, { style: { height: 1, marginLeft: 16, backgroundColor: "divider" } })
        ] });
      },
      style: { flexGrow: 1, minHeight: 0 }
    },
    "phone-deployments"
  );
}
function deploymentsView(base, open) {
  const q = looking.search.trim().toLowerCase();
  const all = shownDeployments();
  const live = all.filter(deploying);
  const rest = all.filter((d) => !deploying(d));
  if (!all.length) return state.recentReading ? loading("Reading deployments…") : /* @__PURE__ */ jsx4(ui6.text, { style: { color: "text3", textAlign: "center", padding: 24 }, children: q ? `Nothing matches ${looking.search.trim()}.` : "No deployments yet." });
  return /* @__PURE__ */ jsxs4(ui6.box, { style: { gap: 18 }, children: [
    live.length ? /* @__PURE__ */ jsxs4(ui6.box, { style: { gap: 6 }, children: [
      sectionHead("Now"),
      list(live.map((d) => feedRow(d, base, open)))
    ] }) : null,
    /* @__PURE__ */ jsxs4(ui6.box, { style: { gap: 6 }, children: [
      sectionHead("Each application's last five"),
      list(rest.map((d) => feedRow(d, base, open)))
    ] })
  ] });
}
function projectView(uuid, base, open) {
  const q = looking.search.trim().toLowerCase();
  const mine = (state.list ?? []).filter((r) => placeOf(r)?.projectUuid === uuid && (!q || matches(r, q)));
  const envs2 = /* @__PURE__ */ new Map();
  for (const r of mine) {
    const e = placeOf(r).environment;
    envs2.set(e, [...envs2.get(e) ?? [], r]);
  }
  if (!mine.length) return /* @__PURE__ */ jsx4(ui6.text, { style: { color: "text3", textAlign: "center", padding: 24 }, children: q ? `Nothing matches ${looking.search.trim()}.` : "Nothing in this project yet." });
  const order = (e) => e === "production" ? 0 : 1;
  return /* @__PURE__ */ jsx4(ui6.box, { style: { gap: 18 }, children: [...envs2].sort((a, b) => order(a[0]) - order(b[0]) || a[0].localeCompare(b[0])).map(([env, rs]) => /* @__PURE__ */ jsxs4(ui6.box, { style: { gap: 6 }, children: [
    sectionHead(env.charAt(0).toUpperCase() + env.slice(1)),
    list(rs.sort((a, b) => a.name.localeCompare(b.name)).map((r) => resourceRow(r, base, open)))
  ] }, env)) });
}
var openServers = ui6.store(/* @__PURE__ */ new Set(), { window: true });
function serversView(base, open) {
  if (!state.servers && !state.serversErr) {
    if (!state.serversAt) void readServers();
    return loading("Reading servers…");
  }
  if (state.serversErr && !state.servers) return problem(state.serversErr);
  const servers2 = state.servers ?? [];
  if (!servers2.length) return /* @__PURE__ */ jsx4(ui6.text, { style: { color: "text3", textAlign: "center", padding: 24 }, children: "No servers this token may see." });
  return list(
    servers2.map((s) => {
      const reachable = s.settings?.is_reachable !== false && s.settings?.is_usable !== false;
      const expanded = openServers.has(s.uuid);
      const res = state.serverRes.get(s.uuid);
      return /* @__PURE__ */ jsxs4(ui6.box, { children: [
        /* @__PURE__ */ jsxs4(
          ui6.pressable,
          {
            label: `${s.name}, ${reachable ? "Reachable" : "Unreachable"}`,
            checked: expanded,
            onClick: () => {
              if (expanded) openServers.delete(s.uuid);
              else {
                openServers.add(s.uuid);
                if (!res) void readServerResources(s.uuid);
              }
            },
            style: { ...rowOf(), checked: {} },
            children: [
              /* @__PURE__ */ jsx4(ui6.icon, { icon: "server", style: { width: 15, height: 15, color: "text2", flexShrink: 0, alignSelf: "flex-start", marginTop: 2 } }),
              /* @__PURE__ */ jsxs4(ui6.box, { style: { flex: 1, minWidth: 0, gap: 2 }, children: [
                /* @__PURE__ */ jsx4(ui6.text, { style: { fontWeight: 500, ...line }, children: s.name }),
                /* @__PURE__ */ jsx4(ui6.text, { style: { ...faint, ...line }, children: [phone.on && s.settings?.is_build_server ? "Build server" : "", s.ip && s.ip !== "host.docker.internal" ? s.ip : "This machine", s.proxy_type && s.proxy_type !== "NONE" ? `${s.proxy_type.charAt(0) + s.proxy_type.slice(1).toLowerCase()} proxy` : "", s.settings?.concurrent_builds ? `${s.settings.concurrent_builds} builds at once` : ""].filter(Boolean).join(" · ") })
              ] }),
              s.settings?.is_build_server && !phone.on ? badge("muted", "Build server") : null,
              badge(reachable ? "green" : "red", reachable ? "Reachable" : "Unreachable"),
              /* @__PURE__ */ jsx4(ui6.icon, { icon: expanded ? "chevron-down" : "chevron-right", style: { width: 12, height: 12, color: "text3" } })
            ]
          }
        ),
        expanded ? /* @__PURE__ */ jsxs4(ui6.box, { style: phone.on ? { paddingLeft: 8, paddingRight: 8, paddingBottom: 8, gap: 0 } : { paddingLeft: 36, paddingRight: 12, paddingBottom: 10, gap: 2 }, children: [
          res === void 0 ? loading() : typeof res === "string" ? problem(res) : res.length === 0 ? /* @__PURE__ */ jsx4(ui6.text, { style: faint, children: "Nothing runs here." }) : null,
          Array.isArray(res) ? res.map((x) => {
            const r = resource(x.uuid);
            const st = statusOf(x.status);
            return /* @__PURE__ */ jsxs4(ui6.pressable, { label: `${displayName(x)}, ${st.label}`, onClick: () => r && openIn(base, r.uuid), style: { flexDirection: "row", width: "100%", gap: 8, alignItems: "center", padding: "s2 s3", minHeight: phone.on ? 40 : void 0, borderRadius: "control", hover: { backgroundColor: "hover" } }, children: [
              /* @__PURE__ */ jsx4(ui6.icon, { icon: iconOf(x), style: { width: 13, height: 13, color: "text3" } }),
              /* @__PURE__ */ jsx4(ui6.text, { style: { ...line, flex: 1 }, children: displayName(x) }),
              /* @__PURE__ */ jsx4(ui6.text, { style: fitted(faint), children: r ? placeOf(r)?.project ?? "" : typeLabel(x.type) }),
              badge(st.tone, st.label)
            ] }, x.uuid);
          }) : null
        ] }) : null
      ] }, s.uuid);
    })
  );
}
function board(view, base, open, head = false) {
  const c = conn();
  let title = "Overview";
  let count = "";
  let body;
  let search = true;
  let end = [refresh(state.reading || state.recentReading, () => void readList().then(() => readRecent()))];
  if (view.kind === "deployments") title = "Deployments";
  else if (view.kind === "servers") {
    title = "Servers";
    search = false;
    end = [refresh(false, () => void readServers().then(() => [...openServers].forEach((s) => void readServerResources(s))))];
    count = state.servers ? String(state.servers.length) : "";
  } else if (view.kind === "project") {
    const any = (state.list ?? []).find((r) => placeOf(r)?.projectUuid === view.uuid);
    title = any ? placeOf(any).project : "Project";
    count = String((state.list ?? []).filter((r) => placeOf(r)?.projectUuid === view.uuid).length);
  } else {
    if (agentsCanSetUp() && !phone.on) end.unshift(
      /* @__PURE__ */ jsx4(ui6.box, { style: { flexShrink: 0, justifyContent: "center", marginRight: 4 }, children: /* @__PURE__ */ jsx4(ui6.button, { kind: "primary", size: "sm", icon: "plus", tooltip: "Set up a new app with an agent", onClick: () => ask(void 0, setupPrompt()), children: "New app" }) }, "new")
    );
  }
  if (head) return phone.on ? phoneHead2(end) : titleBar(title, count, ...c ? end : []);
  if (!c) {
    body = empty("coolify.svg", "Connect Coolify", "Give its URL and an API token, and its applications, services and databases show here.", /* @__PURE__ */ jsx4(ui6.link, { label: "Connect in Settings…", href: `swarm://settings/${PAGE}/${PAGE}` }));
    search = false;
    end = [];
  } else if (state.err && !state.list) {
    body = empty("alert-circle", "Coolify didn't answer", state.err, /* @__PURE__ */ jsx4(ui6.button, { onClick: () => void readList(), children: "Try again" }));
    search = false;
  } else if (!state.list) {
    body = view.kind === "overview" && !phone.on ? overviewBones() : loading("Reading Coolify…", true);
  } else if (state.list.length === 0 && view.kind !== "servers") {
    body = empty("cube", "Nothing deployed yet", "Coolify has nothing this token may see.", agentsCanSetUp() ? /* @__PURE__ */ jsx4(ui6.button, { onClick: () => ask(void 0, setupPrompt()), children: "Set up an app with an agent…" }) : void 0);
  } else if (phone.on && view.kind === "deployments") {
    body = /* @__PURE__ */ jsxs4(ui6.box, { style: { flexGrow: 1, minHeight: 0 }, children: [
      state.err ? /* @__PURE__ */ jsx4(ui6.box, { style: { ...columnStyle(), paddingBottom: 8 }, children: problem(state.err) }) : null,
      phoneDeployments(base, open)
    ] });
  } else {
    const inner = view.kind === "overview" ? overview(base, open) : view.kind === "deployments" ? deploymentsView(base, open) : view.kind === "project" ? projectView(view.uuid, base, open) : serversView(base, open);
    body = /* @__PURE__ */ jsx4(ui6.scroll, { style: { flexGrow: 1, minHeight: 0 }, children: /* @__PURE__ */ jsxs4(ui6.box, { style: { ...columnStyle(), gap: phone.on ? 20 : 16, paddingBottom: phone.on ? 32 : 24 }, children: [
      state.err ? problem(state.err) : null,
      inner
    ] }) });
  }
  return /* @__PURE__ */ jsxs4(ui6.box, { style: { flexGrow: 1, minHeight: 0 }, children: [
    search && state.list ? /* @__PURE__ */ jsx4(ui6.box, { style: { ...columnStyle(), flexShrink: 0, paddingTop: phone.on ? 8 : 20, paddingBottom: 12 }, children: searchField("search", looking.search, view.kind === "deployments" ? "Search deployments" : "Search apps, domains, projects", (v) => void (looking.search = v)) }) : /* @__PURE__ */ jsx4(ui6.box, { style: { height: phone.on ? 8 : 20, flexShrink: 0 } }),
    body
  ] });
}
function deploymentRow(r, d, o, p) {
  const s = deploymentStatus(d.status);
  const open = p.expanded === d.deployment_uuid;
  const toggle = () => {
    p.expanded = open ? "" : d.deployment_uuid;
    if (!open) {
      if (d.logs) logRead(o, d.deployment_uuid, d);
      else void readLog(d.deployment_uuid, o);
    }
  };
  return /* @__PURE__ */ jsxs4(ui6.box, { style: { minWidth: 0 }, children: [
    /* @__PURE__ */ jsxs4(ui6.pressable, { label: `${s.label} deployment ${d.commit?.slice(0, 7) ?? ""}`, checked: open, onClick: toggle, style: { ...rowOf(), checked: {} }, children: [
      /* @__PURE__ */ jsxs4(ui6.box, { style: { flex: 1, minWidth: 0, gap: 2 }, children: [
        /* @__PURE__ */ jsxs4(ui6.box, { style: { flexDirection: "row", gap: 8, alignItems: "baseline", minWidth: 0 }, children: [
          d.commit && d.commit !== "HEAD" ? /* @__PURE__ */ jsx4(ui6.text, { style: { fontFamily: "mono", fontSize: 12, flexShrink: 0 }, children: d.commit.slice(0, 7) }) : null,
          /* @__PURE__ */ jsx4(ui6.text, { style: line, children: deploymentTitle(d, r) })
        ] }),
        /* @__PURE__ */ jsx4(ui6.text, { style: fitted(faint), children: [howDeployed(d), ago(d.created_at), took(d)].filter(Boolean).join(" · ") })
      ] }),
      badge(s.tone, s.label),
      /* @__PURE__ */ jsx4(ui6.icon, { icon: open ? "chevron-down" : "chevron-right", style: { width: 12, height: 12, color: "text3" } })
    ] }),
    open ? deploymentLog(r, d, o, p) : null
  ] }, d.deployment_uuid);
}
function deploymentLog(r, d, o, p) {
  const log = o.depLogs.get(d.deployment_uuid);
  if (typeof log === "string") return /* @__PURE__ */ jsx4(ui6.box, { style: { padding: "s3 s5" }, children: problem(log) });
  if (!log) {
    void readLog(d.deployment_uuid, o);
    return loading("Reading the log…");
  }
  const lines = logLines(log.logs);
  const image = o.images?.find((i) => sameCommit(d.commit, i.tag));
  const actions = [];
  const size = phone.on ? "md" : "sm";
  const wide = phone.on ? { flex: 1 } : void 0;
  if (d.status === "failed") actions.push(/* @__PURE__ */ jsx4(ui6.button, { size, kind: "primary", icon: "sparkle", onClick: () => ask(r, fixPrompt(r, d, log)), style: wide, children: "Ask an agent to fix it" }, "fix"));
  if (deploying(d)) actions.push(/* @__PURE__ */ jsx4(ui6.button, { size, kind: phone.on ? "secondary" : "ghost", onClick: () => void cancelDeployment(d, p), style: wide, children: "Cancel deployment" }, "cancel"));
  if (image && !image.is_current && d.status === "finished") actions.push(/* @__PURE__ */ jsx4(ui6.button, { size, icon: "undo", disabled: !!p.busy, onClick: () => void press(r, p, { rollback: image.tag }), style: wide, children: p.busy === "rollback" ? "Rolling back…" : "Roll back to this" }, "rollback"));
  if (image?.is_current) actions.push(/* @__PURE__ */ jsx4(ui6.tag, { tone: "green", children: "Running now" }, "current"));
  const text = logText(lines.map((l) => l.output).join("\n"));
  const title = `${displayName(r)}: ${deploymentTitle(d, r)}${d.commit && d.commit !== "HEAD" ? ` (${d.commit.slice(0, 7)})` : ""}`;
  return /* @__PURE__ */ jsxs4(ui6.box, { style: { gap: 8, padding: phone.on ? "4 12 14" : "s2 s5 s4", minWidth: 0 }, children: [
    actions.length ? /* @__PURE__ */ jsx4(ui6.box, { style: { flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap" }, children: actions }) : null,
    lines.length ? logBox(`deplog-${d.deployment_uuid}`, text, 360, { title }) : /* @__PURE__ */ jsx4(ui6.text, { style: faint, children: log.logs == null ? "The token may not read logs: give it read:sensitive in Coolify." : "No lines yet." })
  ] });
}
function overviewTab(r, o) {
  const s = statusOf(r.status);
  const last = lastDeployment(r.uuid) ?? o.deps?.[0];
  const lastDone = (o.deps ?? []).find((d) => d.status === "finished");
  const facts = [fact("Status", [badge(s.tone, s.label), /* @__PURE__ */ jsx4(ui6.text, { style: faint, children: r.status }, "raw")])];
  const doms = domains(r.fqdn);
  if (doms.length) facts.push(fact("Domains", doms.map((d) => /* @__PURE__ */ jsx4(ui6.link, { label: d.replace(/^https?:\/\//, ""), href: /^https?:\/\//.test(d) ? d : `https://${d}` }, d))));
  if (r.type === "application") {
    facts.push(fact("Source", /* @__PURE__ */ jsx4(ui6.text, { style: { ...line, color: "text2" }, selectable: true, children: sourceText(r) })));
    if (r.build_pack) facts.push(fact("Build pack", /* @__PURE__ */ jsx4(ui6.text, { style: { color: "text2" }, children: r.build_pack })));
    if (lastDone?.commit && lastDone.commit !== "HEAD") facts.push(fact("Running commit", [/* @__PURE__ */ jsx4(ui6.text, { style: { fontFamily: "mono", fontSize: 12 }, children: lastDone.commit.slice(0, 7) }, "sha"), /* @__PURE__ */ jsx4(ui6.text, { style: { ...line, color: "text2" }, children: lastDone.commit_message?.split("\n")[0] ?? "" }, "msg")]));
    if (last) facts.push(fact("Last deployment", [badge(deploymentStatus(last.status).tone, deploymentStatus(last.status).label), /* @__PURE__ */ jsx4(ui6.text, { style: faint, children: [howDeployed(last), ago(last.created_at), took(last)].filter(Boolean).join(" · ") }, "when")]));
    if (r.ports_exposes) facts.push(fact("Ports", /* @__PURE__ */ jsx4(ui6.text, { style: { fontFamily: "mono", fontSize: 12 }, children: r.ports_exposes })));
    facts.push(fact("Health check", /* @__PURE__ */ jsx4(ui6.text, { style: { color: "text2" }, children: r.health_check_enabled ? `On, ${r.health_check_path || "/"}` : "Off" })));
  }
  if (r.type === "service") {
    const parts = [...r.applications ?? [], ...r.databases ?? []];
    if (r.service_type) facts.push(fact("Template", /* @__PURE__ */ jsx4(ui6.text, { style: { color: "text2" }, children: r.service_type })));
    if (parts.length)
      facts.push(
        fact(
          "Containers",
          /* @__PURE__ */ jsx4(ui6.box, { style: { gap: 4, flex: 1 }, children: parts.map((p) => phone.on ? (
            // On a phone, the image under the name: beside it, both were cut to a few letters.
            /* @__PURE__ */ jsxs4(ui6.box, { style: { flexDirection: "row", gap: 8, alignItems: "center", width: "100%" }, children: [
              /* @__PURE__ */ jsxs4(ui6.box, { style: { flex: 1, minWidth: 0, gap: 1 }, children: [
                /* @__PURE__ */ jsx4(ui6.text, { style: line, children: p.name }),
                p.image ? /* @__PURE__ */ jsx4(ui6.text, { style: { ...faint, ...line }, children: p.image }) : null
              ] }),
              p.status ? badge(statusOf(p.status).tone, statusOf(p.status).label) : null
            ] }, p.name)
          ) : /* @__PURE__ */ jsxs4(ui6.box, { style: { flexDirection: "row", gap: 6, alignItems: "center" }, children: [
            /* @__PURE__ */ jsx4(ui6.text, { style: { ...line, flex: 1 }, children: p.name }),
            p.image ? /* @__PURE__ */ jsx4(ui6.text, { style: { ...faint, ...line }, children: p.image }) : null,
            p.status ? badge(statusOf(p.status).tone, statusOf(p.status).label) : null
          ] }, p.name)) })
        )
      );
  }
  if (r.type.startsWith("standalone-")) {
    if (r.image) facts.push(fact("Image", /* @__PURE__ */ jsx4(ui6.text, { style: { fontFamily: "mono", fontSize: 12 }, children: r.image })));
    facts.push(fact("Reached from", /* @__PURE__ */ jsx4(ui6.text, { style: { color: "text2" }, children: r.is_public ? `Outside, on port ${r.public_port ?? "?"}` : "Its network only" })));
  }
  if (r.last_online_at) facts.push(fact("Last online", /* @__PURE__ */ jsx4(ui6.text, { style: { color: "text2" }, children: ago(r.last_online_at) })));
  const linked = projectsOf(r);
  facts.push(
    fact(
      "Swarm project",
      linked.length ? linked.map((p) => /* @__PURE__ */ jsxs4(ui6.pressable, { label: `New thread in ${p.name}`, onClick: () => ui6.prefill({ project: p.id }), style: { flexDirection: "row", gap: 6, alignItems: "center", padding: "2 6", borderRadius: "control", hover: { backgroundColor: "hover" } }, children: [
        /* @__PURE__ */ jsx4(ui6.projectIcon, { project: p.id }),
        /* @__PURE__ */ jsx4(ui6.text, { children: p.name })
      ] }, p.id)) : /* @__PURE__ */ jsx4(ui6.text, { style: faint, children: r.type === "application" ? "None of your projects is its repository" : "—" })
    )
  );
  facts.push(fact("uuid", [/* @__PURE__ */ jsx4(ui6.text, { style: { fontFamily: "mono", fontSize: 12, color: "text2" }, selectable: true, children: r.uuid }, "u"), /* @__PURE__ */ jsx4(ui6.iconButton, { icon: "copy", label: "Copy uuid", onClick: () => ui6.copy(r.uuid), style: { width: 20, height: 20 } }, "c")]));
  return list(facts);
}
function deploymentsTab(r, o, p) {
  if (o.images === void 0) {
    o.images = [];
    void readImages(r.uuid, o);
  }
  let body;
  if (o.depsErr && !o.deps) body = problem(o.depsErr);
  else if (!o.deps) body = loading("Reading deployments…");
  else if (o.deps.length === 0) body = /* @__PURE__ */ jsx4(ui6.text, { style: { color: "text3", padding: 12 }, children: "Never deployed." });
  else body = list(o.deps.map((d) => deploymentRow(r, d, o, p)));
  return /* @__PURE__ */ jsxs4(ui6.box, { style: { gap: 6 }, children: [
    sectionHead("Last deployments", refresh(o.depsReading, () => void readDeployments(r.uuid, o))),
    body
  ] });
}
function keepLive(r, o, p, on) {
  if (!on) {
    if (looking.liveFor === r.uuid && looking.liveTimer !== void 0) clearTimeout(looking.liveTimer);
    if (looking.liveFor === r.uuid) looking.liveTimer = void 0;
    return;
  }
  if (looking.liveTimer !== void 0 && looking.liveFor === r.uuid) return;
  if (looking.liveTimer !== void 0) clearTimeout(looking.liveTimer);
  looking.liveFor = r.uuid;
  looking.liveTimer = setTimeout(() => {
    looking.liveTimer = void 0;
    if (looking.shown === r.uuid && p.tab === "logs" && p.live) void readLogs(r, o);
  }, 5e3);
}
function logsTab(r, o, p) {
  if (o.logs === void 0 && !o.logsReading && !o.logsErr) void readLogs(r, o);
  keepLive(r, o, p, p.live && looking.shown === r.uuid);
  const all = logText(o.logs ?? "", 1 << 30).split("\n").filter((l, i, a) => l || i < a.length - 1);
  const errors = all.filter(errorLine).length;
  const q = p.filter.trim().toLowerCase();
  const lines = all.filter((l) => (!p.errorsOnly || errorLine(l)) && (!q || l.toLowerCase().includes(q)));
  const text = logText(lines.join("\n"));
  const said2 = [`The last ${o.lines.toLocaleString()} lines`, q || p.errorsOnly ? `${lines.length} shown` : "", text.length < lines.join("\n").length ? "the newest 30 KB of them" : ""].filter(Boolean).join(", ");
  let body;
  if (o.logsErr) body = problem(/permission|may not|sensitive/i.test(o.logsErr) ? `${o.logsErr} Logs need a token with read:sensitive.` : o.logsErr);
  else if (o.logs === void 0) body = loading("Reading logs…");
  else if (!all.length) body = /* @__PURE__ */ jsx4(ui6.text, { style: { color: "text3", padding: 12 }, children: "No lines: it may not be running." });
  else if (!lines.length) body = /* @__PURE__ */ jsx4(ui6.text, { style: { color: "text3", padding: 12 }, children: p.errorsOnly && !q ? "No errors in these lines." : `No line has ${p.filter.trim()}.` });
  else body = logBox(`logs-${r.uuid}`, text, 560, { title: `${displayName(r)}: its containers' last lines` });
  return /* @__PURE__ */ jsxs4(ui6.box, { style: { gap: phone.on ? 10 : 8, minWidth: 0 }, children: [
    phone.on ? searchField("logfilter", p.filter, "Filter lines", (v) => void (p.filter = v)) : null,
    /* @__PURE__ */ jsxs4(ui6.box, { style: { flexDirection: "row", gap: 8, alignItems: "center" }, children: [
      phone.on ? null : /* @__PURE__ */ jsx4(ui6.box, { style: { flex: 1, minWidth: 120 }, children: searchField("logfilter", p.filter, "Filter lines", (v) => void (p.filter = v)) }),
      /* @__PURE__ */ jsx4(
        ui6.select,
        {
          value: String(o.lines),
          options: [{ value: "100", label: "100 lines" }, { value: "500", label: "500 lines" }, { value: "2000", label: "2,000 lines" }],
          onChange: (v) => {
            o.lines = Number(v);
            void readLogs(r, o);
          }
        }
      ),
      /* @__PURE__ */ jsx4(ui6.box, { tooltip: "Read them again every 5 seconds", style: { flexShrink: 0 }, children: /* @__PURE__ */ jsx4(ui6.toggle, { checked: p.live, label: "Live", onChange: (v) => void (p.live = v) }) }),
      phone.on ? /* @__PURE__ */ jsx4(ui6.spacer, {}) : null,
      refresh(o.logsReading, () => void readLogs(r, o))
    ] }),
    /* @__PURE__ */ jsxs4(ui6.box, { style: { flexDirection: "row", gap: 8, alignItems: "center", minHeight: phone.on ? 36 : 24 }, children: [
      /* @__PURE__ */ jsx4(ui6.checkbox, { label: errors ? `Errors only (${errors})` : "Errors only", checked: p.errorsOnly, disabled: !errors && !p.errorsOnly, onChange: (v) => void (p.errorsOnly = v) }),
      /* @__PURE__ */ jsx4(ui6.spacer, {})
    ] }),
    body,
    all.length ? /* @__PURE__ */ jsx4(ui6.text, { style: phone.on ? { ...faint, whiteSpace: "normal" } : faint, children: `${said2}. Select to copy part; the newest are at the end.` }) : null
  ] });
}
function askStop(r, p) {
  if (!askFirst) return void (p.confirmStop = true);
  const at = domains(r.fqdn).map((d) => d.replace(/^https?:\/\//, ""));
  void askFirst({ title: `Stop ${displayName(r)}?`, text: `${at.length ? `${at.join(", ")} stop${at.length === 1 ? "s" : ""} answering` : "It goes offline"} until it's started again.`, action: `Stop ${displayName(r)}`, cancel: "Keep it running", danger: true }).then((yes) => yes && void press(r, p, "stop"));
}
function resourcePane(r, uuid, base) {
  const c = conn();
  const head = /* @__PURE__ */ jsxs4(ui6.box, { dragWindow: true, style: top, children: [
    phone.on ? null : /* @__PURE__ */ jsx4(ui6.iconButton, { icon: "x", label: "Close", onClick: () => ui6.navTo(PAGE, base) }),
    /* @__PURE__ */ jsx4(ui6.spacer, {}),
    r && c ? /* @__PURE__ */ jsx4(ui6.iconButton, { icon: "external", label: "Open in Coolify", href: dashboardUrl(c, r, placeOf(r)) }) : null
  ] });
  if (!r || !c) {
    return /* @__PURE__ */ jsxs4(ui6.box, { style: { flexGrow: 1, minHeight: 0 }, children: [
      head,
      state.list ? empty("cube", "Not in Coolify", `Coolify has no resource ${uuid}, or this token can't see it.`) : loading("Reading Coolify…", true)
    ] });
  }
  const o = openedOf(r);
  const p = paneOf(r);
  const s = statusOf(r.status);
  const app = r.type === "application";
  const deployable = app || r.type === "service";
  const doing = (what) => p.busy === what;
  const place = placeOf(r);
  const going = deployingNow(r.uuid);
  const last = lastDeployment(r.uuid) ?? o.deps?.[0];
  const wide = phone.on ? { flex: 1 } : void 0;
  const tabs = [{ value: "overview", label: "Overview" }, ...app ? [{ value: "deployments", label: phone.on ? "Deploys" : "Deployments" }] : [], ...r.type !== "service" ? [{ value: "logs", label: "Logs" }] : [], { value: "environment", label: phone.on ? "Variables" : "Environment" }];
  if (!tabs.some((t) => t.value === p.tab)) p.tab = "overview";
  const deploying2 = o.deps?.find(deploying);
  if (deploying2 && p.auto !== deploying2.deployment_uuid) {
    p.auto = deploying2.deployment_uuid;
    if (!p.expanded) p.expanded = deploying2.deployment_uuid;
  }
  if (p.failed !== o.failed) {
    p.failed = o.failed;
    if (o.failed) {
      p.tab = "deployments";
      p.expanded = o.failed;
    }
  }
  return /* @__PURE__ */ jsx4(ui6.box, { style: { flexGrow: 1, minHeight: 0 }, children: /* @__PURE__ */ jsx4(ui6.scroll, { style: { flexGrow: 1, minHeight: 0, minWidth: 0 }, children: /* @__PURE__ */ jsxs4(ui6.box, { style: { padding: phone.on ? "8 16 32" : "s6 s7 s7", gap: phone.on ? 16 : 14, width: "100%", minWidth: 0 }, children: [
    /* @__PURE__ */ jsxs4(ui6.box, { style: { gap: 4 }, children: [
      /* @__PURE__ */ jsxs4(ui6.box, { style: { flexDirection: "row", gap: 8, alignItems: "center" }, children: [
        /* @__PURE__ */ jsx4(ui6.icon, { icon: iconOf(r), style: { width: 18, height: 18, color: "text2" } }),
        /* @__PURE__ */ jsx4(ui6.text, { style: { fontSize: "display", fontWeight: 600, ...line }, selectable: true, children: displayName(r) }),
        /* @__PURE__ */ jsx4(ui6.spacer, {}),
        /* @__PURE__ */ jsx4(ui6.iconButton, { icon: "external", label: "Open in Coolify", href: dashboardUrl(c, r, placeOf(r)) }),
        phone.on ? null : /* @__PURE__ */ jsx4(ui6.iconButton, { icon: "x", label: "Close", onClick: () => ui6.navTo(PAGE, base) })
      ] }),
      /* @__PURE__ */ jsxs4(ui6.box, { style: { flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }, children: [
        going ? badge("accent", "Deploying") : badge(s.tone, s.label),
        /* @__PURE__ */ jsx4(ui6.text, { style: faint, children: [typeLabel(r.type), place ? `${place.project} / ${place.environment}` : ""].filter(Boolean).join(" · ") })
      ] }),
      r.description ? /* @__PURE__ */ jsx4(ui6.text, { style: { color: "text2", marginTop: 4 }, children: r.description }) : null
    ] }),
    /* @__PURE__ */ jsxs4(ui6.box, { style: { flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }, children: [
      deployable ? /* @__PURE__ */ jsx4(ui6.button, { kind: "primary", icon: "rocket", disabled: !!p.busy || going, onClick: () => void press(r, p, "deploy"), style: wide, children: doing("deploy") || going ? "Deploying…" : app ? "Deploy" : "Redeploy" }) : s.running ? null : /* @__PURE__ */ jsx4(ui6.button, { kind: "primary", icon: "play", disabled: !!p.busy, onClick: () => void press(r, p, "start"), style: wide, children: doing("start") ? "Starting…" : "Start" }),
      s.running ? /* @__PURE__ */ jsx4(ui6.button, { icon: "refresh", disabled: !!p.busy, onClick: () => void press(r, p, "restart"), style: wide, children: doing("restart") ? "Restarting…" : "Restart" }) : null,
      /* @__PURE__ */ jsxs4(ui6.menu, { label: phone.on ? "" : "More actions", tooltip: "More actions", icon: "more", kind: phone.on ? "secondary" : "ghost", children: [
        app ? /* @__PURE__ */ jsx4(ui6.item, { icon: "hammer", label: "Rebuild without cache", onClick: () => void press(r, p, "force") }) : null,
        deployable && !s.running ? /* @__PURE__ */ jsx4(ui6.item, { icon: "play", label: "Start", onClick: () => void press(r, p, "start") }) : null,
        /* @__PURE__ */ jsx4(ui6.item, { icon: "sparkle", label: "Ask an agent about it…", onClick: () => ask(r, lookPrompt(r)) }),
        /* @__PURE__ */ jsx4(ui6.item, { icon: "copy", label: "Copy uuid", onClick: () => ui6.copy(r.uuid) }),
        s.running ? /* @__PURE__ */ jsx4(ui6.separator, {}) : null,
        s.running ? /* @__PURE__ */ jsx4(ui6.item, { icon: "stop", label: "Stop…", danger: true, onClick: () => askStop(r, p) }) : null
      ] })
    ] }),
    p.confirmStop && s.running ? (
      // Stopping takes it offline: asked, as Swarm asks before what can't be undone at once.
      /* @__PURE__ */ jsxs4(ui6.box, { style: { flexDirection: "row", gap: "s4", alignItems: "flex-start", padding: "s4 s5", borderRadius: "card", backgroundColor: "redSoft" }, children: [
        /* @__PURE__ */ jsx4(ui6.icon, { icon: "stop", style: { width: 15, height: 15, color: "red", flexShrink: 0 } }),
        /* @__PURE__ */ jsxs4(ui6.box, { style: { flex: 1, minWidth: 0, gap: 8 }, children: [
          /* @__PURE__ */ jsx4(ui6.text, { style: { fontWeight: 500 }, children: `Stop ${displayName(r)}?` }),
          /* @__PURE__ */ jsx4(ui6.text, { style: { fontSize: "small", color: "text2" }, children: `${domains(r.fqdn).length ? `${domains(r.fqdn).map((d) => d.replace(/^https?:\/\//, "")).join(", ")} stop${domains(r.fqdn).length === 1 ? "s" : ""} answering` : "It goes offline"} until it's started again.` }),
          /* @__PURE__ */ jsxs4(ui6.box, { style: { flexDirection: "row", gap: 6 }, children: [
            /* @__PURE__ */ jsx4(ui6.button, { kind: "danger", size: "sm", disabled: !!p.busy, onClick: () => {
              p.confirmStop = false;
              void press(r, p, "stop");
            }, children: `Stop ${displayName(r)}` }),
            /* @__PURE__ */ jsx4(ui6.button, { kind: "ghost", size: "sm", onClick: () => void (p.confirmStop = false), children: "Keep it running" })
          ] })
        ] })
      ] })
    ) : null,
    p.actErr ? problem(p.actErr) : null,
    app && last?.status === "failed" && !going ? (
      // Swarm's own error row (thread.go): the icon at the top, beside what it says.
      /* @__PURE__ */ jsxs4(ui6.box, { style: { flexDirection: "row", gap: "s4", alignItems: "flex-start", padding: "s4 s5", borderRadius: "card", backgroundColor: "redSoft" }, children: [
        /* @__PURE__ */ jsx4(ui6.icon, { icon: "alert-circle", style: { width: 15, height: 15, color: "red", flexShrink: 0 } }),
        /* @__PURE__ */ jsxs4(ui6.box, { style: { flex: 1, minWidth: 0, gap: 2 }, children: [
          /* @__PURE__ */ jsx4(ui6.text, { style: { fontWeight: 500 }, children: `The last deployment failed ${ago(last.created_at)}` }),
          /* @__PURE__ */ jsx4(ui6.text, { style: { fontSize: "small", color: "text2" }, children: deploymentTitle(last, r) }),
          /* @__PURE__ */ jsxs4(ui6.box, { style: { flexDirection: "row", gap: 6, marginTop: 8, flexWrap: "wrap" }, children: [
            /* @__PURE__ */ jsx4(ui6.button, { size: "sm", kind: "dangerSolid", icon: "sparkle", onClick: async () => {
              const c2 = conn();
              const log = c2 ? await deployment(c2, last.deployment_uuid).catch(() => void 0) : void 0;
              ask(r, fixPrompt(r, last, log));
            }, children: "Ask an agent to fix it" }),
            /* @__PURE__ */ jsx4(ui6.button, { size: "sm", kind: "ghost", onClick: () => {
              p.tab = "deployments";
              p.expanded = last.deployment_uuid;
              void readLog(last.deployment_uuid, o);
            }, children: "See the log" })
          ] })
        ] })
      ] })
    ) : null,
    /* @__PURE__ */ jsx4(ui6.segmented, { style: { alignSelf: phone.on ? "stretch" : "flex-start" }, label: "Tabs", value: p.tab, options: tabs, onChange: (v) => void (p.tab = v) }),
    p.tab === "overview" ? overviewTab(r, o) : null,
    p.tab === "deployments" ? deploymentsTab(r, o, p) : null,
    p.tab === "logs" ? logsTab(r, o, p) : null,
    p.tab === "environment" ? environmentTab(r, o) : null
  ] }) }) });
}
function renderPage({ args }) {
  setPhone(args);
  let { view, base, open } = parsePath(args.path ?? "");
  if (view.kind === "project" && state.list && state.places.size && ![...state.places.values()].some((p) => p.projectUuid === view.uuid)) {
    view = { kind: "overview" };
    base = "";
  }
  if (args.slot === "head") return board(view, base, open, true);
  if (args.slot) return null;
  looking.shown = open;
  fresh();
  if (view.kind === "servers" && conn() && Date.now() - state.serversAt > STALE) void readServers();
  const r = open ? resource(open) : void 0;
  return /* @__PURE__ */ jsxs4(ui6.box, { style: { flexDirection: "row", flexGrow: 1, minHeight: 0, alignItems: "stretch" }, children: [
    /* @__PURE__ */ jsx4(ui6.box, { style: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0, display: open ? "none" : "flex", media: [{ minWidth: 900, style: { display: "flex" } }] }, children: board(view, base, open) }, "list"),
    open ? /* @__PURE__ */ jsx4(ui6.box, { style: { width: 1, flexShrink: 0, backgroundColor: "divider", display: "none", media: [{ minWidth: 900, style: { display: "flex" } }] } }, "split") : null,
    open ? /* @__PURE__ */ jsx4(ui6.box, { style: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0, media: [{ minWidth: 900, style: { flexGrow: 0, flexBasis: "56%" } }] }, children: resourcePane(r, open, base) }, "resource") : null
  ] });
}

// settings.tsx
import { call as call2, http, settings as settings3, ui as ui7 } from "swarm";
import { jsx as jsx5, jsxs as jsxs5 } from "swarm/jsx-runtime";
var form = ui7.store({ url: "", token: "", busy: false, error: "", editing: false }, { window: true });
var connected = { version: "" };
async function connect() {
  const url = baseOf(form.url);
  const token2 = form.token.trim();
  if (form.busy) return;
  form.error = urlProblem(form.url) || (!token2 ? "Give an API token: make one in Coolify, under Keys & Tokens, API tokens." : "");
  if (form.error) return ui7.update();
  form.busy = true;
  ui7.update();
  try {
    const v = await version({ url, token: token2 });
    await resources({ url, token: token2 });
    settings3.set({ url, token: token2 });
    mcp.state = "";
    connected.version = v;
    form.token = "";
    form.editing = false;
    forget();
    ui7.toast(`Connected to Coolify ${v}.`);
    void readList();
    watch(true);
  } catch (e) {
    form.error = message(e);
  }
  form.busy = false;
  ui7.update();
}
var MCP_NAME = "coolify";
var AGENTS = { claude: "Claude Code", codex: "Codex", grok: "Grok Build" };
var mcp = { state: "", checking: false, busy: false, err: "" };
var routed = true;
var NEEDS_HTTP = "The agents reach it through Swarm, which needs Coolify's Receive HTTP requests permission: grant it in Plugins, Coolify, Permissions.";
function routeMcp(register) {
  try {
    register();
  } catch (e) {
    if (!/ may not .*: grant it in Plugins/.test(message(e))) throw e;
    routed = false;
  }
}
var mcpKey = () => String(settings3.get("mcpKey") ?? "");
var hooked = () => String(settings3.get("mcpAgents") ?? "").split(",").filter(Boolean);
async function checkMcp() {
  const c = conn();
  if (!c || mcp.checking) return;
  mcp.checking = true;
  mcp.state = await mcpState(c);
  mcp.checking = false;
  ui7.update();
}
async function mcpRoute(req) {
  const json2 = { "content-type": "application/json" };
  const auth = Object.entries(req.headers).find(([k]) => k.toLowerCase() === "authorization")?.[1] ?? "";
  const key = mcpKey();
  if (!key || auth !== `Bearer ${key}`) return { status: 401, headers: json2, body: JSON.stringify({ error: "Not this plugin's key: turn Coolify's agents on again in Swarm, Settings, Coolify." }) };
  const c = conn();
  if (!c) return { status: 503, headers: json2, body: JSON.stringify({ error: "Coolify isn't connected: connect it in Swarm, Settings, Coolify." }) };
  return forwardMcp(c, req);
}
function newKey() {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
async function hookAgents() {
  const key = newKey();
  settings3.set({ mcpKey: key });
  const added = [];
  const failed = [];
  for (const id of Object.keys(AGENTS)) {
    let caps;
    try {
      caps = await call2("MCPCaps", { provider: id });
    } catch {
      continue;
    }
    if (!caps?.remote || !(caps.scopes ?? []).includes("user")) continue;
    try {
      await call2("RemoveMCP", { provider: id, server: { name: MCP_NAME, scope: "user" } }).catch(() => void 0);
      await call2("AddMCP", { provider: id, mcp: { name: MCP_NAME, scope: "user", url: http.url("/mcp"), transport: "http", headers: [{ name: "Authorization", value: `Bearer ${key}` }] } });
      added.push(id);
    } catch (e) {
      failed.push(`${AGENTS[id]}: ${message(e)}`);
    }
  }
  settings3.set({ mcpAgents: added.join(",") });
  if (failed.length) throw new Error(failed.join("; "));
  if (!added.length) throw new Error("None of your agents takes a remote MCP server.");
}
async function unhookAgents() {
  for (const id of hooked()) await call2("RemoveMCP", { provider: id, server: { name: MCP_NAME, scope: "user" } }).catch((e) => console.warn(`Taking Coolify from ${id}: ${message(e)}`));
  settings3.set({ mcpAgents: null, mcpKey: null });
}
async function toggleAgents(on) {
  if (mcp.busy) return;
  mcp.busy = true;
  mcp.err = "";
  ui7.update();
  try {
    if (on) await hookAgents();
    else await unhookAgents();
  } catch (e) {
    mcp.err = message(e).includes("may not") || message(e).includes("grant") ? `${message(e)} It needs Configure the agents, in Plugins, Coolify.` : message(e);
  }
  mcp.busy = false;
  ui7.update();
}
async function turnOnMcp() {
  const c = conn();
  if (!c || mcp.busy) return;
  mcp.busy = true;
  mcp.err = "";
  ui7.update();
  try {
    await enableMcp(c);
    mcp.state = await mcpState(c);
  } catch (e) {
    mcp.err = e instanceof CoolifyError && e.status === 403 ? "Only a token of Coolify's root team may turn it on: an admin turns it on in Coolify, under Settings, Advanced." : message(e);
  }
  mcp.busy = false;
  ui7.update();
}
function agentsCard() {
  if (routed && !mcp.state && !mcp.checking) void checkMcp();
  const on = hooked();
  let detail;
  if (!routed) detail = NEEDS_HTTP;
  else if (mcp.checking || !mcp.state) detail = "Asking Coolify whether its MCP server is on…";
  else if (mcp.state === "off") detail = "Coolify's MCP server is off. Turn it on in Coolify, under Settings, Advanced, or here with a token of its root team.";
  else if (mcp.state !== "on") detail = mcp.state;
  else if (on.length) detail = `On for ${on.map((id) => AGENTS[id] ?? id).join(", ")}. They can create and change applications, databases and services, as far as the token may: read, deploy, write.`;
  else detail = "Agents get Coolify's own tools: apps from a repository, databases, services from templates, env vars, domains, backups. They go through Swarm, so the token stays in your keychain.";
  return /* @__PURE__ */ jsxs5(ui7.card, { padding: "s5 s6", gap: "s4", children: [
    /* @__PURE__ */ jsxs5(ui7.box, { style: { flexDirection: "row", gap: 12, alignItems: "center" }, children: [
      /* @__PURE__ */ jsx5(ui7.icon, { icon: "bot", style: { width: 14, height: 14, color: "text2", alignSelf: "flex-start", marginTop: 2, flexShrink: 0 } }),
      /* @__PURE__ */ jsxs5(ui7.box, { style: { flex: 1, minWidth: 0, gap: 2 }, children: [
        /* @__PURE__ */ jsx5(ui7.text, { style: { fontWeight: 500 }, children: "Let agents set things up" }),
        /* @__PURE__ */ jsx5(ui7.text, { style: { fontSize: "small", color: "text2" }, children: detail })
      ] }),
      mcp.state === "off" && !phone.on ? /* @__PURE__ */ jsx5(ui7.button, { kind: "secondary", disabled: mcp.busy, onClick: () => void turnOnMcp(), children: mcp.busy ? "Turning on…" : "Turn it on" }) : null,
      mcp.state && mcp.state !== "on" && mcp.state !== "off" && !phone.on ? /* @__PURE__ */ jsx5(ui7.button, { kind: "ghost", onClick: () => void checkMcp(), children: "Try again" }) : null,
      /* @__PURE__ */ jsx5(ui7.toggle, { tooltip: "Let agents use Coolify's MCP server", checked: on.length > 0, disabled: mcp.busy || (!routed || mcp.state !== "on") && on.length === 0, onChange: (v) => void toggleAgents(v) })
    ] }),
    phone.on && mcp.state === "off" ? /* @__PURE__ */ jsx5(ui7.button, { kind: "secondary", disabled: mcp.busy, onClick: () => void turnOnMcp(), children: mcp.busy ? "Turning on…" : "Turn it on" }) : null,
    phone.on && mcp.state && mcp.state !== "on" && mcp.state !== "off" ? /* @__PURE__ */ jsx5(ui7.button, { kind: "secondary", onClick: () => void checkMcp(), children: "Try again" }) : null,
    mcp.err ? problem(mcp.err) : null
  ] });
}
var token = { abilities: void 0, checking: false, for: "" };
async function checkToken() {
  const c = conn();
  if (!c || token.checking) return;
  token.checking = true;
  token.for = c.token;
  ui7.update();
  try {
    token.abilities = await abilities(c, state.list ?? await resources(c));
  } catch {
    token.abilities = void 0;
  }
  token.checking = false;
  ui7.update();
}
function tokenCard() {
  const c = conn();
  if (c && token.for !== c.token && !token.checking) void checkToken();
  const a = token.abilities;
  const rows = [
    ["read", "Read", "See every application, service, database, deployment and server."],
    ["deploy", "Deploy", "Deploy, restart, stop, start and roll back."],
    ["sensitive", "Read sensitive", "Containers' logs, build logs, and variables' values."],
    ["write", "Write", "Change environment variables; agents create and change apps."]
  ];
  return /* @__PURE__ */ jsxs5(ui7.card, { padding: "s0", gap: "s0", children: [
    /* @__PURE__ */ jsxs5(ui7.box, { style: { flexDirection: "row", gap: 12, alignItems: "center", padding: "s4 s6" }, children: [
      /* @__PURE__ */ jsx5(ui7.icon, { icon: "key", style: { width: 14, height: 14, color: "text2" } }),
      /* @__PURE__ */ jsx5(ui7.text, { style: { fontWeight: 500, flex: 1 }, children: "What the token may do" }),
      /* @__PURE__ */ jsx5(ui7.iconButton, { icon: "refresh", label: "Ask again", busy: token.checking, onClick: () => void checkToken() })
    ] }),
    rows.map(([k, title, what]) => {
      const v = a ? a[k] : null;
      const mark = !a ? token.checking ? "Asking…" : "" : v === true ? "Yes" : v === false ? "No" : "Not known";
      return /* @__PURE__ */ jsxs5(ui7.box, { style: { flexDirection: "row", gap: 12, alignItems: "center", padding: "s3 s6", borderTop: "1px solid divider" }, children: [
        /* @__PURE__ */ jsx5(ui7.icon, { icon: v === true ? "check-circle" : v === false ? "x" : "help", style: { width: 14, height: 14, color: v === true ? "green" : v === false ? "red" : "text3", flexShrink: 0, alignSelf: "flex-start", marginTop: 2 } }),
        /* @__PURE__ */ jsxs5(ui7.box, { style: { flex: 1, minWidth: 0, gap: 2 }, children: [
          /* @__PURE__ */ jsx5(ui7.text, { style: { fontWeight: 500 }, children: title }),
          /* @__PURE__ */ jsx5(ui7.text, { style: { fontSize: "small", color: "text2" }, children: what })
        ] }),
        /* @__PURE__ */ jsx5(ui7.text, { style: { fontSize: "small", color: v === true ? "green" : v === false ? "red" : "text3", flexShrink: 0 }, children: mark })
      ] }, k);
    }),
    a && (a.deploy === null || a.write === null) ? /* @__PURE__ */ jsx5(ui7.box, { style: { padding: "s3 s6 s4", borderTop: "1px solid divider" }, children: /* @__PURE__ */ jsx5(ui7.text, { style: { fontSize: "small", color: "text3" }, children: "Coolify says whether a token may deploy or write only through its MCP server: turn that on below to see, or Coolify will say as you use them. A token's abilities are set in Coolify, under Keys & Tokens." }) }) : null
  ] });
}
function settingsPage({ args }) {
  setPhone(args);
  const c = conn();
  const field = (title, children, hint) => /* @__PURE__ */ jsxs5(ui7.box, { style: { gap: 6 }, children: [
    /* @__PURE__ */ jsx5(ui7.text, { style: { fontWeight: 500 }, children: title }),
    children,
    hint
  ] });
  if (c && !form.editing) {
    return /* @__PURE__ */ jsxs5(ui7.box, { style: { gap: 16 }, children: [
      phone.on ? (
        // On a phone: what it's connected to, then Change and Disconnect under it, the card's width.
        /* @__PURE__ */ jsxs5(ui7.card, { padding: "s5 s6", gap: "s5", children: [
          /* @__PURE__ */ jsxs5(ui7.box, { style: { flexDirection: "row", gap: 12, alignItems: "center" }, children: [
            /* @__PURE__ */ jsx5(ui7.icon, { icon: "check-circle", style: { width: 16, height: 16, color: "green", alignSelf: "flex-start", marginTop: 1, flexShrink: 0 } }),
            /* @__PURE__ */ jsxs5(ui7.box, { style: { flex: 1, minWidth: 0, gap: 2 }, children: [
              /* @__PURE__ */ jsx5(ui7.text, { style: { fontWeight: 500 }, children: "Connected" }),
              /* @__PURE__ */ jsx5(ui7.text, { style: { fontSize: "small", color: "text2", ...line }, children: baseOf(c.url) + (connected.version ? ` · ${connected.version}` : "") })
            ] })
          ] }),
          /* @__PURE__ */ jsxs5(ui7.box, { style: { flexDirection: "row", gap: 8 }, children: [
            /* @__PURE__ */ jsx5(ui7.button, { kind: "secondary", onClick: () => {
              form.url = c.url;
              form.token = "";
              form.error = "";
              form.editing = true;
            }, style: { flex: 1 }, children: "Change…" }),
            /* @__PURE__ */ jsx5(ui7.button, { kind: "secondary", onClick: () => {
              void unhookAgents();
              settings3.set({ url: null, token: null });
              mcp.state = "";
              forget();
              connected.version = "";
            }, style: { flex: 1 }, children: "Disconnect" })
          ] })
        ] })
      ) : /* @__PURE__ */ jsxs5(ui7.card, { padding: "s5 s6", gap: "s5", style: { flexDirection: "row", alignItems: "center" }, children: [
        /* @__PURE__ */ jsx5(ui7.icon, { icon: "check-circle", style: { width: 16, height: 16, color: "green", alignSelf: "flex-start", marginTop: 1, flexShrink: 0 } }),
        /* @__PURE__ */ jsxs5(ui7.box, { style: { flex: 1, minWidth: 0, gap: 2 }, children: [
          /* @__PURE__ */ jsx5(ui7.text, { style: { fontWeight: 500 }, children: "Connected" }),
          /* @__PURE__ */ jsx5(ui7.text, { style: { fontSize: "small", color: "text2", ...line }, children: baseOf(c.url) + (connected.version ? ` · ${connected.version}` : "") })
        ] }),
        /* @__PURE__ */ jsx5(ui7.button, { kind: "ghost", onClick: () => {
          form.url = c.url;
          form.token = "";
          form.error = "";
          form.editing = true;
        }, children: "Change…" }),
        /* @__PURE__ */ jsx5(ui7.button, { kind: "ghost", onClick: () => {
          void unhookAgents();
          settings3.set({ url: null, token: null });
          mcp.state = "";
          forget();
          connected.version = "";
        }, children: "Disconnect" })
      ] }),
      tokenCard(),
      agentsCard(),
      /* @__PURE__ */ jsx5(ui7.box, { style: { flexDirection: "row" }, children: /* @__PURE__ */ jsx5(ui7.link, { label: "Open the Coolify page", href: `swarm://plugin/${PAGE}` }) })
    ] });
  }
  const base = urlProblem(form.url) ? "" : baseOf(form.url);
  return /* @__PURE__ */ jsxs5(ui7.box, { style: { gap: 14, maxWidth: 520 }, children: [
    /* @__PURE__ */ jsx5(ui7.text, { style: { color: "text2" }, children: "Connect your Coolify to see its applications, services and databases, deploy them and read their logs here and from an agent's command line." }),
    field("Coolify URL", /* @__PURE__ */ jsx5(ui7.field, { value: form.url, placeholder: "https://coolify.example.com", onChange: (v) => {
      form.url = v;
      form.error = "";
    }, onSubmit: () => void connect() }, "url")),
    field(
      "API token",
      /* @__PURE__ */ jsx5(ui7.field, { secret: true, value: form.token, placeholder: "1|abc…", onChange: (v) => {
        form.token = v;
        form.error = "";
      }, onSubmit: () => void connect(), style: { fontFamily: "mono" } }, "token"),
      /* @__PURE__ */ jsxs5(ui7.box, { style: { flexDirection: "row", gap: 4, flexWrap: "wrap", alignItems: "center" }, children: [
        /* @__PURE__ */ jsx5(ui7.text, { style: { fontSize: "small", color: "text3" }, children: "Make one in Coolify, under" }),
        base ? /* @__PURE__ */ jsx5(ui7.link, { label: "Keys & Tokens, API tokens.", href: `${base}/security/api-tokens`, style: { fontSize: "small" } }) : /* @__PURE__ */ jsx5(ui7.text, { style: { fontSize: "small", color: "text3" }, children: "Keys & Tokens, API tokens." }),
        /* @__PURE__ */ jsx5(ui7.text, { style: { fontSize: "small", color: "text3" }, children: "Give it read and deploy; read:sensitive shows logs too. Turn the API on in Settings, Advanced, if it's off." })
      ] })
    ),
    form.error ? problem(form.error) : null,
    /* @__PURE__ */ jsxs5(ui7.box, { style: { flexDirection: "row", gap: 8, justifyContent: "flex-end" }, children: [
      c ? /* @__PURE__ */ jsx5(ui7.button, { kind: phone.on ? "secondary" : "ghost", onClick: () => {
        form.editing = false;
        form.error = "";
      }, style: phone.on ? { flex: 1 } : void 0, children: "Cancel" }) : null,
      /* @__PURE__ */ jsx5(ui7.button, { kind: "primary", disabled: form.busy, onClick: () => void connect(), style: phone.on ? { flex: 1 } : void 0, children: form.busy ? "Connecting…" : "Connect" })
    ] })
  ] });
}

// main.tsx
import { jsx as jsx6, jsxs as jsxs6 } from "swarm/jsx-runtime";
function activate() {
  registerCli();
  ui8.shareIcon({ id: "logo", path: "coolify.svg" });
  ui8.nav({
    id: PAGE,
    title: "Coolify",
    icon: "coolify:logo",
    order: 50,
    fill: true,
    bare: true,
    items: [],
    // Its shape until Swarm has its first render: the overview's, as it comes.
    skeleton: /* @__PURE__ */ jsxs6(ui8.box, { style: { flexGrow: 1, minHeight: 0 }, children: [
      /* @__PURE__ */ jsx6(ui8.box, { style: { height: 20, flexShrink: 0 } }),
      overviewBones()
    ] }),
    render: renderPage
  });
  ui8.page({ id: PAGE, title: "Coolify", icon: "coolify:logo", render: settingsPage });
  registerContext();
  registerLogOverlay();
  routeMcp(() => {
    http2.route("POST", "/mcp", mcpRoute, { auth: "none" });
    http2.route("GET", "/mcp", mcpRoute, { auth: "none" });
    http2.route("DELETE", "/mcp", mcpRoute, { auth: "none" });
  });
  let was = `${settings4.get("url")}
${settings4.get("token")}`;
  settings4.onChange((v) => {
    const now = `${v.url}
${v.token}`;
    if (now === was) return ui8.update();
    was = now;
    forget();
    ui8.update();
    if (conn()) void readList();
  });
  syncNav();
  if (conn()) {
    void readList();
    watch();
  }
}
function deactivate() {
  stopWatching();
}
export {
  activate,
  deactivate
};
