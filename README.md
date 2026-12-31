<img src="assets/icon.png" alt="Vibe Director" width="80" />

# Vibe审片导演台 · Vibe Director

为 Vibe Coding 视频生成设计的本地审片工具。把画面批注关联到源文件和镜头，再将带时间码的修改清单交给剪辑师或 AI Agent。

[源码可用 · MITNC-1.0](LICENSE)

[下载正式版](https://github.com/VibeAPI/Vibe-Director/releases/latest) · [审片示例](#审片示例) · [开始使用](#开始审片) · [可选分镜工具](companion/README.md)

## 《季汉·三造大汉》逐镜审片

打开第一期 V7 分镜包，在右侧 91 个镜头中选中第 2 镜「白衣渡江」。对着预览图核对台词、动作和音效，点击「查看制作源码」可定位到分镜源文件。

![第 2 镜白衣渡江，右侧对照分镜剧本与时间码](assets/preview.jpg)

绑定同版成片，跳到第 67 镜「火起」。把批注范围设为「本镜头」，写下「火光亮起后多留 8 帧，让观众看清粮船的吃水线，再切到下一镜。」保存后，点击意见上的时间码就能回到这一段。

![第 67 镜火起，时间线标记与审片意见](assets/review.jpg)

以上为本地审片界面实拍，批注为演示内容。插件包仅含截图，视频与分镜包未随附。

## 0.8.1 · AI 工作流，按需选择

**剧本编导（可选）**：插件中心导入并启用发行版后，打开「AI 工作流 → 剧本编导 Skill」。选「下载 ZIP ↓」只保存 `story-continuity.zip`，解压后得到完整技能目录；选「安装编导」则直接离线安装到当前用户的 `skills/story-continuity`，新会话可用 `$story-continuity` 编排剧本、分镜、伏笔和双时间线。无需先配置 MCP。若同名目录已存在，不覆盖也不接管；插件仅允许移除自己安装且未被修改的编导文件。卸载插件前如有需要请单独点「移除编导」。

**视频制作与审片（可选）**

导入发行版 ZIP 并启用，在「AI 工作流」点「安装并启用」。本机需要 Node.js 22+ 和 Codex CLI，校验成片还需要 ffprobe。配置仅写当前用户的 `vibe-video-delivery` Skill、Vibe 运行文件并用 `codex mcp add` 注册 `vibe_director`。导入 ZIP 本身不会修改全局约定。新开会话后即可请求“给我审片”或“查看成片第 12 镜”。要卸载，请先在同一面板移除配置，再卸载插件。自定义的同名文件不会被强制覆盖。

- `vibe_create_project(root, timeline, output)` 读取项目内的清单与来源行号，将可选图片嵌入新包。路径使用绝对路径，清单内引用相对项目根；先创建输出目录。`vibe_validate_project(file, video?)` 检查帧区间及可选成片的流元数据。
- `vibe_open_review(file, shot?)` 和 `vibe_open_video(file, video, shot?)` 在本机浏览器打开相同的 Vibe 界面，镜号从 1 开始。地址仅在工具进程运行时有效，闲置四小时后失效。浏览器页没有宿主的会话回传功能。
- `vibe_get_shot(file, shot)` 返回剧本和打包时的源码摘录。`vibe_get_feedback(file)` 读取插件与 MCP 审片页在当前 Codex 用户目录 `vibe-director/reviews` 共享的项目批注。同一项目版本应使用相同时间线。初次打开旧包可选择迁移旧客户端记录。纯视频及手动启动的静态网页仍使用浏览器独立存储。

## 0.6 · 源码优先逐镜审片

点击 **打开分镜包** 或拖入 `*.vibe.json`，不用先打开 MP4。分镜模式显示内嵌静帧（可选）、剧本、动作、声音与文件行号摘录，并不实时执行代码。用「分镜剧本」选镜，Shift + ← / → 切镜；默认按本镜头批注，可改为单帧、本章或自选段。点击「绑定成片」按相同时间轴继续，绑定时检查时长；同长度不能证明是同一剪辑，请另核对版本与帧率。旧的纯视频意见与分镜包意见各自保存。

在 [制作交付 Skill](skills/vibe-video-delivery/SKILL.md) 中查看 `vibe/1` 格式与校验打包命令。包仅含预览和定位快照，不含完整源码和成片；源码修改后请重新生成新版本。不得嵌入敏感文件。下文为兼容的 0.5 纯视频模式示例。

## 审片示例

用 12 秒的《日落航线》走一遍审片流程：确定旁白从哪里开始，再检查结尾是否切得太快。以下是 v0.5.0 的实际界面截图，使用示例视频和演示会话，回传演示停在发送前。

### 1. 给一段画面写意见

打开 `日落航线.mp4`，选 **30 fps**，点击「关联源码」并选择 [`scene.ts`](#源码关联)。先在 `00:00:01:12` 暂停，记下片名淡入的意见并保存。再点击播放器，在 `00:00:03:08` 按 **I**，到 `00:00:05:22` 按 **O**。确认时间轴下方显示 `scene.ts:1 · 船帆入画`，在右侧写下意见并点击「保存意见」。

> 保留这一段水面的反光，旁白从这里开始。

![在船帆入画镜头标记第 98 至 172 帧，右侧填写旁白起点意见](docs/screenshots/range.jpg)

### 2. 从待处理意见跳回原画面

在 `00:00:08:16` 暂停，直接保存一条单帧意见：「画面多停半秒，等海浪声落下再切黑。」

将开场的片名意见标为已解决，筛选「待处理」，3 条意见中只显示剩下的 2 条。点击收尾意见的时间码，播放器跳回第 256 帧，时间轴下方显示 `scene.ts:2 · 收尾`。

![筛选后显示两条待处理意见，点击收尾时间码回到对应帧和源码第 2 行](docs/screenshots/revisit.jpg)

### 3. 核对回传给 Agent 的内容

在 CodexHost 插件中点击「回传意见」，选择目标会话。向下滚动预览，可以看到旁白意见对应的第 98–172 帧、原文和 `scene.ts:1`。已解决的片名意见不会发送。核对后点击「确认发送」，无需复制粘贴。独立浏览器版可用「导出清单」或「JSON」交付意见。

![回传预览显示两条待处理意见，展开的正文包含旁白时间码、帧范围和镜头来源](docs/screenshots/feedback.png)

## 开始审片

**独立使用**：下载仓库源码，在项目根目录运行 `python3 -m http.server 8090 --bind 127.0.0.1`，用浏览器访问 `http://127.0.0.1:8090`。支持本地审片、源码标记、通知及导出。直接回传需使用下面的插件模式。

**CodexHost 插件**：

1. 在 Releases 的 Assets 中下载 `vibe-director-vX.Y.Z.zip`。不要选 GitHub 自动生成的 Source code。
2. 在 CodexHost 插件中心选择「导入插件」，选择 ZIP 并启用。打开「Vibe审片导演台」。
3. 选择浏览器支持的本地视频，先选择正确帧率（默认 30 fps）。暂停后写一条意见，或先设起止点标记整个片段。保存首条意见或关联源码后帧率锁定。
4. 点击意见的时间码回看，在「待处理」和「已解决」间筛选。导出 Markdown 给剪辑师，或导出 JSON 供其他工具处理。

| 操作 | 快捷键 |
| --- | --- |
| 播放 / 暂停 | 空格 |
| 前后移动一个帧间隔 | ← / → |
| 标记片段起止 | I / O |
| 在意见框保存 | ⌘ / Ctrl + Enter |

点击播放器区域后使用快捷键。支持 24、25、30、50、60 fps 的恒定帧率时间码；依赖客户端的视频解码与定位能力，非线编级精确寻帧。JSON 的 `start` 和 `end` 从 0 开始、包含尾帧。

## 源码关联

点击「关联源码」，选择分镜 JSON 或含镜头注释的 `.py`、`.js`、`.jsx`、`.ts`、`.tsx` 文件（上限 4 MB）。要复现上图的镜头定位，把下面两行保存为 `scene.ts`，配合一段 12 秒、30 fps 的视频使用：

```ts
// @vibe-shot 0-180 船帆入画
// @vibe-shot 181-359 收尾
```

Python 用 `# @vibe-shot 0-180 船帆入画`。也可以用 `{"shots":[{"start":0,"end":180,"title":"船帆入画"}]}`。起止均含，帧从零开始。批注跨镜时保留所有相交位置。导入只读这些标记和结构化数据，不执行脚本、反编译 MP4 或推断未标记的动画。请使用与当前成片同版的源文件。

## 回传评审意见

在插件中保存意见 →「回传意见」→ 选目标会话 → 核对正文 →「确认发送」。只发送当前视频**所有待处理**的已保存意见，包含文件名、时间码、帧区间及已关联的镜头标题与来源位置，不受列表筛选影响。原视频和源码文件不传输。预览时正文送至所连 CodexHost 后端；确认后 `thread send` 在所选会话启动新一轮，内容可能进入模型上下文。默认请 Agent 先回复修改计划。

- 插件列出最近 100 个本地会话，按标题、工作区名和编号末尾区分。发送预览两分钟内有效。不会中断正在执行的任务，也不会自动排队。
- 宿主已接收只表示投递被接受，不表示已修改或已解决。明确拒收可重新预览再发。超时、结果不明或同一回执已送达时不重复发送，请先核对原会话。修改后重新打开新版影片检查，再手动标记已解决。
- 通知强度按客户端保存：静默仅更新状态，轻提醒短暂显示横幅，强提醒保留横幅直至确认或下一次提示，并尝试播放提示音（取决于客户端音频权限）。仅在审片页面内生效。

## 数据在哪里

- 视频仅使用客户端的对象 URL 播放。批注和镜头索引使用当前客户端的 IndexedDB，首次重新打开同一视频时读取 0.4 的 localStorage 记录。按文件名、大小、修改时间区分素材。清理浏览器数据或更换客户端时请先导出清单。
- 扩展后端在 `ctx.dataDir/receipts.sqlite3` 保存目标会话 ID、摘要、时间及状态，不保存回传正文。会话本身会保留发送的消息。
- 需要支持 `node:sqlite` 的宿主 Node 运行时和可访问的 CodexHost CLI。后端使用 `child_process.execFile` 固定调用 `thread list` 和 `thread send`，消息通过 stdin 传入。兼容 macOS 上已经启动的旧版本机分镜台：只检查本机服务状态，点击入口后通过 `/usr/bin/open` 打开本机页面。市场收录需要人工审核此能力。
- [可选分镜工具](companion/README.md) 的结构树、重绘、SQLite 修订和只读 MCP 独立于通用审片页，项目专用资产不在仓库内。

## 构建与发布

运行 `node --test tools/review.test.mjs`（Node 24）和 `python3 tools/package.py`（Python 3.9+）。`dist/` 下生成插件 ZIP、独立的 `story-continuity.zip`、图标、截图及 SHA-256。更新时递增 [manifest.json](manifest.json) 版本号，并推送对应 `vX.Y.Z` 标签。正式 Release 只上传当前版本的插件 ZIP、图标、两张截图和 SHA256SUMS.txt。独立编导 ZIP 仅用于校验插件内下载。市场投稿见 [官方扩展索引指南](https://github.com/BytePioneer-AI/codexhost-extensions-registry#投稿上架)。

## English

[See the review workflow in screenshots](#审片示例): mark a voice-over cue, revisit a note on the closing shot, and preview the two outstanding comments before sending.

Vibe Director is a source-available local review tool for Vibe Coding video generation. Link a storyboard JSON file or annotated Python, JS or TS source to a local video. Use I/O for ranges, click timecodes to revisit notes and export Markdown or JSON. In the CodexHost plugin, preview outstanding notes and confirm delivery to a selected thread. The video and source files stay on the client. Sending shares the listed metadata and feedback with the host and the selected agent. Browser notifications are in-page only.

## License

[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) · `LicenseRef-MITNC-1.0`. Source available under the [MITNC](https://github.com/the-shop/mitnc) terms, including the exclusions in Section 2. This is not the standard MIT license or a non-commercial-only license.
