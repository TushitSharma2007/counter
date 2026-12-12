// The loyalty site on Cloudflare Workers: the /session cookie endpoint, then the built app.
import { handleSession } from './session.ts';

interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    return (await handleSession(req)) ?? env.ASSETS.fetch(req);
  },
};
