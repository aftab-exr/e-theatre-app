import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
export default function RoomList() {
  const [rooms, setRooms] = useState(),
    [q, setQ] = useState("");
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(
      () =>
        api("/api/rooms/?q=" + encodeURIComponent(q))
          .then((list) => alive && setRooms(list))
          .catch(() => alive && setRooms(null)),
      200,
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [q]);
  return (
    <>
      <input
        type="search"
        aria-label="Search theatres"
        placeholder="Search theatres…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <section className="grid">
        {rooms === undefined ? (
          <p className="skeleton">Finding theatres…</p>
        ) : rooms === null ? (
          <button onClick={() => location.reload()}>Retry discovery</button>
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
