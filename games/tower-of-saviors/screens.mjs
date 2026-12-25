// Screen rules: how each known screen is recognised and what to do on it. First match wins.
// A rule only uses what is on screen (OCR text, colours, hashes of fixed regions).
// Unknown screens stop the loop and are saved for a new rule: see PITFALLS.md and README "Add a screen".
//
// when(o): o.has(re), o.line(re), o.hashNear(rect, hash, maxBits), o.colorNear(rect, rgb, maxDist), o.text
// act(o, io): io.tap(x, y), io.tapLine(line), io.back(), io.wait(ms). Return a short description,
//             or 'STOP: <reason>' to end the run on purpose.

// Real-money guard (never relaxed): text that means a price or a store. Only rules marked payScreenSafe
// may act while it is on screen, and those only close the screen.
import { pixel, meanColor, colorDist } from './screen.mjs';
import { panelOpen } from './rules.mjs';
import { boardDim } from './snap.mjs';
import { HEART, HEART_RGB } from './battle.mjs';

export const PAY_RE = /NT\s?\$|HK\s?\$|US\s?\$|MYR|RM\s?\d|儲值|付款|購買|禮包|月卡|鑽石/;   // no lone ¥/￥: OCR noise produces them (P8)

// Complete emblem while the result banner animates in, before any text reads (1797494499680). Threshold 11: the
// settled result screen is 13–14 bits away and the popups over it (level-up, cleared, friend) 17+.
const COMPLETE_RECT = [240, 580, 600, 200], COMPLETE_HASH = '796baf8f8d8f0f0f';

// The dark-blue 確定 button of a 遊戲公告 dialog, when OCR misses its label (P25): the lowest run of >= 40 px of that blue
// down column x. Measured on 1797487818759 (button pixels 0–8, 45–69, 66–99; dialog body 25,24,25).
export function findBlueButton(f, x = 470, y0 = 1000, y1 = 2100) {
  let best = null, run = 0;
  for (let y = y0; y <= y1; y += 2) {
    const [r, g, b] = pixel(f, x, y);
    if (r <= 20 && g >= 35 && g <= 85 && b >= 55 && b <= 120 && b > g) run += 2;
    else { if (run >= 40) best = [540, y - 2 - (run >> 1)]; run = 0; }
  }
  return best;
}
// Story stage list rows: two or more 第N話 titles (OCR loses the 選擇關卡 header on some frames, P25).
// The 劇情 tag under each row reads more reliably than the titles (1797488546306, 1797488689168).
const storyRows = o => o.lines.filter(l => /第[一二三四五六七八九十百]+話/.test(l.text)).length >= 2 || o.lines.filter(l => /^劇情$/.test(l.text)).length >= 2;

// Per stage entry: has the helper been chosen yet? Reset when a stage is opened from a list.
export const prepState = { friendPicked: false };

