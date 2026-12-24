**Vibe Director 0.8.0 · 可选剧本编导 Skill**

下载 `vibe-director-v0.8.0.zip` 导入 CodexHost 插件中心。只需要编导 Skill 可单独下载 `story-continuity.zip`，该文件不是插件安装包。在「AI 工作流」选择需要的工具。视频配置需要 Node.js 22+、Codex CLI；MP4 校验使用 ffprobe。

- 新增「剧本编导 Skill」：可只下载 ZIP，或离线安装后在新会话中调用 `$story-continuity`。支持因果审稿、伏笔、蒙太奇与多线叙事。
- 与视频工具独立，不自动安装，不覆盖或移除用户已有的编导目录。
- 发行包内置视频交付 Skill 与六项 MCP 工具，支持创建分镜包、校验、定位、读取意见和打开分镜或成片。
- 先打开 `.vibe.json`，再绑定同版视频；支持单帧、本镜头、本章和自选段。
- 插件与 MCP 审片页按项目和版本共享本地意见。回传会话仍需预览确认。静态页面和纯视频意见仍独立保存。
- 移除插件前可从「AI 工作流」移除配置，保留审片记录。

许可：MITNC-1.0，见 LICENSE。
