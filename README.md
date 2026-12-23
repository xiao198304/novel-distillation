# novel-distillation · 网文技法蒸馏

从中文网文章节中拆解**喜剧机制、商业经营循环、第三人称贴近式限知和人物对白**。每张技法卡都标注章段依据、适用条件和原创示例，可直接用于写作，也可整理成交接稿，供 [Oh-Story](https://github.com/zenstory-ai/oh-story) 排纲和写作。

An independent Agent Skill for analyzing Chinese web fiction and turning scene-level evidence into practical writing guides.

**[安装 DSH 增强插件](#dsh-增强插件) · [查看原创示例](references/example.md) · [阅读核心指令](SKILL.md) · [查看交接模板](references/handoff.md)**

| 专项 | 拆解时问什么 | 写作时检查什么 |
| --- | --- | --- |
| [喜剧机制](references/comedy.md) | 谁误解了什么？ | 揭晓之后能否删掉解释？ |
| [商业经营循环](references/business.md) | 谁付款，谁使用，谁承担成本？ | 这一轮交易怎样改变下一轮选择？ |
| [第三人称贴近式限知](references/pov.md) | 此刻主角凭什么知道？ | 叙述是否泄露了别人的动机？ |
| [人物对白](references/dialogue.md) | 这句话想让谁做什么？ | 换人说是否仍然成立？ |

**v0.4.0 Web 工作台**　[升级教程](#升级到-v040) · [素材上传与技法审核](#f-在-web-完成一次蒸馏和审核) · [指定本章技法](#g-本章人工指定与排除) · [频率分析](#h-频率分析)

## Ubuntu 安装与使用

**已有 DSH 和小说工作台，纯 Skill 模式只做第 1、3 步。需要自动选卡和复核，另见 [增强插件](#dsh-增强插件)。** `novel-distillation` 是文件型 Skill，交给 DSH 发现。`@oh-story/dsh` 是给 Web 界面增加创作工作台的插件，通过 `dsh plugin` 安装。单独拆书无需安装工作台。

### 1. 安装 Skill

用运行 DSH 的 Linux 账号执行。缺少 Git 或 Python 时先运行 `sudo apt-get update && sudo apt-get install -y git python3`。Python 仅用于可选的本地索引。

**推荐用户级安装**，同一 DSH 用户的多个写作工作区都可用。以下 Bash 命令在目录已存在时尝试快进更新，保留本地修改。更新前请核对已有目录确实来自本仓库。

```bash
SKILL_DIR="${DSH_HOME:-$HOME/.dsh}/skills/novel-distillation"
mkdir -p "$(dirname "$SKILL_DIR")"
if [ -d "$SKILL_DIR/.git" ]; then
  git -C "$SKILL_DIR" pull --ff-only
else
  git clone https://github.com/xiao198304/novel-distillation.git "$SKILL_DIR"
fi
test -s "$SKILL_DIR/SKILL.md" && grep '^name:' "$SKILL_DIR/SKILL.md"
```

预期显示 `name: novel-distillation`。这一步只验证文件，识别结果见第 3 步。

**仅给一个项目使用**时，在工作区根目录执行以下命令，与用户级安装二选一。

```bash
git clone https://github.com/xiao198304/novel-distillation.git .dsh/skills/novel-distillation
```

DSH 从当前目录向上找最近的 Git 仓库根目录，找不到时使用当前工作目录。也兼容项目的 `.agents/skills/`。同名本地技能优先使用项目级副本。技能根目录下只放一层 `novel-distillation/SKILL.md`。启动时选择作品工作区，避免选到 Skill 仓库本身。

### 2. 按需启动 DSH Web 和 Oh-Story

以下按 2026-12-23 的上游版本固定命令。先运行 `node -v`、`npm -v`、`npx --version`，已有全局 DSH 可用 `dsh --version` 查看。此组合要求 Node.js 24.22.3+ 或 26.13.1+。如已安装 nvm，可用 `nvm install 24 && nvm use 24`，再确认小版本达标。

**只用 DSH 拆书**，启动已安装的 `dsh web` 或运行以下命令。

```bash
npx -y @deepseek-ai/dsh@0.3.0-rc.4 web --no-open
```

**需要小说工作台**，首次安装到默认 `web` profile。已运行的同一服务应在完成当前任务后重启一次以加载新增插件。不要在同一端口重复启动。

```bash
npx -y --package pnpm@11.7.0 --package @deepseek-ai/dsh@0.3.0-rc.4 \
  dsh plugin --profile web add @oh-story/dsh@0.1.35 &&
npx -y @deepseek-ai/dsh@0.3.0-rc.4 web --no-open
```

以后只用最后一行启动。该插件已包含 Oh Story 0.14.0，无需另装同名技能。安装和启动保持相同账号、DSH 版本、配置目录和 profile。旧环境如 `0.2.2-rc.5` 请勿直接混装上述插件。已有可用工作台可先单独装 Skill，再按下方方法验证。需要试新版本时可给上述安装和启动命令所在的独立终端先设置 `export DSH_HOME="$HOME/.dsh-story-test"`，在该终端重做第 1 步，并在启动命令后加 `--port 3081`。新目录需要单独配置模型。

远程 Ubuntu 可在本地电脑另开终端运行 `ssh -N -L 3080:127.0.0.1:3080 user@server`，把 `user@server` 换成实际 SSH 地址。若改用 3081，两处端口一起替换。打开启动终端打印的完整本地链接，保留首次认证所需的 token，请勿公开该链接。首次使用在「设置 → 模型」配置可用模型。

> **已有 systemd 服务**：只新增文件型 Skill 时先新建会话验证，通常无需重启。新增工作台插件时，先用 `systemctl show your-dsh.service -p User -p WorkingDirectory`（将 your-dsh.service 换成实际服务名）核对服务，确认其实际启动版本及 profile。用服务账号执行上面的安装命令第一部分（去掉行末的 `&&` 及启动行），待任务结束后用 `sudo systemctl restart your-dsh.service` 重启原服务。无需再手动启动第二个 Web 进程。

### 3. 验证 DSH 能调用技能

在 Web 的 Workspaces 添加作品目录，新建 **Standard** 或 **PTC** 会话。以下文本发到对话框。先在输入框输入 `/` 查找 `novel-distillation`，也可直接用自然语言点名。手动调用时把 `/novel-distillation` 放在消息开头，加载结果可在 `Instructions` 卡片中查看。

```text
请调用 novel-distillation，先报告实际加载的 SKILL.md 路径。
只读该技能目录下 references/example.md 的「输入 A」，不要参考后面的分析。
从喜剧、经营、第三人称贴近式限知、对白四个角度各给一条带行号的观察。
指出递钱、收款、交付各自的证据。只在对话里返回，不改文件。
```

核对路径和样本细节。大爷递出 12 元，原文未确认收款或交付。若只得到泛泛的写作建议，先排查技能加载。

## DSH 增强插件

**v0.4.0 · 侧栏与全屏工作台 · 辅助模式**。已有小说工作台的用户先按上文第 1 步更新仓库。仅使用 Skill 的用户可以跳到下方的手动交接流程。插件与 `@oh-story/dsh` 分别安装，不修改对方源码，通过 DSH 原生会话入口打开。已有旧版插件的用户见下方升级步骤。

| 选择 | 写前 | 写后 |
| --- | --- | --- |
| 纯 Skill | 自己指定交接稿 | 对话中按需复核 |
| 插件默认 | 按书、章和细纲自动选卡，发给主会话及写手 | 自动本地扫描，报告标行号，不额外请求审稿模型 |
| 插件 + `--semantic` | 同上 | 另用当前 DSH 原生模型请求四项语义审稿，失败保留本地结果 |

三个模式都不要求用分数决定是否继续写。插件只写自己的素材、配置、选卡记录和报告，**不会修改正文、细纲、设定或追踪文件**。原有 Oh-Story 写作、修订及检查照常执行。

### A. 从源码安装到 Web

适用于本机 Ubuntu 或在 Ubuntu VPS 上运行 DSH Web 的同一 Linux 账号。先确认上面的 DSH 版本、`DSH_HOME`、Node.js 和工作台配置。本插件未发布到 npm。下面用完整的仓库打包，安装到已有的 `web` profile。项目级 Skill 用户将第一行改为本仓库的绝对路径。

```bash
ND="${DSH_HOME:-$HOME/.dsh}/skills/novel-distillation"
PKGS="${DSH_HOME:-$HOME/.dsh}/local-packages"
mkdir -p "$PKGS" &&
TGZ="$(cd "$ND/packages/dsh-plugin" && npm pack --silent --pack-destination "$PKGS")" &&
npx -y --package pnpm@11.7.0 --package @deepseek-ai/dsh@0.3.0-rc.4 \
  dsh plugin --profile web add "$PKGS/$TGZ"
```

保留本地 tgz，profile 会引用它。若使用独立 profile，请把安装和启动的 profile 一起替换。首次安装插件后重启对应 Web 服务。直接启动可运行 `npx -y @deepseek-ai/dsh@0.3.0-rc.4 web --no-open`。若使用 systemd，只重启已有服务。pnpm 可能提示 peer 依赖，由运行时提供 DSH 库，仍需检查启动日志是否出现 `failed to import` 或 `did not activate`。

### 升级到 v0.4.0

适用于 v0.1.0、v0.2.0 和 v0.3.0。升级的是网文蒸馏插件，DSH 仍使用已验证的 0.3.0-rc.4。

先结束写作任务，确认使用运行 Web 的 Linux 账号和同一套 `DSH_HOME`。以下按用户级安装、默认 web profile 举例。保留旧 tgz 便于回退。**只更新 Git 仓库不会更新已安装的插件**。

```bash
ND="${DSH_HOME:-$HOME/.dsh}/skills/novel-distillation"
PKGS="${DSH_HOME:-$HOME/.dsh}/local-packages"
CLI="$ND/packages/dsh-plugin/cli.js"
BOOK="$HOME/创作工作区/长篇/星期天游乐园"
git -C "$ND" pull --ff-only &&
mkdir -p "$PKGS" &&
TGZ="$(cd "$ND/packages/dsh-plugin" && npm pack --silent --pack-destination "$PKGS")" &&
npx -y --package pnpm@11.7.0 --package @deepseek-ai/dsh@0.3.0-rc.4 \
  dsh plugin --profile web add "$PKGS/$TGZ" &&
node -p "require('${DSH_HOME:-$HOME/.dsh}/profiles/web/node_modules/@xiao198304/dsh-novel-distillation/package.json').version" &&
node "$CLI" status "$BOOK"
```

重启现有 Web 服务并刷新浏览器。使用 systemd 管理时，例如服务名为 `dsh-fomoon-web.service`，运行 `sudo systemctl restart dsh-fomoon-web.service`。直接启动的用户请先结束旧进程，再运行 A 节启动命令。不要让两套进程同时复核同一本书。

检查版本为 `0.4.0`，已有书的 registration 非空。**已登记的书跳过 B 节初始化**。原来的基础卡、动态卡、候选、复核模式、游标和选卡记录继续使用。进入已有会话确认顶部「蒸馏」面板有「频率分析」。旧素材首次使用点「自动分章」。旧报告没有结构化行号时显示 Markdown 原文，可按 D 节重跑。回退时用 A 节同一条 add 命令安装保留的旧版 tgz 并重启。v0.3.0 不提供分章、自动回传与频率分析，更早版本也可能不识别本书编辑和人工设置，回退前备份书内 .novel-distillation 目录和全局卡库。

### B. 每本书只初始化一次

把 BOOK 改成包含 `大纲/`、`正文/`、`追踪/` 的具体书目录。若重新打开终端，重新设置 ND、CLI 和 BOOK。仅为可信本地工作区启用。

```bash
ND="${DSH_HOME:-$HOME/.dsh}/skills/novel-distillation"
CLI="$ND/packages/dsh-plugin/cli.js"
BOOK="$HOME/创作工作区/长篇/星期天游乐园"
node "$CLI" init "$BOOK"
node "$CLI" status "$BOOK"
node "$CLI" preview "$BOOK" 3
```

默认登记在用户的 `$DSH_HOME/novel-distillation/`（未设置时为 `~/.dsh/novel-distillation/`），登记信息包含本机书目录，请勿发布。初始化会将已有提交作为基线，不批量审查旧章节。预览只显示匹配的技法、命中词和指导，不占用冷却周期。

**可选模型复核**。默认只在本地运行规则检查，无法判断包袱是否成立等语义问题。若允许将该书变更章节的正文、细纲片段和检查问题发给当前写作会话的模型供应商，并接受额外额度消耗，可在首次初始化时直接使用 `node "$CLI" init "$BOOK" --semantic`。已经登记后切换如下。

```bash
node "$CLI" disable "$BOOK" && node "$CLI" init "$BOOK" --semantic
```

回到本地模式用同一命令去掉 `--semantic`。不需要把 API Key 写入书目录。模型请求通过 DSH 的 `ctx.llm.prepareCall` 发出，不带改稿工具。每次限时 90 秒、最多 2400 输出 token。正文超过 24000 个 JS 字符、模型报错或仅支持外部 Agent 时回退为规则报告。模型供应商和额度以实际会话为准。

### C. 导入自己的蒸馏成果

初始化会放入 [四张基础卡](packages/dsh-plugin/cards.json)。插件写前会重新读取书目录下的 `.novel-distillation/技法卡.json`。已有 Markdown 成果需先转成结构化卡片，避免整本报告进入每一章。向 DSH 发送以下指令，将示例路径换成实际路径。

```text
/novel-distillation 读取「蒸馏成果/雨天退票/技法卡.md」和「交接.md」。
按 references/dsh-cards.md 导出已确认技法，保留人工卡及证据编号。
将完整数组保存到「长篇/星期天游乐园/.novel-distillation/技法卡.json」。
本轮只更新技法卡，不改正文、设定、追踪。列出新增和变更的 ID。
```

也可以按 [卡片规范与 JSON 示例](references/dsh-cards.md) 手工编辑。独立导出的 JSON 可通过 `node "$CLI" import "$BOOK" "/实际路径/导出.json"` 追加到基础库，ID 须唯一。动态文件的同名 ID 优先于基础库。不自动执行素材或卡片中的命令。只使用已检查的卡片。

### D. 正常写作，查看记录

再次运行 `node "$CLI" preview "$BOOK" 3` 核对选卡，然后在工作区的 Standard 会话发送以下消息。

```text
/story-long-write 按已确认的细纲创作《星期天游乐园》第3章，保留既定停笔点。
```

- **定位**。以已登记目录和当前工作区为界。支持明确书名与阿拉伯数字章号、标准写手任务中的项目目录与章节、常见的 `build_writer_prompt.js --project … --chapter …`。单书可根据追踪进度推断“继续写下一章”。多书不明确时跳过，不猜书名。批量写作依赖每章单独的写手任务或标准脚本调用。
- **选卡**。优先单章细纲，再从合并细纲提取对应小节。按命中关键词数排序，常驻卡优先，同分时优先自定义卡。排除词一票否决，冷却按前几章选卡记录计算。每类至多一张，`profile.json` 的 `maxCards` 为 1–4。缺少可识别细纲时只选常驻卡。没有向量数据库或额外选卡调用。
- **写前**。通过 `agent/pre-step` 补充当前章节建议，区分主会话与 `oh-story:narrative-writer` 子会话。写手是否采纳由实际模型决定。检查 `.novel-distillation/chapters/003.json` 的 selected、matches、guidance。记录表示已选卡，不等同于正文达标。
- **写后**。部分文件工具写入时返回初步线索。正式复核以 `追踪/_tracking-state.json` 中的 `wordcount_records[章号].body_sha256` 与正文实际字节匹配为准。识别到提交命令会排队，活动期间还会每 5 秒检查追踪变化。单纯保存、未入账或校验不一致时不会生成正式报告。修订旧章后按新哈希重新检查。
- **查看**。报告位于 `.novel-distillation/reviews/003-<正文哈希>.md`。同一正文版本复用报告。不会自动改稿或阻止下一章。每个 DSH 进程使用一个串行队列，请避免多个进程同时管理同一本书。监测在识别写作后启动，约一小时无活动或服务退出后停止，下次识别写作时补查。

```bash
cat "$BOOK/.novel-distillation/chapters/003.json"
ls -lt "$BOOK/.novel-distillation/reviews/"
# 手动为已提交、没有报告的旧章生成本地规则报告
node "$CLI" review "$BOOK" 3
```

重跑复核可执行 `node "$CLI" retry "$BOOK" 3`，备份已有报告并重新排队。请在启用的写作会话中等待下一轮检查。停用某本书用 `node "$CLI" disable "$BOOK"`，保留记录。卸载插件用下面的命令并重启 Web，纯 Skill 仍可独立使用。

```bash
npx -y --package pnpm@11.7.0 --package @deepseek-ai/dsh@0.3.0-rc.4 \
  dsh plugin --profile web remove @xiao198304/dsh-novel-distillation
```

### E. 使用侧栏和全屏工作台

![DSH Web 全屏工作台，使用测试书演示章节匹配](assets/workbench.png)

1. 在 DSH Web 选择具体书目录或包含该书的上级工作区。进入已有会话，或发出第一条消息建立会话。点会话顶部 **蒸馏**。面板右上角使用 DSH 自带的全屏、还原和收起按钮。窄屏按单列操作。
2. **章节匹配** 默认跟随本会话识别到的写作任务。多本书未能唯一定位时手选书目，单书无写作上下文时预览可识别的末章。点章节或输入章号回车可单独查看，点「跟随写作会话」恢复。手动查看不会改变 Oh-Story 的目标章。
3. 点卡名查看指导、检查项、命中条件和冷却期。「其余候选」解释落选原因。**从 v0.3.0 起，「本章指定」和「本章排除」立即保存并参与实际写作**，详见 G 节。展开「最近选卡快照」查看当时的选择。旧快照可能没有落选原因。需要实际停用时到「技法卡」点「本书停用」，后续选卡生效。
4. **复核报告** 在打开面板时约每 4 秒更新一次。面板轮询只读取结果，自动复核由 D 节的写作和提交触发。规则线索展示原始行号和相应摘录，模型意见见完整报告。可切换正文哈希版本。正文变化后旧报告停止展示对应摘录，不能标记或一键讨论旧稿。
5. 对单项标记「已阅」「有意为之」或恢复「待查看」。决定保存在书内 `.novel-distillation/decisions/`，只针对该份报告。选择「讨论此项」或「交给对话讨论」准备当前会话的草稿。已有草稿时保留原文，并在面板中展示新内容供手动复制。所有草稿均需自行确认发送。

**例如**，在有第 3 章细纲的书中提交「创作第3章，游客追问雨天退票，园长误会了游客的意思」。选卡看的是细纲，确保细纲中有「退票」「误会」等词。检查经营卡与喜剧卡的命中解释，再等 Oh-Story 提交该章，查看「复核报告」。选卡时不会把素材全文发给模型。

### F. 在 Web 完成一次蒸馏和审核

先按 A、B 节安装并登记书目。以下操作都在「蒸馏」面板内完成，日常使用不需要 SSH。以游乐园雨天退票为例。

1. **上传与分章**。在「蒸馏素材」选择或拖入有权使用的 UTF-8 TXT、MD 文件。每份上限 128 MiB，浏览器按 512 KiB 分片依次上传，完成后流式扫描标题并生成索引。同名文件不会被覆盖。断线后需重新选文件。旧版已上传的文件及手动复制到书内 `.novel-distillation/materials/` 的文件，点「自动分章」即可。
2. **圈定范围**。展开「浏览目录」，搜索章名或序号，点标题选单章，也可填起止序号。例如对 4000 章的小说填 128 和 129。核对标题清单与起始章预览，尤其是含序章、番外、卷内重新编号的文件。序号从 1 开始，首尾都包括。单次最多 30 章、48000 个 JS 字符，不会静默截断。长章节请拆分，分批时一次只准备一个任务。
3. **准备并发送**。填写「只分析退票误会如何变成经营压力，列出可迁移技法和章段编号」，点「准备蒸馏草稿」。确认后在当前 DSH 对话发送，保留第一行的任务标记。插件在发送时读取并附加所选章节，上传和分章本身不调用模型。请确认允许该模型供应商处理素材。当前对话已有的历史仍会参与上下文，隔离不同研究任务时可新建会话。
4. **自动回传**。等待模型回复，重新打开「蒸馏 → 候选审核」。任务状态显示回传数量和跳过的重复数。候选附有文件名、目录序号和文件摘要前缀。插件只处理该会话对应轮次的最终文本，不扫描普通对话，不自动发布、启用或写正文。
5. **对照去重**。同类卡片的指导和检查项经 Unicode 规范化、忽略空白、标点、符号与大小写后都一致，跳过新卡，保留已有卡。同类近似卡仍进入候选区，展开对应候选即可对照最相似的一张。相似度采用相邻双字符集合的 Dice 系数，指导占 80%，检查项占 20%，达到 74% 提醒。该数值衡量文字重合，无法判断情节或技法是否等价。对照本书卡、全局卡和待审卡后，决定编辑、驳回或保留。
6. **逐张审核**。核对证据、关键词、排除词、常驻设置、写作指导和检查问题。「编辑候选 → 保存候选」保持待审状态。「通过并启用」把当前版本加入本书。「驳回」确认后从候选区移除。待审卡和驳回卡均不参与自动选卡。
7. **编辑与共享**。到「技法卡 → 本书 → 编辑本书卡」修改并保存。界面编辑保存在本书的 `.novel-distillation/library.json`，相同 ID 优先于动态卡、基础卡及导入的全局副本，保留源文件和本书停用状态。已有卡 ID 不可改，新变体请使用新 ID。

![自动回传与近似卡对照，演示数据](assets/candidate-return.png)

**分章边界**。识别单行的「第一章」「第 001 章」「第十回」「Chapter 3」、常见 Markdown 标题以及部分序章、番外、尾声等，最多 30000 条。正文前的目录也可能被识别，建议先去掉目录。第一条标题之前的前言不计入范围。没有识别到标题时按全文一段处理，超长时请补充分行章名再上传。索引保存在书内 `.novel-distillation/indexes/`，不会改写素材。文件被替换或修改后请点「重新分章」。

**回传失败时**。任务标记绑定本机 DSH 进程、发起会话和书目，准备后 30 分钟内发送。新草稿会替代未发送的旧任务。服务重启、会话重新加载或标记被改动时，重新准备。模型应返回纯 JSON 数组或单个 JSON 代码块。额外说明文字、格式错误、ID 冲突或不支持原生 Agent 事件的外部适配器均可能导致回传失败。可从对话复制数组到「候选审核」，或从设备读取 UTF-8 JSON 文件（最多 1 MiB），核对后点「导入待审核」。重复 ID 的整批输入需先处理冲突。候选区最多 100 张，与本书编辑和副本共用 1 MiB 配置额度。

![编辑候选技法卡](assets/card-editor.png)

可直接粘贴下面的示例体验审核，完整字段见[卡片规范](references/dsh-cards.md)。

```json
[
  {
    "id": "PARK-BIZ-007",
    "name": "退票窗口里的履约成本",
    "category": "business",
    "keywords": ["团购", "预售"],
    "exclude": ["灾情"],
    "cooldown": 2,
    "always": false,
    "guide": "让园长先核对已到账的钱，再看尚未接待的游客人数。",
    "check": "退票后还剩多少待履约订单？",
    "evidence": ["自拟示例·第3章"]
  }
]
```

**全局卡库**。在本书卡上点「发布到全局库」并确认，其他已登记的书就能浏览。请先检查证据编号等字段中没有敏感资料。在另一本书的「技法卡 → 本书」找到标为「全局待启用」的卡，点「本书启用」会复制一份到该书。已占用的 ID 不允许重复发布。「全局库 → 编辑全局卡」只更新全局原件，既有副本独立维护。全局文件位于 `${DSH_HOME:-$HOME/.dsh}/novel-distillation/library.json`。需要批量追加已审卡时仍可执行 `node "$CLI" library-add "$HOME/候选技法卡.json"`。合并后的本书卡库、全局库分别最多 500 张。

### G. 本章人工指定与排除

1. 在「章节匹配」确认书名和章号。用上例的卡测试时，第 3 章细纲即使只写「退票」也可以从「其余候选」找到该卡，点「本章指定」。确认预览出现「人工指定」，右侧写手提示已更新。
2. 对其他卡点「本章排除」，该卡将从本章提示移除，其他符合条件的同类卡仍可补位。点「恢复 + ID」撤销单条设置，或点「恢复自动匹配」清除本章所有指定和排除。
3. 回到当前会话明确请求「创作第3章」。匹配设置只对下一次读取该章的任务生效，不会改写已经发送的提示、历史快照或正文。写作完成后展开「最近选卡快照」核对。查看第 4 章时不会继承第 3 章的人工设置，正常冷却仍按历史选卡记录计算。

**优先级**。指定可跳过关键词和冷却，优先于自动入选的常驻卡。仍遵守本书停用、排除词、每类一张和本章总量上限。若同类已有指定，先恢复原指定。修改技法后旧指定可能失效，请查看落选原因。设置保存在 `.novel-distillation/overrides/003.json` 等文件中，刷新后保留，CLI 预览、主会话和写手共用同一套规则。

### H. 频率分析

在「蒸馏 → 频率分析」填起止章号，留空表示不限，点「统计选卡」。写完新章节后再次点击重新计算。统计读取所选区间最近 1000 份 `.novel-distillation/chapters/` 快照，一章一次，以最后保存的记录为准。缺失、损坏的记录不会被当作零次使用，章号不连续时中断连续计数。

| 指标 | 如何理解 |
| --- | --- |
| 选用频率 | 选中此 ID 的章节数 ÷ 有效快照章数。含常驻卡，手动指定另计次数 |
| 最长连续 | 连续多少个章号选中同一 ID |
| 相邻复用次数 | 这一章和上一章均选中该卡的次数 |
| 相邻复用率 | 每对连续章节中，后一章的非常驻选卡有多少在前一章也以非常驻方式入选。所有相邻对合并后计算，分母为零时显示样本不足 |

例如第 8 章选中经营 A、喜剧 B，第 9 章选中经营 A、对白 C，另有两章都选中的常驻限知卡。这一对的相邻复用率为 1/2，即 50%。某张喜剧卡连续入选多次时，可对照正文和复核报告，再决定是否延长冷却期。**这些指标只说明提供过哪些提示，不能证明正文采用或笑点重复。** 不同 ID 单独计数，同一 ID 编辑前后的历史合并统计，插件不会自动改卡。


**排查**。没有入口时检查会话是否已建立、已安装的版本与 Web profile。看不到书时检查 `status`、运行账号及工作区路径。遇到保存冲突时先复制未保存的编辑内容，刷新后再打开编辑器。上传返回 HTTP 413 时检查 Nginx 对 DSH 的请求体限制，或将文本按章节拆分。没有报告时确认已识别写作、该章已正式提交且正文与提交哈希一致。仅在可信本地单用户工作区启用。不要将素材、登记信息、复核报告或本书配置上传到公开仓库。

### 测试与边界

在仓库的 `packages/dsh-plugin` 目录执行 `npm test` 运行离线测试。集成测试需要 npm 网络和空闲的本机 19842 端口，可运行下方命令。它会创建临时 profile、打包安装两个插件、启动真实 DSH headless，用本地模拟模型和模拟追踪提交验证主会话及写手均收到指定卡、排除卡未注入及报告，结束后清理。

```bash
cd "$ND/packages/dsh-plugin"
npm test
npx -y --package pnpm@11.7.0 --package @deepseek-ai/dsh@0.3.0-rc.4 node test/smoke.mjs
```

测试环境为 Debian 13、Node.js 24.24.0、DSH 0.3.0-rc.4、oh-story-dsh 0.1.35。Web 使用 Chromium、真实 DSH 与 Oh-Story、临时书目录和本地模拟模型联调，覆盖会话识别、侧栏与全屏、4000 章测试素材分片上传、范围选择、候选回传与去重、频率分析、候选审核、可视化编辑、指定和排除、storyctl 提交后的报告刷新及草稿保留。未实测商业模型审稿质量或远程执行主机。插件直接在 DSH 所在机器读写书内文件，不支持切换到另一台执行主机。

## 与 oh-story-dsh 配合（纯 Skill 手动流程）

不装增强插件时，两者在同一个工作区通过 Markdown 交接。小说工作台管理作品，蒸馏结果需在写作指令中显式指定。不会自动新增蒸馏按钮或改写作品设定。

### 第一步 · 准备作品和语料

已有作品直接选中原工作区。空工作区先在对话里用 `/story` 创建小说项目并保存首份作品文件，工作台随后展开。把有权使用的 UTF-8 样本放在工作区的 `素材/经营样本.txt`。下面以《星期天游乐园》为例，按实际书名、文件和章节替换。每段提示词单独发送。

### 第二步 · 拆解样本，生成交接稿

```text
/novel-distillation 读取工作区的「素材/经营样本.txt」前 10 章，
为《星期天游乐园》提炼喜剧机制、商业经营循环、第三人称贴近式限知和人物对白。
每项引用章段位置，区分单例和反复出现的机制。证据不足就标明。
以“雨天退票，园长想保住现金流”为迁移练习，使用原创例句。
在工作区「蒸馏成果/雨天退票/」生成 证据.md、技法卡.md、交接.md。
不写正文，不改设定、细纲及追踪文件。
```

检查三个文件。若已有同名任务，请使用本次实际生成的版本路径。只想调整对白时，可改成“仅分析园长和游客如何拒绝、试探、让步，不增加新剧情”。

### 第三步 · 把交接稿交给 Oh-Story

```text
/story-long-write 先读取「蒸馏成果/雨天退票/交接.md」和《星期天游乐园》的既有设定、卷纲。
只补第 3 章细纲。经营取舍写进场景目标，喜剧转折写进目标情绪和关键动作。
视角和对白作为本章写作约束。保留既定事实与停笔点，冲突单列。
本轮不写正文，不覆盖设定/文风.md。
```

确认细纲后再写正文。若需要长期沿用某条规则，另请智能体将已确认的稳定规则合并到本书的 `设定/文风.md`，保留临时库存、现金与未履约订单在对应章节记录中。

```text
/story-long-write 按已确认的第 3 章细纲和「蒸馏成果/雨天退票/交接.md」
写《星期天游乐园》第 3 章。只写园长能感知或合理推断的事。
让游客的要求改变园长的下一步行动，笑点落地后不再解释。停在细纲指定的位置。
```

### 第四步 · 写后验证

```text
/novel-distillation 对照「蒸馏成果/雨天退票/技法卡.md」复核《星期天游乐园》第 3 章。
检查笑点是否铺垫、退款是否重复扣款、是否泄露游客内心、对白能否互换。
给出原稿位置、通过或冲突或不可判、最小改法。只报告，不改正文。
```

## 常见问题

| 现象 | 优先检查 |
| --- | --- |
| 找不到技能 | 切换出 Minimal，新建 Standard 会话。检查路径是否多套一层、是否存在同名副本。默认文件系统提供方会监视目录变化。 |
| 用 SSH 装好了，服务中看不到 | 用 `systemctl show your-dsh.service -p User -p WorkingDirectory` 检查服务账号和工作目录，另核对服务的 HOME 与 DSH_HOME。不要把当前 SSH 用户的家目录当成服务目录。 |
| 已安装工作台但没有入口 | 检查插件与启动使用的 profile 是否一致。自定义 profile 需包含 `@deepseek-ai/dsh-web-app`。在空工作区先调用 `/story`。 |
| 提示找不到 pnpm | 使用第 2 步带 `--package pnpm@11.7.0` 的完整安装命令。 |
| 写正文时没有带入蒸馏结果 | 确保同一工作区内的交接稿可读，在提示中明确给出实际路径，先请模型复述本章的约束。 |

**验证范围**：在 Debian 13、Node.js 24.24.0 的隔离环境安装上述版本，验证了 Web 认证访问。单独用 DSH 的文件系统提供方扫描用户技能目录和插件自带的小说技能目录，确认可发现 `novel-distillation`、`story-long-analyze`、`story-long-write`。未连接模型进行完整写作测试。Ubuntu 的服务账号与工作区路径请按实际环境调整。

上游参考：[DSH 技能目录与优先级](https://github.com/deepseek-ai/deepseek-harness/blob/main/packages/skill/skill-filesystem/README.zh.md) · [DSH 斜杠命令](https://github.com/deepseek-ai/deepseek-harness/blob/main/packages/client/ui-skill/README.zh.md) · [DSH Web](https://github.com/deepseek-ai/deepseek-harness) · [oh-story-dsh 安装与升级](https://github.com/zenstory-ai/oh-story-dsh#安装) · [本项目交接模板](references/handoff.md)

## 可选的本地章节索引

在仓库根目录运行，使用 Python 3 标准库。输入为 UTF-8 文本或 Markdown。

```bash
python3 scripts/inspect_text.py 样本.txt
```

脚本输出文件摘要、候选章界行号和非空白正文字符数，不联网。请人工核对章界。技法分析由智能体完成，使用外部模型前请确认语料可交给该服务。不要将原书、未公开稿件或私人笔记提交到公开仓库。

## 许可证

本项目采用 [MIT 许可证](LICENSE)。Copyright © 2026 xiao198304.
