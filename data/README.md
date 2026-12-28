# 春秋西路和周边街道

地图数据 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)。本目录的道路要素、拟合参数和调整后的路线按 [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。可以点击下表的 JSON 文件，再点 GitHub 的 **Download raw file** 下载。

| 数据文件 | 内容 |
| --- | --- |
| [geo60_osm.json](geo60_osm.json) | 春秋西路、弘毅路及周边道路的 OSM 要素 |
| [geo60_infill_osm.json](geo60_infill_osm.json) | 街区支路的 OSM 要素，部分道路与第一份表重合 |
| [geo60_street.json](geo60_street.json) | 春秋西路两条单向线的插值样本和拟合结果 |
| [geo60_routes.json](geo60_routes.json) | 模型中与 OSM 道路对应的六条校外支路，包含调整后的中心线、路宽和对照范围 |

这些文件沿用 V60 的地理数据，供 V68 校园场景使用。两份 OSM 表来自同一次公开地图请求，仅保留道路要素。表内 `api` 和 `sha256` 对应该次请求和原始响应。各要素以 OSM way 编号为键，保留了采集时的版本和最后编辑日期。在线地图可能已有更新。合并两表时用 way 编号去重。

## 如何读坐标

各表以校门中轴附近为原点。坐标 `xy_metres` 按东、北排列，单位为米。将经纬度分别减去 `origin_lonlat` 中对应的原点经纬度，再乘以 `metres_per_degree` 中对应的系数，可近似得到模型坐标。

- 沿**春秋西路**每隔 5 米取一个东向坐标，对 [东行线](https://www.openstreetmap.org/way/1194221051) 和 [西行线](https://www.openstreetmap.org/way/343791092) 分别做线性插值。对两线纵坐标的均值做最小二乘拟合，得到 `y = a x + b`。系数依次存放在 `y_eq_ax_plus_b`。抽样行的四列依次为东向坐标、东行线北向坐标、西行线北向坐标和两线的北向均值。
- 部分**校外支路**经过平移或改线，以绕开模型里的楼体。路线表沿用对应的 OSM way 编号。`comparison_bounds_m` 依次为对照区的西、南、东、北边界。模型折线可延伸到对照区以外，`model_width_m` 表示建模时采用的路宽。

建模坐标、道路衔接和宽度含有估计，仅供查看模型的制作依据，请勿用于导航或测绘。
