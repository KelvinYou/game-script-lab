import test from 'node:test';
import assert from 'node:assert/strict';
import { readTeam, teamColors, teamBonus, stripeColor, TEAM_ROW } from '../games/tower-of-saviors/team.mjs';

const frame = () => { const w = 1080, h = 2340, px = Buffer.alloc(w * h * 4, 60); return { w, h, px }; };
const paintStripe = (f, slot, rgb) => {
  for (let y = TEAM_ROW.y0; y <= TEAM_ROW.y1; y++) for (let x = slot * 180 + TEAM_ROW.x; x <= slot * 180 + TEAM_ROW.x + TEAM_ROW.w; x++)
    f.px.set([...rgb, 255], (y * f.w + x) * 4);
};

test('stripe hues measured on saved frames map to attributes', () => {
  assert.deepEqual([94, 208, 281, 19, 350, 13, 55].map(stripeColor), ['E', 'W', 'D', 'F', 'F', 'F', 'L']);
});

test('readTeam reads each slot stripe; empty slots and non-frames give dots', () => {
  const f = frame();
  paintStripe(f, 0, [60, 200, 40]); paintStripe(f, 1, [220, 70, 30]); paintStripe(f, 2, [30, 120, 230]); paintStripe(f, 5, [140, 40, 200]);
  assert.equal(readTeam(f), 'EFW..D');
  assert.equal(readTeam({ w: 10, h: 10, px: Buffer.alloc(400) }), '......');
  assert.equal(teamColors('EFWFFE'), 'EFW');
});

test('teamBonus pays once per team colour cleared in the first wave', () => {
  const bonus = teamBonus('FW', 600);
  const b = [...'FFF' + 'EEE' + 'WWW' + 'HDLHDL'.repeat(3) + 'DLHDLH'].slice(0, 30);
  assert.equal(bonus(b), 1200);   // F and W cleared, E is not a team colour
  assert.equal(teamBonus(''), null);
});
