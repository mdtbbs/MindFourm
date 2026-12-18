# Issue #88：E2E 镜像拉取加固（PR #84）未验项收口

**日期：**2026-12-18  
**对象：**PR #84（`fix(ci): E2E 的镜像拉取停滞不再拖死整条流水线`，合并提交 `e037a363541dbb738f7aae03e61fa3e29672462e`，修复提交 `1461c855badfc033d903cf33f855d991a7544558`）  
**范围：**只核实 Issue #88 的 5 项，不修改 `.cnb.yml` 的重试/超时数值，不改业务代码。

> 复跑环境：本机 Linux（`node v24.19.0`、Docker 29.9.3、`python3` + PyYAML 6.0.3）。涉及 `node:20` 镜像的读数来自本机 `docker.io/library/node:20`：
> `sha256:8f693eaa7e0a8e71560c9a82b55fd54c2ae920a2ba5d2cde28bac7d1c01c9ba5`（Node `v20.20.2`，Debian 12 bookworm）。
> `node:20` 是浮动 tag，CI 侧复跑时 digest 可能更新，结论（自带 GNU coreutils `timeout`）需以当次命令输出为准。

## 1. 自证链缺口：`node validator/validate.js .cnb.yml`

**结论：该自证条不成立——PR #84 head 全树不存在 `validator/validate.js`，仓库历史中也从未出现过该路径。**

复跑命令与原始输出（在仓库根目录执行）：

```console
$ git ls-tree -r --name-only 1461c855badfc033d903cf33f855d991a7544558 | wc -l
1910
$ git ls-tree -r --name-only 1461c855badfc033d903cf33f855d991a7544558 | grep -c '^validator/' || true
0
$ git log --all --oneline -- validator/validate.js | wc -l
0
```

- `1910` 与 Issue #88 记录的 PR #84 head 文件总数一致；`validator/` 目录 0 个文件。
- `git log --all -- validator/validate.js` 为空，说明不是后来被删除，而是该路径从未进入仓库。
- PR #84 合并提交 `e037a363` 的提交说明也记录了「未覆盖项 3 条按 Needs Verification 登记（validator 脚本不存在、retry 次数语义、node:20 镜像未实读）」。因此 PR #84 正文中「三关通过」引用的 `node validator/validate.js .cnb.yml` 不是可复跑证据。

### 后续同类声称的替代验证方式

不再引用不存在的脚本；对 `.cnb.yml` 的结构/数值声明，用可复跑的解析命令核对。本机可直接用 PyYAML：

```console
$ python3 -c "import yaml; c=yaml.safe_load(open('.cnb.yml')); print('PyYAML parse OK; anchors=', sorted(c.keys())); print('e2e start stage retry=', c['.e2e']['stages'][0]['retry']); s=c['.e2e']['stages'][0]['script']; print('timeout 300 count=', s.count('timeout 300')); print('pull calls=', s.count('pull ')); print('pull mysql=', 'pull mysql:8.4' in s, 'pull redis=', 'pull redis:7-alpine' in s)"
PyYAML parse OK; anchors= ['.android', '.backend', '.e2e', '.frontend', '.renderer', 'master']
e2e start stage retry= 2
timeout 300 count= 1
pull calls= 3
pull mysql= True pull redis= True
```

在只有 `node:20` 的构建容器里，`node:20` 自带 `python3` 但没有 PyYAML；可显式用 js-yaml 解析（会下载 `js-yaml@4.1.0`，CI 需网络）：

```console
$ docker run --rm -v "$PWD":/repo -w /repo node:20 \
    sh -c 'npx --yes js-yaml@4.1.0 .cnb.yml >/tmp/cnb.json && echo YAML_PARSE_OK && node -e '\''const c=require("/tmp/cnb.json"); console.log("e2e.retry:", c[".e2e"].stages[0].retry);'\'''
YAML_PARSE_OK
e2e.retry: 2
```

后续若要把这类声明变成硬门禁，建议在仓内增加 `scripts/check-cnb-config.cjs`（锁定 YAML 解析依赖，做 parse + 结构断言）并接入 CI；本次 issue 不改 `.cnb.yml`、不新增依赖，因此只固化上述可复跑命令。

## 2. `retry: 2` 的次数语义

