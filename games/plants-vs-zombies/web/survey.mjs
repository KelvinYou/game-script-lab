// Enter every adventure level (no playing) and record its configuration, one JSON line per level.
// usage: node survey.mjs [from] [to]
import { launch } from '../../../shared/browser.mjs';
import { openGame } from './play.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const [from = 1, to = 50] = process.argv.slice(2).map(Number);

const READ = `(() => {
  const nm = (a) => (a || []).map((p) => (p && p.prototype && p.prototype.EName) || String(p));
  return {
    lvl: oS.Lvl, name: oS.LevelName, ename: oS.LvlEName,
    R: oS.R, C: oS.C, lf: (window.oGd && oGd.$LF) || null, dkind: oS.DKind, fog: oS.HaveFog || 0,
    cardKind: oS.CardKind, canSelect: oS.CanSelectCard, staticCard: oS.StaticCard,
    sun: oS.SunNum, produceSun: oS.ProduceSun, plants: nm(oS.PName), zombies: nm(oS.ZName),
    cards: window.ArCard ? ArCard.map((c) => c.PName.prototype.EName) : [],
    flags: window.oP && oP.FlagNum, now: oSym.Now,
  };
})()`;

const b = await launch();
try {
  const g = await openGame(b);
  for (let n = from; n <= to; n++) {
    let rec = { asked: n };
    try {
      await g.ev(`StartAdventure(${n})`);
      await sleep(2500);
      for (let i = 0; i < 12; i++) {
        const live = await g.ev('oSym.Now > 0 && ArCard.length > 0').catch(() => false);
        if (live) break;
        await g.click(237, 91);
        await sleep(600);
      }
      rec = { asked: n, ...(await g.ev(READ)) };
    } catch (e) {
      rec.error = String(e.message).slice(0, 100);
    }
    console.log(JSON.stringify(rec));
  }
} finally {
  await b.close();
}
