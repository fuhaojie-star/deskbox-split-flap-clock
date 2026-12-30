# 时光盒子 · 机场翻牌钟（DeskBox 自定义小组件）

磨砂黑翻牌 + 白色油漆字的 Solari 机场翻页钟，为 [DeskBox](https://deskbox.fun) 打造。点击日期牌整排翻牌，在公历与农历干支之间切换；底色铺满窗口，随格子大小等比缩放。

![公历页](screenshots/widget_solar.png)
![农历页](screenshots/widget_lunar.png)
![翻牌动图](screenshots/demo_flip.gif)

## 功能

- **机场翻牌钟**：6 位时钟（时/分/秒），每位数字有专属翻牌动画（90 种数字跳变全部烘焙成 GIF，进位如 `59→00` 不会出现假数字），配机械翻牌音效
- **日期牌**：14 格小牌显示 `YYYY-MM-DD 星期X`；点击任意位置整排翻牌，切换为农历干支 `丙午庚子己卯 十一月廿三`
- **农历算法**：内置 Meeus 新月 / 节气计算、农历置闰、干支纪年/月/日，纯脚本本地计算，不联网
- **自适应缩放**：读取 `ctx.env.windowWidth / windowHeight` 动态计算 Grid 轨道，拖动格子大小时整体等比缩放
- **设置项**：24/12 小时制、显示秒、显示日期牌、翻牌音效开关、发声时机（每秒/10 秒/30 秒/每分钟/…）、音量
- **纯本地**：只使用 Image / Grid / 脚本 / 本地音效，不联网、不申请任何权限、不读写用户文件

## 兼容性

- 需要 DeskBox **1.6.3 及以上**（使用了 `script.visualTick` 动画 tick，`minAppVersion: 1.6.3`）
- 在 Windows 11 + DeskBox 1.6.5 上开发与测试
- 显示类小组件（桌面默认 Overlay 标题栏模式）下底色铺满整窗

## 安装

> 说明：DeskBox 当前版本的 `.dbxwidget` 分享包 / 工坊打包只携带 `manifest.json`、`logic.js`、`locales/*.json`，**不包含二进制图片素材**；本组件的牌面、翻牌 GIF、音效都在 `flap/` 与两个 `.wav` 文件里，所以需要手动补一次素材。

1. 在 DeskBox 工坊里导入本仓库的 `manifest.json`（或使用 CLI：`DeskBox.exe widget create --file manifest.json` 后按提示确认），生成组件；
2. 打开 `%LOCALAPPDATA%\DeskBox\data\custom-widgets\`，找到新建的组件目录（目录名是 GUID，里面能看到刚导入的 `manifest.json`）；
3. 把本仓库的 `flap/` 文件夹、`flap.wav`、`airport_cascade.wav` 复制进该目录（与 `manifest.json` 同级）；
4. 重启 DeskBox（或在组件列表里把「时光盒子」关掉再启用）。

## 文件结构

```
manifest.json          组件清单（schema 1，纯声明式元素 + 动态 Grid 轨道）
logic.js               脚本：时钟、翻牌状态机、农历/干支、缩放布局（QuickJS 沙盒）
flap/                  烘焙素材（共 299 个文件）
  board.png            全幅底板渐变
  tile0..9.png         静止牌面
  tXYa/b.gif           全部 90 种数字跳变 × 2 变体（强制重播）
  roll00..13a/b.gif    日期整排翻牌（透明末帧）
  uXXXX.png            日期字符小牌（按 Unicode 码点烘焙）
  colon.png            冒号
flap.wav               单牌翻动音效
airport_cascade.wav    机场连翻音效
screenshots/           截图与演示动图
```

## 技术要点（给想参考的开发者）

- 所有元素都是 `Image` + 动态 `Grid` 轨道（`columns/rows` 由 `${$computed.*}` 提供），不写死宽高，所以能随窗口缩放；`Image` 需显式 `stretch: fill`、`minHeight: 0`、`maxHeight: 4000` 才不被宿主默认尺寸限制
- 翻牌用预渲染 GIF：每帧自包含（底层新牌面 + 下落的翻页），`a/b` 两个变体保证连续同一跳变也能重播
- 日期翻牌遮罩由 `visualTick: true` + `tickIntervalMs: 100` 驱动，翻完 ≤0.1s 收起；`apply()` 带画面指纹，空闲 tick 直接返回
- 农历/干支按天缓存；`ctx.state` 只存少量持久状态（当前页面、显示数字、翻牌源），`ctx.computed` 存全部派生显示值
- 脚本无法访问系统或网络，纯本地计算

## 已知限制

- 窗口宽高比偏离 2.43:1 时，等比缩放会在一侧留出少量底色
- 布局按桌面 Overlay 标题栏模式（显示类小组件默认）全窗计算；若在设置里把显示类标题栏改为「标准/紧凑」模式，底板会超出内容区被裁切

## 许可

- 本仓库代码与素材以 **MIT License** 开源（见 [LICENSE](LICENSE)）。
- 本组件是独立的自定义小组件（`.dbxwidget`），依据 DeskBox 的 `LICENSING.md` 明确豁免主程序 GPL 传染约束。DeskBox 名称与官方 `deskbox.fun` 端点归原作者所有。
