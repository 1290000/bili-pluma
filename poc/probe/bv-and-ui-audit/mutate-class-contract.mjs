#!/usr/bin/env node
/**
 * P0-2 变异验证：`ui-class-contract.test.ts` 的反向断言**到底有没有牙**？
 *
 * ## 为什么必须跑真实测试文件
 *
 * 我先写了个"复刻判据"的探针脚本，两次都给出反结论 —— 因为我漏了
 * `BASE_MUST_STAND_ALONE` / `notBase` 这类后加的断言。**判据只在一个地方
 * 有权威版本：测试文件本身。** 任何复刻都是猜测。
 *
 * 所以本脚本做的是：备份 → 应用变异 → 用 vitest 跑**那个真实文件** →
 * 读结果 → 还原 → **md5 校验还原是否精确**。
 *
 * ## ⚠️ 这个脚本改的是**共享工作区**里的真实源文件（2026-11-20 QA 报的 P0）
 *
 * QA 实测：脚本跑完 `sidebar.ts` 里留着 `.acct-healthZZZ`，而当时他也在同一个
 * 工作区跑验收 —— 两个人互相把对方的树弄红。这一轮做了四处修：
 *
 * 1. **每轮开头先 `restore()` 再从磁盘读**（v1 靠闭包里的 `ORIGINAL`，
 *    一旦某轮 `continue` 漏了还原，后面所有轮都建立在脏树上）
 * 2. **`continue` 之前也 `restore()`**（v1 的 M3 分支 `continue` 时没还原）
 * 3. **基线必须单独断言 `exit === 0`，否则直接 abort** —— 基线红的时候
 *    后面所有"抓到/没牙"的结论都没意义。v1 让基线红了还继续跑，
 *    于是报出"基线 🔴 抓到"这种自相矛盾的结果。
 * 4. **每次写盘前核对磁盘上的内容**，发现被别人改过就立即 abort 并说明，
 *    不覆盖别人的改动。
 *
 * 用法：`node poc/probe/bv-and-ui-audit/mutate-class-contract.mjs`
 *
 * ⚠️ **仍然要求独占工作区**：跑之前先让人知道，跑完核对 `md5sum`。
 * 更安全的做法是 `git stash` 或复制一份仓库到临时目录再跑。
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  copyFileSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TARGET = join(process.cwd(), 'src/content/panel/sidebar.ts');

/**
 * ## 🚨 并发跑这个脚本会**丢数据** —— 必须互斥（2026-11-21 真实事故）
 *
 * ### 事故现场
 *
 * 我和 QA 在同一个工作区，各自跑了一次 `--force`。结果 `sidebar.ts` 里
 * `.acct-btn.ghost.danger` 复位规则**永久消失**，而它的注释块还在 ——
 * `acct-danger-cascade.test.ts` 红了，`grep` 找到注释却找不到规则。
 *
 * ### 根因：两个进程各自都对，组合起来是错的
 *
 * ```
 * 进程 A                       进程 B
 * ────────────────────────────────────────────────────────
 * 备份 A（树干净）
 * 变异 → 写盘（规则已删）
 *                              备份 B（**此刻树已经不干净了**）
 *                              变异 → 写盘
 *                              跑测试
 *                              restore() → 拷回备份 B
 *                              ⚠️ 备份 B 拍的是脏树 —— 规则永久丢失
 * restore() → 拷回备份 A（干净）
 *                              但 B 的写盘发生在后面，或者反过来…
 * ```
 *
 * **任何一个"备份 → 变异 → 还原"的脚本都不能并发运行**，因为它的"干净版"
 * 是调用那一刻的**磁盘快照**，而那一刻别人可能正处在变异窗口里。
 * `--force` 只挡住了"误触发"，挡不住"两个 --force 同时跑"—— 那是我漏掉的一层。
 *
 * ### 修法：原子互斥锁
 *
 * 用 `openSync(PATH, 'wx')` 建一个 `.lock` 文件 —— `wx` 是**原子**的
 * （文件已存在就抛 `EEXIST`），不像 `existsSync` + `writeFileSync` 那样有竞态窗口。
 * 拿到锁才允许变异；进程退出时删锁。
 *
 * ⚠️ 锁文件由 `--force` 分支创建，**dry-run 不建锁** —— dry-run 只跑一次基线、
 * 不写盘，并发是安全的，不该被挡住。
 */
