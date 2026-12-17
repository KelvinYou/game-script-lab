// Vision reader: a model reads the board from a screenshot instead of the DOM.
// Uses the local `claude` CLI (print mode, Read tool only), so it needs no API key
// beyond the user's existing Claude Code login. The DOM reader stays the ground truth.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PROMPT = (file) => `Read the image file ${file}. It is a screenshot of a 2048 game.
Report the 4x4 board as it appears: row by row from top to bottom, each row left to right,
using the number printed on each tile and 0 for an empty cell. Also report the score shown.
Reply with ONLY this JSON, no other text:
{"grid":[[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]],"score":0}`;

export function parseVisionReply(text) {
  const m = /\{[\s\S]*\}/.exec(text ?? '');
  if (!m) throw new Error(`no JSON in reply: ${String(text).slice(0, 120)}`);
  const j = JSON.parse(m[0]);
  const ok = Array.isArray(j.grid) && j.grid.length === 4 && j.grid.every((r) => Array.isArray(r) && r.length === 4 && r.every(Number.isInteger));
  if (!ok) throw new Error('reply grid is not 4x4 integers');
  return { grid: j.grid, score: Number(j.score) };
}

/** Cell-level comparison of a vision reading against the DOM reading. */
export function compareBoards(truth, got) {
  const wrong = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    if (truth.grid[r][c] !== got.grid[r][c]) wrong.push({ r, c, expected: truth.grid[r][c], got: got.grid[r][c] });
  }
  return { cellsCorrect: 16 - wrong.length, exact: wrong.length === 0, scoreCorrect: truth.score === got.score, wrong };
}

export function readBoardFromPng(png, { model = 'haiku', timeoutMs = 120000 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'game-lab-vision-'));
  const file = join(dir, 'board.png');
  writeFileSync(file, png);
  const args = ['-p', PROMPT('board.png'), '--model', model, '--tools', 'Read', '--allowedTools', 'Read',
    '--no-session-persistence', '--disable-slash-commands', '--strict-mcp-config',
    '--setting-sources', '', '--output-format', 'json'];
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const proc = spawn('claude', args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => proc.kill('SIGKILL'), timeoutMs);
    proc.stdout.on('data', (d) => (out += d));
    proc.stderr.on('data', (d) => (err += d));
    proc.on('error', (e) => { clearTimeout(timer); rmSync(dir, { recursive: true, force: true }); reject(e); });
    proc.on('close', (code) => {
      clearTimeout(timer);
      rmSync(dir, { recursive: true, force: true });
      try {
        if (code !== 0) throw new Error(`claude exited ${code}: ${err.slice(0, 200)}`);
        const env = JSON.parse(out);
        resolve({ ...parseVisionReply(env.result), ms: Date.now() - t0, costUsd: env.total_cost_usd ?? null });
      } catch (e) { reject(e); }
    });
  });
}
