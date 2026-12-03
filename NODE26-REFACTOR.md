# Pomelo 2.2.7 迁移到 Node 26 记录

记录把 NetEase/pomelo（2.2.7，最后提交时间停留在 Node 10 时代）跑在 **Node 26.13.1** 上的全部改动、原因与验证方式。

- 基线：`git log` 最新提交 `e1615c1 update to 2.2.7`，工作区干净
- 环境：WSL Ubuntu 24.04，Node `v26.13.1`（nvm 安装），npm 11.20.0
- 结论：`npm install` 可完成；`npm test` 134 passing / 3 pending / 0 failing；`pomelo init` → `pomelo start` 起真实应用可通

---

## 1. 改造前的实际状态

原仓库的测试与工具链早已失效，不是「升级一下就好」：

| 问题 | 说明 |
|---|---|
| `new Buffer()` 14 处 | Node 10 之后已废弃，每处都会打 `DEP0005` 警告 |
| 循环依赖 | `lib/pomelo.js` 顶层 `require('./application')`，与 `application.js → appUtil → … → pomelo.js` 成环，Node 22+ 对环内 require 返回不完整视图 |
| grunt 链不可用 | `grunt@0.4.5` 无 `bin` 字段（只能靠全局 grunt-cli）；`grunt-mocha-test@0.8.2` 按 mocha 1.x API 调用；`blanket@1.1.10` 依赖的 `html-cov` reporter 在新版 mocha 中已移除 |
| filter 测试从未被执行 | `gruntfile.js` 里的 glob `test/filters/*.js` 匹配不到任何文件，真实路径是 `test/filters/handler/*.js` 与 `test/filters/rpc/*.js`，这批用例已腐化 |
| 启动失败被吞 | `lib/master/master.js` 中 console 启动失败调用 `process.exit(0)`，表现为 mocha 无 summary 直接退出 |

改造前的 `npm test`（换成 mocha 直跑后）：**17 failing / 131 passing / 3 pending**。

---

## 2. 框架层改动

### 2.1 Buffer 现代化（6 个文件 14 处）

`lib/connectors/hybridsocket.js`、`udpsocket.js`、`hybrid/tcpsocket.js`、`common/coder.js`、`mqtt/generate.js`、`commands/handshake.js`、`commands/kick.js`

- 有初始值 → `Buffer.from(...)`
- 只占位 → `Buffer.alloc(n)`

### 2.2 消除循环依赖

`lib/pomelo.js` 删除顶层 `var application = require('./application')`，改为在 `createApp()` 内部惰性 require。

原因：Node 22+ 下从环内取到的模块是不完整视图，`Pomelo.createApp` 里 `app.init` 会是 `undefined`，报 `TypeError: app.init is not a function`。

### 2.3 `require.main` 可能不存在

`require.main` 在「被 mocha / 动态 import 加载」的场景下是 `undefined`，直接读 `.filename` 抛 `TypeError`。涉及：

- `lib/application.js` → `init()` 推算 base，回退 `process.cwd()`
- `pomelo-admin` 的 `lib/util/utils.js`（3 处）与 `lib/modules/profiler.js` → 抽成 `utils.getAppBase()`

这一条是 `#compoent` 用例卡死的真正原因：monitor 组件连 master 时在校验阶段抛异常，启动回调永不返回，`app.start` 的 cb 永远不触发。

### 2.4 V8 的 `.name` 推断

现代 V8 会给匿名函数推断名字：

```js
var comp3 = function() { return {name: 'key3'}; };  // comp3.name === 'comp3'
```

`Application.load` 原来无条件采信 `component.name`，导致作为工厂的函数型组件被注册成 `comp3` 而不是工厂返回的 `key3`。改为只对非函数组件采信，等工厂执行后再取返回对象的 `name`。

### 2.5 `CountDownLatch` 的重复回调

`lib/util/countDownLatch.js`：超时先 `cb(true)`，之后迟到的 `done()` 若把计数减到 0 会再 `cb()` 一次 —— 在 `console kill` 命令上表现为 `done() called multiple times`，生产环境则是 kill 结果被回调两次。