const LOCK = `${TARGET}.pluma-mutate-lock`;

/**
 * ## ⚠️ 守卫**不只在** `ui-class-contract.test.ts`（2026-11-20 实测踩到的坑）
 *
 * v2 把测试路径写死成 `ui-class-contract.test.ts` 一个文件，于是 M5
 * （删掉 `.acct-btn.ghost.danger` 复位规则）报「🟢 全绿（没牙）」。
 *
 * 但手工复现的结论**相反** —— 删掉复位规则后 `acct-danger-cascade.test.ts`
 * 的测试 2 立刻红：
 *
 *   × ★ 悬停态：必须有一条 .ghost.danger:hover 规则，且特异性高于 .ghost:hover
 *   AssertionError: 没有一条 .acct-btn.ghost.danger:hover 的规则
 *
 * **所以那不是真的覆盖缺口，是脚本自己的目标文件选错了。** 层级冲突这件事
 * 天生跨两个文件：`ui-class-contract.test.ts` 守"类名都有样式"，
 * `acct-danger-cascade.test.ts` 守"危险色的层叠不被吃掉"。
 *
 * 修法：每个变异自带 `tests`（跑哪些文件），命中任一红即算"抓到"。
 */
const ALL_TEST_FILES = [
  'tests/unit/design/ui-class-contract.test.ts',
  'tests/unit/design/acct-danger-cascade.test.ts',
];

const md5 = (s) => createHash('md5').update(s).digest('hex');
const readTarget = () => readFileSync(TARGET, 'utf8');

/**
 * ## 🚨 `ORIGINAL_MD5` 只能证明"还原到了开跑时的样子"，**不能证明那一刻文件是对的**
 *
 * 这条是 QA 在 2026-11-21 指出的**逻辑漏洞**，比并发锁更隐蔽：
 *
 * ```
 * 树是脏的（复位规则已被某个变异删掉）
 *   → 脚本启动，拍基线 ORIGINAL（脏）
 *   → 跑 5 个变异，每个都"精确还原"到那个脏基线
 *   → 收尾报 "✅ 已还原，md5 = XXX（应等于 XXX）"   ← 自证清白，但树下是坏的
 * ```
 *
 * md5 校验的两端**同源**：它比的是"我拷进备份的那份"与"我拷回来的那份"，
 * 而不是"这份内容本身是否正常"。脏基线会被当成正常基线，全流程报绿。
 *
 * 这解释了 2026-11-21 那三次"复位规则消失"事故里最让人困惑的一点：
 * **为什么脚本报成功、规则却没了** —— 因为第一次跑之前树就已经是脏的，
 * 后面所有轮的"干净"都是相对于那份脏快照。
 *
 * ## 修法：一条**写在代码里**的、独立的干净基线
 *
 * 校验方向因此变成"磁盘 vs 一个外部的、不由本次运行产生的事实"：
 *
 * - 写死常量，**不做成自动跟随**。自动跟随（例如"跑完把当前 md5 存回常量"）
 *   会让闸在第一次脏跑之后永久失效 —— 那正是漏洞本身。
 * - 改了几个字之后要**人手更新**这个常量。见下方「何时该更新」。
 * - 绕过闸只能通过 `--accept-current-baseline`，让"跳过校验"变成一个
 *   **有意的、留痕的、能出现在命令历史里**的动作，而不是悄悄发生。
 *
 * ## 何时该更新 `KNOWN_GOOD_MD5`
 *
 * 1. 有意的改动 `sidebar.ts`（例如第 4 步加 BV chip 的样式）
 * 2. 该改动**已通过** `npx tsc --noEmit` + `vitest run tests/unit/design/` 全绿
 * 3. 更新方式：`md5sum src/content/panel/sidebar.ts`，抄到下面
 *
 * ⚠️ **不满足第 2 条就不许更新**。把一条红的树的 md5 写进来，
 * 等于亲手把闸门焊死在开的状态。
 */
