# 可选的本地分镜工具（源码）

这里保留了独立 macOS 分镜服务、结构树与版本库、绘制追踪和只读 MCP 的项目适配层。它不是通用视频审片 ZIP 的运行依赖，不随扩展启动。需要已有的、可信的结构化故事板项目，不会从普通视频自动识别图层。

`VIBE_PROJECT` 指向包含以下文件的本地项目目录：

- `storyboard.json`：项目模板，含 `title`, `version`, `base`（唯一基线摘要），`frames`, `movieHash`（SHA-256），`chapters`（含 `title`），`shots`。
- `boards/01.jpg` 等编号画格，`movie.mp4` 为带参考音轨的 30 fps 故事板。每镜须包含 `uid, no, ch, chapter, title, date, kind, who, words, action, sound, art, time, start, end, length, sourceLine, imageHash, nodes`。`no` 与 `ch` 从 1 起，`start/end` 为从零起且含尾帧的帧号，`length` 单位秒。`nodes` 是非空数组，每个对象包含 `id, kind, label, original, box, line, function, source`，坐标为 1280 × 720 的 `[left,top,right,bottom]`。

配置后在本目录运行 `python3 -B director.py --open`。默认在 127.0.0.1:4878 提供服务，数据写入 `~/Library/Application Support/VibeDirectorCompanion`。将 MCP 客户端的 stdio 指令设为同一 Python 和 `-B /绝对路径/mcp.py`，使用同一项目环境变量；`storyboard_get` 只按版本和镜号读取已保存内容。

要从改动的节点重绘，需要额外提供**自己信任的 Python 代码**。`VIBE_RENDERER` 指向具备 `painter.py` 和原绘制源码快照 `v7-source.txt` 的适配目录（需 CPython 3.12、Pillow 及适配器的依赖），`VIBE_ASSETS` 指向素材根目录，`VIBE_FFMPEG` 指向 FFmpeg。追踪器依照 `story/draw.py` 的 `text`、`badge`、`put` 约定记录实际调用和位置。项目的私有脚本、故事板、地图、字体、音视频和数据库均不随源码提供。仅配置项目数据时可查看、编辑制作说明和保存修订，无法重绘或导出改动后的画格。