- 新增 `timedOut` / `finished` 状态位
- 超时后迟到的 `done()` 直接忽略
- 保留原契约：计数归零后再 `done()` 仍抛 `illegal state.`（`test/util/countDownLatch.js` 依赖此行为）

### 2.6 其它健壮性修正

- `lib/filters/handler/timeout.js`：`msg` 为 null 时 `msg.__route__` 崩溃 → `msg && msg.__route__`
- `lib/master/master.js`：console 启动失败不再 `process.exit(0)`，改为 `logger.error` + `invokeCallback(cb, err)`

---

## 3. 依赖层：`pomelo-admin@1.0.1` 的 4 个 bug

用 pnpm 的 `patchedDependencies` 固化，`pnpm install` 时自动应用（`patches/pomelo-admin@1.0.1.patch`，配置在 `pnpm-workspace.yaml`）。

| 位置 | 问题 | 修法 |
|---|---|---|
| `MqttServer` | 构造函数 `this.closed = true`，`listen()` 未复位，`close()` 直接 return | `listen()` 里补 `this.closed = false` |
| `MqttClient.close()` | 连接失败后 socket 已为 null，仍调 `disconnect()` | 加 `if (this.socket)` 守卫 |
| `MqttClient.send()` | 同上 | 加 `if (!this.socket) return` |
| `MonitorAgent.close()` | 同上 | 加 `if (this.socket)` 守卫 |
| `utils.defaultAuthUser` / `defaultAuthServerMaster` / `defaultAuthServerMonitor`、`profiler` | 写死 `require.main.filename` | 统一改走 `utils.getAppBase()` |

第一条的影响最直接：不修就会导致第二次 `app.start` 必然 `EADDRINUSE: 3005`，即同一进程内无法重启 master。

---

## 4. 工具链替换

grunt 全链路移除，改为等价直跑：

```json
"scripts": {
  "test": "mocha",
  "coverage": "c8 mocha",
  "lint": "eslint lib test"
},
"engines": { "node": ">=20" },
"packageManager": "pnpm@12.25.1"
```

- devDependencies：`mocha ^12`、`c8 ^10`、`eslint ^10`、`@eslint/js ^10`、`globals ^17`、`should ^3.3.1`、`muk ^0.5.3`
- 删除：`grunt`、`grunt-mocha-test`、`grunt-contrib-clean`、`grunt-contrib-jshint`、`jshint`、`blanket`、`patch-package`
- 新增 `.mocharc.json`：spec 覆盖 `test/*.js`、`test/filters/**/*.js`、`test/manager/taskManager.js`、`test/modules/*.js`、`test/remote/*.js`、`test/service/*.js`、`test/util/*.js`，`timeout: 5000`

注意：`.mocharc.json` 的 spec 会与命令行参数**叠加**，只跑单个文件要加 `--no-config`，否则仍会跑全量。

### 4.1 包管理切到 pnpm

- 锁文件：`pnpm-lock.yaml`（不再使用 `package-lock.json`）
- 补丁：pnpm 原生 `patchedDependencies`，配置写在 `pnpm-workspace.yaml`（pnpm 12 已不再读取 `package.json` 的 `pnpm` 字段）：

```yaml
packages:
  - '.'

patchedDependencies:
  pomelo-admin@1.0.1: patches/pomelo-admin@1.0.1.patch
```

- 补丁内容为相对包根目录的 unified diff（原 patch-package 补丁的 `node_modules/pomelo-admin/` 前缀已去掉），安装后 `node_modules/pomelo-admin` 的软链会带 `patch_hash=...`
- 依赖只有 231 个硬链接，`pnpm install --frozen-lockfile` 可以在 CI 里做确定性安装

### 4.2 lint 从 jshint 换成 eslint

`.jshintrc` 删除，改为 ESLint 10 的 flat config（`eslint.config.js`），运行 `eslint lib test`：