const KNOWN_GOOD_MD5 = '597c1a12fef537698d99e5a63f1408f7';

/**
 * 显式绕过闸。**必须有这个开关**，否则脚本会在"合法的改动"上卡死，
 * 而人一旦习惯手改脚本绕过，闸就等于不存在。
 *
 * 用它的场景只有一个：你在某个分支上改了 `sidebar.ts`，还没决定要不要
 * 把新 md5 定成基线，但临时想跑一遍变异看看。**不要用它来跳过"树是脏的"这个报警。**
 */
const ACCEPT_BASELINE = process.argv.includes('--accept-current-baseline');

/**
 * 基线来自**调用那一刻的磁盘**，不是模块加载时的快照。
 * 万一有人在脚本启动和第一轮之间改了文件，我们从新基线开始，而不是
 * 把别人的改动当成自己的变异目标。
 *
 * ⚠️ **但只有在拿到锁之后这个基线才是可信的**。见 `acquireLock()`。
 */
let ORIGINAL = '';
let ORIGINAL_MD5 = '';

/** 临时副本：先把干净版存一份到 /tmp，还原时从它拷（不经文本处理，避免换行符被改） */
const BACKUP_DIR = mkdtempSync(join(tmpdir(), 'pluma-mutate-'));
const BACKUP = join(BACKUP_DIR, 'sidebar.ts.bak');

let LOCK_HELD = false;

/**
 * 原子地拿锁。拿不到就 abort（**不等待** —— 等下去只会让两个人互相拖慢，
 * 而且这个脚本本来就不该在别人跑的时候跑）。
 *
 * ⚠️ 用 `openSync(LOCK, 'wx')`：`wx` = "写 + 文件必须不存在"，
 * 由内核保证原子性。`existsSync()` + `writeFileSync()` 有竞态窗口 ——
 * 两个进程可以同时看到"不存在"然后同时写。
 */
function acquireLock() {
  try {
    const fd = openSync(LOCK, 'wx');
    // 写进 pid 与时刻，方便别人判断这是不是一个僵尸锁
    writeFileSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }));
    closeSync(fd);
    LOCK_HELD = true;
  } catch (err) {
    if (err.code === 'EEXIST') {
      let holder = '';
      try {
        holder = readFileSync(LOCK, 'utf8');
      } catch {
        /* 读不到就只说"锁存在" */
      }
      console.error('\n🚫 另一个进程正在跑这个脚本（锁文件已存在）：');
      console.error(`   ${LOCK}`);
      if (holder) console.error(`   持有者：${holder}`);
      console.error('\n   **这个脚本不能并发运行** —— 两个进程的"干净备份"会互相污染，');
      console.error('   导致被变异的源文件永久丢失改动（2026-11-21 真实事故）。');
      console.error('\n   等对方跑完再试。若确信是僵尸锁（对方已崩溃），手动删掉它。');
      process.exit(1);
    }
    throw err;
  }

  /**
   * 拿到锁之后**才**拍基线 —— 从这一刻起没人能干扰，快照才有意义。
   */
  ORIGINAL = readTarget();
  ORIGINAL_MD5 = md5(ORIGINAL);

  /**
   * ⚠️ 校验必须在**锁内**、且必须在 `copyFileSync` **之前**。
   *
   * 放在锁外的话，"校验通过"和"拍备份"之间还有窗口，别人可以在这段时间里
   * 把树弄脏 —— 于是校验了一道干净的、备份了一份脏的。
   */
  assertKnownGood();
  copyFileSync(TARGET, BACKUP);
}

/**
 * 磁盘内容是否等于**代码里写死的**干净基线。
 *
 * 这里刻意不复用 `ORIGINAL_MD5` —— 那正是漏洞所在（自己跟自己比永远相等）。
 */
