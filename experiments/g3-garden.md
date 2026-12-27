# G3 穿岩庭场景预演

## 范围

本次预演使用用户已定稿的穿岩庭、岑和鸣帆原画，以及已确认的第二版动作。
镜头长 12 秒，共 360 帧。每秒 30 帧的画面按 60 Hz 动作时序取样。
预演用于检查场景层次、角色尺度、攻击接触和光照。
用户仍需评审场景预演。G4 游戏逻辑尚未接入。

## 资产与场景

宿主图像工具以定稿环境原画为输入，生成远山、石环与泄流设施、地面纹理和
前景植物。请求和原图保存在 `assets/source/garden/`。模型标识和费用未知。
生成服务条款及参考图许可仍需核实。未调用额外付费媒体 API。

Blender 在 y=95 放置远景，在 y=30 至 62 放置湖面，在 y=10 放置石环和
泄流设施。角色位于 y=0 附近，前景植物位于 y=-5.5。相机沿 X 轴缓慢移动。
地面使用铺设纹理的平面。角色使用各动作的透明 WebP 平面和接触阴影。
水流、涟漪、风动、光斑和命中碎粒使用 Blender 中的关键帧。

预演按已编排的动作播放。首次攻击使用低伸前足姿势，岑短暂跃起突刺。
命中后切换到左箍破坏分支。后续显示冲击、退避、再次攻击和翅风。
此镜头只展示左箍破坏路径。另一个分支仍保存在动作资源中。

## 构建与渲染

使用 Blender 5.3.1。以下命令在项目根目录运行。可编辑文件保存在本地
`.tools/garden/ancient-wilds.blend`，项目提交构建代码与预览文件。
构建前准备 Forge、项目 Python 环境和动作资源。首次安装见
[G0 记录](g0.md)，动作处理见 [G3 动作记录](g3-motion.md)。

```sh
blender -b --factory-startup --python-exit-code 1 -P scripts/garden/render.py -- build \
  --output .tools/garden/ancient-wilds.blend --device metal --samples 16 --direct
blender -b --factory-startup --python-exit-code 1 -P scripts/garden/render.py -- render \
  --blend .tools/garden/ancient-wilds.blend --device metal --samples 16 --direct \
  --animation --output .tools/garden/frames
```

`--direct` 使用直接光照，加快预演渲染。默认配置可进行一次反弹并启用降噪，
用于单帧细节检查。没有 Metal 时可使用 `--device cpu`。输出目录已有 PNG
时渲染脚本会停止。确认需要覆盖后可使用 `--overwrite`。

导出脚本要求 `frame_0001.png` 至 `frame_0360.png` 全部存在且为
1920×1080。预览帧编号从 1 开始。脚本用项目 FFmpeg 输出静音 H.264 High
视频，使用 CRF 16、yuv420p 和 faststart，再用 ffprobe 核对视频参数。

```sh
.venv/bin/python scripts/garden/finish.py --frames .tools/garden/frames --preview-frame 54
.venv/bin/python -m unittest discover -s tests -p 'test_garden_*.py' -v
```

导出生成 `evidence/g3-garden.mp4`、`evidence/g3-garden.png` 和
`assets/garden-provenance.json`。已有输出时需显式传入 `--overwrite`。
来源清单记录原画、生成请求和图像、动作清单、构建脚本、视频及预览图的
摘要。帧序列摘要按帧序号拼接每张 PNG 的二进制 SHA-256 后计算。

## 验收边界

检查视频的角色完整性、脚底接触、突刺与根箍接触、碎粒和光照。检查
预览图的色彩、遮挡和场景层次。用户评审结果需要单独记录。该预演尚未
验证游戏运行时场景、实时性能、战斗判定或人工试玩。
