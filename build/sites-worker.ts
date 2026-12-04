import {runWithRegionalAccess} from "../lib/regional-access";
import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";
import { sitesPasswordIdentity } from "../lib/sites-password-identity";
import { resolvePasswordSession } from "../lib/supabase-auth";

import { serveHomeImage } from "./home-images";

export default {
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    const image = serveHomeImage(request);
    if (image) return image;

    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    if(!env.DB)return new Response('Serviço temporariamente indisponível.',{status:503});
    const passwordMode = env.MOBILIZA_SUPABASE_AUTH === '1';
    const passwordIdentity = passwordMode ? await resolvePasswordSession(request, env).catch(() => null) : null;
    // The Sites dispatcher still supplies native identity for legacy sessions.
    request = sitesPasswordIdentity(request, passwordIdentity, passwordMode);
    return runWithRegionalAccess(request, env.DB, () => runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx)));
  },
};