function assertKnownGood() {
  if (ORIGINAL_MD5 === KNOWN_GOOD_MD5) return;

  if (ACCEPT_BASELINE) {
    /**
     * 绕过也要留痕：明确打印出被跳过的是什么，以及新值该不该抄回去。
     * 静默绕过和没有闸是一回事。
     */
    console.log(`\n⚠️ --accept-current-baseline：跳过干净基线校验`);
    console.log(`   代码里的 KNOWN_GOOD_MD5 : ${KNOWN_GOOD_MD5}`);
    console.log(`   磁盘上此刻的 md5        : ${ORIGINAL_MD5}`);
    console.log(`   若这次改动是有意的、且 design 测试已全绿，把它更新进脚本。\n`);
    return;
  }

  console.error(`\n🚫 开跑前文件就不干净 —— 拒绝运行。`);
  console.error(`   代码里的 KNOWN_GOOD_MD5 : ${KNOWN_GOOD_MD5}`);
  console.error(`   磁盘上此刻的 md5        : ${ORIGINAL_MD5}`);
  console.error(`   目标文件                : ${TARGET}`);
  console.error(`\n   为什么这道闸存在：`);
  console.error(`   脚本的"还原成功"只证明内容回到了**开跑那一刻的样子**，`);
  console.error(`   并不证明那一刻的内容本身是对的。若基线是脏的（例如上一轮`);
  console.error(`   崩溃留下了删掉复位规则的半成品），整轮变异会在脏树上跑完，`);
  console.error(`   最后"精确还原"回脏态，还打印 ✅ —— 而规则是真的没了。`);
  console.error(`\n   两种处理：`);
  console.error(`   1. 树应该干净但 md5 不对 → 先 git diff 看是谁改的，别急着跑`);
  console.error(`   2. 这次改动是有意的、且 npx tsc --noEmit 与`);
  console.error(`      vitest run tests/unit/design/ 全绿 → 把上面那个磁盘 md5`);
  console.error(`      抄进脚本的 KNOWN_GOOD_MD5`);
  console.error(`   临时绕过（会打印留痕）：加 --accept-current-baseline\n`);

  releaseLock();
  process.exit(1);
}

function releaseLock() {
  if (!LOCK_HELD) return;
  LOCK_HELD = false;
  try {
    rmSync(LOCK, { force: true });
  } catch {
    /* ignore */
  }
}

const restore = () => {
  copyFileSync(BACKUP, TARGET);
  const now = md5(readTarget());
  if (now !== ORIGINAL_MD5) {
    console.error(`\n💥 还原失败：md5 ${now} != ${ORIGINAL_MD5}。请手动 git checkout ${TARGET}`);
    releaseLock();
    process.exit(1);
  }
};