**结论：`retry: 2` 表示「失败后再重试 2 次」（共 3 次尝试），不是「共 2 次」。依据是 CNB 官方语法手册原文；未做真流水线实测。**

来源：<https://docs.cnb.cool/zh/build/grammar.md>（2026-12-18 抓取），`#### retry {#pipeline-retry}` / `{#stage-retry}` / `{#job-retry}`。

原文摘录：

```text
#### retry {#pipeline-retry}
* **类型**：`Number`
* **默认值**：`0`
失败重试次数，`0` 表示不重试。
重试间隔为 1s, 2s, 4s, 8s...
**示例**：测试失败后自动重试 2 次：
...
main:
  push:
    - retry: 2
      stages:
        - name: test
          script: npm run test

#### retry {#stage-retry}
* **类型**：`Number`
* **默认值**：`0`
该值作为其下 `Job` 的 `retry` 默认值，`Job` 自身配置优先。内置任务不适用，内置任务一律不重试。

#### retry {#job-retry}
* **类型**：`Number`
* **默认值**：`0`
失败重试次数，`0` 表示不重试。
重试间隔为 1s, 2s, 4s, 8s...
默认取所在 `Stage` 的 [retry](#stage-retry)，内置任务除外...
```

解读：

- 字段定义是「失败重试次数」，且 `retry: 0` 表示「不重试」（即仍执行 1 次），`retry: 2` 的示例文案是「失败后自动重试 2 次」⇒ 首次尝试 + 2 次重试 = **共 3 次**。
- `.cnb.yml` 把 `retry: 2` 写在 stage 上，stage 的值作为其下 job 的默认重试次数；本阶段只有一个 script 任务，因此阶段级最多执行 3 次。
- 复跑抓取命令：`curl -sSL https://docs.cnb.cool/zh/build/grammar.md | awk '/#### retry \{#job-retry\}/,/^---/'`。

## 3. runner 镜像 `node:20` 是否自带 coreutils `timeout`

**结论：已实读。`docker.io/library/node:20` 自带 `/usr/bin/timeout`，为 GNU coreutils 9.1，支持 `timeout 300 docker pull ...`。**

复跑命令与原始输出：

```console
$ docker run --rm node:20 sh -c 'command -v timeout; timeout --version | head -n1'
/usr/bin/timeout
timeout (GNU coreutils) 9.1
$ docker run --rm node:20 sh -c 'timeout 1 sleep 5; echo timeout_exit=$?'
timeout_exit=124
```

同一镜像内环境（用于第 4 项）：`/bin/sh -> dash`（Debian 12 bookworm），Node `v20.20.2`，digest 见文首。

## 4. 改进项：`pull()` 内变量作用域（`image` / `rc` / `attempt`）

**结论：不改。无实际 bug，改动只增加非 POSIX 依赖，行为差值 0。**

现状（`.cnb.yml` 的 `start MySQL and Redis` 阶段）：

```sh
pull() {
  image="$1"
  for attempt in 1 2 3; do
    ...
    rc=0
    timeout 300 docker pull "$image" || rc=$?
    if [ "$rc" = 0 ]; then
      return 0
    fi
    echo "Pull of $image failed (attempt $attempt, exit $rc)"
    sleep 5
  done
  return 1
}
docker rm -f e2e-mysql e2e-redis >/dev/null 2>&1 || true
pull mysql:8.4 || exit 1
pull redis:7-alpine || exit 1
```

理由：

1. **无并发、无嵌套调用**：`pull` 只在阶段脚本顶层顺序调用两次；每次调用都会重新赋值 `image="$1"` 和 `for attempt in 1 2 3`，`rc` 在每次 `timeout` 前重置为 `0`。不存在跨调用污染。
2. **调用后无人读取这些变量**：`pull mysql:8.4 || exit 1` / `pull redis:7-alpine || exit 1` 之后，`docker run` 使用字面量镜像名，健康检查循环自己用 `for attempt in $(seq 1 60)` 重新赋值 `attempt`；`image`、`rc` 在函数外没有任何读取点。静态检索 `rg -n '\b(image|rc|attempt)\b' .cnb.yml` 的命中仅落在阶段变量、注释、`pull()` 内部和后续 `for attempt` 自身。
3. **`local` 不是 POSIX sh 语法**：CNB stage shell 是 `sh`（该镜像里是 dash）。实测 dash 支持 `local`（`docker run --rm node:20 sh -c 'f(){ local x=1; y=2; }; x=0; y=0; f; echo "x=$x y=$y"'` 输出 `x=0 y=2`），但 POSIX 不要求其他 `sh` 实现支持；为一个不存在的 bug 引入可移植性差异不值得。
4. **改动差值**：不改则 diff 为 0 行；若改成 `local image attempt rc`，同一用例（两次 `pull` 调用）输出与退出码完全一致，无功能差值可测。因此按 Issue #88「不要求改」保留现状。

