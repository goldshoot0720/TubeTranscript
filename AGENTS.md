# TubeTranscript

## 桌面版不要背景視窗

- 啟動時只顯示字幕工作室。字幕服務、下載、轉檔、Whisper 和 Codex 子程序都要在背景執行，不能開啟或留下終端機視窗。進度與錯誤顯示在工作室內。使用者主動登入時可開啟瀏覽器。
- macOS 執行 `./desktop/build-macos.sh`，以 `ditto` 複製完整的 `dist/TubeTranscript.app` 到桌面。即使使用者說「複製單一執行檔至桌面」，也只交付一個 `TubeTranscript.app` 圖示。
- `dist/TubeTranscript` 與 `-standalone.zip` 是命令列版本。從 Finder 雙擊裸執行檔會開啟終端機。從 GitHub Releases 安裝桌面版時，請用 `-macos-arm64.zip` 一般版。
- Windows 保留 `WinExe` 與無視窗的子程序啟動方式。交付前從桌面入口驗證啟動與結束，確認沒有額外的主控台視窗。