const cleanup = () => {
  try {
    rmSync(BACKUP_DIR, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
};

process.on('exit', () => {
  // 兜底：任何路径退出都保证树是干净的（且锁一定被释放）
  try {
    if (LOCK_HELD && md5(readTarget()) !== ORIGINAL_MD5) restore();
  } catch {
    /* ignore */
  }
  releaseLock();
  cleanup();
});

/** @type {Array<{name: string, tests: string[], mutate: (s: string) => string}>} */
const MUTATIONS = [
  {
    name: 'M1 只把 「.acct-btn.ghost {」 改名（:hover 保留）',
    tests: ['tests/unit/design/ui-class-contract.test.ts'],
    mutate: (s) => s.replace('.acct-btn.ghost {', '.acct-btn.ghostZZZ {'),
  },
  {
    name: 'M2 **删掉 「.acct-btn.ghost {…}」 整个声明块**（:hover 保留）= 原 bug 原样塞回',
    tests: ['tests/unit/design/ui-class-contract.test.ts', 'tests/unit/design/acct-danger-cascade.test.ts'],
    mutate: (s) => s.replace(/\.acct-btn\.ghost \{[^}]*\}\n\n/, ''),
  },
  {
    name: 'M3 只把 「.acct-health {」 改名（.bad 保留）',
    tests: ['tests/unit/design/ui-class-contract.test.ts'],
    mutate: (s) => s.replace(/\n\.acct-health \{/, '\n.acct-healthZZZ {'),
  },
  {
    name: 'M4 「.acct-health.bad {」 → 「.acct-health.bbad {」',
    tests: ['tests/unit/design/ui-class-contract.test.ts'],
    mutate: (s) => s.replace('.acct-health.bad {', '.acct-health.bbad {'),
  },
  {
    name: 'M5 删掉 「.acct-btn.ghost.danger」 复位规则（悬停态红丢失）',
    /** ⚠️ 这一条的守卫在 acct-danger-cascade.test.ts，不在类名契约里 —— 见文件头 */
    tests: ['tests/unit/design/acct-danger-cascade.test.ts'],
    mutate: (s) => s.replace(/\.acct-btn\.ghost\.danger,[^}]*\}\n/, ''),
  },
  {
    /**
     * ## M6 是**事后补的**，它证明的是一处曾经真实存在的覆盖缺口
     *
     * 2026-11-21 21:04，我在核对交付物时字节级读到 `sidebar.ts` 的复位规则
     * **多了一行 `background: var(--pluma-danger);`**（块 md5 d54e07c6…，
     * 现在的干净形状是 53752ef1…）。也就是说那个时刻磁盘上真的有过这个形状
     * —— 不管是哪个脚本写的，它都是一个**红底红字、文字完全不可见**的状态。
     *
     * 更关键的是：**当时的测试一条都没红**。因为
     *   - 用例 1 比的是 `color` 的 computed 值 → 加 background 不影响
     *   - 用例 2 比的是选择器**特异性** → 加一条声明不影响
     * 变异实测确认：`🟢 全绿（没牙）`。
     *
     * 补守卫（acct-danger-cascade.test.ts 的两条新用例）之后重跑：`🔴 抓到`。
     * 所以这条变异留着，它守的是"别再让 background 溜进复位规则"。
     */
    name: 'M6 复位规则里加 background: var(--pluma-danger)（红底红字，文字消失）',
    tests: [
      'tests/unit/design/ui-class-contract.test.ts',
      'tests/unit/design/acct-danger-cascade.test.ts',
    ],
    mutate: (s) =>
      s.replace(
        '  color: var(--pluma-danger);\n}\n\n/* 登录 / 退出的结果提示 */',
        '  color: var(--pluma-danger);\n  background: var(--pluma-danger);\n}\n\n/* 登录 / 退出的结果提示 */',
      ),
  },
];

/**
 * 跑一组测试文件，返回 `{ exit, out }`；启动失败抛出来让调用方 abort。
 *
 * 多文件**一次调用**（vitest 支持多位置参数），而不是循环跑：
 * 一次启动能省 5×N 秒，且红/绿判定口径与单文件完全一致（vitest 只要
 * 任一文件有失败就非零退出）。
 */
function runTest(tests) {
  try {
    /**
     * ⚠️ 用 `process.execPath` + `node_modules/vitest/vitest.mjs`，
     * **不用 `execFileSync('npx', …)`**。
     *
     * 实测在这台 Windows 上 `execFileSync('npx', …)` 会抛 `status: null`
     * —— 那是"进程启动失败"，不是"测试失败"。
     */
    execFileSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', ...tests], {
      stdio: 'pipe',
      encoding: 'utf8',
    });
    return { exit: 0, out: '' };
  } catch (err) {
    if (err.status === null || err.status === undefined) {
      throw new Error(`子进程启动失败（status=${String(err.status)}）—— 不是测试红，无法判定`);
    }
    return { exit: err.status, out: `${err.stdout ?? ''}${err.stderr ?? ''}` };
  }
}

console.log('=== P0-2：反向断言的牙口（跑真实测试文件）===\n');

