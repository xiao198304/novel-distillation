# 导出 DSH 章节技法卡

仅当作者指定导出、同步技法卡或要求给已启用的增强插件使用时执行。仍按常规流程留存证据与交接稿。不要代替作者开启模型复核、运行安装命令或改变已有书稿。

1. 确认唯一目标书目录。已初始化时，检查该书的 `.novel-distillation/profile.json` 和已有 `.novel-distillation/技法卡.json`。未初始化时先把 `技法卡.json` 输出在本次蒸馏成果目录，不假定已启用插件。
2. 从已确认可迁移的技法卡中提炼独立操作，保留证据编号供回查。不要把原书例句、整篇报告、文件路径、网址或执行命令放进 guide 和 check。只有本书的常驻限制才用 always。keywords 写细纲中可能实际出现的词，不写抽象评分。
3. 新卡用唯一 ID，例子见下。保留人工卡和未涉及的卡。相同 ID 会替换同名基础卡，只有作者明确要更改时才用该 ID。先生成完整的 JSON 数组并验证，再保存；发现已有文件格式损坏时另存候选并报告。不可改动 cards.json、cursor.json、正文、设定、追踪及复核记录。
4. 告知作者保存路径和变更 ID，建议使用 CLI 的 preview 核对目标章。没有相应文件权限就返回 JSON 让作者检查。

```json
[
  {
    "id": "ND-COM-007",
    "category": "comedy",
    "name": "先报错价，再让实物出现",
    "keywords": ["报价", "误会", "加价"],
    "exclude": ["伤亡", "严肃谈判"],
    "guide": "先按店主最熟悉的业务报价，再让顾客用动作揭露计量对象。把下一句留给店主重新算账。",
    "check": "顾客开口时是否有合理的省略理由？去掉旁白解释后反差是否仍成立？",
    "cooldown": 3,
    "evidence": ["E7"]
  }
]
```

每个文件是 JSON 数组。id 使用 1–40 个英文字母、数字、下划线或短横线。category 为 comedy、business、pov 或 dialogue。name 最多 40 个字符，guide 与 check 各最多 220 个字符。keywords 必填，exclude 可选，每组至多 40 项，每词 1–40 个字符。cooldown 可选，0–30 章。always 与 enabled 为可选布尔值，默认分别为 false 和 true。合并后最多 500 张。长度按 JavaScript 字符串长度计算。

## 技法卡 2.0

v0.6.0 继续读取上面的旧卡。新版字段均可选。场景、效果与条件会参与本地匹配。步骤和禁用场景会进入写手提示，额外问题用于复核。正反例留在技法库供作者参考。不要导入含原书长引文的例子。

```json
[
  {
    "schemaVersion": 2,
    "id": "ND-COM-021",
    "name": "先按职业惯性回答",
    "category": "comedy",
    "subcategory": "信息错位",
    "keywords": ["问价", "咨询"],
    "scenes": ["售票窗口"],
    "effects": ["反差"],
    "conditions": ["问题有两种合理解释"],
    "steps": ["员工按业务回答", "顾客纠正宾语", "让实物揭晓误会"],
    "avoid": ["严重事故"],
    "exclude": ["伤亡"],
    "guide": "先让读者相信员工的判断，揭晓后直接切回营业难题。",
    "check": "最初的误判有业务依据吗？",
    "checks": ["揭晓后是否又解释了一遍？"],
    "examples": {"positive": "“能过夜吗？”“没有客房。”“我问的是车。”", "negative": "他发现自己误会了，这很好笑。"},
    "evidenceLevel": "设计假设",
    "sources": ["原创练习"],
    "cooldown": 3
  }
]
```

新版数组 scenes、effects、conditions、steps、avoid、checks 和 sources 每组最多 12 项，每项最多 160 个 JS 字符，在编辑器里每行一项。subcategory、evidenceLevel 各最多 40 字符，examples.positive 和 examples.negative 各最多 360 字符。avoid 是给写手的提醒，需要硬排除时填 exclude。证据强度请人工核实，跨批次合并不会自动判定跨书复现。
