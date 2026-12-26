import { useState, useEffect, useRef } from "react";
import { api } from "../api";

export default function Live({
  path,
  enabled,
  hostId,
  host,
  active,
  setActive,
  notify,
}) {
  const session = useRef(),
    surface = useRef();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(
    () => () => {
      session.current?.disconnect();
      session.current = null;
    },
    [],
  );
  if (!enabled) return <p>Screen sharing is off. LiveKit is not configured.</p>;
  if (host && !navigator.mediaDevices?.getDisplayMedia)
    return <p>Screen capture needs a supported desktop browser over HTTPS.</p>;
  function stop() {
    const room = session.current;
    session.current = null;
    room?.disconnect();
    surface.current?.replaceChildren();
    setReady(false);
    setActive(false);
    setBusy(false);
  }
  async function start() {
    setBusy(true);
    const attempt = { disconnect() {} };
    session.current = attempt;

    try {
      const [{ Room, RoomEvent }, access] = await Promise.all([
        import("livekit-client"),
        api(path + "media/", {}),
      ]);
      if (session.current !== attempt) return;
      const room = new Room();
      session.current = room;
      const attached = new Map();
      function detach(track) {
        track.detach();
        attached.get(track)?.remove();
        attached.delete(track);
      }
      const attach = (track) => {
        if (session.current !== room) return;
        const el = track.attach();
        el.controls = true;
        el.autoplay = true;
        el.playsInline = true;
        el.muted = host;
        attached.set(track, el);
        surface.current.append(el);
      };
      room
        .on(RoomEvent.TrackSubscribed, attach)
        .on(RoomEvent.TrackUnsubscribed, detach)
        .on(RoomEvent.ParticipantDisconnected, (participant) => {
          // Only the host can publish. Clear a disconnected host's last frame.
          if (participant.identity === String(hostId))
            for (const track of attached.keys()) detach(track);
        })
        .on(RoomEvent.Disconnected, () => {
          if (session.current === room) stop();
        })
        .on(RoomEvent.LocalTrackUnpublished, (p) => {
          if (p.kind === "video" && session.current === room) stop();
        });
      await room.connect(access.url, access.token);
      if (session.current !== room) return room.disconnect();
      if (host) setReady(true);
      else setActive(true);
      setBusy(false);
    } catch {
      stop();
      notify(
        "Could not connect to LiveKit. Check connectivity and permissions.",
      );
    }
  }
  // Keep the browser capture prompt inside a direct user gesture.
  async function share() {
    const room = session.current;
    setBusy(true);
    try {
      const pub = await room.localParticipant.setScreenShareEnabled(true, {
        audio: true,
      });
      if (session.current !== room) {
        pub?.track?.stop();
        return room.disconnect();
      }
      if (!pub?.track) throw Error();
      surface.current.append(pub.track.attach());
      const preview = surface.current.lastElementChild;
      preview.muted = true;
      preview.playsInline = true;
      setReady(false);
      setActive(true);
      setBusy(false);
    } catch {
      stop();
      notify(
        "Screen sharing cancelled or unavailable. Check permissions and LiveKit connectivity.",
      );
    }
  }
  return (
    <section>
      <div ref={surface} className="live" />
      {active && !host && (
        <p>
          Connected · Video appears when the host shares. Use media controls to
          enable sound.
        </p>
      )}
      {ready && (
        <button disabled={busy} onClick={share}>
          Choose screen
        </button>
      )}
      <button disabled={busy} onClick={active || ready ? stop : start}>
        {busy
          ? "Connecting…"
          : ready
            ? "Cancel"
            : active
              ? "Stop live mode"
              : host
                ? "Share screen"
                : "Watch screen"}
      </button>
      <small>
        {" "}
        Audio depends on your browser and selected tab. Share only with
        permission.
      </small>
    </section>
  );
}