/**
 * ## ⚠️ 默认是 **dry-run**，要真变异必须显式 `--force`
 *
 * 这个脚本会往**共享工作区**写真实源文件。2026-11-20 实测的后果：
 * 我跑它的时候 QA 正在同一个目录跑验收，两边互相把对方的树弄红，
 * 一度分不清是"真 bug"还是"别人的变异残留"。
 *
 * 所以现在默认只做一件事：**核对基线是否绿**。要跑变异必须自己加上
 * `--force`，那是一个明确的"我现在独占这个工作区"的声明。
 *
 * ⚠️ **但 `--force` 挡不住"两个 --force 同时跑"** —— 那要靠下面的互斥锁。
 */
const FORCE = process.argv.includes('--force');

/**
 * ## 🔒 拿锁必须**在拍基线之前**
 *
 * 顺序很关键：锁 → 拍基线 → 变异。反过来的话，拍基线到拿锁之间有一个窗口，
 * 别人可以在这个窗口里变完又还原（留下脏树），我们的"干净备份"就是脏的。
 *
 * `acquireLock()` 内部同时拍基线（`ORIGINAL` / `BACKUP`）—— 两件事绑在一起，
 * 就没法只做一半。
 *
 * dry-run **不拿锁**：它只跑一次基线、不写盘，并发是安全的。
 */
if (FORCE) acquireLock();

/**
 * dry-run 不拿锁，但**也要报 md5** —— 否则输出里 `基线 md5:` 后面是空的，
 * 看的人会以为脚本没读到文件。这里只读不写，不留任何副作用。
 * （`ORIGINAL_MD5` 在持锁时已由 `acquireLock()` 填好，这里只是补 dry-run 那一支。）
 */
if (!FORCE) {
  ORIGINAL_MD5 = md5(readTarget());
  /**
   * ⚠️ dry-run **也要过这道闸**。
   *
   * dry-run 的产出是"基线绿不绿"，而它就是别人决定要不要 `--force` 的唯一依据。
   * 如果 dry-run 在脏树上跑出"🟢 基线全绿"，等于用一个脏基线给人签了一张通行证
   * —— 人接着 `--force`，整轮都在脏树上，最后还是"精确还原"回脏态。
   *
   * 这里不持锁，所以只是"尽力而为"的一次核对：它挡不住校验与读文件之间的
   * 并发改动，但那个窗口对 dry-run 无害（dry-run 不写盘、也不产出备份）。
   */
  assertKnownGood();
}

console.log(`基线 md5: ${ORIGINAL_MD5}${FORCE ? '（已持锁）' : ''}\n`);

// ── 第 0 步：基线必须绿，否则一切结论无意义 ──
{
  const base = runTest(ALL_TEST_FILES);
  if (base.exit !== 0) {
    console.error('💥 基线（不改任何东西）就已经红了 —— 后面的变异结论全部无意义。');
    console.error('   先让基线绿了再来测牙口。原始输出：\n');
    console.error(base.out.slice(-3000));
    if (FORCE) restore();
    process.exit(1);
  }
  console.log(`0. 🟢 基线全绿（前提成立，${ALL_TEST_FILES.length} 个测试文件）\n`);
}

if (!FORCE) {
  console.log('（dry-run：只验了基线。要跑变异请加 `--force`，');
  console.log('  并确认此刻没有别人在这个工作区跑验收。）');
  process.exit(0);
}

