import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
export default function RoomList() {
  const [rooms, setRooms] = useState(),
    [q, setQ] = useState("");
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let ws,
      closed = false,
      timer,
      pulse,
      failures = 0;
    function connect() {
      ws = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/ws/lobby/",
      );
      ws.onopen = () => {
        if (closed) return ws.close();
        failures = 0;
        refresh((n) => n + 1);
        pulse = setInterval(() => {
          if (ws.readyState === 1) ws.send("ping");
        }, 45000);
      };
      ws.onmessage = (e) => {
        if (e.data === "changed") refresh((n) => n + 1);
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
      clearTimeout(timer);
      clearInterval(pulse);
      ws.close();
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(
      () =>
        api(
          "/api/rooms/?q=" + encodeURIComponent(q),
          undefined,
          "GET",
          controller.signal,
        )
          .then((list) => !controller.signal.aborted && setRooms(list))
          .catch(() => !controller.signal.aborted && setRooms(null)),
      200,
    );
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
        onChange={(e) => setQ(e.target.value)}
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
