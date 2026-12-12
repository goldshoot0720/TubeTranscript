import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, canEncodeVideo } from "mediabunny";

function wrap(ctx, text, width) {
  const lines = [];
  let line = "";
  for (const group of text.match(/\s+|[a-z0-9'’-]+|./giu) || []) {
    if (line && ctx.measureText(line + group).width > width) {
      lines.push(line.trim());
      line = "";
    }
    line += group;
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

export async function burnCaptions(media, cues, {mode,size,offset}, progress) {
  const input = new Input({formats: ALL_FORMATS, source:new BlobSource(media)});
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("來源沒有影像軌。");
    const width = await track.getDisplayWidth(), height = await track.getDisplayHeight();
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d", {alpha:false});
    let next = 0;
    function draw(sample) {
      sample.draw(ctx, 0, 0, width, height);
      const ms = (sample.timestamp + offset) * 1000;
      while (next + 1 < cues.length && cues[next + 1].start <= ms) next++;
      const cue = cues[next];
      if (!cue || ms < cue.start || ms > cue.end + 220) return canvas;
      const rows = [];
      for (const [value, scale, color] of [
        [mode !== "trans" && cue.orig, 0.042, "#fff"],
        [mode !== "orig" && (cue.trans || (mode === "trans" && cue.orig)), 0.055, "#ffdc52"]
      ]) {
        if (!value) continue;
        const px = Math.max(12, Math.round(height * scale * size));
        const font = "bold " + px + "px sans-serif";
        ctx.font = font;
        for (const line of wrap(ctx,value,width * 0.9)) rows.push({line,px,font,color});
      }
      ctx.textAlign = "center"; ctx.lineJoin = "round"; ctx.strokeStyle = "#191919";
      let y = height * 0.92;
      for (const row of rows.reverse()) {
        ctx.font = row.font; ctx.lineWidth = Math.max(2,row.px * 0.14);
        ctx.strokeText(row.line,width / 2,y);
        ctx.fillStyle = row.color; ctx.fillText(row.line,width / 2,y);
        y -= row.px * 1.24;
      }
      return canvas;
    }
    const codec = await canEncodeVideo("avc", {width,height}) ? "avc" : "vp9";
    const output = new Output({format:new Mp4OutputFormat(), target:new BufferTarget()});
    const conversion = await Conversion.init({input,output,video:{codec,process:draw,forceTranscode:true}});
    if (!conversion.isValid || conversion.discardedTracks.length)
      throw new Error("此瀏覽器缺少影片編碼能力，請使用支援 WebCodecs 的最新版瀏覽器匯出。");
    conversion.onProgress = value => progress(Math.round(value * 100));
    await conversion.execute();
    return new Blob([output.target.buffer], {type:"video/mp4"});
  } finally { input.dispose(); }
}