export const SCREENS = [
  {
    id: 'loading',
    // Loading tips and the update download. Nothing to tap; it may sit still for minutes.
    when: o => o.has(/請保持網絡訊號|下載更新檔|下載中|載入中|正在前往|正在結算|Loading/i),
    maxRepeats: 120,
    waitMs: 3000,
    act: () => 'wait',
  },
  {
    id: 'news-notice',
    // 系統訊息「你有新情報！」and the daily 簽到獎賞: one 確定 button (P67).
    when: o => o.has(/你有新情報|簽到獎[賞勵]/),
    act: (o, io) => {
      const ok = o.line(/^確定$/);
      if (ok) io.tapLine(ok); else io.tap(537, 1316);
      return 'close news notice';
    },
  },
  {
    id: 'resume-battle',
    // 戰鬥尚未結束, shown after the game restarts: 繼續 keeps the loot and stamina; 放棄 is never tapped (P65).
    when: o => o.has(/戰鬥尚未結束|未結束的戰鬥/),
    act: (o, io) => {
      const go = o.line(/^繼續$/);
      if (go) io.tapLine(go); else io.tap(335, 1415);
      return 'resume unfinished battle';
    },
  },
  {
    id: 'black-transition',
    // Scene change (battle → result, result → menu): the whole frame is black for a few seconds. Nothing to tap.
    when: o => o.colorNear([0, 0, 1080, 2340], [0, 0, 0], 14),
    maxRepeats: 20,
    waitMs: 2000,
    act: () => 'wait for scene change',
  },
  // Full-auto screens (P23). Their wording comes from the settings page frame of 2026-12-17 (settings) or is the
  // game's usual wording not yet seen live (revive, stamina, defeat): each only declines, closes or stops.
  {
    id: 'settings-page',
    // In-game settings (影格幀數, 畫面效果, 變更符石樣式): a run once sat here until the stuck guard (10:43 UTC, 2026-12-17).
    when: o => o.has(/影格幀數|畫面效果|變更符石樣式/),
    act: (o, io) => { io.back(); return 'close settings'; },
  },
  {
    id: 'revive-offer',
    // Team wiped: the game offers to revive for 魔法石. Never spend them: decline.
    when: o => o.has(/復活|續關|繼續戰鬥/) && o.has(/魔法石/),
    act: (o, io) => {
      const no = o.line(/^(取消|放棄|否|不用了?)$/);
      if (no) { io.tapLine(no); return 'decline revive (no 魔法石)'; }
      io.back(); return 'decline revive with back (no cancel button read)';
    },
  },
  {
    id: 'stamina-empty',
    // Not enough stamina to enter a stage. Refilling costs 魔法石, so the run ends here.
    when: o => o.has(/體力不足/),
    act: () => 'STOP: stamina empty (refill costs 魔法石; run again later)',
  },
  {
    id: 'battle-failed',
    // Defeat screen after the revive offer was declined.
    when: o => o.has(/戰鬥失敗|挑戰失敗|全隊陣亡/) && !o.has(/魔法石/),
    act: (o, io) => {
      const ok = o.line(/^(確定|確認|返回|離開)$/);
      if (ok) { io.tapLine(ok); return 'leave defeat screen'; }
      io.tap(540, 1170); return 'tap through defeat screen';
    },
  },
  {
    id: 'announcement',
    // Event banner with a round gold X at the top right.
    when: o => o.hashNear([940, 80, 110, 100], '418317554dd59b4e', 10),
    payScreenSafe: true,
    act: (o, io) => { io.tap(993, 131); return 'close banner'; },
  },
  {
    id: 'event-list',
    // Login popup listing current events. Banners can mention 儲值 (top-up), so it must be pay-safe: it only closes.
    when: o => o.has(/預設排序|公告一覽|活動驗證/) && o.hashNear([940, 100, 110, 110], 'e28ea64d4d9a0f43', 12),
    payScreenSafe: true,
    act: (o, io) => { io.tap(994, 154); return 'close event list'; },
  },
  {
    id: 'notice-confirm',
    // 遊戲公告 dialogs and 簽到獎賞 (events ending soon, login and sign-in rewards) with one 確定 button; height varies.
    // OCR sometimes reads only 確 (P6).
    when: o => o.has(/遊戲公告|簽到獎賞|獲得.{0,4}獎賞/) && o.line(/^確定?$/),
    payScreenSafe: true,
    act: (o, io) => { io.tapLine(o.line(/^確定?$/)); return 'confirm notice'; },
  },
  {
    id: 'notice-button',
    // Same dialog when OCR reads no 確定 at all (1797487818759): tap the blue button found by colour (P25).
    when: o => o.has(/遊戲公告|簽到獎賞|獲得.{0,4}獎賞/) && !!findBlueButton(o.f),
    payScreenSafe: true,
    act: (o, io) => { io.tap(...findBlueButton(o.f)); return 'confirm notice (button by colour)'; },
  },
  {
    id: 'pack-offer',
    // Paid pack popup (瘋頭月禮包 etc.) shown after login. Only the X is ever tapped.
    when: o => o.has(/購買後解鎖|購買即獲/),   // the stylised 禮包 title is not readable by OCR
    payScreenSafe: true,
    act: (o, io) => { io.tap(972, 330); return 'close paid pack offer'; },
  },
  {
    id: 'beginner-missions',
    // 新手教學 mission board (入門/初階/中階/高階/簽到 tabs). Claiming comes later; for now close it.
    // The 簽到 tab alone (no readable 新手教學 title, 1797487945869): several 簽到N天 rows and the 達成指定任務 footer.
    when: o => (o.has(/新手教學/) && o.has(/入門|初階|簽到\d天/)) || (o.lines.filter(l => /簽到.天/.test(l.text)).length >= 3 && o.has(/達成|指定任務|登入/)),
    act: (o, io) => { io.tap(988, 178); return 'close beginner missions'; },
  },
  {
    id: 'orb-hint-prompt',
    // Stage entry asks whether to show orb-move hints (確定/取消). No solver loop yet, so decline.
    // 取消 does not always read (1797488078172): it is the right-hand button under the text.
    when: o => o.has(/轉珠提示/),
    act: (o, io) => {
      const no = o.line(/^取消$/);
      if (no) { io.tapLine(no); return 'decline orb hint'; }
      io.tap(720, 1296); return 'decline orb hint (fixed position)';
    },
  },
  {
    id: 'battle-result',
    // 戰鬥結算 (Complete + loot). Tap the empty area below the loot to continue; no button on it.
    // Complete: the banner shows before the loot lines. The emblem hash covers frames where OCR reads only the
    // chapter title over it (1797494499680, P25).
    when: o => (o.has(/戰鬥結算/) && o.has(/獲得金幣|獲得Exp|Complete/i)) || o.hashNear(COMPLETE_RECT, COMPLETE_HASH, 10)
      || (!!o.line(/返回選單/) && o.has(/戰鬥準備/) && !o.has(/隊伍資訊|隊伍空間/)),   // result page whose heading did not OCR (2026-12-18)
    // After the popups the 返回選單 button appears at the bottom; before that, a blank-area tap advances.
    act: (o, io) => {
      const back = o.line(/返回選單/);
      if (back) { io.tapLine(back); return 'return to menu'; }
      io.tap(540, 1900); return 'continue from battle result';
    },
  },
  {
    id: 'new-card-info',
    // Card detail page shown for a newly dropped card (生命力/攻擊力/回復力, 主動技/隊長技 tabs). No close button: back.
    // OCR garbles 生命力 (P10): key on 回復力 + 強化素材 + a skill tab instead.
    when: o => o.has(/回復力/) && o.has(/強化素材/) && o.has(/主動技|隊長技/),
    act: (o, io) => { io.back(); return 'back from card info'; },
  },
  {
    id: 'share-prompt',
    // 分享到社交網絡 after a new card. Posting is outward-facing: always decline.
    when: o => o.has(/分享到社交網絡|發佈到你的社交/) && o.line(/^取消$/),
    act: (o, io) => { io.tapLine(o.line(/^取消$/)); return 'decline social share'; },
  },
  {
    id: 'level-up',
    // 等級提升 / 體力已完全回復 popup. Tap 確定 if the OCR sees it, else the middle of the screen.
    when: o => o.has(/等級提升|體力已完全回/),
    act: (o, io) => {
      const ok = o.line(/^確定?$/);
      if (ok) { io.tapLine(ok); return 'confirm level up'; }
      io.tap(540, 1170); return 'tap through level up';
    },
  },
  {
    id: 'stage-cleared-banner',
    // 已完成關卡 banner (first-clear reward line, e.g. 獲贈1粒魔法石). No button: tap anywhere.
    when: o => o.has(/已完成關卡/),
    act: (o, io) => { io.tap(540, 1500); return 'dismiss stage-cleared banner'; },
  },
  {
    id: 'new-title',
    // 獲得了新的稱號 notice. Tap 確定 if visible, else dismiss with a tap.
    when: o => o.has(/獲得了新的稱號/),
    act: (o, io) => {
      const ok = o.line(/^確定?$/);
      if (ok) { io.tapLine(ok); return 'confirm new title'; }
      io.tap(540, 1170); return 'dismiss new title';
    },
  },
  {
    id: 'stamina-reward',
    // 回復體力 popup after story/first clears. Tap 確定 if visible, else dismiss.
    // Never on a refill offer: 使用魔法石回復體力 spends 魔法石 (stamina-empty stops the run instead).
    when: o => o.has(/回復體力|體力已回復至/) && !o.has(/使用.{0,4}魔法石|魔法石.{0,8}回復體力|體力不足/),
    act: (o, io) => {
      const ok = o.line(/^確定?$/);
      if (ok) { io.tapLine(ok); return 'confirm stamina reward'; }
      io.tap(540, 1170); return 'dismiss stamina reward';
    },
  },
  {
    id: 'bonus-stage',
    // BONUS STAGE popup with a lent All Max team and 今天仍可挑戰 N 次: free to enter, so enter.
    // Glow animation makes OCR drop characters between frames (P9): match fragments, not whole phrases.
    // The 進入關卡 label often does not read (1797487987212, 1797488006507): the BONUS/STAGE title or the All Max team
    // still identifies the popup, and the button sits at a fixed spot on the left.
    when: o => o.has(/挑戰關卡|挑戰閱卡/) && (!!o.line(/入關卡/) || o.has(/BONUS|STAGE|AllMax|動資訊/)) && !o.has(/可挑戰\s*0\s*次/),
    act: (o, io) => {
      const go = o.line(/入關卡/);
      if (go) { io.tapLine(go); return 'enter bonus stage'; }
      io.tap(275, 1445); return 'enter bonus stage (fixed position)';
    },
  },
  {
    id: 'confirm-enter',
    // 是否進入劇情副本 / 關卡 dialog (確定/取消). Entering a stage costs stamina only, which is what the run is for.
    when: o => o.has(/是否進入/),
    act: (o, io) => {
      const ok = o.line(/^確定?$/);
      if (ok) { io.tapLine(ok); return 'confirm enter stage'; }
      io.tap(337, 1317); return 'confirm enter stage (fixed position)';
    },
  },
  {
    id: 'story-dialogue',
    // Story cut-scene: black top, text panel at the bottom, skip button (▶|) at the right end of the panel's top edge.
    when: o => o.hashNear([975, 1245, 100, 100], '07315acac6ca7a1b', 12),
    maxRepeats: 30,
    waitMs: 1500,
    act: (o, io) => { io.tap(1025, 1294); return 'skip story'; },
  },
  {
    id: 'stage-list',
    // 選擇關卡: the newest entry sits at the top. The NEW tag can be dim and unreadable, so look at the top row
    // instead: no CLEAR tag on it means it is unplayed. A cleared top row means everything is done: stop, never replay.
    when: o => (o.has(/選擇關卡|擇關卡/) || storyRows(o)) && !o.has(/是否進入|戰鬥準|隊伍資訊|隊伍空間/),
    act: (o, io) => {
      const inTop = l => l.center[1] > 480 && l.center[1] < 660;
      if (o.lines.some(l => inTop(l) && /CLEAR/i.test(l.text))) { io.tap(105, 370); return 'top stage CLEAR: back to the seal map'; }
      prepState.friendPicked = false;
      io.tap(585, 556); return 'open newest stage (top row, no CLEAR tag)';
    },
  },
  {
    id: 'need-friend',
    // 戰鬥準備 popup 請先選擇戰友: close it and open the friend slot (gold + at the right of the team row).
    when: o => o.has(/請先選擇戰友/),
    act: async (o, io) => { io.tap(536, 1317); await io.wait(1500); io.tap(966, 629); return 'close prompt, open friend list'; },
  },
  {
    id: 'friend-card',
    // Friend profile popup (個人紀錄 / 選擇): 選擇 is the right-hand button.
    when: o => (o.has(/個人紀錄/) && o.has(/UID/i)) || (o.has(/SKILL/) && o.has(/Lv\.?\s*\d/i) && !o.has(/戰鬥準|隊伍資訊|回復力|隊伍空間/)),
    act: (o, io) => { io.tap(679, 1581); return 'pick this friend'; },
  },
  {
    id: 'friend-list',
    // 選擇戰友 list, sorted with the best helper first: take the top entry.
    when: o => o.has(/選擇戰友/) && o.has(/冒險者|官方戰友|推薦隊長/),
    act: (o, io) => { io.tap(585, 337); return 'open top friend'; },
  },
  {
    id: 'battle-prep',
    // 戰鬥準備 (team and helper set): 確定 at the bottom right starts the stage.
    // OCR splits the title (戰鬥 / 準備) or cuts it (戰鬥準) and garbles 隊伍資訊 (1797488789235, P25).
    // The leader-skill tab hides the title altogether (1797493730157): 隊伍空間/戰友技能 next to the team stats.
    when: o => (o.has(/戰鬥\s*準備|戰鬥準/) && o.has(/隊伍資訊|關卡資訊|卡資訊|隊伍空間|回復力/)) || (o.has(/隊伍空間|戰友技能/) && o.has(/回復力|攻擊力/)),
    // Pick the helper first (once per stage entry) so the 請先選擇戰友 prompt never appears (2026-12-18).
    act: (o, io) => {
      if (!prepState.friendPicked) { prepState.friendPicked = true; io.tap(966, 629); return 'open friend list before starting'; }
      io.tap(893, 2239); return 'start stage from battle prep';
    },
  },
  {
    id: 'friend-request-prompt',
    // 你剛從戰鬥獲得友情點數 … 確定送出交友申請? Owner approved sending these (2026-12-17): accept with 確定. Diamonds are never spent.
    // 確認 sometimes does not read (1797494531397); it sits left of 取消 on the same row.
    when: o => o.has(/交友申請|送出交友|友情點數/) && !!(o.line(/^確[定認]$/) || o.line(/^取消$/)),
    act: (o, io) => {
      const ok = o.line(/^確[定認]$/);
      if (ok) { io.tapLine(ok); return 'accept friend request'; }
      const no = o.line(/^取消$/);
      io.tap(no.center[0] - 350, no.center[1]); return 'accept friend request (left of 取消)';
    },
  },
  {
    id: 'battle-intro',
    // "Battle 01/03" banner while the board fades in: nothing to tap, the battle loop takes over once the board reads.
    when: o => o.has(/(?:Battle|attle|tle|le)\s*0\d\s*\/\s*0/i),   // OCR often garbles the word: "le01/0IN"
    maxRepeats: 10,
    waitMs: 1500,
    act: () => 'wait for battle intro',
  },
  {
    id: 'chapter-list',
    // Chapter rows (第一章 …) with a NEW or CLEAR tag. Same rule as the stage list: the top row is the newest.
    // Not the stage list itself (選擇關卡) and not a confirm dialog.
    when: o => o.has(/第[一二三四五六七八九十]+章/) && !o.has(/選擇關卡|是否進入/),
    act: (o, io) => {
      const inTop = l => l.center[1] > 480 && l.center[1] < 660;
      if (o.lines.some(l => inTop(l) && /CLEAR/i.test(l.text))) return 'STOP: top chapter is already CLEAR (arc finished?)';
      io.tap(585, 556); return 'open newest chapter (top row, no CLEAR tag)';
    },
  },
  {
    id: 'pause-menu',
    // Pause menu left open (stage-info read ended mid-way, P37): close via 取消 (790,2160), never 離開戰鬥.
    when: o => o.has(/離開戰鬥/) && o.has(/取消/) && o.has(/關卡資訊|基本資訊|隊伍資訊|Wave|WAVE/i),
    maxRepeats: 3,
    act: (o, io) => { io.tap(790, 2160); return 'close pause menu (取消)'; },
  },
  {
    id: 'enemy-panel',
    // An enemy's long-press panel left open (rules read interrupted). Close it the way readRules does; never press an
    // enemy (P20). Seen on 1797489654422 (【全消光盾】).
    when: o => panelOpen(o.f) && o.has(/對敵人造成|敵人承受傷害|符石|技能|盾】/) && !o.has(/戰鬥準|隊伍|戰友技能|卡資訊/),   // battle prep's team page is dark too (1797493730157)
    act: (o, io) => { io.tap(300, 300); return 'close enemy panel'; },
  },
  {
    id: 'stage-category',
    // 古神遺跡/大型活動/遺跡特許/育成訓練 tabs: the loop lands here after an event stage. Back to the map (P39).
    when: o => o.has(/育成訓練/) && o.has(/大型活動|遺跡特許|古神遺跡/),
    act: (o, io) => { io.tap(105, 370); return 'leave stage categories (back)'; },
  },
  {
    id: 'battle-dim',
    // Battle screen with the board dimmed between waves (P28): readBoard refuses it, so wait for the next wave.
    // Heart icon present = still in the fight. After enemy-panel and battle-intro, which dim the board too. Seen on 4 saved frames (1797488093954, 1797488151758, …).
    // Not the stage-category menu: it is dim with a heart-coloured patch too (stuck there twice, P39).
    when: o => !o.has(/育成訓練|大型活動|遺跡特許/) && boardDim(o.f) && colorDist(meanColor(o.f, HEART), HEART_RGB) <= 60,
    maxRepeats: 15,
    waitMs: 1000,
    act: () => 'wait (board dimmed between waves)',
  },
  {
    id: 'story-map',
    // 故事 page: sealed-tower map (嶄新第N封印). The unlocked seal carries a NEW tag; its ring sits ~115 px below it
    // (frame 2026-12-18: NEW at 362,1215, seal at 365,1330).
    when: o => o.has(/故事/) && o.has(/封印|副線/) && !!o.line(/BATTLE/i),
    act: (o, io) => {
      const n = o.lines.find(l => /^NEW$/i.test(l.text) && l.center[1] > 500 && l.center[1] < 1500);
      if (!n) return 'STOP: story map without a NEW seal (everything cleared?)';
      io.tap(n.center[0], n.center[1] + 115); return 'open NEW seal';
    },
  },
  {
    id: 'episode-carousel',
    // Seal page with the NEXT episode card (突破第一層, 完成度). Tap the card.
    when: o => o.has(/完成度/) && !!o.line(/^NEXT$/i),
    act: (o, io) => { io.tap(536, 1200); return 'open NEXT episode'; },
  },
  {
    id: 'summoner-gained',
    // 獲得召喚師 banner after a story clear (2026-12-18). Tap anywhere to dismiss.
    when: o => o.has(/獲得召喚師/) && o.has(/獎賞領取/),
    act: (o, io) => { io.tap(540, 1500); return 'dismiss 獲得召喚師 banner'; },
  },
  {
    id: 'title-tap',
    // Title splash with 點擊螢幕進入遊戲 (frame 1797565839577, 2026-12-18). Tap anywhere to enter.
    when: o => o.has(/點擊螢幕|進入遊戲/) && o.has(/TOWER|SAVIORS/i),
    act: (o, io) => { io.tap(540, 1200); return 'tap to enter game from title'; },
  },
  {
    id: 'home',
    // Main town (召喚師基地 etc.) with the round BATTLE button bottom centre (1797488369852). BATTLE opens stage
    // selection; the tap is the standard one but not yet confirmed live (P25).
    when: o => o.has(/召喚師基地|時光旅塔|心動之約/) && !o.has(/擇關卡|戰鬥準|封印/),
    // BATTLE does nothing on the home map (2026-12-18); 新故事 opens the story map.
    act: (o, io) => { io.tap(570, 1466); return 'open 新故事 from home'; },
  },
  {
    id: 'team-edit',
    // 編輯隊伍 page reached by a stray tap: leave without touching any card (back arrow, top left).
    when: o => o.has(/編輯隊伍/) && !o.has(/戰鬥準備/),
    act: (o, io) => { io.tap(105, 156); return 'leave team editor'; },
  },
  {
    id: 'new-stage-row',
    // Episode page (rows without 第N話): the tag of the top row is read by colour, OCR never reads it (2026-12-18).
    // NEW is tan (≈123,107,82 mean), CLEAR dark grey (≈58,55,46), empty background ≈33. Late fallback only.
    when: o => { const [r, , b] = meanColor(o.f, [850, 585, 100, 60]); return r > 100 && r - b > 25 && !o.has(/封印|完成度|是否進入|戰鬥準|隊伍資訊|編輯隊伍|隊伍空間|入手時間|Lv\.\s*最大/); },
    maxRepeats: 2,
    act: (o, io) => { prepState.friendPicked = false; io.tap(540, 550); return 'open NEW stage row (by colour)'; },
  },
  {
    id: 'episode-list-done',
    when: o => { const [r, g, b] = meanColor(o.f, [850, 585, 100, 60]); return r > 45 && r < 80 && Math.abs(r - b) < 20 && g > 45 && !o.has(/封印|完成度|是否進入|戰鬥準|隊伍資訊|編輯隊伍|隊伍空間|入手時間|Lv\.\s*最大/); },
    maxRepeats: 2,
    act: (o, io) => { io.tap(105, 370); return 'top stage CLEAR (by colour): back'; },
  },
  {
    id: 'dark-wait',
    // Last resort: a whole-screen dark frame that no rule recognised is a fade or a stage-loading screen (its small
    // 正在前往 text often does not read). Wait; the stuck guard still stops it after maxRepeats.
    when: o => o.colorNear([0, 0, 1080, 2340], [0, 0, 0], 50),
    maxRepeats: 15,
    waitMs: 2000,
    act: () => 'wait (dark unrecognised frame)',
  },
];
