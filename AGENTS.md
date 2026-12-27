# Ancient Wilds 项目说明

## 项目与阶段

- 本项目是独立的单人 HD-2D 动作冒险实验。当前工作只在本仓库内进行。
- 先读 `docs/development-plan.md` 和 `docs/acceptance-criteria.md`，再选择已获授权的阶段。
- G0、G1 已完成工具检查和设计。G2 卡通方向、G3 原画、第二版动作及穿岩庭场景已由用户确认。
- G4 使用已确认资产实现浏览器实时战斗。G5 的人工试玩和性能验收需单独记录。
- 以 `docs/development-plan.md` 和 `docs/acceptance-criteria.md` 中的阶段与验收条件为准。
- 保留已定稿原画和动作。修改时保留旧版来源、处理记录和验证结果，新文件需要重新评审。
- 不修改其他本地项目。

## 工程规则

- 保留用户已有改动。手工编辑使用 `apply_patch`，文本使用 UTF-8 和 LF。
- 战斗逻辑与渲染分离。伤害、碰撞、攻击时序和状态转换由逻辑层决定。
- 先为明确行为编写测试。修复缺陷时先建立回归测试。不得删除测试或放宽断言来获得通过。
- 单个代码文件不超过 600 行，单个函数不超过 120 行。按职责拆分，避免只使用一次的简单辅助函数。
- 所有资产记录来源、生成路线、输入与输出摘要、许可证状态和处理步骤。原始、中间和运行时资产分别保存。
- 不调用产生额外费用的 API。优先使用宿主图像工具。缺失能力如实记录。
- 使用固定的 Forge 版本和完整提交标识。处理步骤保留为可重复执行的脚本。

## 目录与资产

- `references/` 保存参考来源。用户提供的参考原图仅保存在本地，公开快照只保留来源元数据。
- `assets/source/` 保存原画和姿势图。 `assets/intermediate/` 保存处理过程产物。 `assets/runtime/` 保存运行资源。
- `assets/provenance.json` 和 `assets/motion-provenance.json` 记录来源、摘要和许可。运行资源需与定稿版本一致。
- `scripts/` 保存可重复执行的构建和检查脚本。 `tests/` 保存自动化测试。 `experiments/` 和 `evidence/` 保存实验与验证结果。
- `src/` 保存浏览器游戏。战斗逻辑、输入、场景渲染和界面分别维护。

## 场景构建与测试

G3 场景脚本完成后，在项目根目录用 Blender 后台构建。将 `PATH.blend` 换成新的输出路径。

```sh
blender -b -P scripts/garden/render.py -- build --output PATH.blend
```

在项目根目录运行适用检查。浏览器检查使用无头模式。

```sh
.venv/bin/python -m unittest discover -s tests -v
node --test tests/*.test.mjs
node scripts/check_motion_review.mjs
```

在项目根目录启动本地服务器，再打开浏览器中的 `http://127.0.0.1:4173/src/`。

```sh
python3 -m http.server 4173 --bind 127.0.0.1
```

浏览器检查使用后台无头模式。人工试玩单独记录预警、闪避和战斗体验。

## 公开快照

- 用户已授权公开仓库 `bruceblink/ancient-wilds`。只允许显式导出并检查隐私过滤后的快照后发布。
- 本地完整 Git 历史、参考原图和含本机路径的检查记录不得上传。公开快照不得带本地 Git 历史。
- 通过 `scripts/export_public.py` 从已提交的 HEAD 导出到 `.tools/` 下的新目录。导出脚本保留参考来源元数据，排除原图和指定的本地检查记录。
- 发布前检查导出内容和凭据扫描结果。GitHub 操作优先使用已认证的 `gh` CLI。其他远端操作仍需用户授权。

## 验证与交付

- 根据风险运行验证。前端测试在后台无头执行，不操作用户桌面。
- 区分自动化测试、视觉检查和人工试玩。未执行项标为未验证。
- 记录变更范围、验证命令、结果、未完成项和风险。提交和推送遵循当前用户指令。
