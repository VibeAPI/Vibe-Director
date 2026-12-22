<img src="assets/icon.png" alt="Vibe Director" width="80" />

# Vibe审片导演台 · Vibe Director

在 CodexHost 里打开本地视频，标记「哪一帧、哪一段、怎么改」，再把带时间码的清单交给剪辑师。

[下载正式版](https://github.com/VibeAPI/Vibe-Director/releases/latest) · [截图](assets/preview.jpg) · [可选分镜工具](companion/README.md)

![本地视频审片：片段标记、意见列表与解决状态](assets/preview.jpg)

## 开始审片

1. 在 Releases 的 Assets 中下载 `vibe-director-vX.Y.Z.zip`。不要选 GitHub 自动生成的 Source code。
2. 在 CodexHost 插件中心选择「导入插件」，选择 ZIP 并启用。打开「Vibe审片导演台」。
3. 选择浏览器支持的本地视频，先选择正确帧率（默认 30 fps）。暂停后写一条意见，或先设起止点标记整个片段。保存首条意见后帧率锁定。
4. 点击意见的时间码回看，在「待处理」和「已解决」间筛选。导出 Markdown 给剪辑师，或导出 JSON 供其他工具处理。

| 操作 | 快捷键 |
| --- | --- |
| 播放 / 暂停 | 空格 |
| 前后移动一个帧间隔 | ← / → |
| 标记片段起止 | I / O |
| 在意见框保存 | ⌘ / Ctrl + Enter |

点击播放器区域后使用快捷键。支持 24、25、30、50、60 fps 的恒定帧率时间码；依赖客户端的视频解码与定位能力，非线编级精确寻帧。JSON 的 `start` 和 `end` 从 0 开始、包含尾帧。

## 数据在哪里

发行 ZIP 为纯前端独立页，无需 npm、API Key、Python 服务或模型。视频用浏览器对象 URL 播放，不上传也不写回。批注以文件名、字节数和修改时间组合识别，在当前客户端的 localStorage 中保存；文件改名、重新编码、更换浏览器或清理站点数据可能导致无法找回。多人审片或归档请导出清单。切换前记得保存草稿。

## 与本地工作室版的区别

0.4 的公开插件不需要私人项目，直接进入通用视频审片页。它沿用 `vibe-director` ID，导入会替换早期 0.3 的本机启动入口。需要原有结构树、分镜重绘、SQLite 修订和只读 MCP 的用户继续使用独立启动器；这些属于 [companion](companion/README.md)，不打入市场 ZIP。原项目文件不在本仓库。

## 构建与发布

在仓库根目录运行 `python3 tools/package.py`（Python 3.9+）。输出为 `dist/` 下的唯一插件 ZIP、图标、截图及 SHA-256。插件显示名称、作者、分类和双语描述见 [manifest.json](manifest.json)。更新时递增版本号，并推送同名 `vX.Y.Z` 标签触发发布工作流。市场首发见 [官方扩展索引指南](https://github.com/BytePioneer-AI/codexhost-extensions-registry#投稿上架)。

## English

Review local video in a CodexHost page. Set the frame rate, use I/O to mark a range and attach notes, jump back to the edit, resolve items and export Markdown or JSON. Download the plugin ZIP from Releases and import it in CodexHost. Video stays on the device; notes are local to the current client. The optional storyboard companion is distributed as source only.
