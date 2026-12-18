// One observe → decide → act loop for every game, so stuck detection, step limits, timeouts and the
// episode trajectory are written once (GamingAgent's GymEnvAdapter idea, without the Gym dependency).
//
// env:    { observe(): obs, act(action, obs): void, done(obs): result|null, key?(obs): stuck key, same?(a, b) }
// policy: (obs, step) => ({ action, reason }) or just the action; may be async.
// Returns { status, result, steps, ms, last } where status is 'done' | 'stuck' | 'max-steps' | 'timeout'.
// A game-specific bot that decides inside the page can pass a policy that returns a fixed 'wait' action.
import { stuckDetector } from './stuck.mjs';

export async function runEpisode(env, policy, { maxSteps = Infinity, maxMs = Infinity, stuckLimit = 10, episode = null, log = () => {}, now = Date.now } = {}) {
  for (const k of ['observe', 'act', 'done']) if (typeof env?.[k] !== 'function') throw new Error(`env.${k} must be a function`);
  const stuck = stuckLimit ? stuckDetector({ limit: stuckLimit, key: env.key ?? ((o) => JSON.stringify(o)), same: env.same }) : null;
  const t0 = now();
  let step = 0, last = null;
  const finish = (status, result = null) => {
    const out = { status, result, steps: step, ms: now() - t0, last };
    episode?.end({ status, result });
    return out;
  };
  while (true) {
    last = await env.observe();
    const result = env.done(last);
    if (result != null) { episode?.step({ obs: last }); return finish('done', result); }
    if (stuck?.push(last).stuck) { episode?.step({ obs: last, reason: `unchanged for ${stuckLimit} steps` }); return finish('stuck'); }
    if (step >= maxSteps) { episode?.step({ obs: last }); return finish('max-steps'); }
    if (now() - t0 >= maxMs) { episode?.step({ obs: last }); return finish('timeout'); }
    const d = await policy(last, step);
    const { action, reason, shot } = d && typeof d === 'object' && 'action' in d ? d : { action: d };
    episode?.step({ obs: last, action, reason, shot });
    log({ step, obs: last, action, reason });
    step++;
    await env.act(action, last);
  }
}
