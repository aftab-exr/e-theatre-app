import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { discoveryChannel } from "../discovery";
export default function RoomList() {
  const [rooms, setRooms] = useState(),
    [q, setQ] = useState("");
  const [revision, refresh] = useState(0);
  const searchChanged = useRef(false);
  useEffect(() => {
    let ws,
      closed = false,
      timer,
      pulse,
      failures = 0;
    const channel = discoveryChannel();
    function invalidate() {
      if (closed) return;
      searchChanged.current = false;
      refresh((n) => n + 1);
    }
    if (channel) channel.onmessage = invalidate;
    function visible() {
      if (document.visibilityState === "visible") invalidate();
    }
    document.addEventListener("visibilitychange", visible);
    function connect() {
      ws = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/ws/lobby/",
      );
      ws.onopen = () => {
        if (closed) return ws.close();
        failures = 0;
        invalidate();
        let pending = false;
        ws.onmessage = (e) => {
          pending = false;
          if (e.data === "changed") invalidate();
        };
        pulse = setInterval(() => {
          if (pending) return ws.close();
          pending = true;
          if (ws.readyState === 1) ws.send("ping");
        }, 45000);
      };
      ws.onclose = (e) => {
        clearInterval(pulse);
        if (!closed && e.code !== 4403)
          timer = setTimeout(connect, Math.min(20000, 1000 * 2 ** failures++));
      };
    }
    connect();
    return () => {
      closed = true;
      channel?.close();
      document.removeEventListener("visibilitychange", visible);
      clearTimeout(timer);
      clearInterval(pulse);
      ws.close();
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const load = () =>
      api(
        "/api/rooms/?q=" + encodeURIComponent(q),
        undefined,
        "GET",
        controller.signal,
      )
        .then((list) => !controller.signal.aborted && setRooms(list))
        .catch(() => !controller.signal.aborted && setRooms(null));
    // Only typing is debounced. Background tabs can heavily throttle timers.
    let timer;
    if (searchChanged.current) timer = setTimeout(load, 200);
    else load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [q, revision]);
  return (
    <>
      <input
        type="search"
        maxLength={80}
        aria-label="Search theatres"
        placeholder="Search theatres…"
        value={q}
        onChange={(e) => {
          searchChanged.current = true;
          setQ(e.target.value);
        }}
      />
      <section className="grid">
        {rooms === undefined ? (
          <p className="skeleton">Finding theatres…</p>
        ) : rooms === null ? (
          <button onClick={() => refresh((n) => n + 1)}>Retry discovery</button>
        ) : rooms.length ? (
          rooms.map((room) => (
            <Link
              className="panel ticket"
              key={room.id}
              to={"/rooms/" + room.id}
            >
              <b>{room.private ? "INVITE ONLY" : "PUBLIC"} ↗</b>
              <h2>{room.name}</h2>Hosted by {room.host__username}
            </Link>
          ))
        ) : (
          <p>No theatres found. Start a new screening above.</p>
        )}
      </section>
    </>
  );
}
