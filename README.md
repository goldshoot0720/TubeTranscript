# TubeTranscript

貼上 YouTube 網址，用 AssemblyAI 產生**中英／中日／中韓雙語動態字幕**：播放時原文逐字高亮、中文（黃色）同步顯示，並可匯出 SRT / ASS / VTT / TXT。

```
YouTube 網址 → yt-dlp 抽音訊 → AssemblyAI 轉錄（詞級時間戳）
            → 切句 → 整句翻譯 → 依時間分配 → 播放器 + 字幕檔
```

## macOS 桌面 App

從 [GitHub Releases](https://github.com/goldshoot0720/TubeTranscript/releases/latest) 下載檔名以 `-macos-arm64.zip` 結尾的一般版。解壓縮後，將 `TubeTranscript.app` 拖到桌面，雙擊圖示即可直接進入字幕工作室。桌面版採用 Avalonia，內含 .NET 與 Python 字幕服務。產生新字幕需要本機的 `yt-dlp`、`ffmpeg` 與 AssemblyAI API Key。如需下次自動帶入，按「永久記住」將金鑰保存在這台 Mac 的鑰匙圈，可隨時按「清除已儲存金鑰」。

在「新增轉錄」貼上連結、選擇語言並按「產生雙語字幕」。處理完成後會開啟播放器，可搜尋字幕、點選時間碼，或在上方選擇格式、語言並匯出。遇到 YouTube 錯誤 101 或 150 時，點「選取本機影音」，開啟同一剪輯版本的影片或音訊即可同步字幕。

桌面結果保存在 `~/Library/Application Support/TubeTranscript/jobs/`。從專案內啟動 App 時，會將網頁版最近完成的結果匯入「最近紀錄」，直接開啟即可。

從原始碼建置需要 .NET 10 SDK、Python 3.10 以上版本及 Xcode Command Line Tools。在專案根目錄執行：

```bash
./desktop/build-macos.sh
open dist/TubeTranscript.app
```

建置後可將 `dist/TubeTranscript.app` 複製到桌面。執行 `./desktop/package-macos.sh` 會另外產生命令列用的單一執行檔 `dist/TubeTranscript` 和兩個發行用 ZIP。從 Finder 雙擊這個命令列執行檔會開啟「終端機」。單檔版首次啟動會將內含的 App 展開至 `~/Library/Caches/TubeTranscript/Standalone/`。

推送與 `desktop/Mac/Info.plist` 版本相符的 Git 標籤（例如 `v1.0.1`）後，GitHub Actions 會建置 Apple Silicon 版並將兩個 ZIP 發布至 GitHub Releases。

## 網頁版快速開始

```bash
./run.sh
```

會自動開啟 <http://127.0.0.1:8765>。React 前端已隨專案建置，可直接啟動。若修改了 `web/` 原始碼，請執行 `npm --prefix web ci` 和 `npm --prefix web run build` 更新前端。

在 [TubeTranscript 線上工作室](https://tube-transcript-tau.vercel.app/) 可先填寫影片網址及語言，再按「帶入本機工作室」。本機服務需先執行 `./run.sh`，並在預設連接埠 8765 監聽。請在本機頁面確認金鑰後按「產生雙語字幕」。Vercel 從專案根目錄讀取 `vercel.json`，建置靜態網頁至 `public/`。

第一次使用需要：

1. 到 [AssemblyAI](https://www.assemblyai.com/dashboard/signup) 註冊，取得 API Key（有免費額度）。
2. 在本機安裝 `yt-dlp` 與 `ffmpeg`：

```bash
brew install yt-dlp ffmpeg
```

## 使用方式

1. 貼上 YouTube 網址（支援 `watch?v=`、`youtu.be`、`/shorts/`、直播存檔）。
2. 貼上 AssemblyAI API Key。按「永久記住」後，同一瀏覽器重開網頁會自動帶入；按「清除已儲存金鑰」即可移除。
3. 選擇來源語言（自動偵測／英文／日文／韓文）與中文字幕（繁／簡）。
4. 按「產生雙語字幕」。

處理完成後：

- **播放器**：YouTube 內嵌播放，原文逐字高亮，中文在下方同步顯示。可切換「雙語／原文／譯文」、調整字級與延遲（±1.5 秒）、全螢幕。
- **字幕列表**：點任一時間碼即可跳轉，可搜尋。
- **匯出**：SRT（雙語／原文／譯文）、ASS（雙語，含樣式，可直接進剪輯軟體）、VTT、TXT。
- **最近紀錄**：結果存在 `jobs/`，關掉瀏覽器再回來仍可開啟（不會重複扣 AssemblyAI 額度）。

## 轉錄模型

本機工作室與桌面版的新任務優先使用 [AssemblyAI-STT-3.7](https://www.assemblyai.com/docs/pre-recorded-audio/select-the-speech-model)。若自動偵測到模型未支援的語言，AssemblyAI 會在同一個請求內改用 Universal-2。實際費用依帳戶方案和使用的模型而定。

依照 [AssemblyAI 遷移指南](https://www.assemblyai.com/docs/pre-recorded-audio/assemblyai-stt-3-7-migration-guide)，程式會指定 `disfluencies: false` 減少口頭贅詞，並保留標點與數字格式。播放器在影片標題下方顯示服務回報的模型。舊紀錄沒有這個欄位時會略過顯示，開啟時不會重新轉錄。

## 設計重點

| 項目 | 做法 |
|---|---|
| 音訊 | yt-dlp 取最佳音軌 → ffmpeg 轉 16kHz 單聲道 mp3，上傳結束或處理失敗時清除本機暫存 |
| 轉錄 | AssemblyAI `/v2/transcript` 提供詞級時間戳。若時間戳缺漏或倒退，改用句子長度估算時間並記錄警告 |
| 切句 | 先依句末標點切句；過長句子依逗號切成子句，最後才硬切（英 84 字／日 42 字／韓 40 字上限） |
| 翻譯 | 以**整句**為單位翻譯（避免半句失去上下文），同一句被拆成多個字幕時，依時間比例分配譯文並盡量切在標點 |
| 隱私 | 網頁版選擇永久記住時，以 Web Crypto 加密後存入該網站的 IndexedDB。桌面版使用 macOS 鑰匙圈。兩端各自保存，伺服器僅在處理請求時使用金鑰。 |

## 疑難排解

**「YouTube 要求登入驗證」**
YouTube 對部分 IP 會要求登入。在「進階選項」選擇你的瀏覽器（讀取 cookies），或先更新 yt-dlp：

```bash
yt-dlp -U
```

**「API Key 無效」**
按金鑰欄右側的「驗證」確認。Key 可在 AssemblyAI Dashboard 重新產生。

**翻譯看起來怪**
翻譯使用 Google 翻譯的免費端點，逐句處理、沒有全文上下文，專有名詞或雙關語可能失準。可先匯出 SRT 再人工校對。

**影片無法內嵌播放**
少數影片關閉了嵌入權限，播放器會顯示提示；字幕列表與匯出功能仍可正常使用。

## 離線測試

安裝 `requirements.txt` 後，在專案根目錄執行 `python3 -m unittest`。測試使用模擬的 yt-dlp、AssemblyAI 和翻譯回應，不需要金鑰，也不會使用轉錄額度。

## 檔案結構

```
app.py          FastAPI 任務管理、yt-dlp、轉錄流程與匯出
assemblyai_client.py  金鑰驗證、音訊上傳、模型選擇與轉錄進度查詢
tests/          轉錄流程、時間軸、翻譯對齊與字幕格式的離線測試
subtitles.py    切句、整句翻譯與時間分配、SRT/ASS/VTT/TXT 產生
web/            React 元件、播放器與瀏覽器金鑰儲存
static/         網頁入口、樣式與已建置的 React 前端
jobs/           每筆結果的 result.json（最近 20 筆）
run.sh          啟動腳本（自動找 Python 環境）
```
