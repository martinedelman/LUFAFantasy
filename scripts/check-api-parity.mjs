import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const expected = new Set(`
DELETE /api/auth/passkeys/:id
GET /api/auth/passkeys
POST /api/auth/passkeys/authentication/options
POST /api/auth/passkeys/authentication/verify
POST /api/auth/passkeys/registration/options
POST /api/auth/passkeys/registration/verify
GET /api/mcp
POST /api/mcp
GET /api/oauth/authorization
POST /api/oauth/authorization
GET /api/oauth/connections
DELETE /api/oauth/connections/:id
GET /api/oauth/metadata
GET /api/oauth/protected-resource
POST /api/oauth/revoke
POST /api/oauth/token
DELETE /api/games/:id
DELETE /api/games/:id/events/:eventId
DELETE /api/players/:id
DELETE /api/teams/:id
DELETE /api/tournaments/:id
GET /api/commerce/catalog
GET /api/commerce/orders
GET /api/commerce/orders/:id
GET /api/commerce/seller/items
GET /api/commerce/seller/orders
GET /api/commerce/seller/profile
GET /api/commerce/seller/tournaments
GET /api/cron/commerce-reconcile
GET /api/admin/audit-logs
GET /api/admin/analytics
GET /api/admin/commerce/dashboard
GET /api/admin/commerce/orders
GET /api/admin/commerce/sellers
GET /api/admin/flag-interests
GET /api/admin/game-event-corrections
GET /api/admin/settings
GET /api/admin/stats
GET /api/admin/system-health
GET /api/admin/users
GET /api/auth/me
GET /api/cron/import-players
GET /api/cron/weekly-digest
GET /api/dashboard
GET /api/divisions
GET /api/fantasy/v1/auth/me
GET /api/fantasy/v1/bootstrap
GET /api/flag-interest/player-registrations
GET /api/games
GET /api/games/:id
GET /api/health
GET /api/judges
GET /api/players
GET /api/players/:id
GET /api/rankings/players
GET /api/rankings/teams
GET /api/site-settings
GET /api/standings
GET /api/statistics/players
GET /api/statistics/teams
GET /api/teams
GET /api/teams/:id
GET /api/tournaments
GET /api/tournaments/:id
GET /api/tournaments/:id/bracket
PATCH /api/admin/game-event-corrections/:id
PATCH /api/admin/commerce/orders/:id/fulfillment
PATCH /api/admin/commerce/sellers/:id
PATCH /api/admin/settings
PATCH /api/admin/users/:id
PATCH /api/fantasy/v1/auth/me
PATCH /api/games/:id/complete
PATCH /api/games/:id/assignment
PATCH /api/games/:id/events/:eventId
PATCH /api/games/:id/start
PATCH /api/games/:id/walkover
PATCH /api/commerce/seller/items/:id
PATCH /api/commerce/seller/orders/:id/fulfillment
POST /api/admin/commerce/refunds/:id/execute
POST /api/admin/commerce/sellers
POST /api/admin/commerce/sellers/:id/members
GET /api/analytics/catalog
POST /api/analytics/export
POST /api/analytics/query
GET /api/analytics/reports
POST /api/analytics/reports
GET /api/analytics/reports/:id
PATCH /api/analytics/reports/:id
DELETE /api/analytics/reports/:id
POST /api/analytics/reports/:id/clone
POST /api/analytics/reports/:id/publish
POST /api/admin/player-import/dry-run
POST /api/auth/login
POST /api/auth/logout
POST /api/auth/password-reset/confirm
POST /api/auth/password-reset/request
POST /api/auth/register
POST /api/auth/verify-registration
POST /api/divisions
POST /api/commerce/checkouts
POST /api/commerce/checkouts/quote
POST /api/commerce/seller/items
POST /api/commerce/seller/orders/:id/refund-requests
POST /api/fantasy/v1/auth/login
POST /api/fantasy/v1/auth/logout
POST /api/fantasy/v1/auth/password-reset/confirm
POST /api/fantasy/v1/auth/password-reset/request
POST /api/fantasy/v1/auth/register
POST /api/fantasy/v1/auth/register/verify
POST /api/flag-interest
POST /api/games
POST /api/games/:id/events
POST /api/judges
POST /api/media/upload
POST /api/players
POST /api/statistics/teams
POST /api/teams
POST /api/teams/:id/players
POST /api/tournaments
POST /api/tournaments/:id/bracket/resolve
POST /api/webhooks/handy/:orderId
PUT /api/games
PUT /api/games/:id
PUT /api/games/:id/result
PUT /api/players/:id
PUT /api/teams/:id
PUT /api/tournaments/:id
PUT /api/tournaments/:id/groups/:group/order
GET /api/admin/digital-credentials/:id
PATCH /api/admin/digital-credentials/:id
POST /api/admin/digital-credentials/:id/memberships
PATCH /api/admin/digital-credentials/:id/memberships/:periodId
POST /api/admin/digital-credentials/:id/certifications
PATCH /api/admin/digital-credentials/:id/certifications/:certificationId
POST /api/admin/digital-credentials/:id/coach-assignments
PATCH /api/admin/digital-credentials/:id/coach-assignments/:assignmentId
GET /api/admin/digital-credentials/teams
GET /api/digital-credentials/jwks
POST /api/admin/digital-credentials/issue-player
POST /api/admin/digital-credentials/issue-official
GET /api/admin/digital-credentials/candidates
GET /api/admin/digital-credentials
POST /api/admin/digital-credentials
GET /api/digital-credentials/me
GET /api/digital-credentials/verify/:publicId
POST /api/fantasy/v1/leagues/:id/draft/picks
POST /api/fantasy/v1/leagues/:id/draft
GET /api/fantasy/v1/leagues/:id
POST /api/fantasy/v1/leagues/join
GET /api/fantasy/v1/leagues
POST /api/fantasy/v1/leagues
POST /api/fantasy/v1/onboarding/restart
GET /api/fantasy/v1/onboarding
PATCH /api/fantasy/v1/onboarding
POST /api/fantasy/v1/players/:id/favorite
DELETE /api/fantasy/v1/players/:id/favorite
GET /api/fantasy/v1/players
`.trim().split("\n"));

