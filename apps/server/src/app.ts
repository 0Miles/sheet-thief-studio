import cookie from "@fastify/cookie";
import { health } from "@studio/contracts";
import type { Migration } from "@studio/score-model";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import type { Redis } from "ioredis";

import { registerAdmin } from "./admin";
import { registerAuth } from "./auth";
import { attachCollab } from "./collab";
import { CollabTickets } from "./collabTickets";
import type { Config } from "./config";
import { registerDeletion } from "./deletion";
import { registerFolders } from "./folders";
import { registerErrorAnswers, registerOriginCheck } from "./http";
import { registerKarylLogin } from "./karylLogin";
import { type Karyl, registerKarylDispatch } from "./karylPlugin";
import { JSON_BODY_LIMIT } from "./limits";
import { registerMe } from "./me";
import { registerLinks, withoutLinkTokens } from "./links";
import { registerMembers } from "./members";
import { registerPhrases } from "./phrases";
import { registerPreviews } from "./previews";
import { RateLimiter } from "./rateLimit";
import { registerRecognitions } from "./recognitions";
import { registerScores } from "./scores";
import { answerClientError, answerFrameworkError, registerPages, registerSecurityHeaders } from "./security";
import { Sessions } from "./sessions";
import { registerVersions } from "./versions";

export interface Dependencies {
  config: Config;
  /** Connected; the caller closes it after the app (main.ts). */
  redis: Redis;
  logger?: boolean;
  /** The steps of the score schema, for the tests that register their own; the published ones otherwise. */
  migrations?: readonly Migration[];
  /** The karyl-chan plugin, when the server runs as one (docs/spec/karyl-login.md); absent, `/auth/karyl` is none. */
  karyl?: Karyl;
}

/** The HTTP API and the co-editing server. The database is the one `connectDatabase` bound the models to. */
export function buildApp({ config, redis, logger = true, migrations, karyl }: Dependencies): FastifyInstance {
  // Only nginx stands in front of the server, or the karyl-chan bot's proxy for a plugin: the
  // client's IP is the address it adds to X-Forwarded-For (docs/spec/security.md, 4).
  // JSON requests carry at most 64 KB; the routes that carry a fragment set their own limit (docs/spec/security.md, section 5).
  const headers = { hsts: config.hsts };
  const app = Fastify({
    logger: logger ? { serializers: { req: loggedRequest } } : false,
    trustProxy: config.trustedProxies,
    bodyLimit: JSON_BODY_LIMIT,
    // The answers given before any hook runs: a URL the router cannot decode, a request Node cannot parse.
    frameworkErrors: answerFrameworkError(headers),
    clientErrorHandler: answerClientError(headers),
  });
  // First: the answers of every hook after it carry the headers too.
  registerSecurityHeaders(app, headers);
  app.register(cookie);
  registerErrorAnswers(app);
  registerOriginCheck(app, config.publicOrigin);
  // Liveness only: says the process answers, not that its dependencies do.
  app.get("/healthz", async () => health.parse({ status: "ok" }));
  const sessions = new Sessions(redis, app.log);
  const tickets = new CollabTickets(redis);
  const limiter = new RateLimiter(redis);
  registerAuth(app, { cookie: config.sessionCookie, sessions, limiter });
  registerMe(app, { limiter });
  const collab = attachCollab(app, { tickets, sessions, migrations });
  registerAdmin(app, { collab });
  registerScores(app, { collab, tickets, limiter });
  registerPreviews(app, { migrations });
  registerMembers(app, { collab, limiter });
  registerDeletion(app, { collab });
  registerFolders(app, { collab });
  registerLinks(app, { collab, tickets, limiter });
  registerVersions(app, { collab, migrations });
  registerPhrases(app);
  registerRecognitions(app, { recognizerUrl: config.recognizerUrl });
  if (karyl !== undefined) {
    registerKarylLogin(app, { karyl, sessions, limiter, redis });
    registerKarylDispatch(app, karyl);
  }
  if (config.webRoot !== null) registerPages(app, config.webRoot, karyl === undefined ? undefined : () => karyl.basePath());
  return app;
}

/** A request as the log shows it: Fastify's own fields, the URL without a read-only link's token. */
function loggedRequest(request: FastifyRequest) {
  return {
    method: request.method,
    url: withoutLinkTokens(request.url),
    host: request.host,
    remoteAddress: request.ip,
    remotePort: request.socket?.remotePort,
  };
}
