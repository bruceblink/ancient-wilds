# 资产来源与许可证

`source/` 保存原始生成资产和概念图。 `intermediate/` 保存可重建的处理结果。 `runtime/` 保存经检查的游戏运行资源。

`provenance.json` 记录资产的来源、用途、许可状态和文件摘要。动作资产的来源见
`motion-provenance.json`。新增资产时同时登记生成路线、提示词、输入来源、处理命令及输出摘要。尚未取得的许可应保留为待核实状态。

参考图由用户提供，仅供分析。参考作品的版权和使用许可由其权利人保留。商业使用生成资产前，应核对实际生成服务的条款和项目所需权限。

G2 概念图存于 `source/g2/`。A、B、C 因卡通感不足未采纳。D、E、F 使用参考图作为抽象视觉特征的输入。用户确认了第二轮卡通方向，定稿原画以 D 为起点。实际请求保存在 `source/g2/requests.json`。模型标识和费用未取得，清单中保留空值。

`evidence/g2.png` 是从 D、E、F 概念图制作的比较图。通过 `scripts/review_styles.py` 生成。该图仅用于评审。

G3 原画位于 `source/g3/`。实际生成请求保存在
`source/g3/requests.json`。岑、穿岩庭与鸣帆首版使用 G2 的 D 方案作为输入。
鸣帆首版只有五足，修订版以首版为输入补足第六足。两版均保留来源记录。
主角与 Boss 使用宿主透明背景功能。
Forge 初始提示保存在 `intermediate/g3/`。模型标识和费用未取得，许可状态见
`provenance.json`。用户已确认三张原画定稿。

`evidence/g3.png` 为静态合成预览。脚本 `scripts/review_g3.mjs`
在无头 Chrome 中合成环境与两张透明原画。脚本以 alpha 不低于 32 的像素
测量可见范围，按 144 和 720 像素高度缩放，脚底对齐到画布的 y=965。
运行需要项目本地的 Playwright Core 1.66.1 和 Chrome。
输出必须是新文件。

```sh
node scripts/review_g3.mjs evidence/g3-new.png
```

## 动作资产

`source/motion/` 保存宿主生成的姿势组、请求和本地 LTX 试片。
姿势组的输入是已定稿的岑与鸣帆原画。试片仅用于研究运动，未用于运行时。
Forge 处理后的批准原画位于 `intermediate/approved/`。

`runtime/motion/` 保存按动作注册的透明 WebP 帧及 `clip.json`。
这些资源处于动作评审阶段。来源和摘要由 `scripts/index_motion.py` 写入
`motion-provenance.json`。宿主图像生成的模型标识和费用未知，许可待核实。
生成步骤与检查结果见 [G3 动作实验记录](../experiments/g3-motion.md)。

## 场景预演

`source/garden/` 保存远景、石环、石板纹理和前景植物的宿主生成图。
各图以定稿的 `source/g3/garden.png` 为输入。实际提示保存在
`source/garden/requests.json`。模型标识、费用与商业许可状态仍待核实。

`garden-provenance.json` 记录生成图、输入、提示、动作清单、构建脚本和预演
输出的摘要。可编辑 Blender 文件保存在本地 `.tools/garden/`。
项目保存构建代码和预览。构建与导出步骤见
[G3 场景预演](../experiments/g3-garden.md)。
