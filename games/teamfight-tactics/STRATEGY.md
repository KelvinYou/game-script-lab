# Set 19 "Prismatic Tour" (patch 19.2b): what the bot plays

Researched 2026-12-26. Every patch can change this; re-check before coding numbers.
Roster and costs: `data/set19-champions.json` (official Data Dragon, 94 entries).

## Pick: Draven + Kai'Sa (3-cost reroll, TFTAcademy S)

Why for a script: both carries are in the normal shop (no unlock condition), the plan is fixed, and tactics.tools
(EUW) shows top 4 55.4%, win 17.9%, average place 4.15 for K/DA Draven & Kai'Sa. That is human play, not a bot.

| Unit | Cost | Traits (wiki) | Note |
|---|---|---|---|
| Draven | 3 | ILLBEATS, Trickshot | Infinity Edge, Spear of Shojin, Deathblade |
| Kai'Sa | 3 | K/DA, Trickshot | Guinsoo's Rageblade, Kraken's Fury, Last Whisper |
| Braum | 3 | ILLBEATS, Juggernaut | required frontline |
| Olaf, Illaoi, Swain | 1, 2, 3 | | flexible frontline; Gargoyle / Crownguard / Protector's Vow |
| Vayne, Twisted Fate | 4, 5 | | late additions; Vayne needs an unlock, so optional |

Plan (TFTAcademy): stage 2 slam every carry item and keep the strongest board; stage 3 add Trickshot and Juggernaut;
by 4-1 Draven 2 and Kai'Sa 2 with a 2-star tank; then save and slow roll above 50 gold for 3-star.
The source gives no reroll level for this comp; tactics.tools tags it level 7.

Fallbacks: JAXDD (2-cost reroll, A, rated easy; Seraphine needs 4 rerolls before the stage 2 carousel),
K/DA Ahri Yuumi (fast 8, A, rated easy; no required unlock).

## Three comps, chosen by the cards that come (since 2026-12-26)

One fixed comp gave places 7, 5, 5, 4, 7, 5, 5: its three-cost carries often arrived at 4-2 or later. `data/comps.json` now holds
three; `chooseComp` in `planner.mjs` picks by copies owned (carries weigh most) and by items. It moves freely up to 3-1, needs a
clear lead from 3-2, and from stage 4 leaves only a comp whose carry never came.

| Comp | Carry | Rolls at | Source (patch 19.2b, read 2026-12-26) |
|---|---|---|---|
| Draven + Kai'Sa | both, 3-cost | 7 | TFTAcademy S; tactics.tools top 4 55.4%, place 4.15 |
| Renegade Qiyana | Qiyana, 2-cost | 6 | TFTAcademy S; no placement numbers found |
| Bodyguard Jax | Jax, 2-cost | 6 | TFTAcademy A; tactics.tools (with Seraphine) top 4 52.0%, place 4.37 |

The rates are human play. Known gaps: Seraphine (four rerolls before the 2-4 carousel) and Evelynn need an unlock, which the bot does not
aim for, so Jax and Qiyana are weaker than in the guides. The roll floors are our own numbers, untested.

## Economy (wiki pages are general, not tagged to Set 19)

| Rule | Value |
|---|---|
| Passive gold | 5 per round (2, 2, 3, 4 for rounds 1-2, 1-3, 1-4, 2-1) |
| Interest | +1 per 10 held, max 5 |
| Streak | 3-4: +1, 5: +2, 6+: +3 (win or loss); +1 per PvP win |
| XP | 4 gold = 4 XP; +2 XP per round |
| XP to next level | to 3: 2, 4: 6, 5: 10, 6: 20, 7: 36, 8: 60, 9: 68, 10: 68 |

XP rows are read as per-level (patch 19.1 changed 7→8 from 56 to 60, which matches that reading).

Shop odds 3-cost by level (generic wiki table, **not confirmed for Set 19**): L5 20%, L6 25%, L7 40%, L8 32%.
Pool size for a 3-cost: 18 (same caveat). The game shows the odds in the shop: read them in phase 0 and correct this.

## Bot rules (first version; our own simplification, untested)

1. Buy any copy of Draven, Kai'Sa, Braum, then other comp units while the bench has room.
2. Stage 2-3: keep the gold above interest steps when possible; level on the normal curve.
3. Level 7, roll until both carries are 2-star, then only the gold above 50 until both are 3-star (level 8 waits until then or stage 6).
   At 30 health or less all gold is spent (our own limit, untested).
4. Items are built from stage 2 for the carry or tank on the list. Until the carry comes, a non-core stand-in holds them and is then sold to get them back.
5. Augments: econ or item first; no augment ratings collected yet.

## Not collected yet

Item recipes, augment ratings, positioning per comp, round schedule (carousel / PvE / augment rounds), full trait list
per champion (the wiki summary was only partly verbatim), Set 19 shop odds, any bot placement numbers.
