import { createRoot } from "react-dom/client";
import { Brand } from "./Header";
import { TranscriptionForm } from "./TranscriptionForm";

const localStudio = "http://127.0.0.1:8765/";
const startupGuide = "https://github.com/goldshoot0720/TubeTranscript#網頁版快速開始";

function HostedStudio() {
  function continueLocal(draft) {
    const target = new URL(localStudio);
    target.hash = new URLSearchParams(draft).toString();
    location.assign(target.href);
  }

  return <>
    <header className="topbar"><Brand/><a className="ghost-btn" href={localStudio}>開啟本機版</a></header>
    <main className="hosted-studio">
      <header className="studio-heading"><h1>雙語字幕工作室</h1>
        <p>貼上影片網址、選好字幕語言，再到這台電腦完成轉錄。</p>
      </header>
      <TranscriptionForm onContinueLocal={continueLocal}/>
      <p className="hosted-help">請先在專案資料夾執行 <code>./run.sh</code> 啟動本機工作室。 <a href={startupGuide}>查看啟動說明</a></p>
    </main>
  </>;
}

createRoot(document.getElementById("root")).render(<HostedStudio/>);
