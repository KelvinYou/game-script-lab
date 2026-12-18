// Turn eval.py's printed summary into the shared eval record (shared/evallog.mjs).
export function parsePvzEval(text, args = []) {
  const num = (re) => { const m = text.match(re); return m ? Number(m[1]) : null; };
  const winRate = num(/Win rate:\s*([\d.]+)%/);
  const steps = num(/Average steps:\s*([\d.]+)/);
  const reward = num(/Average reward:\s*(-?[\d.]+)/);
  const episodes = (text.match(/^Episode \d+:/gm) ?? []).length;
  if (winRate == null || !episodes) return null;
  const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
  const policy = text.match(/^Policy:\s*(\S+)/m)?.[1] ?? 'unknown';
  const algo = text.match(/^Algo:\s*(\S+)/m)?.[1];
  const model = flag('--model');
  return {
    game: 'plants-vs-zombies', task: `survive-90s${flag('--difficulty') ? `-${flag('--difficulty')}` : ''}`,
    policy: model ? `${algo ?? policy}:${model.split('/').pop()}` : policy, n: episodes,
    metrics: { score: winRate / 100, avgSteps: steps, avgReward: reward },
  };
}
