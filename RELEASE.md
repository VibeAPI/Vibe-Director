**Vibe Director · Vibe Coding 视频生成与评审**

从 Assets 下载 `vibe-director-v0.5.0.zip`，在插件中心导入。独立浏览器模式请使用源代码中的 `index.html`，详见 README。

- 关联分镜 JSON 和含 `@vibe-shot` 注释的 Python / JS / TS 源码，查看批注对应的文件和位置。
- 已保存的待处理意见可预览并确认发送给选定的 CodexHost 会话。发送会启动新一轮；宿主接收并不表示已修改。没有自动发送。
- IndexedDB 存储客户端批注及镜头映射；SQLite 记录回传状态和去重摘要。可配置静默、轻提醒、强提醒。
- 发行包新增 Node 后端，使用 CodexHost CLI 列出会话及发送已确认的回执。视频与源码文件不上传。macOS 现有分镜服务保持可用。
- 许可：MITNC-1.0（MIT + NO CLAUDE），见 LICENSE。
