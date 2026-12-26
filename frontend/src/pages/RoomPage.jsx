import { useEffect, useRef, useState, useContext } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AuthContext } from "../context/session";
import { api } from "../api";
import Player from "../components/Player";
import Live from "../components/Live";

export default function RoomPage() {
  const { id } = useParams(),
    path = "/api/rooms/" + id + "/",
    go = useNavigate();
  const { user, notify } = useContext(AuthContext);
  const [room, setRoom] = useState(),
    [status, setStatus] = useState("Joining…"),
    [state, setState] = useState(),
    [messages, setMessages] = useState([]),
    [people, setPeople] = useState([]),
    [live, setLive] = useState(false),
    [peopleTab, setTab] = useState(false);
  const socket = useRef(),
    log = useRef();
  useEffect(() => {
    let disposed = false,
      timer,
      pulse,
      attempt = 0;
    async function join() {
      try {
        if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id))
          throw Error("Invalid invitation.");
        const data = await api(path + "join/", {
          invite: location.hash.slice(1),
        });
        if (disposed) return;
        setRoom(data);
        connect();
      } catch (e) {
        if (!disposed) setStatus(e.message);
      }
    }
    function connect() {
      const ws = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/ws/rooms/" +
          id +
          "/",
      );
      socket.current = ws;
      let last = Date.now();
      ws.onopen = () => {
        if (disposed) return ws.close();
        setStatus("Online");
        attempt = 0;
        pulse = setInterval(() => {
          if (Date.now() - last > 52000) ws.close();
          else if (ws.readyState === 1)
            ws.send(JSON.stringify({ type: "ping" }));
        }, 20000);
      };
      ws.onmessage = (e) => {
        last = Date.now();
        const d = JSON.parse(e.data);
        switch (d.type) {
          case "state":
            setRoom(
              (current) => current && { ...current, current_video_url: d.src },
            );
            setState((current) =>
              current?.updated > d.updated
                ? current
                : { ...d, received: performance.now() },
            );
            break;
          case "presence":
            setPeople(d.users);
            break;
          case "history":
            setMessages(d.items);
            break;
          case "chat":
            setMessages((rows) =>
              rows.some((m) => m.id === d.id) ? rows : [...rows, d].slice(-100),
            );
            break;
          case "reload":
            location.reload();
            break;
          case "error":
            notify(d.message);
        }
      };
      ws.onclose = (e) => {
        clearInterval(pulse);
        if (disposed) return;
        if (e.code === 4403) {
          setRoom(null);
          setStatus("The theatre closed or access ended.");
          return;
        }
        setStatus("Reconnecting…");
        timer = setTimeout(connect, Math.min(20000, 700 * 2 ** attempt++));
        if (attempt % 3 === 0)
          api(path).catch((error) => {
            if (!disposed && [403, 404].includes(error.status)) {
              clearTimeout(timer);
              setRoom(null);
              setStatus("Room unavailable. Refresh to retry.");
            }
          });
      };
    }
    join();
    return () => {
      disposed = true;
      clearInterval(pulse);
      clearTimeout(timer);
      socket.current?.close();
    };
  }, [id, path, notify]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages, peopleTab]);
  function send(data) {
    if (socket.current?.readyState !== 1) {
      notify("Waiting for connection.");
      return false;
    }
    socket.current.send(JSON.stringify(data));
    return true;
  }
  if (!room)
    return (
      <section className="panel">
        <h2>{status}</h2>
        <Link to="/">Back to lobby</Link>
      </section>
    );
  const host = room.host === user.id;
  async function leave() {
    if (
      !confirm(
        host
          ? "End this party and delete its chat for everyone?"
          : "Leave this theatre?",
      )
    )
      return;
    try {
      await (host ? api(path, null, "DELETE") : api(path + "leave/", {}));
      go("/");
    } catch (e) {
      notify(e.message);
    }
  }
  async function copy() {
    let url = location.origin + "/rooms/" + id;
    if (room.private) {
      try {
        const { invite } = await api(path + "join/", {});
        url += "#" + invite;
      } catch (error) {
        notify(error.message);
        return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      notify(room.private ? "Invitation copied · Valid for 24 hours" : "Invitation copied");
    } catch {
      prompt("Copy invitation", url);
    }
  }
  return (
    <>
      <div className="row">
        <h2>{room.name}</h2>
        <span className="tag">{status}</span>
        <span>Host · {room.host_name}</span>
        {(!room.private || host) && <button onClick={copy}>Copy invite</button>}
        <button className="alt" onClick={leave}>
          {host ? "End theatre" : "Leave"}
        </button>
      </div>
      <div className="theatre">
        <section className="stack">
          {!live && (
            <Player
              key={room.current_video_url}
              src={room.current_video_url}
              state={state}
              host={host}
              send={send}
            />
          )}
          {host && !live && (
            <details>
              <summary>Change video</summary>
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  api(
                    path,
                    { current_video_url: e.target.url.value },
                    "PATCH",
                  ).catch((e) => notify(e.message));
                }}
              >
                <input
                  aria-label="Video URL"
                  name="url"
                  type="url"
                  required
                  placeholder="Authorized HTTPS MP4, WebM or HLS"
                />
                <button>Load video</button>
              </form>
            </details>
          )}
          <Live
            path={path}
            enabled={room.live}
            hostId={room.host}
            host={host}
            active={live}
            setActive={(v) => {
              if (v && host && state?.playing)
                send({
                  type: "pause",
                  position: Math.min(
                    604800,
                    state.position +
                      state.now -
                      state.updated +
                      (performance.now() - state.received) / 1000,
                  ),
                });
              setLive(v);
            }}
            notify={notify}
          />
          {!people.some((p) => p.user_id === room.host) && (
            <p>
              Host offline. Playback follows the last saved state until they
              return.
            </p>
          )}
        </section>
        <section className="panel chat">
          <div className="row">
            <button aria-pressed={!peopleTab} onClick={() => setTab(false)}>
              Chat
            </button>
            <button aria-pressed={peopleTab} onClick={() => setTab(true)}>
              People ({people.length})
            </button>
          </div>
          {peopleTab ? (
            <div className="scroll">
              {people.map((p) => (
                <p key={p.user_id}>
                  {p.user__username}{" "}
                  {p.user_id === room.host
                    ? "· Host"
                    : host && (
                        <button
                          onClick={() =>
                            confirm("Remove and block this participant?") &&
                            api(path + "remove/", { user: p.user_id }).catch(
                              (e) => notify(e.message),
                            )
                          }
                        >
                          Remove
                        </button>
                      )}
                </p>
              ))}
            </div>
          ) : (
            <>
              <div role="log" className="scroll" ref={log}>
                {!messages.length && <p>Start the conversation.</p>}
                {messages.map((m) => (
                  <p key={m.id}>
                    <b>{m.username}</b>{" "}
                    <small>{new Date(m.sent).toLocaleTimeString()}</small>
                    <br />
                    {m.text}
                  </p>
                ))}
              </div>
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  const input = e.target.message;
                  if (
                    input.value.trim() &&
                    send({ type: "chat", text: input.value })
                  )
                    input.value = "";
                }}
              >
                <input
                  aria-label="Message"
                  name="message"
                  maxLength="500"
                  required
                  placeholder="Say something…"
                />
                <button>Send</button>
              </form>
            </>
          )}
        </section>
      </div>
    </>
  );
}