const apiRoot = path.join(process.cwd(), "apps/api/src/app/api");
const actual = new Set();
const unlogged = [];

async function inspect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await inspect(absolute);
      continue;
    }
    if (entry.name !== "route.ts") continue;

    const route = `/api/${path.relative(apiRoot, directory)}`
      .replaceAll(path.sep, "/")
      .replace(/\[([^\]]+)\]/g, ":$1");
    const source = await readFile(absolute, "utf8");
    // Toda ruta se exporta envuelta en withErrorLog para que sus errores lleguen a los logs.
    // Cuenta cualquier forma de exportar un método: función, const o `export { x as GET }`.
    const exported = source.matchAll(
      /export\s+(?:(?:async\s+)?function\s+|const\s+)(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\b(?!\s*=\s*withErrorLog\()|export\s*\{[^}]*\b(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\b[^}]*\}/g,
    );
    for (const match of exported) unlogged.push(`${match[1] ?? match[2]} ${route}`);
    for (const match of source.matchAll(/export const (GET|POST|PUT|PATCH|DELETE) = withErrorLog\(/g)) {
      actual.add(`${match[1]} ${route}`);
    }
  }
}

await inspect(apiRoot);

const missing = [...expected].filter((endpoint) => !actual.has(endpoint));
const unexpected = [...actual].filter((endpoint) => !expected.has(endpoint));

if (unlogged.length) {
  console.error(`Rutas sin withErrorLog:\n- ${unlogged.join("\n- ")}`);
  process.exitCode = 1;
}

if (missing.length || unexpected.length) {
  console.error("La superficie HTTP dejó de ser compatible con la línea base de testing.");
  if (missing.length) console.error(`Faltan:\n- ${missing.join("\n- ")}`);
  if (unexpected.length) console.error(`No registrados:\n- ${unexpected.join("\n- ")}`);
  process.exitCode = 1;
} else {
  console.log(`Paridad de rutas verificada: ${actual.size} combinaciones método/path.`);
}
