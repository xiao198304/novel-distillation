# novel-distillation · 网文技法蒸馏

从中文网文章节中拆解**喜剧机制、商业经营循环、第三人称贴近式限知和人物对白**。每张技法卡都标注章段依据、适用条件和原创示例，可直接用于写作，也可整理成交接稿，供 [Oh-Story](https://github.com/zenstory-ai/oh-story) 排纲和写作。

An independent Agent Skill for analyzing Chinese web fiction and turning scene-level evidence into practical writing guides.

**[查看原创示例](references/example.md) · [阅读核心指令](SKILL.md) · [查看交接模板](references/handoff.md)**

| 专项 | 拆解时问什么 | 写作时检查什么 |
| --- | --- | --- |
| [喜剧机制](references/comedy.md) | 谁误解了什么？ | 揭晓之后能否删掉解释？ |
| [商业经营循环](references/business.md) | 谁付款，谁使用，谁承担成本？ | 这一轮交易怎样改变下一轮选择？ |
| [第三人称贴近式限知](references/pov.md) | 此刻主角凭什么知道？ | 叙述是否泄露了别人的动机？ |
| [人物对白](references/dialogue.md) | 这句话想让谁做什么？ | 换人说是否仍然成立？ |

## Ubuntu 安装与使用

**已有 DSH 和小说工作台，直接做第 1、3 步。** `novel-distillation` 是文件型 Skill，交给 DSH 发现。`@oh-story/dsh` 是给 Web 界面增加创作工作台的插件，通过 `dsh plugin` 安装。单独拆书无需安装工作台。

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

## 与 oh-story-dsh 配合

两者在同一个工作区通过 Markdown 交接。小说工作台管理作品，蒸馏结果需在写作指令中显式指定。不会自动新增蒸馏按钮或改写作品设定。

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
