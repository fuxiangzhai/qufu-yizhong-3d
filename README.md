# 重返曲阜一中 · Qufu Yizhong 3D

[打开校园漫游](https://fuxiangzhai.github.io/qufu-yizhong-3d/) · [部署状态](https://github.com/fuxiangzhai/qufu-yizhong-3d/actions/workflows/pages.yml)

那些走过无数次的路，终于可以再走一遍。

![斜阳下的明德广场，Blender 渲染](public/art/front-sm.webp)

这是一个以山东省曲阜市第一中学春秋西路校区为主题的个人项目，与校方无隶属关系。校园影像来自不同时期，建筑尺寸、室内陈设和周边街区的布局含有推测。

## 参观校园

点击「进入漫游」，从明德广场走上石桥。想从空中看教学楼和操场，可以选「空中俯瞰」绕校园旋转。进入校园后切到「自由相机」（窄屏下显示「相机」），就能快速飞行、自行控制高度。漫游需要支持 WebGL 2 的浏览器。

「前往地点」提供 **21 个步行起点**和 **5 个自由相机机位**。想看看教室、圆餐厅和宿舍的内部，可以直接选择对应机位。另两个机位位于车棚和南门。切回步行时会落在附近的可行走区域。如果附近没有落脚点，就会回到步行起点。教室与寝室只复建了部分空间，陈设按场景需要设计。

| 操作 | 电脑 | 触屏 |
| --- | --- | --- |
| 步行 | WASD 或方向键移动，按住 Shift 快走，空格跳跃 | 左下摇杆移动，点跳跃按钮 |
| 自由相机 | WASD 或方向键水平移动，E 或空格上升，Q 下降，按住 Shift 加速 | 摇杆水平移动，按住上升或下降按钮 |
| 步行或飞行时环顾 | 点击场景后移动鼠标，Esc 释放鼠标，也可直接拖动 | 滑动画面 |
| 俯瞰或观看秋运会 | 拖动旋转，滚轮缩放，右键拖动平移 | 单指旋转，双指缩放或平移 |
| 回到初始视角 | 点击右上角复位按钮 | 轻触复位按钮 |

- 点击季节按钮可在**有叶季和落叶季**之间切换。两季共用地形、楼体和交通，部分树木会换成落叶后的枝干。
- 首页的**「秋运会开幕式」**和漫游中的「秋运会」都能带你到田径场上空。场景参考了 2024 年的开幕式，人物由程序生成，人数和座次为估计值。
- **首页图集**的六张图均由 Blender 离线渲染。点击缩略图、按方向键或滑动换图，点击景点名查看大图。

## 本地运行

使用 Node.js 24 和 npm。仓库内已包含浏览所需的模型、贴图、字体和图集。

```sh
npm ci
npm run dev
```

按终端显示的地址打开，默认路径为 `/qufu-yizhong-3d/`。运行 `npm test` 检查模型解码、网格索引、季节资源和步行区域。运行 `npm run build` 完成 TypeScript 检查和 Vite 构建，再用 `npm run preview` 预览发布版。

## 从 Blender 到浏览器

- [导出脚本](tools/extract.py) 取 V68 主工程第 98 帧，保留日常南门和这一刻的道路车辆。车辆位置固定。网页导出读取已保存的场景，不依赖整部影片渲染完成。
- [模型转换](tools/prepare.py) 以 V68 为两季共同的校园主体，部分落叶树使用 V48 冬季工程的枝干。秋运会沿用 V47 的附加场景。
- [校园加载器](src/campus.ts) 在进入漫游时请求模型，按视点加载附近的窗框、题字和栏杆等细节。树木和车辆复用网格。网页的[实时材质](src/light.ts)、反射和光照与首页的离线渲染有差别。
- [漫游控制](src/explorer.ts) 使用[机位和地面高度数据](src/stage.ts)。Blender 米制坐标 `(x, y, z)` 在网页中对应 `(x, z, -y)`。步行按地面、台阶和桥面高度移动，细窄构件和上下重叠的通道可能存在碰撞偏差。
- [GLB 打包器](tools/pack.mjs) 使用 `EXT_meshopt_compression`。网格在 `_SURFACE` 中保存颜色和材质编号，由网页着色器显示。通用查看器单独打开分块时会缺少材质、实例和光影。

## 重新导出模型

仅更新模型时需要这一步。原始工程和参考照片留在创作端。转换脚本依赖工程里的对象名、图层和坐标，更新工程结构后请一并核对转换规则与测试。

先执行 `npm ci`。在 macOS 或 Linux 上准备 Blender 5.3、C++17 编译器和装有 NumPy 与 Pillow 的 Python 3。将包含 `scene.blend`、`winter.blend` 和 `meet.blend` 的目录传入[转换脚本](tools/rebuild.sh)。

```sh
tools/rebuild.sh /path/to/campus
npm run build
```

可用环境变量 `BLENDER`、`CXX`、`PYTHON` 指定工具路径。脚本只读提取三份工程，在 `.checks/v68/` 生成中间数据，更新 `public/models/v68/` 中的网页资源并运行测试。

首页图集可独立更新。安装 `cwebp`，准备保留了 `tmp/renders/` 和 `tmp/frames60/` 原始 PNG 的 V68 项目目录，再运行 [tools/gallery.sh](tools/gallery.sh) 生成原尺寸图、小图和缩略图。

```sh
tools/gallery.sh /path/to/campus
```

## 发布与署名

[GitHub Actions](.github/workflows/pages.yml) 在主分支完成测试和构建后将 `dist/` 发布到 GitHub Pages。拉取请求只执行检查和构建。

页面使用 Three.js、TypeScript 和 Vite。标题使用 Ma Shan Zheng 的部分原始 WOFF2 字体分包，来自 @fontsource/ma-shan-zheng 6.0.0，遵循 [SIL Open Font License 1.1](public/fonts/OFL.txt)。

地图数据 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)。春秋西路和周边街道的[道路要素、拟合表及调整后的路线坐标](data/README.md)按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。

外围地形参考 [Copernicus DEM GLO-90](https://doi.org/10.5270/ESA-c5d3d65)，用于估计远景起伏。详见[数据来源和许可](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM)。

> produced using Copernicus WorldDEM™-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved
>
> The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM™-90