- 基础用 `@eslint/js` 的 recommended，`ecmaVersion: 2022`、`sourceType: commonjs`
- `globals` 提供 Node 全局；`test/**` 额外挂 mocha 全局（`describe/it/before/after`）
- 该仓库是 2012 年起的 ES5 代码，纯风格规则一律关掉：`curly`、`camelcase`、`eqeqeq`、`no-extra-boolean-cast`（`!!x` 是惯用写法，强转会带来 61 处无意义改动）、`no-useless-assignment`、`no-redeclare`、`no-empty`、`no-fallthrough`、`no-prototype-builtins` 等
- `no-unused-vars` 为 `error`：原有 37 处未使用变量已全量清理（见 4.5），现在 0 问题
- `test/**` 关掉 `no-global-assign`（console 用例要临时替换 `process.exit` / `setTimeout`）

结果：`pnpm run lint` 退出码 0、0 error / 0 warning。

### 4.3 eslint 顺手挖出的 3 个真实缺陷（已修）

| 位置 | 问题 | 修法 |
|---|---|---|
| `lib/util/utils.js` | `for (i = 1; ...)` 漏 `var`，`i` 泄漏成全局变量 | `for (var i = 1; ...)` |
| `lib/connectors/udpconnector.js` | 全文没 require `logger`，UDP socket 出错时 `logger.error` 直接 `ReferenceError` | 补 `require('pomelo-logger').getLogger('pomelo', __filename)` |
| `lib/modules/masterwatcher.js` | `record()` 没有 `cb` 形参却调用 `utils.invokeCallback(cb, ...)`，空消息分支必抛 `ReferenceError` | 补 `cb` 形参（与 `subscribe`/`unsubscribe` 一致） |

这三处都是 jshint 的 `undef: true` 本该拦住、但历史配置没真正跑起来的问题。

### 4.4 未使用变量清理（37 处）

全部来自 `no-unused-vars`，按性质分三类处理，**没有一处是为了过 lint 而加 `_` 前缀糊弄**：

| 类型 | 处理 | 例子 |
|---|---|---|
| 纯死代码 | 直接删 | `handlerService.js` 末尾那个没人调用的 `getResp()`（连结尾分号都没有）、`common/handler.js` 的 `ST_CLOSED`、`mqtt/generate.js` 的 `require('crypto')`、`udpconnector.js` 里 `Package`/`Message` 两行（连同只服务于它们的 `require('pomelo-protocol')`） |
| 只写不读的计数器 | 删声明 + 删自增 | `test/application.js` 的 `addCount`、`test/modules/console.js` 的 `exitCount`（`process.exit` 桩改成空函数体，语义不变） |
| 赋值但未使用 | 保留调用、去掉赋值 | `test/util/utils.js` 等 `var should = require('should')` → `require('should')`（**must keep**，`.should` 断言依赖这个 require 的副作用）；`var session = service.create(...)` → `service.create(...)`；`var child = exec(...)` → `exec(...)` |

清理后 `pnpm test` 仍是 134 passing / 3 pending / 0 failing，`pnpm run lint` 0 error / 0 warning。

运行时依赖（socket.io 1.7.2、ws 1.1.1、pomelo-rpc 1.0.7、mqtt 0.3.9 等）保持原版本，本次不走大版本升级，只做兼容性修复。

`gruntfile.js` 与 `coverage/blanket.js`（blanket 的挂载器）已删除，仓库里不再有任何 grunt / blanket 引用。

### 4.5 覆盖率：c8 + HTML 报告

`.c8rc.json`：

```json
{
  "all": true,
  "include": ["lib/**/*.js"],
  "exclude": ["test/**", "template/**", "coverage/**"],
  "reporter": ["text", "text-summary", "html", "lcov"],
  "report-dir": "coverage",
  "temp-directory": "coverage/tmp",
  "clean": true
}
```

看报告：

```bash
pnpm run coverage            # 跑测试 + 出报告，终端给表格
# 浏览器打开 coverage/index.html（目录树 + 单文件行级高亮）
# WSL 里可以直接：explorer.exe coverage/index.html
```

