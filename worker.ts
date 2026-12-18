import handler from "./.open-next/worker.js";

export {DOQueueHandler, DOShardedTagCache, BucketCachePurge} from "./.open-next/worker.js";

type Env = {CRON_SECRET?: string};
type Context = {waitUntil(promise: Promise<unknown>): void};

export default {
  fetch: handler.fetch as (request: Request, env: Env, ctx: Context) => Promise<Response>,
  async scheduled(_event: unknown, env: Env, ctx: Context) {
    const request = new Request("https://studycap.internal/api/internal/pickko-check", {
      method: "POST",
      headers: {authorization: `Bearer ${env.CRON_SECRET ?? ""}`},
    });
    ctx.waitUntil(handler.fetch(request, env, ctx).then((response: Response) => {
      if (!response.ok) console.error(`[pickko] 세션 점검 실패 status ${response.status}`);
    }));
  },
};
