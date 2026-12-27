# 重返曲阜一中 · Qufu Yizhong 3D

[打开校园漫游](https://fuxiangzhai.github.io/qufu-yizhong-3d/) · [部署状态](https://github.com/fuxiangzhai/qufu-yizhong-3d/actions/workflows/pages.yml)

那些走过无数次的路，终于可以再走一遍。

![明德广场的 Blender 渲染](public/art/front-sm.webp)

这是一个以山东省曲阜市第一中学春秋西路校区为主题的个人项目，与校方无隶属关系。建筑尺度和部分细节含推测，页面仅供校园记忆与三维技术展示。

## 当前版本

- 首页收录 6 张由代码构建的 Blender 场景渲染图。点击景点名可看大图，点击缩略图、按方向键或滑动可换图。
- **进入漫游** 打开独立的简化广场。完整校园模型还在精修，当前 WebGL 场景仅用于体验步行、碰撞和视角控制。
- **空中俯瞰** 支持绕场景旋转和缩放，顶部按钮可复位或返回首页。
- 场景依赖按需加载。浏览器缺少 WebGL 2 时仍可浏览首页图集。

| 操作 | 电脑 | 触屏 |
| --- | --- | --- |
| 步行 | WASD 或方向键，按住 Shift 快走 | 左下摇杆 |
| 环顾 | 点击场景后移动鼠标，Esc 释放，也可按住拖动 | 在画面上滑动 |
| 俯瞰 | 拖动旋转，滚轮缩放 | 单指旋转，双指缩放 |

## 本地运行

使用 Node.js 24 和 npm。

```sh
npm ci
npm run dev
```

按终端显示的地址打开，默认路径为 `/qufu-yizhong-3d/`。执行 `npm test` 检查漫游边界、资源路径与配置。执行 `npm run build` 完成 TypeScript 检查和 Vite 构建，使用 `npm run preview` 验证发布版。

## 切换到正式校园模型

当前 [public/campus.json](public/campus.json) 的 `model` 为 `null`，加载 [src/preview.ts](src/preview.ts) 的示意场景。正式模型从 Blender 导出后，将面向浏览器的自包含 GLB 放进 `public/models/`，再替换配置。无需修改首页按钮和控制器。下面的坐标只用于说明配置格式。

```json
{
  "model": "models/campus.glb",
  "spawn": [0, 1.65, 29],
  "yaw": 0,
  "focus": [0, 2, -5],
  "orbit": [44, 55, 82],
  "bounds": [-43, -46, 43, 39],
  "obstacles": [[-8, -36, 8, -31]]
}
```

- 使用米制、Y 向上。Blender 在默认 glTF 轴转换下，原坐标 (x, y, z) 对应网页 (x, z, -y)。
- `spawn` 是起始眼位，`yaw` 用弧度表示，0 朝向 −Z。`focus` 和 `orbit` 分别是俯瞰目标和初始相机位置。
- `bounds` 和每个障碍物采用 `[minX, minZ, maxX, maxZ]`。碰撞半径 0.34 米。当前控制器在平面上行走，坡道、上下楼和不同地面高度需要后续接入地形检测。
- 加载器支持标准 GLB 和 Meshopt。首版只加载单个文件。全校资源上线前需分别验证纹理、实例化、可见面数和手机内存占用。使用 KTX2 或 Draco 前要增加相应解码器。
- 模型接入后应同步更新本页说明。放进 `public/` 的资源会公开发布，请只放可公开分发的网页资源。

## 发布与资源

仓库使用 [GitHub Actions](.github/workflows/pages.yml) 自动测试和构建，只有主分支可以将 `dist/` 发布到 GitHub Pages。拉取请求只执行检查和构建。

页面技术栈为 Three.js、TypeScript 和 Vite。标题使用 Ma Shan Zheng 的部分原始 WOFF2 字体分包，来自 @fontsource/ma-shan-zheng 6.0.0，遵循 [SIL Open Font License 1.1](public/fonts/OFL.txt)。首页图集为 Blender 渲染，不含实拍参考原图或 Blender 源工程。
