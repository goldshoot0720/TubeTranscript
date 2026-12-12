import { memo, useEffect, useRef, useState } from "react";
import { fmtTime } from "./api";
import { Icon } from "./Icon";

// Each sample line lasts four seconds. Spaces separate highlight groups.
const lines = [
  {en:"Summer has finally arrived.", ja:"ようやく 夏が 来た。", ko:"드디어 여름이 왔다.", "zh-TW":"夏天終於來了。", "zh-CN":"夏天终于来了。"},
  {en:"We board the little yellow train.", ja:"小さな 黄色い 電車に 乗る。", ko:"우리는 노란 꼬마 기차에 탄다.", "zh-TW":"我們搭上黃色的小火車。", "zh-CN":"我们搭上黄色的小火车。"},
  {en:"The train runs along the coast.", ja:"電車は 海沿いを 走る。", ko:"기차는 해안을 따라 달린다.", "zh-TW":"列車沿著海岸線前行。", "zh-CN":"列车沿着海岸线前行。"},
  {en:"Sunlight dances on the waves.", ja:"波の 上で 陽の光が 踊る。", ko:"햇살이 파도 위에서 춤춘다.", "zh-TW":"陽光在海浪上跳舞。", "zh-CN":"阳光在海浪上跳舞。"},
  {en:"A sea breeze fills the carriage.", ja:"潮風が 車内に 吹き込む。", ko:"바닷바람이 열차 안을 채운다.", "zh-TW":"海風吹進了車廂。", "zh-CN":"海风吹进了车厢。"},
  {en:"Our stop is just around the bend.", ja:"カーブを 曲がれば もう 目的地だ。", ko:"모퉁이를 돌면 내릴 역이다.", "zh-TW":"轉過彎就到站了。", "zh-CN":"转过弯就到站了。"},
];
const duration = lines.length * 4;

export function CaptionMode({ mode, onChange }) {
  return <div className="seg" role="group" aria-label="字幕顯示方式">
    {Object.entries({both:"雙語", orig:"原文", trans:"譯文"}).map(([value, label]) =>
      <button type="button" key={value} data-mode={value} aria-pressed={mode === value} onClick={() => onChange(value)}>{label}</button>)}
  </div>;
}

const Waveform = memo(function Waveform() {
  return <svg viewBox="0 0 400 40" preserveAspectRatio="none" aria-hidden="true">
    {Array.from({length:100}, (_, i) => {
      const height = 4 + (10 + 15 * Math.sin(i * .13) ** 2 + 9 * Math.sin(i * .31) ** 2) * (.18 + .82 * Math.sin(i * 5.37) ** 2);
      return <rect key={i} x={i * 4 + .6} y={(40 - height) / 2} width="2.8" height={height} rx="1.4"/>;
    })}
  </svg>;
});

export function Preview({ source, target }) {
  const [mode, setMode] = useState("both");
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(10.5);
  const [large, setLarge] = useState(false);
  const panel = useRef(null);
  const lang = source === "auto" ? "en" : source;
  const cue = lines[Math.min(lines.length - 1, Math.floor(time / 4))];
  const words = cue[lang].split(" ");

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const seconds = (now - last) / 1000;
      last = now;
      setTime(value => Math.min(value + seconds, duration));
    }, 60);
    return () => clearInterval(timer);
  }, [playing]);
  useEffect(() => { if (time === duration) setPlaying(false); }, [time]);

  useEffect(() => {
    const sync = () => setLarge(document.fullscreenElement === panel.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  useEffect(() => {
    if (!large) return;
    const escape = e => { if (e.key === "Escape") setLarge(false); };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [large]);

  function toggle() {
    if (time === duration) setTime(0);
    setPlaying(!playing);
  }
  async function expand() {
    if (document.fullscreenElement === panel.current) return document.exitFullscreen();
    if (!large && panel.current.requestFullscreen) {
      try { await panel.current.requestFullscreen(); return; } catch { /* Use the viewport on mobile Safari. */ }
    }
    setLarge(!large);
  }

  return <section className={large ? "card preview enlarged" : "card preview"} ref={panel} aria-label="字幕範例">
    <div className="panel-head">
      <h2><Icon name="screen" size={23}/>字幕預覽</h2>
      <CaptionMode mode={mode} onChange={setMode}/>
    </div>
    <div className="scene" onClick={toggle}>
      <img src="/static/coast.webp" alt="夏日海岸旁行駛的黃色列車"/>
      <span className="sample-label">範例</span>
      <div className="sample-subtitles">
        {mode !== "trans" && <div lang={lang}>{words.map((word, index) =>
          <span key={index} className={time === duration || index <= (time % 4) * words.length / 4 ? "spoken" : ""}>
            {index && lang !== "ja" ? " " : ""}{word}
          </span>)}</div>}
        {mode !== "orig" && <strong lang={target}>{cue[target]}</strong>}
      </div>
    </div>
    <div className="transport">
      <button type="button" className="play-btn" aria-label={playing ? "暫停範例" : "播放字幕範例"} onClick={toggle}>
        <Icon name={playing ? "pause" : "play"} size={20}/>
      </button>
      <div className="waveform" style={{"--played": (time / duration * 100) + "%"}}>
        <Waveform/><Waveform/>
        <input type="range" min="0" max={duration} step="0.1" value={time} onChange={e => setTime(Number(e.target.value))}
          aria-label="範例時間軸" aria-valuetext={fmtTime(time * 1000)}/>
      </div>
      <div className="readout">{fmtTime(time * 1000)} <span>/ {fmtTime(duration * 1000)}</span></div>
      <button type="button" className="icon-btn" aria-label={large ? "縮小預覽" : "放大預覽"} onClick={expand}>
        <Icon name={large ? "shrink" : "expand"}/>
      </button>
    </div>
  </section>;
}