## 5. 改进项：最坏耗时 ≈46min 才转红

**结论：按 `cr` 建议不收紧重试/超时数值。** 两种口径都远低于 240min 上限：

### 口径 A：Issue/PR 基线（每次拉取都卡满 300s，首个 `pull mysql` 失败即退出阶段）

- 单次 `pull` 调用：`3 × (timeout 300s + sleep 5s) = 3 × 305s = 915s`（循环内第 3 次失败后也会执行 `sleep 5`）。
- `pull mysql:8.4 || exit 1` 失败后阶段直接退出，不会尝试 redis；阶段单次尝试 = `915s`。
- 阶段级 `retry: 2` ⇒ 最多 `1 + 2 = 3` 次阶段尝试，共最多 9 次 `timeout 300` 拉取尝试：
  `915s × 3 = 2745s = 45min45s ≈ 45.75min`（即 Issue 所说 ≈46min）。
- 相对 `CNB_PIPELINE_MAX_RUN_TIME = 240min` 的余量：`240 − 45.75 = 194.25min`（约 194min15s，占上限 19.1%）。

### 口径 B：更严格的混合场景上界（mysql 第 3 次在内层成功、redis 3 次卡满）

- 每次阶段尝试：`pull mysql` 前两次失败 + 第三次在 300s 边界成功 = `2 × 305 + 300 = 910s`；随后 `pull redis` 3 次失败 = `3 × 305 = 915s`；合计 `1825s`（30min25s）。
- 3 次阶段尝试：`1825s × 3 = 5475s = 91min15s = 91.25min`。
- 相对 240min 的余量：`240 − 91.25 = 148.75min`（约 148min45s，占上限 38.0%）。

补充说明：

- 计算假设 GNU `timeout` 到期能终止 `docker pull`（默认发 SIGTERM；本次实测只确认了 `timeout` 存在与 `timeout 1 sleep 5` 返回 124，未构造 docker 忽略 SIGTERM 的场景；与 PR #84 把 300s 作为静默上限的前提一致）。
- `CNB_PIPELINE_MAX_RUN_TIME = 240min` 为 Issue #88 基线口径。截至 2026-12-18，CNB 官方《超时策略》（<https://docs.cnb.cool/zh/build/timeout.md>）写的是「流水线最长执行时间 20 小时」「Job 默认最长执行 2 小时（未声明 timeout 时），最大 12 小时」「连续 10 分钟无输出触发无输出超时」。阶段内每次 `timeout 300` 后都有 `echo` 输出，间隔 5 分钟 < 10 分钟，不会触发无输出看门狗；两种口径（45.75min / 91.25min）也都在 2h 默认 job 上限之内。
- 因此不收紧：即使按更严格上界仍有 148.75min（240min 预算）余量，收紧会重新引入 PR #84 要修的停滞风险。

## 复跑清单

| 项 | 可复跑命令 | 结论 |
|---|---|---|
| 1 | `git ls-tree -r --name-only 1461c855badfc033d903cf33f855d991a7544558 \| grep -c '^validator/'` | 0，脚本不存在，自证条不成立 |
| 2 | `curl -sSL https://docs.cnb.cool/zh/build/grammar.md \| awk '/#### retry \{#job-retry\}/,/^---/'` | 失败重试次数，retry:2 = 共 3 次 |
| 3 | `docker run --rm node:20 sh -c 'command -v timeout; timeout --version \| head -n1'` | `/usr/bin/timeout`，GNU coreutils 9.1 |
| 4 | 静态核对 `rg -n '\b(image\|rc\|attempt)\b' .cnb.yml` + 上面的 shell 语义分析 | 不改，无 bug |
| 5 | 算式见上 | 不收紧；45.75min / 91.25min，余量 194.25 / 148.75min |