- `all: true` 会把**没被任何用例加载过的源文件**也算进分母，否则只统计执行过的文件，覆盖率会虚高（之前 80.22% 就是这种口径）
- 当前（all 口径）：Statements 44.94%（4398/9785）、Branches 74.69%、Functions 70.6%
- 阈值已开启（`"check-coverage": true`）：`lines 44` / `statements 44` / `functions 69` / `branches 73`。取值就是当前基线再往下留一点余量，作用是**防回退**（有人删测试或加裸代码会被 `pnpm run coverage` 拦下来），不是「达标线」。想提高到 60% 得先补测试：缺口主要在 `lib/master`、`lib/components`、`lib/pushSchedulers` 这些整块没被覆盖的目录
- `coverage/` 已加入 `.gitignore`，c8 的临时数据在 `coverage/tmp`

---

## 5. 测试用例修复

| 文件 | 改动 |
|---|---|
| `test/filters/handler/serial.js`、`time.js`、`timeout.js` | 第二个用例改为在 `afterFilter` 回调里 `done()`，去掉 `setTimeout(done)` 与 `done()` 双调；describe 名从误写的 `#serialFilter` 修正为 `#timeFilter` / `#timeoutFilter` |
| `test/filters/handler/toobusy.js`、`test/filters/rpc/toobusy.js` | `toobusy` 是未安装的原生可选依赖 → 探测后 `this.skip()`；忙等循环加次数上限；rpc 版改为 `toobusyFilter().before` |
| `test/filters/rpc/rpcLog.js` | 工厂函数直接 `.before` 会 TypeError → 先取实例再调用 |
| `test/modules/console.js` | kill/stop 用例把 120s/3s 的等待压到 500ms；`add` 用例 `it.skip`（真的 spawn 进程且依赖 `netstat`） |

---

## 6. 验证方式

```bash
cd /var/project/pomelo
pnpm install              # 231 包，按 pnpm-workspace.yaml 的 patchedDependencies 自动打补丁
pnpm test                 # 134 passing, 3 pending, 0 failing（约 4s）
pnpm run coverage         # c8，产出终端表格 + coverage/index.html
pnpm run lint             # eslint lib test，0 error / 0 warning
pnpm install --frozen-lockfile   # CI 用，按 pnpm-lock.yaml 确定性安装
```

端到端（真实应用）：

```bash
mkdir -p /tmp/e2e && cd /tmp/e2e
printf '1\n' | node /var/project/pomelo/bin/pomelo init ./demo   # 1=websocket 连接器
cd demo/game-server
ln -s /var/project/pomelo node_modules/pomelo
node app.js                                                      # master:3005 + connector:3010
```

实测：master `startup in 95ms`，connector `startup in 120ms`，`all servers startup in 260ms`；websocket 客户端握手 `code=200`，请求 `connector.entryHandler.entry` 返回 `{"code":200,"msg":"game server is ok."}`。

> `pomelo init` 会交互式询问连接器类型（1 websocket / 2 socket.io / 3 wss / 4 socket.io+wss / 5 udp / 6 mqtt），非交互环境需用管道喂入选项。

CI（`.github/workflows/ci.yml`）：Node 20 / 22 / 26 三档矩阵跑 `lint` + `test`，另有一个 Node 26 的 job 跑 `coverage` 并上传 `coverage/` 产物。三档在本地 nvm 实跑均 134 passing / 0 failing（20.20.2、22.23.5、26.13.1），所以矩阵基线是真绿而不是赌的。

---

## 7. 已知遗留

- `pnpm run lint` 现在退出码 0（0 error / 0 warning，未使用变量已全量清理并提升为 error）
- 3 个 pending 为有意跳过：`console add`（环境相关）、两个 `toobusy`（原生模块未装）
- CI 已从 Travis 迁到 GitHub Actions（`.travis.yml` 删除）；覆盖率 `check-coverage` 阈值已开启并按当前基线设了防回退水位（见 4.5）
- 运行时依赖仍是老版本；如需现代化需单独一轮升级（socket.io 1.7 → 4.x 会改动 connector 协议层）
