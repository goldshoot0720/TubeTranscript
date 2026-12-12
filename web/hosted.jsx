import { createRoot } from "react-dom/client";
import { Header, StudioHeading } from "./Header";
import { TranscriptionForm } from "./TranscriptionForm";

function continueLocal(draft) {
  const target = new URL("http://127.0.0.1:8765/");
  target.hash = new URLSearchParams(draft).toString();
  location.assign(target.href);
}

function HostedStudio() {
  return <>
    <Header hosted/>
    <main>
      <StudioHeading/>
      <TranscriptionForm onContinueLocal={continueLocal}/>
    </main>
  </>;
}

createRoot(document.getElementById("root")).render(<HostedStudio/>);
