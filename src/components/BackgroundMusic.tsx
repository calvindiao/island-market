import { useEffect, useRef, useState } from "react";
import { Music2, VolumeOff } from "lucide-react";
import { createHarborScore } from "./HarborScore";

const preference = "island.music.enabled";

function savedPreference() {
  try { return localStorage.getItem(preference) === "1"; }
  catch { return false; }
}

export function BackgroundMusic() {
  const [enabled, setEnabled] = useState(savedPreference);
  const [unavailable, setUnavailable] = useState(false);
  const player = useRef<ReturnType<typeof createHarborScore> | null>(null);

  async function start() {
    if (document.hidden) return;
    try {
      player.current ??= createHarborScore();
      await player.current.play();
    } catch {
      setUnavailable(true);
      setEnabled(false);
      player.current?.dispose();
      player.current = null;
    }
  }

  useEffect(() => {
    if (!enabled) return;
    // Mobile browsers may require a fresh gesture after a reload or an interruption.
    function unlock(event: Event) {
      if (event.target instanceof Element && event.target.closest(".music-toggle")) return;
      if (!player.current?.playing()) void start();
    }
    function visibility() {
      if (document.hidden) player.current?.pause();
      else if (player.current) void start();
    }
    document.addEventListener("pointerup", unlock);
    document.addEventListener("keydown", unlock);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("pointerup", unlock);
      document.removeEventListener("keydown", unlock);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [enabled]);

  useEffect(() => () => player.current?.dispose(), []);

  function toggle() {
    setUnavailable(false);
    setEnabled(!enabled);
    if (enabled) player.current?.pause();
    else void start();
    try { localStorage.setItem(preference, enabled ? "0" : "1"); } catch { /* Optional preference. */ }
  }

  return <div className="music-control">
    <button type="button" className="music-toggle" aria-label="背景音乐" title={enabled ? "关闭配乐和海浪声" : "开启配乐和海浪声"} aria-pressed={enabled} onClick={toggle}>
      {enabled ? <Music2 size={17} /> : <VolumeOff size={17} />}<span>音乐{enabled ? "开" : "关"}</span>
    </button>
    {unavailable && <span role="status" className="music-status">音乐暂不可播放</span>}
  </div>;
}
