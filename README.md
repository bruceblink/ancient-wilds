# Ancient Wilds

Ancient Wilds 是独立的原创 HD-2D 奇幻动作冒险实验。第一阶段目标是一场可完整游玩的巨型生物 Boss 战。项目先验证美术生产和浏览器实时战斗，再评估正式游戏引擎。

## 当前范围

G0 和 G1 已开展。用户已确认 G2 卡通风格和 G3 的三张原画。
G3 第二版主角与 Boss 动作及穿岩庭场景已定稿。
G4 实现浏览器 Boss 战关卡。人工试玩和长期性能验收仍需单独记录。

## 项目结构

| 路径 | 用途 |
| --- | --- |
| `references/` | 用户提供的参考图与来源说明 |
| `docs/` | 产品、玩法、美术、架构、计划与验收标准 |
| `assets/source/` | 原始生成资产和来源记录 |
| `assets/intermediate/` | 抠图、对齐等处理产物 |
| `assets/runtime/` | 通过检查的运行时资产 |
| `experiments/` | 风格探索与实验记录 |
| `scripts/` | 工具链检查与资产处理脚本 |
| `src/`、`tests/` | 游戏实现与自动化测试 |
| `evidence/` | 工具检查、测试与视觉证据 |
| `dist/` | 构建产物 |

## 开始使用

工具链检查与运行方式见 [开发计划](docs/development-plan.md)。工具安装在项目本地。Forge 固定为 `dfdb45086a2a660443215f5780d73c1b0bae401a`，版本为 v1.0.2。仓库不包含 Forge 副本，安装后放在 `.tools/forge/`。

