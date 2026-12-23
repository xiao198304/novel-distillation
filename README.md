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

## 使用

把仓库克隆到支持 SKILL.md 的智能体技能目录。例如在项目根目录执行以下命令，将它放到项目的 .agents/skills 下。

```bash
git clone https://github.com/xiao198304/novel-distillation.git .agents/skills/novel-distillation
```

也可以让能读取本地文件的智能体直接阅读 SKILL.md 和对应的 references 文件。用以下提示词体验内置场景。

```text
使用 $novel-distillation，只取 references/example.md 的输入 A 作为样本。
按四个专项拆解，标明已发生和未兑现的事项。
把其中一种机制迁移到一家深夜面馆，给出下一章细纲建议，不写正文。
```

换成自己的素材时，指定可读的章节文件、分析范围和目标作品。可以只做一个专项，也可比较多本作品。需要落盘时明确指定输出目录。保留证据、技法卡和交接稿，默认不改已有书稿。

## 交给 Oh-Story

将交接稿与本书设定一起提供给写作智能体。经营变化与情绪节奏用于卷纲、细纲，稳定的视角和对白习惯用于文风设定。示例指令如下。

```text
/story-long-write 读取交接.md 和现有设定，只补第 3 章细纲。
保留已定结尾，列出冲突，不写正文。
```

## 可选的本地章节索引

在仓库根目录运行，使用 Python 3 标准库。输入为 UTF-8 文本或 Markdown。

```bash
python3 scripts/inspect_text.py 样本.txt
```

脚本输出文件摘要、候选章界行号和非空白正文字符数，不联网。请人工核对章界。技法分析由智能体完成，使用外部模型前请确认语料可交给该服务。不要将原书、未公开稿件或私人笔记提交到公开仓库。

## 许可证

本项目采用 [MIT 许可证](LICENSE)。Copyright © 2026 xiao198304.