const rows = [];
for (const [i, m] of MUTATIONS.entries()) {
  /** ⚠️ 每轮先归零，再从磁盘读 —— 绝不依赖上一轮留下的状态 */
  restore();
  const clean = readTarget();
  if (md5(clean) !== ORIGINAL_MD5) {
    console.error(`💥 第 ${i + 1} 轮开始前文件就不干净（md5 ${md5(clean)}）—— 有人在改，abort`);
    process.exit(1);
  }

  const mutated = m.mutate(clean);
  if (mutated === clean) {
    rows.push({ name: m.name, result: '⚠️ 变异没生效（文本没匹配到）' });
    console.log(`${i + 1}. ⚠️ ${m.name}\n   变异没匹配到文本 —— 判据无从谈起\n`);
    /** 这一轮没写盘，树本来就是干净的；但还是显式还原一次，让不变量简单 */
    restore();
    continue;
  }

  writeFileSync(TARGET, mutated, 'utf8');
  let caught = false;
  let detail = '';
  try {
    const r = runTest(m.tests);
    caught = r.exit !== 0;
    /**
     * 优先抓 AssertionError 的行；没有（例如类名契约用的是别的断言方式）
     * 就退而抓第一个 `×` 用例名，最后兜底"(看完整输出)"。
     */
    const m2 = r.out.match(/AssertionError: ([^\n]*)/) ?? r.out.match(/× ([^\n]*)/);
    detail = caught ? (m2 ? m2[1].trim() : '(看完整输出)') : '';
  } catch (err) {
    /** 启动失败：显式标"无法判定"，绝不计入牙齿 */
    restore();
    rows.push({ name: m.name, result: '⚠️ 无法判定（子进程启动失败）' });
    console.log(`${i + 1}. ⚠️ ${m.name}\n   ${err.message}\n`);
    continue;
  }
  restore();

  rows.push({ name: m.name, result: caught ? `🔴 抓到  ${detail}` : '🟢 全绿（没牙）' });
  console.log(`${i + 1}. ${caught ? '🔴 抓到' : '🟢 全绿（没牙）'}  ${m.name}`);
  if (detail) console.log(`   ${detail}`);
  console.log(`   （目标：${m.tests.map((t) => t.split('/').pop()).join(' + ')}）`);
  console.log();
}

console.log('=== 汇总 ===');
for (const r of rows) console.log(`  ${r.result.padEnd(12)} ${r.name}`);

/**
 * ## ⚠️ 三种结果要**分开**数，不能混成一个"抓到/没抓到"
 *
 * v2 曾经只算 `toothless`，把「⚠️ 变异没匹配到文本」也归进了"没牙" ——
 * 那是**脚本自己失效**，和"测试没牙"是两件完全不同的事：
 *
 * | 结果 | 含义 | 严重度 |
 * | --- | --- | --- |
 * | 🔴 抓到 | 变异 → 测试红。守卫有牙 | ✅ 期望结果 |
 * | 🟢 全绿 | 变异生效了但测试没红。**真的覆盖缺口** | ❌ 要修测试 |
 * | ⚠️  | 变异没匹配到 / 子进程启动失败。**结论无从谈起** | ❌ 要修脚本 |
 *
 * 混在一起会得出危险的结论：脚本因为正则写错而没生效，报出来却是"没牙"，
 * 于是有人去补一个本不需要的测试。
 *
 * 另外：`rows` 里**不含基线**（基线是第 0 步单独断言的，红了就 abort、
 * 根本走不到这里）。所以分母就是 `MUTATIONS.length`，不需要 `- 1`。
 */
const count = (prefix) => rows.filter((r) => r.result.startsWith(prefix)).length;
const caught = count('🔴');
const toothless = count('🟢');
const inconclusive = count('⚠️');

console.log(`\n抓到：${caught} / ${MUTATIONS.length}`);
console.log(`无牙（真覆盖缺口）：${toothless} / ${MUTATIONS.length}`);
if (inconclusive > 0) {
  console.log(`⚠️ 无法判定（脚本没生效，不算数）：${inconclusive} / ${MUTATIONS.length}`);
}

/**
 * 只有**每一条都真抓到**才算通过。有"无法判定"时退出码非零 ——
 * 否则一个正则写错的脚本会安静地"跑成功"。
 */
const ok = caught === MUTATIONS.length;

restore();
console.log(`\n✅ 已还原，md5 = ${md5(readTarget())}（应等于 ${ORIGINAL_MD5}）`);
if (!ok) {
  console.error('\n❌ 未达标：不是"每一条变异都真抓到"。看上面的分类。');
  process.exit(1);
}