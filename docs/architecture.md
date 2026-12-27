# 技术架构

## 术语与职责

| 名称 | 职责 | 边界 |
| --- | --- | --- |
| 游戏逻辑（Game simulation） | 更新移动、攻击、碰撞、生命值和状态 | 不读取图像帧来决定伤害 |
| 渲染层（Renderer） | 显示角色、场景、光照和预警 | 不修改战斗结果 |
| 输入层（Input） | 将键盘输入转换为动作 | 不直接改变生命值 |
| 资产清单（Asset manifest） | 描述资源路径、来源与尺寸 | 不决定战斗规则 |
| Forge | 提供美术生成、处理和浏览器页面工具 | 原生战斗示例采用回合制 |

## 设计方案

使用独立 HTML 和 JavaScript。逻辑采用固定 60 Hz 更新步长，渲染使用浏览器动画回调。输入在逻辑更新时读取。限制单帧补算次数，避免后台切回时积压更新。

运行时使用 Canvas 2D 合成分层画面。逻辑视口为 1920×1080，主角高 144，Boss 高 720。使用全彩高清资产，保留透明通道和角色落地点。背景、战斗平面、角色、前景与光照各自有明确顺序。动画读取逻辑状态和时间，命中窗口由逻辑时钟控制。

Forge 的 `hd2d_page.py` 可用于参考分层、页面打包和自动浏览器检查。其示例战斗采用回合制。本项目采用独立实时逻辑和渲染适配。Blender 5.3.1 已完成后台场景预演和 G4 背景烘焙。具体命令与结果见 [G4 运行记录](../experiments/g4.md)。

## G3 场景预演

`scripts/garden/stage.py` 构建透视相机、远景、石环、湖面、地面与前景。
`actors.py` 读取动作片段，将 60 Hz 时序取样到每秒 30 帧的镜头。
`effects.py` 添加水流、风动和光斑。角色与环境使用独立的透明平面，
地面和局部光源提供接触与命中反馈。各模块由 `render.py` 调用。

Blender 文件在本地构建并打包图像。预演采用固定的动作编排，共 360 帧。
`finish.py` 校验 PNG 序列，调用 FFmpeg 编码，再用 ffprobe 核对视频。
来源清单记录输入、构建脚本和输出摘要。G4 使用独立的运行时烘焙层和动作清单。

## G4 场景与动作

`scripts/garden/bake_runtime.py` 使用已定稿的 Blender 场景烘焙背景。
`prepare_runtime.py` 将地面起点移至画面 y=740，使所有战斗纵深位置落在石板上。
脚本保留独立前景，合成双箍破坏后的动作，并生成可在本地文件模式加载的
`assets/runtime/garden/manifest.js`。来源、脚本和输出摘要见
`assets/garden-runtime-provenance.json`。

`src/garden.js` 预载图像，绘制背景、水流、光斑、角色和前景。`src/actors.js`
按逻辑动作阶段选择关键姿势。角色接触阴影随脚底位置移动。胜利时使用已定稿的
离场动作。主角显示在 Boss 前方，便于观察其位置。渲染层不改变战斗状态。

从项目根目录重新生成运行资源

```sh
mkdir -p .tools/garden
Blender -b -P scripts/garden/bake_runtime.py -- --output .tools/garden/runtime-stage.png
.venv/bin/python scripts/garden/prepare_runtime.py --stage .tools/garden/runtime-stage.png
```

图生视频由项目的 `scripts/local_video.py` 通过独立的 LTX 和 Diffusers
环境处理。脚本记录输入、输出摘要和生成参数。Forge 原生视频路线仍为
`no-route`，生成后的文件可交给 `video2dsprite` 检查。实际推理和动作
质量需要单独验收。

## 数据与失败处理

逻辑输出只读状态供渲染层使用。资源加载失败时显示错误信息，停止进入战斗。重新开始创建新的战斗状态，并清除旧输入与计时。浏览器从项目目录读取脚本和图像，支持直接打开 `src/index.html`。

## 验证边界

固定步长、状态转换、命中次数和资源清单由自动化测试检查。浏览器运行、截图和性能检查见
[G4 运行记录](../experiments/g4.md)。人工试玩的手感和战斗公平性需由玩家确认。
