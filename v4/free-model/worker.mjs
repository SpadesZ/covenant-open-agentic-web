// Cloudflare Worker entry for the free demo model. See README.md for setup; the logic is in proxy.mjs.
import { DurableObject } from 'cloudflare:workers';
import { handleRequest, readConfig, takeFrom, giveBack } from './proxy.mjs';

/** One counter for the whole proxy. A Durable Object handles one request at a time, so counting cannot race. */
export class UsageCounter extends DurableObject {
  async take(keys, limits) {
    const result = await takeFrom(this.ctx.storage, keys, limits);
    // Drop yesterday's counts once a day.
    if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + 24 * 3600 * 1000);
    return result;
  }
  async giveBack(keys) { await giveBack(this.ctx.storage, keys); }
  async alarm() {
    const day = new Date().toISOString().slice(0, 10);
    // Keys hold the day ("v:2027-01-14:…", "all:2027-01-14") or the hour ("h:2027-01-14T03").
    const old = [...(await this.ctx.storage.list()).keys()].filter(key => !key.includes(day));
    if (old.length) await this.ctx.storage.delete(old);
  }
}

export default {
  async fetch(request, env) {
    const stub = env.USAGE.get(env.USAGE.idFromName('global'));
    return handleRequest(request, readConfig(env), { counter: { take: (keys, limits) => stub.take(keys, limits), giveBack: keys => stub.giveBack(keys) } });
  }
};
