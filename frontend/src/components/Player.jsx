import { useRef, useState, useEffect } from "react";
import { target } from "../sync";

export default function Player({ src, host, state, send }) {
  const seekTimer = useRef();
  const [scrub, setScrub] = useState(null);
  useEffect(() => () => clearTimeout(seekTimer.current), []);
  const video = useRef(),
    stage = useRef();
  const [duration, setDuration] = useState(0),
    [position, setPosition] = useState(0),
    [blocked, setBlocked] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    const element = video.current;
    return () => element?.pause();
  }, []);
  useEffect(() => {
    const v = video.current;
    let cancelled = false;
    let seeking = state?.seek;
    function sync() {
      if (!duration || !state) return;
      const time = target(state, performance.now(), duration);
      if (
        seeking ||
        Math.abs(time - v.currentTime) > (state.playing ? 0.75 : 0.05)
      )
        v.currentTime = time;
      seeking = false;
      if (!state.playing || time >= duration) {
        v.pause();
        setBlocked(false);
      } else if (v.paused && !blocked)
        v.play().catch((e) => {
          if (!cancelled && e.name !== "AbortError") setBlocked(true);
        });
    }
    sync();
    const timer = setInterval(sync, 1500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [state, duration, blocked]);
  if (!src)
    return (
      <p className="panel">
        Waiting for the host to choose a video or share a screen.
      </p>
    );
  return (
    <div ref={stage} className="stage">
      <video
        playsInline
        ref={video}
        src={src}
        onError={() =>
          setError(
            "Cannot play this source. Check access, codecs and native HLS support.",
          )
        }
        onDurationChange={(e) => {
          const duration = e.target.duration;
          if (Number.isFinite(duration)) {
            setDuration(duration);
            setError("");
          } else if (duration === Infinity)
            setError(
              "Choose on-demand media with a finite duration for synchronized playback.",
            );
        }}
        onTimeUpdate={(e) => setPosition(e.target.currentTime)}
        onEnded={() => host && send({ type: "pause", position: duration })}
      />
      {error && <p role="alert">{error}</p>}
      {blocked && (
        <button
          onClick={() =>
            video.current
              .play()
              .then(() => setBlocked(false))
              .catch(() =>
                setError("Playback blocked. Check browser permissions."),
              )
          }
        >
          Enable playback
        </button>
      )}
      <div className="row">
        {host && (
          <button
            disabled={!duration || !state}
            onClick={() => {
              const current =
                scrub ?? (video.current.ended ? 0 : video.current.currentTime);
              clearTimeout(seekTimer.current);
              setScrub(null);
              send({
                type: state.playing ? "pause" : "play",
                position: current,
              });
            }}
          >
            {state?.playing ? "Pause" : "Play"}
          </button>
        )}
        <input
          aria-label="Timeline"
          type="range"
          disabled={!host || !duration}
          min="0"
          max={duration}
          step=".1"
          value={scrub ?? position}
          onChange={(e) => {
            const value = +e.target.value;
            setScrub(value);
            clearTimeout(seekTimer.current);
            seekTimer.current = setTimeout(() => {
              send({ type: "seek", position: value });
              setScrub(null);
            }, 120);
          }}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        />
        <span>
          {Math.floor(position)} / {Math.floor(duration)}s
        </span>
        <label>
          Volume{" "}
          <input
            type="range"
            min="0"
            max="1"
            defaultValue="1"
            step=".01"
            onChange={(e) => (video.current.volume = +e.target.value)}
          />
        </label>
        {document.fullscreenEnabled && (
          <button
            onClick={() =>
              document.fullscreenElement
                ? document.exitFullscreen()
                : stage.current.requestFullscreen()
            }
          >
            Fullscreen
          </button>
        )}
      </div>
    </div>
  );
}
