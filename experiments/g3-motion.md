# G3 动作制作记录

## 输入与目标

用户已确认岑、鸣帆和穿岩庭三张原画定稿。动作使用
`assets/source/g3/` 中的定稿图。源图的来源和许可状态见
[原画来源清单](../assets/provenance.json)。岑按 144 像素身高制作，
鸣帆按 720 像素身高制作。画布保留武器、翅尖和脚底。

## 制作过程

Forge v1.0.2 的完整提交为
`dfdb45086a2a660443215f5780d73c1b0bae401a`。先用 Forge 生成提示并批准
原画的工作副本。在项目根目录执行以下命令时，输出目录必须尚不存在。

```sh
for id in cen mingfan; do
  .venv/bin/python .tools/forge/skills/generate2dsprite/scripts/master_still.py approve \
    --run assets/intermediate/g3/$id --still assets/source/g3/$id.png \
    --route host-image_gen --output-dir assets/intermediate/approved/$id
done
```

## 本地视频试验

LTX 通过 Metal 根据原画各生成一段试片。原片及参数保存在
`assets/source/motion/studies/`。岑试片尝试奔跑，鸣帆试片尝试扇翅。
Forge 的 `video2dsprite.py triage` 检出岑有 6 帧触边，鸣帆有 18 帧触边。
目视检查还发现角色形体变形。两段试片均未用于运行时动作。
帧编号从 0 开始。岑的第 27 至 32 帧触边。鸣帆的第 6 至 16、23、
27 至 32 帧触边。检查参数为 `ringPx=1` 和 `minPx=4`。
检查报告保存在 [岑](motion/ltx-triage-cen.json) 和
[鸣帆](motion/ltx-triage-mingfan.json) 的记录中。

试片验证命令使用新的输出目录。

```sh
PATH="$PWD/.venv/bin:$PATH" .venv/bin/python \
  .tools/forge/skills/video2dsprite/scripts/video2dsprite.py triage \
  --video assets/source/motion/studies/cen.mp4 --output-dir .tools/cen-review-new
PATH="$PWD/.venv/bin:$PATH" .venv/bin/python \
  .tools/forge/skills/video2dsprite/scripts/video2dsprite.py triage \
  --video assets/source/motion/studies/mingfan.mp4 --output-dir .tools/mingfan-review-new
```

## 动作姿势

根据原画和动作描述，由宿主重新绘制高清透明关键姿势组。
实际请求保存在 `assets/source/motion/requests.json`。岑的动作包括待机、
奔跑、攻击、闪避、受击和倒地。鸣帆的动作包括待机、横扫、冲击、
翅风、挣扎和离开。模型标识和费用未知，商业使用许可待核实。

`scripts/motion.json` 保存动作时序。时间单位为 60 Hz 逻辑步。
打包脚本读取姿势组，清理透明杂点，按动作统一缩放并对齐脚底。
逐帧偏移和缩放可通过 `adjust` 配置。帧与原画的关系保存在
`assets/runtime/motion/` 下的 `clip.json`。姿势组保留在来源目录。
第一版生成 12 个动作和 60 张 WebP 帧，包含复用的定稿帧。
播放按关键姿势和逻辑步数切换，尚未制作自动补间。

```sh
.venv/bin/python scripts/pack_motion.py
node scripts/build_motion_review.mjs
.venv/bin/python scripts/index_motion.py
.venv/bin/python -m unittest discover -s tests -v
node --test tests/*.test.mjs
```

## 视觉检查

第一版动作审阅视频见 [G3 动作预览](../evidence/g3-motion.mp4)。导出使用
无头 Chrome 和 Playwright Core 1.66.1。输出文件必须尚不存在。

```sh
node scripts/build_motion_review.mjs --video evidence/g3-motion-new.mp4
```

循环首尾帧以 alpha 不低于 32 的像素计算交并比。岑待机为 0.7015，
岑奔跑为 0.6354，鸣帆待机为 0.7547。数值仅辅助定位接缝变化，
无法判断姿势自然程度。

第一版审阅发现岑奔跑的两个半步姿势较接近。部分鸣帆动作的后足被遮挡，
翅根细节和落脚点有变化。挣扎动作仍保留双箍，离开动作已去除双箍。
第一版尚未制作单箍状态。

## 第二版动作

岑的奔跑使用两个六姿势组，共 12 帧，22 个逻辑步完成一圈。
以 alpha 不低于 32 的像素计算，首尾帧交并比为 0.7022。
突刺和闪避各使用 8 个姿势及原画，动作均为 27 步。
鸣帆分别制作画面左箍和右箍破坏的过渡及单箍动作。画面左侧远端前肢对应
横扫，右侧近端前肢对应冲击。左箍破坏后保留冲击，右箍破坏后保留横扫。
翅风和挣扎在两种状态下分别记录。每侧包含待机、保留的攻击、翅风、
挣扎和破箍过渡，共 5 组。左破时横扫改用挣扎，右破时冲击改用挣扎。

第二版生成请求见 [请求记录](../assets/source/motion-v2/requests.json)。
处理脚本使用原动作与局部去箍图对齐，生成两组单箍运行帧。破坏过渡从
双箍待机开始，随后切换到对应的单箍挣扎姿势。原图和第一版视频保留。

```sh
.venv/bin/python scripts/pack_motion.py
.venv/bin/python scripts/pack_cuffs.py
node scripts/build_motion_review.mjs
node scripts/check_motion_review.mjs
.venv/bin/python scripts/index_motion.py
node scripts/build_motion_review.mjs --video-v2 evidence/g3-motion-v2-new.mp4
```

[第二版视频](../evidence/g3-motion-v2.mp4)先对比岑奔跑的原速和半速，
随后展示突刺、闪避、鸣帆双侧攻击和两种破坏状态。画面标明角色状态与
播放速度。短动作提供原速和半速，较长动作提供原速。
第二版以 60 FPS 导出。原速每个逻辑步对应一帧，半速每步对应两帧。
FFprobe 实测视频为 H.264、1920×1080、3200 帧、53.334 秒，无音轨。
文件 SHA-256 为 `4e35ec3f179ebd7d5bae9525c85ca1458fc59dfe4338d8394817b06f888765d4`。
无头 Chrome 已检查 22 个动作的选择和逐帧控制，未发现页面或资源加载错误。
输出视频必须使用新文件名。

打开 [动作审阅页](motion/index.html) 可以切换动作、逐帧查看和调整速度。
选择鸣帆后可切换完整、画面左箍已破和画面右箍已破。
检查轮廓、武器、六足、根箍、脚底接触和循环接缝。用户已确认提交
`1905e96ef097b6058e7363c1e5aee008c7f6ca8f` 中的第二版动作。
来源清单记录该版本的文件摘要。脚本重新计算来源、请求和运行文件的摘要，
仅在全部匹配时保留定稿状态。后续修改需要重新评审。
场景分层、光照和运行时资产仍待制作与评审。G4 尚未开始。

## 修改与回退

修改动作时保留定稿原画和原始姿势组。重新生成有问题的姿势组后，
重跑对应动作的打包命令，例如
`.venv/bin/python scripts/pack_motion.py --actor cen --action attack`。
随后更新审阅页和来源清单。保留此前已评审的版本供比较。
