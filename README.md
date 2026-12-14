# TubeTranscript

貼上 YouTube 網址，用 AssemblyAI 產生**中英／中日／中韓雙語動態字幕**：播放時原文逐字高亮、中文（黃色）同步顯示，並可匯出 SRT / ASS / VTT / TXT。

```
YouTube 網址 → yt-dlp 抽音訊 → AssemblyAI 轉錄（詞級時間戳）
            → Whisper 本機複核（選用）→ 切句 → 整句翻譯 → 依時間分配
            → 校閱與 OpenAI 潤色（選用）→ 播放器 + 字幕檔
```

## Windows 桌面 App

從 [GitHub Releases](https://github.com/goldshoot0720/TubeTranscript/releases/latest) 下載 `TubeTranscript.exe`，雙擊後會開啟獨立的字幕工作室視窗。Windows x64 版內含 .NET 與 Python 字幕服務，播放器使用 WebView2。產生字幕需要本機的 `yt-dlp`、`ffmpeg` 與 AssemblyAI API Key。

輸入金鑰後按「永久記住」，App 會存入目前使用者的 Windows 認證管理員，下次啟動時自動帶入。按「清除已儲存金鑰」即可移除。

從原始碼建置需要 .NET 10 SDK 及 Python 3.11。執行 `.\desktop\build-windows.ps1` 會建立 `dist\win-x64\TubeTranscript.exe`。若桌面已有 `Vibe Coding` 資料夾，建置完成會自動複製到該處。也可用 `-Destination` 指定現有資料夾，或用 `-SkipCopy` 僅建置。

將更新版本號的 `desktop/Mac/Info.plist` 提交並推送至 `main` 後，GitHub Actions 會建置 Windows 和 macOS 版本，並將兩者發布到同一個 Release。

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

[TubeTranscript 線上工作室](https://tube-transcript-tau.vercel.app/) 可獨立使用。在「AssemblyAI 語音辨識」填入你的金鑰，可選擇加密保存在目前瀏覽器。貼上公開 YouTube 網址後，Vercel 使用開源 yt-dlp 和 FFmpeg 取得來源影片，瀏覽器再送往 AssemblyAI 轉錄。若 YouTube 拒絕雲端讀取，頁面會在提交轉錄前顯示原因。語音辨識依你的 AssemblyAI 方案計費。校閱和 MP4 合成在瀏覽器執行；合成需要支援 WebCodecs 的瀏覽器。支援檔案選擇器的瀏覽器能指定輸出資料夾，其他瀏覽器使用下載設定。

若想在本機轉錄，請先執行 `./run.sh`，再到線上工作室按「本機轉錄」。確認影片網址與語言後按「帶入本機工作室」。這一步只會將網址和語言帶到 `127.0.0.1:8765`，金鑰請在本機頁面輸入。

本機版第一次使用需要：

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
- **含字幕影片**：在字幕校閱畫面選好雙語、原文或譯文，調整字級與延遲後，按「匯出含字幕影片」。程式會下載來源影片，用 FFmpeg 將逐句字幕燒錄到 MP4 畫面並保留來源音訊。也可先按「選取本機影音」，使用同一剪輯版本的影片檔。已完成的紀錄可直接匯出，無須重新轉錄。合成後按「選擇資料夾並儲存 MP4」，在儲存視窗選擇資料夾與檔名。網頁版也可按「下載 MP4」使用瀏覽器的下載設定。影片可在 30 分鐘內儲存，請保持工作室開啟直到儲存完成。需要支援 libass 與 libx264 的 FFmpeg。
- **最近紀錄**：結果存在 `jobs/`，關掉瀏覽器再回來仍可開啟（不會重複扣 AssemblyAI 額度）。

## 轉錄模型

本機工作室與桌面版的新任務優先使用 [AssemblyAI-STT-3.7](https://www.assemblyai.com/docs/pre-recorded-audio/select-the-speech-model)。若自動偵測到模型未支援的語言，AssemblyAI 會在同一個請求內改用 Universal-2。實際費用依帳戶方案和使用的模型而定。

依照 [AssemblyAI 遷移指南](https://www.assemblyai.com/docs/pre-recorded-audio/assemblyai-stt-3-7-migration-guide)，程式會指定 `disfluencies: false` 減少口頭贅詞，並保留標點與數字格式。播放器在影片標題下方顯示服務回報的模型。舊紀錄沒有這個欄位時會略過顯示，開啟時不會重新轉錄。

## 本機校正與潤色

桌面版和本機網頁版支援以下兩項獨立功能。線上工作室無法使用電腦上的模型和登入狀態。

### Whisper 複核原文

安裝 [whisper.cpp](https://github.com/ggml-org/whisper.cpp) 的 `whisper-cli`，將多語版 GGML 模型放在 `~/.cache/whisper-models/`（例如 `ggml-large-v3-turbo-q8_0.bin`），或將環境變數 `TUBETRANSCRIPT_WHISPER_MODEL` 設為模型檔案路徑。重新啟動工作室後，若偵測到工具與模型，「OpenAI Whisper 本機輔助校正」預設開啟。

產生新字幕仍須提供 AssemblyAI API Key。當辨識結果中有低信心詞時，Whisper 在本機聆聽音訊，僅在前後文、時間與辨識信心符合條件時替換原詞，保留原本的時間碼。校閱頁會列出更動前後的文字。模型無法使用或缺少詞級時間戳時，保留原轉錄。歷史紀錄沒有保留原始音訊。

### 使用 ChatGPT 登入並校對中文

1. 安裝 [OpenAI Codex CLI](https://developers.openai.com/codex/cli/)，按「使用 ChatGPT 登入」並在瀏覽器完成[登入](https://developers.openai.com/codex/auth/)。若本機 Codex 已用 ChatGPT 登入，工作室會直接顯示「已登入 ChatGPT」。
2. 在新字幕或「最近紀錄」的校閱頁按「OpenAI 潤色校對」。按下「開始校對」才會透過本機 Codex 分批將原文與譯文送至 OpenAI，使用該帳號的 Codex 額度。校對不會上傳影音，也不需要另填 OpenAI API Key。
3. 逐句比較建議，勾選後按「套用選取的譯文」。播放器、匯出和這筆紀錄會同步更新。原文與時間碼保持不變。若要復原，再次開啟「OpenAI 潤色校對」，按「還原譯文」與「確認還原」，即可回到每句第一次潤色前的版本。

## 設計重點

| 項目 | 做法 |
|---|---|
| 音訊 | yt-dlp 取最佳音軌 → ffmpeg 轉 16kHz 單聲道 mp3。上傳完成即清除音訊，啟用 Whisper 時保留至複核完成。處理失敗時也會清除暫存 |
| 轉錄 | AssemblyAI `/v2/transcript` 提供詞級時間戳。若時間戳缺漏或倒退，改用句子長度估算時間並記錄警告 |
| 切句 | 先依句末標點切句；過長句子依逗號切成子句，最後才硬切（英 84 字／日 42 字／韓 40 字上限） |
| 翻譯 | 以**整句**為單位翻譯（避免半句失去上下文），同一句被拆成多個字幕時，依時間比例分配譯文並盡量切在標點 |
| 隱私 | 網頁版選擇永久記住時，以 Web Crypto 加密後存入該網站的 IndexedDB。桌面版使用 macOS 鑰匙圈或 Windows 認證管理員。兩端各自保存，伺服器僅在處理請求時使用金鑰。 |

## 疑難排解

**「YouTube 要求登入驗證」**
YouTube 對部分 IP 會要求登入。在「進階選項」選擇你的瀏覽器（讀取 cookies），或先更新 yt-dlp：

```bash
yt-dlp -U
```

**「API Key 無效」**
按金鑰欄右側的「驗證」確認。Key 可在 AssemblyAI Dashboard 重新產生。

**選了雙語卻只有原文，或有一段沒有字幕**

在桌面版或本機網頁的「最近紀錄」開啟影片。若有原文但缺少翻譯，按「補譯」即可只重試缺少的句子，保留時間軸和已有的翻譯，不會重新送出 AssemblyAI 轉錄。若翻譯服務暫時限制請求（429），請稍後再試。

桌面版和本機網頁產生新字幕時，若逐詞時間軸有 30 秒以上的空白，程式會比對辨識全文。能確定位置時會補回缺少的文字，用「約」標示估算的時間。若全文也沒有這段內容，補譯無法還原原文。校閱頁會列出仍然空白的長時段，包含片頭和片尾。點選時間可回放確認是間奏、靜音或漏辨。

**翻譯看起來怪**
初譯使用 Google 翻譯的免費端點逐句處理，專有名詞或雙關語可能失準。可在校閱頁使用「OpenAI 潤色校對」，或匯出 SRT 後人工校對。

**影片無法內嵌播放**
少數影片關閉了嵌入權限，播放器會顯示提示；字幕列表與匯出功能仍可正常使用。

## 離線測試

安裝 `requirements.txt` 後，在專案根目錄執行 `python3 -m unittest`。測試使用模擬的 yt-dlp、AssemblyAI 和翻譯回應，不需要金鑰，也不會使用轉錄額度。

## 檔案結構

```
app.py          FastAPI 任務管理、yt-dlp、轉錄流程與匯出
assemblyai_client.py  金鑰驗證、音訊上傳、模型選擇與轉錄進度查詢
whisper_review.py     本機 Whisper 音訊複核與詞級對齊
openai_review.py      Codex 登入、分批校對、驗證建議與套用譯文
tests/          轉錄流程、時間軸、翻譯對齊與字幕格式的離線測試
subtitles.py    切句、整句翻譯與時間分配、SRT/ASS/VTT/TXT 產生
web/            React 元件、播放器與瀏覽器金鑰儲存
static/         網頁入口、樣式與已建置的 React 前端
jobs/           每筆結果的 result.json（最近 20 筆）
run.sh          啟動腳本（自動找 Python 環境）
```
