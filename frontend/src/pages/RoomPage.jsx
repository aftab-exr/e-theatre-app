import { useEffect, useRef, useState, useContext } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AuthContext } from "../context/session";
import { api } from "../api";
import { notifyDiscovery } from "../discovery";
import { mergeChat } from "../sync";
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
    [draft, setDraft] = useState(""),
    [sending, setSending] = useState(false),
    [unread, setUnread] = useState(false),
    [live, setLive] = useState(false),
    [mediaSession, resetMedia] = useState(0),
    [peopleTab, setTab] = useState(false);
  // A successful host removal permanently blocks this user for this room.
  // RoomGate remounts the page on a room change.
  const blocked = useRef(new Set());
  const socket = useRef(),
    log = useRef(),
    pending = useRef(),
    outgoing = useRef(null),
    ids = useRef([]),
    tab = useRef(false);
  function finishSend() {
    clearTimeout(pending.current);
    pending.current = null;
    setSending(false);
  }
  useEffect(() => {
    let disposed = false,
      timer,
      pulse,
      attempt = 0;
    function finish(ended) {
      if (disposed) return;
      disposed = true;
      clearInterval(pulse);
      clearTimeout(timer);
      finishSend();
      socket.current?.close();
      setRoom(null);
      notify(ended ? "Theatre ended." : "The theatre closed or access ended.");
      go("/", { replace: true });
    }
    async function join() {
      try {
        if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id))
          return setStatus("Invalid invitation.");
        const data = await api(path + "join/", {
          invite: location.hash.slice(1),
        });
        if (disposed) return;
        if (location.hash) go("/rooms/" + id, { replace: true });
        setRoom(data);
        connect();
      } catch (e) {
        if (disposed) return;
        if (e.status === 404) return finish(true);
        setStatus(e.message);
        if (!e.status || e.status >= 500)
          timer = setTimeout(join, Math.min(20000, 1000 * 2 ** attempt++));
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
      let last = Date.now(),
        presenceSequence = 0;
      ws.onopen = () => {
        if (disposed) return ws.close();
        setStatus("Synchronizing…");
        pulse = setInterval(() => {
          if (Date.now() - last > 52000) ws.close();
          else if (ws.readyState === 1)
            ws.send(JSON.stringify({ type: "ping", messageIds: ids.current }));
        }, 20000);
      };
      ws.onmessage = (e) => {
        if (disposed || socket.current !== ws) return;
        last = Date.now();
        let d;
        try {
          d = JSON.parse(e.data);
        } catch {
          return ws.close();
        }
        switch (d.type) {
          case "state": {
            attempt = 0;
            setStatus("Online");
            const received = performance.now();
            setRoom((current) =>
              current && current.version > d.updated
                ? current
                : current && {
                    ...current,
                    version: d.updated,
                    current_video_url: d.src,
                    name: d.name,
                    private: d.private,
                  },
            );
            setState((current) =>
              current?.updated > d.updated ? current : { ...d, received },
            );
            break;
          }
          case "presence":
            if (d.sequence != null) {
              if (d.sequence <= presenceSequence) break;
              presenceSequence = d.sequence;
            }
            setPeople(d.users.filter((p) => !blocked.current.has(p.user_id)));
            break;
          case "history":
            ids.current = d.items.map((m) => m.id);
            if (
              outgoing.current &&
              d.items.some(
                (m) =>
                  m.clientId === outgoing.current &&
                  m.username === user.username,
              )
            ) {
              finishSend();
              outgoing.current = null;
              setDraft("");
            }
            setMessages(d.items);
            break;
          case "chat":
            if (d.ack && d.clientId === outgoing.current) {
              outgoing.current = null;
              finishSend();
              setDraft("");
            }
            if (tab.current && !d.ack) setUnread(true);
            if (!ids.current.includes(d.id))
              ids.current = [...ids.current, d.id]
                .sort((a, b) => a - b)
                .slice(-100);
            setMessages((rows) => mergeChat(rows, d));
            break;
          case "removed":
            finish(false);
            break;
          case "closed":
            notifyDiscovery();
            finish(true);
            break;
          case "error":
            if (pending.current) finishSend();
            notify(d.message);
        }
      };
      ws.onclose = (e) => {
        clearInterval(pulse);
        if (disposed) return;
        if (pending.current) {
          finishSend();
          notify("Delivery uncertain. Check history before retrying.");
        }
        if (e.code === 4403 || e.code === 4404) return finish(e.code === 4404);
        setStatus("Reconnecting…");
        retry();
      };
    }
    function retry() {
      timer = setTimeout(
        async () => {
          try {
            // Verify existing membership. Rejoining here would undo an explicit leave.
            const current = await api(path);
            if (disposed) return;
            setRoom((old) => ({ ...old, ...current }));
            connect();
          } catch (e) {
            if (disposed) return;
            if ([403, 404].includes(e.status)) return finish(e.status === 404);
            retry();
          }
        },
        Math.min(20000, 700 * 2 ** attempt++),
      );
    }
    join();
    return () => {
      disposed = true;
      clearInterval(pulse);
      clearTimeout(timer);
      clearTimeout(pending.current);
      socket.current?.close();
    };
  }, [id, path, notify, go, user.username]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages, peopleTab]);
  function send(data) {
    if (socket.current?.readyState !== 1) {
      notify("Waiting for connection.");
      return false;
    }
    try {
      socket.current.send(JSON.stringify(data));
      return true;
    } catch {
      notify("Connection lost. Please retry.");
      socket.current.close();
      return false;
    }
  }
  async function removeParticipant(userId) {
    if (!confirm("Remove and block this participant?")) return;
    try {
      const result = await api(path + "remove/", { user: userId });
      if (result?.mediaCleanupUnconfirmed) {
        // Unmounting Live disconnects any current publisher, including an
        // in-progress connection. Keep chat and URL playback available.
        setLive(false);
        resetMedia((n) => n + 1);
        notify(
          "Participant removed. Live disconnect unconfirmed. Screen sharing closed on this tab.",
        );
      }
      blocked.current.add(userId);
      setPeople((current) => current.filter((p) => p.user_id !== userId));
      // Also recover unrelated joins or departures missed during moderation.
      // A reconnect already gets a full snapshot.
      if (socket.current?.readyState === WebSocket.OPEN)
        send({ type: "presence" });
    } catch (e) {
      notify(e.message);
    }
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
      if (host) notifyDiscovery();
      go("/", { replace: true });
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
      notify(
        room.private
          ? "Invitation copied · Valid for 24 hours"
          : "Invitation copied",
      );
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
            key={mediaSession}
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
            <button
              aria-pressed={!peopleTab}
              onClick={() => {
                tab.current = false;
                setTab(false);
                setUnread(false);
              }}
            >
              Chat{unread ? " •" : ""}
            </button>
            <button
              aria-pressed={peopleTab}
              onClick={() => {
                tab.current = true;
                setTab(true);
              }}
            >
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
                        <button onClick={() => removeParticipant(p.user_id)}>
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
                  if (!draft.trim() || pending.current) return;
                  outgoing.current ??= crypto.randomUUID();
                  if (
                    send({
                      type: "chat",
                      text: draft,
                      clientId: outgoing.current,
                    })
                  ) {
                    setSending(true);
                    pending.current = setTimeout(() => {
                      finishSend();
                      notify(
                        "Delivery uncertain. Check history before retrying.",
                      );
                      socket.current?.close();
                    }, 10000);
                  }
                }}
              >
                <input
                  aria-label="Message"
                  name="message"
                  value={draft}
                  readOnly={sending}
                  onChange={(e) => {
                    outgoing.current = null;
                    setDraft(e.target.value);
                  }}
                  maxLength="500"
                  required
                  placeholder="Say something…"
                />
                <button disabled={sending || status !== "Online"}>
                  {sending ? "Sending…" : "Send"}
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </>
  );
}
