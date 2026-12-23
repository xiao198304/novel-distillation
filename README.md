![网文技法蒸馏 · 游乐园试营业对白批注。游客问水上项目，员工以为他说的是池子，游客指的却是漏雨的办公室。](assets/reading-notes.svg)

# novel-distillation

从网文章节中提炼出 **有出处、能迁移、写完可复核的技法卡**。可以在 DeepSeek Harness（DSH）里单独拆书，也可以配合 [Oh-Story](https://github.com/zenstory-ai/oh-story-dsh)，让写手在动笔前拿到本章适用的技法。

**[快速开始](#快速开始)** · [Web 工作台](#dsh-增强插件) · [升级到 v0.5.0](#升级到-v050) · [批量蒸馏](#批量蒸馏任务) · [完整手册](docs/guide.md) · [MIT](LICENSE)

## 一段对白，能拆出什么？

大爷问「水上项目几个人」，许满说池子还没修好。大爷拿伞尖点了点他身后。许满回头，财务正踩着转椅，拿订书机往天花板上钉塑料布。大爷掏了十二块钱，让他把窗口最后四张雨衣券送进去，自己留下等券根。

| 拆解角度 | 写下一场戏时，怎么用？ |
| --- | --- |
| [喜剧机制](references/comedy.md) | 让员工按最熟悉的业务回答。等他答完，再用一个具体画面揭开误会。 |
| [商业经营循环](references/business.md) | 分清付款人和使用人。四张券用完，窗口怎么接下一单？递出十二元，能算已经收款吗？ |
| [第三人称贴近式限知](references/pov.md) | 许满转身，读者才看见漏雨。大爷是真心帮忙还是故意调侃，先留给读者判断。 |
| [人物对白](references/dialogue.md) | 让「我在这儿等券根」给对方派一件必须办完的差事。 |

[读原创样本和逐行证据](references/example.md) · [看这场误会如何移到洗衣铺](references/example.md#跨场景交接示范原创洗衣铺) · [查看交接模板](references/handoff.md)

## 快速开始

已有 DSH 的 Ubuntu 用户，用运行服务的账号执行以下命令。只想拆书，安装 [Skill](SKILL.md) 就够了。尚未安装 DSH 或使用项目级目录，请看 [Ubuntu 安装与使用](docs/guide.md#ubuntu-安装与使用)。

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

看到 `name: novel-distillation` 后，在 DSH Web 新建 **Standard** 会话，直接发送下面这段话。示例已随仓库安装，无需先上传小说。

```text
/novel-distillation 只读本技能 references/example.md 的「输入 A」，不要看后面的分析。
从喜剧、经营、第三人称贴近式限知和对白四个角度各给一条带行号的观察。
指出递钱、收款、交付各自的证据。只在对话里返回，不改文件。
```

先检查模型有没有把「递钱」写成「已收款」。原文只确认了递钱，收款和交付都缺少证据。换成自己的素材时，可以直接用[拆书、交接、试写和复核提示词](docs/guide.md#与-oh-story-dsh-配合纯-skill-手动流程)。

## DSH 增强插件

写长篇时，可以把常用技法存进全局库，按书启用。工作台根据本章细纲推荐技法，显示入选和落选原因。Oh-Story 提交章节后，插件生成复核报告，**不会自动修改正文**。

![DSH Web 全屏工作台，左侧选择章节，中间查看技法与匹配依据，右侧查看本章设置](assets/workbench.png)

**首次安装**　[启动 DSH Web 和 Oh-Story](docs/guide.md#2-按需启动-dsh-web-和-oh-story) → [安装增强插件](docs/guide.md#a-从源码安装到-web) → [登记书目](docs/guide.md#b-每本书只初始化一次) → [打开工作台](docs/guide.md#e-使用侧栏和全屏工作台)

### 升级到 v0.5.0

从 v0.1–v0.4 升级，请先备份书内的 `.novel-distillation/` 和全局卡库，再按[升级命令](docs/guide.md#升级到-v050)更新仓库、重新打包安装并重启原 Web 服务。只执行 `git pull` 不会更新已安装的插件。已登记的书无需再次初始化。

<a name="i-批量蒸馏任务"></a>

### 批量蒸馏任务

在「蒸馏素材」选择目录序号 1–100，每批 5 章，填写研究目标，点击「加入队列」。若没有超长章节，会得到 20 批。先检查批次范围、模型和预计调用次数，再点「启动队列」。

![批量任务示例，两个任务共四批，第二批重试后完成，结果合并到候选区](assets/batch-queue.png)

- **暂停与重试**　暂停会等当前请求结束。失败后从未完成的批次继续，服务重启后需手动恢复。
- **跨批合并**　相同候选合并关键词和证据，近似候选由你对照决定。只有审核通过并启用的卡才参与写作。
- **模型与费用**　加入队列不调用模型。启动后会把所选正文和目标发送给 DSH 原生模型，关闭浏览器后仍可继续消耗额度。建议先试两批。

[分批限制、异常恢复与合并规则](docs/guide.md#i-批量蒸馏任务)

<a name="f-在-web-完成一次蒸馏和审核"></a>
<a name="g-本章人工指定与排除"></a>
<a name="h-频率分析"></a>

### 写作时常用的操作

| 你想做什么 | 手册入口 |
| --- | --- |
| 把读到的技巧存进技法库 | [上传、分章与审核](docs/guide.md#f-在-web-完成一次蒸馏和审核) · [导入已有卡片](docs/guide.md#c-导入自己的蒸馏成果) |
| 本章换一种写法 | [人工指定与排除](docs/guide.md#g-本章人工指定与排除) · [选卡记录与写后报告](docs/guide.md#d-正常写作查看记录) |
| 检查同一种提示是否出现得太频繁 | [连续入选与相邻复用率](docs/guide.md#h-频率分析) |

## 使用边界与帮助

只使用有权处理的素材。默认写后复核在本地运行，开启语义复核会额外调用模型。不要把原书、未公开稿件或本书配置提交到公开仓库。

[常见问题](docs/guide.md#常见问题) · [本地章节索引](docs/guide.md#可选的本地章节索引) · [测试环境与兼容范围](docs/guide.md#测试与边界) · [反馈问题](https://github.com/xiao198304/novel-distillation/issues)

## 许可证

本项目采用 [MIT 许可证](LICENSE)。Copyright © 2026 xiao198304.
