// Screen rules: how each known screen is recognised and what to do on it. First match wins.
// A rule only uses what is on screen (OCR text, colours, hashes of fixed regions).
// Unknown screens stop the loop and are saved for a new rule: see PITFALLS.md and README "Add a screen".
//
// when(o): o.has(re), o.line(re), o.hashNear(rect, hash, maxBits), o.colorNear(rect, rgb, maxDist), o.text
// act(o, io): io.tap(x, y), io.tapLine(line), io.back(), io.wait(ms). Return a short description,
//             or 'STOP: <reason>' to end the run on purpose.

// Real-money guard (never relaxed): text that means a price or a store. Only rules marked payScreenSafe
// may act while it is on screen, and those only close the screen.
export const PAY_RE = /NT\s?\$|HK\s?\$|US\s?\$|MYR|RM\s?\d|儲值|付款|購買|禮包|月卡|鑽石/;   // no lone ¥/￥: OCR noise produces them (P8)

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
    id: 'black-transition',
    // Scene change (battle → result, result → menu): the whole frame is black for a few seconds. Nothing to tap.
    when: o => o.colorNear([0, 0, 1080, 2340], [0, 0, 0], 14),
    maxRepeats: 20,
    waitMs: 2000,
    act: () => 'wait for scene change',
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
    id: 'pack-offer',
    // Paid pack popup (瘋頭月禮包 etc.) shown after login. Only the X is ever tapped.
    when: o => o.has(/購買後解鎖|購買即獲/),   // the stylised 禮包 title is not readable by OCR
    payScreenSafe: true,
    act: (o, io) => { io.tap(972, 330); return 'close paid pack offer'; },
  },
  {
    id: 'beginner-missions',
    // 新手教學 mission board (入門/初階/中階/高階/簽到 tabs). Claiming comes later; for now close it.
    when: o => o.has(/新手教學/) && o.has(/入門|初階|簽到\d天/),
    act: (o, io) => { io.tap(988, 178); return 'close beginner missions'; },
  },
  {
    id: 'orb-hint-prompt',
    // Stage entry asks whether to show orb-move hints (確定/取消). No solver loop yet, so decline.
    when: o => o.has(/轉珠提示/) && o.line(/^取消$/),
    act: (o, io) => { io.tapLine(o.line(/^取消$/)); return 'decline orb hint'; },
  },
  {
    id: 'battle-result',
    // 戰鬥結算 (Complete + loot). Tap the empty area below the loot to continue; no button on it.
    when: o => o.has(/戰鬥結算/) && o.has(/獲得金幣|獲得Exp|Complete/i),   // Complete: the banner shows before the loot lines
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
    when: o => o.has(/回復體力|體力已回復至/),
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
    when: o => o.has(/挑戰關卡|挑戰閱卡/) && o.line(/入關卡/) && !o.has(/可挑戰\s*0\s*次/),
    act: (o, io) => { io.tapLine(o.line(/入關卡/)); return 'enter bonus stage'; },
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
    when: o => o.has(/選擇關卡/) && !o.has(/是否進入/),
    act: (o, io) => {
      const inTop = l => l.center[1] > 480 && l.center[1] < 660;
      if (o.lines.some(l => inTop(l) && /CLEAR/i.test(l.text))) return 'STOP: top stage is already CLEAR (everything cleared?)';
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
    when: o => o.has(/個人紀錄/) && o.has(/UID/i),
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
    when: o => o.has(/戰鬥準備/) && o.has(/隊伍資訊|關卡資訊/),
    act: (o, io) => { io.tap(893, 2239); return 'start stage from battle prep'; },
  },
  {
    id: 'friend-request-prompt',
    // 你剛從戰鬥獲得友情點數 … 確定送出交友申請? Sending a request to another player is outward-facing: always decline.
    when: o => o.has(/交友申請|送出交友|友情點數/) && o.line(/^取消$/),
    act: (o, io) => { io.tapLine(o.line(/^取消$/)); return 'decline friend request'; },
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
    id: 'dark-wait',
    // Last resort: a whole-screen dark frame that no rule recognised is a fade or a stage-loading screen (its small
    // 正在前往 text often does not read). Wait; the stuck guard still stops it after maxRepeats.
    when: o => o.colorNear([0, 0, 1080, 2340], [0, 0, 0], 50),
    maxRepeats: 15,
    waitMs: 2000,
    act: () => 'wait (dark unrecognised frame)',
  },
];
