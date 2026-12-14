**Windows x64** 請下載 `TubeTranscript.exe`，雙擊即可開啟桌面工作室。輸入 AssemblyAI API Key 後按「永久記住」，下次啟動會從 Windows 認證管理員自動帶入。

**Apple Silicon Mac** 可選擇其中一個 ZIP。

- **從桌面雙擊開啟**，請下載檔名以 `-macos-arm64.zip` 結尾的一般版。解壓縮後，將 `TubeTranscript.app` 拖到桌面，雙擊圖示即可直接進入字幕工作室。
- **從終端機執行**，請下載 `-standalone.zip`。解壓縮後執行 `./TubeTranscript`，首次啟動會將內建 App 展開到使用者快取。從 Finder 雙擊這個執行檔也會開啟「終端機」。

產生新字幕需要 `yt-dlp`、`ffmpeg` 及 AssemblyAI API Key。已完成的字幕可以直接從「最近紀錄」開啟。發行檔採用 ad hoc 簽章，尚未經 Apple 公證。

**選用的校正工具** 需另行安裝。音訊複核需要 `whisper-cli` 與多語版 GGML 模型。中文潤色需要 OpenAI Codex CLI 與 ChatGPT 登入。詳見[本機校正與潤色設定](https://github.com/goldshoot0720/TubeTranscript#本機校正與潤色)。