在项目根目录启动本地服务器。然后在浏览器打开 [穿岩庭](http://127.0.0.1:4173/src/)。
游戏无需安装前端依赖。使用本地服务器可保持资源路径一致。

```sh
python3 -m http.server 4173 --bind 127.0.0.1
```

左键点击地面移动。按住左键并拖动可改变方向。点击根箍或鸣帆会自动接近并攻击一次。
按住 Boss 可持续追击，破坏根箍后继续攻击躯干。点击地面会取消当前追击。
Shift 加左键可原地攻击。右键朝指针方向闪避。点击闸门或水滴可接近并开闸。

也可按 D 或右方向键进入穿岩庭，靠近金色标记后按住 J 攻击根箍。
使用 WASD 或方向键移动，W / S 可离开地面斜纹，K 可闪避。
键盘输入会接管鼠标命令。E 操作附近闸门。
破坏每枚根箍最多恢复 20 点生命。双箍破坏后继续攻击躯干。
靠近闸门按 E 可短时间暴露弱点，靠近绿色标记按住 J 攻击。
P 或 Esc 暂停和继续，R 重新开始。暂停画面也提供操作提示。

首次游戏按键会尝试启用音效。顶部按钮可随时关闭或开启音效，
浏览器会保存手动选择。浏览器拒绝音频时，游戏仍可继续。
页面也提供全屏按钮。

在项目根目录运行以下测试。

```sh
node --test tests/*.test.mjs
node scripts/check_game.mjs
node scripts/check_pointer.mjs
```

浏览器检查使用本地安装的 Chrome 和 Playwright。安装与检查记录见
[G4 实验记录](experiments/g4.md)和[鼠标操作检查](experiments/g5-pointer.md)。
自动化通关与人工试玩分别记录。

## 本地美术工具

2026-12-27 本机通过 Homebrew 安装 Blender 5.3.1。Forge 检测到 Metal，
Cycles 已在后台分别通过 CPU 和 Metal 的 320×192 小图渲染检查。
G3 场景已确认，G4 使用 Blender 烘焙的背景与独立前景。

本项目另设 LTX 图生视频环境，依赖和权重位于 `.tools/i2v/` 与
`.tools/ltx/`。模型权重约 25.39 GB。Forge 原生视频路线仍显示 `no-route`。
项目脚本在本机通过 Metal 离线运行，不调用付费媒体 API。

```sh
python3 scripts/setup_video.py
python3 scripts/setup_video.py --verify-only
.tools/i2v/bin/python scripts/local_video.py \
  --image assets/source/g2/D.png --prompt "The creature gently shifts its front leg." \
  --output evidence/ltx-test.mp4
```

输入图和提示词决定生成内容。输出必须使用新文件名。脚本同时写入同名
JSON 来源记录。生成的视频可交给 Forge 处理，输出目录也必须是新目录。

```sh
PATH="$PWD/.venv/bin:$PATH" .venv/bin/python \
  .tools/forge/skills/video2dsprite/scripts/video2dsprite.py triage \
  --video evidence/ltx-test.mp4 --output-dir evidence/ltx-triage
```

本机已通过 LTX 离线推理和 Forge 视频处理的环境检查。三次测试均存在
画面质量问题，尚未通过正式动作验收。第三次头部转动视频通过边缘检查，
抠图质量仍有警告。详见 G0 实验记录。
默认参数用于小尺寸环境检查。
工具安装与许可说明见 [G0 实验记录](experiments/g0.md)。

## 设计文档

- [产品设计](docs/product-design.md)
- [游戏设计](docs/game-design.md)
- [美术设计规范](docs/art-direction.md)
- [技术架构](docs/architecture.md)
- [开发计划](docs/development-plan.md)
- [验收标准](docs/acceptance-criteria.md)

## G2 美术方向候选

用户已确认第二轮卡通风格方向。定稿原画以 D 的圆润轮廓和暖色为起点。
A、B、C 未采纳，保留原始记录。

![G2 卡通风格候选对比](evidence/g2.png)

| 候选 | 图片 |
| --- | --- |
| D | [圆润绘本卡通](assets/source/g2/D.png) |
| E | [鲜明动作卡通](assets/source/g2/E.png) |
| F | [奇幻森林卡通](assets/source/g2/F.png) |

[候选图提示词与参考图记录](assets/source/g2/requests.json)

## G3 原画与动作

本轮选择 D 的圆润轮廓和暖色作为起点。岑、鸣帆与穿岩庭原画已定稿。
原画与实际生成请求保存在 [原画请求](assets/source/g3/requests.json)。

![穿岩庭原画静态合成预览](evidence/g3.png)

| 原画 | 文件 |
| --- | --- |
| 岑 | [主角](assets/source/g3/cen.png) |
| 鸣帆 | [Boss](assets/source/g3/mingfan.png) |
| 穿岩庭 | [环境](assets/source/g3/garden.png) |

动作审阅页见 [穿岩庭动作审阅](experiments/motion/index.html)。
页面支持岑的动作和鸣帆完整、画面左箍已破、画面右箍已破三种状态。
可观看 [第一版预览](evidence/g3-motion.mp4) 和 [第二版预览](evidence/g3-motion-v2.mp4)。
岑包含待机、奔跑、攻击、闪避、受击和倒地。鸣帆包含待机、横扫、冲击、
翅风、挣扎和离开。第二版增加奔跑、突刺、闪避姿势，以及单侧根箍破坏后的动作。
动作按 60 Hz 时序播放。用户已确认提交 `1905e96` 中的第二版动作。
来源清单仅对该版本的文件摘要标记定稿。文件变化后需重新评审。

在项目根目录处理姿势图并更新审阅页和来源清单。

```sh
.venv/bin/python scripts/pack_motion.py
node scripts/build_motion_review.mjs
node scripts/check_motion_review.mjs
.venv/bin/python scripts/index_motion.py
```

详细流程和质量限制见 [G3 动作实验记录](experiments/g3-motion.md)。

## G3 穿岩庭场景预演

[观看 12 秒场景预演](evidence/g3-garden.mp4)或[查看预览帧](evidence/g3-garden.png)。
预演包含角色动作、场景分层和光照。构建与导出步骤见
[场景预演记录](experiments/g3-garden.md)，来源见
[场景来源清单](assets/garden-provenance.json)。

## 公开快照

公开仓库为 `bruceblink/ancient-wilds`。本地完整历史和参考原图不公开。
在本地完成提交后，执行以下命令导出过滤后的快照。输出目录须位于 `.tools/` 下。

```sh
python3 scripts/export_public.py .tools/public-snapshot
```

脚本检查参考元数据、排除本地检查记录并扫描常见路径和凭据。发布时使用快照
建立独立历史。原始参考图仅在本地保存，公开快照不提供该图。
