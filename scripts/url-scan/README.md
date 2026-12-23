# URL Security Scan（PR 链接安全扫描）

PR 收到或更新时，自动扫描**新增行**中的站点链接，结果以评论形式回写到 PR 会话；发现恶意**或可疑**链接时 check 失败，配合分支保护可阻止合并（运行期无人工放行）。

## 组成

- `.github/workflows/url-security-scan.yml` — workflow，触发：`pull_request`（opened / synchronize / reopened）与 `workflow_dispatch`（手动一键重跑，需填 PR 编号），job 名 `scan-urls`
- `scripts/url-scan/extract-urls.mjs` — 拉取 PR diff，提取新增行 URL（支持裸链接、markdown 链接、HTML href），去重、套白名单、单 PR 上限 20 个
- `scripts/url-scan/scan-urls.mjs` — 调 VirusTotal API v3（先查缓存报告，无则提交扫描并轮询），带 429 限流退避；扫描期间实时更新进度评论
- `scripts/url-scan/report.mjs` — 在 PR 上创建/更新报告评论（覆盖进度占位），有恶意链接时 `exit 1`
- `scripts/url-scan/lib/pr-comment.mjs` — PR 评论 upsert 共享逻辑（按隐藏标记定位同一条评论）
- `scripts/url-scan/lib/progress-comment.mjs` — "扫描进行中"进度评论渲染
- `.github/url-scan-allowlist.txt` — 白名单
- `CONTEXT.md` — 本模块术语表；`docs/adr/0001-*.md` — 进度承载方式的设计决策

## 实时进度

扫描期间 PR 上只有**一条**评论，形态随扫描演变（marker upsert，不刷屏）：

1. job 启动 -> "URL 安全扫描（进行中）"，表格列出全部链接为"待扫描"
2. 每扫完一个 URL -> 进度行 `N/20` 更新，完成的行显示判定（安全/可疑/恶意），当前扫描的显示"扫描中"
3. 扫描完成 -> 同一条评论被最终报告覆盖（结论 + 明细表 + 恶意检出引擎）

Checks tab 的实时日志同步输出 `[i/N] <url> -> 判定` 进度行。job 中途挂掉时评论停留在最后进度（带"最后更新时间"），下次 push 自动重写自愈。

## 手动重跑（一键重跑）

已生成报告、但内容需刷新的 PR（例如要套用合入 `master` 后的新逻辑），无需改 PR、不必推空 commit：

1. 仓库 **Actions** 页 → 左侧 **URL Security Scan** → 右上 **Run workflow**。
2. 分支保持默认（脚本只 checkout base 分支，PR 来源由 PR 编号决定），在 **pr_number** 输入框填目标 PR 编号 → **Run workflow**。

> 手动触发同样 checkout base 分支（master），使用的是 `master` 上**当前**的脚本；因此新逻辑（双语报告 / 可疑阻断）需先合进 `master`，重跑才会生效。fork PR 与本地分支同理，均按编号重扫对应 PR 的当前 diff。

## 判定规则

| 结果 | 条件 | 行为 |
|---|---|---|
| 恶意 | `malicious >= 2` 个引擎 | check 失败，阻止合并（需分支保护，且禁止绕过） |
| 可疑 | `malicious == 1` 或 `suspicious >= 1` | check 失败，阻止合并（同恶意，运行期无人工放行） |
| 安全 / 未扫描 | 其余 | 记录在评论中，不影响合并 |

## 必要配置

1. **Secret**：仓库 Settings > Secrets and variables > Actions，新建 `VIRUSTOTAL_API_KEY`（免费 key 配额约 4 次/分钟、500 次/天，脚本已做限流退避）。
2. **分支保护**（在 workflow 合入默认分支后配置）：Settings > Branches > 分支保护规则（`master`）> 勾选 *Require status checks to pass*，搜索并选中 `scan-urls`，并勾选 *Do not allow bypassing the above settings*——否则维护者仍可在 GitHub 上绕过 required check 强行合并，使"可疑即阻断、运行期无人工放行"政策落空。

## 安全说明

自动扫描使用 `pull_request`，并显式 checkout base SHA；脚本只通过 API 读取 PR diff，不执行 PR 引入的代码。GitHub 不会向 fork PR 的 `pull_request` 工作流提供仓库 secrets，因此 fork PR 的自动扫描会因缺少 VirusTotal key 而失败，但不会自动关闭 PR；维护者可通过上面的 `workflow_dispatch` 在仓库上下文中手动扫描。报告与进度评论会转义来自 PR 的 Markdown 内容。

## 本地调试

```bash
# 用本地 diff 文件测试提取（不访问网络）
node scripts/url-scan/extract-urls.mjs   # 先设置 URL_SCAN_DIFF_FILE=<diff文件>

# 测试评论渲染（不调用 GitHub API）
URL_SCAN_DRY_RUN=1 node scripts/url-scan/report.mjs
```
