import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
export default function CreateRoomForm({ mode, close }) {
  const modal = useRef(),
    go = useNavigate();
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    modal.current.showModal();
  }, []);
  async function submit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    setBusy(true);
    try {
      if (mode === "Join") {
        const url = new URL(data.link, location.origin);
        if (
          url.origin !== location.origin ||
          !/^\/rooms\/[\da-f-]{36}$/i.test(url.pathname)
        )
          throw Error("Paste an E-Theatre invitation.");
        go(url.pathname + url.hash);
      } else {
        const room = await api("/api/rooms/", {
          ...data,
          private: !!data.private,
        });
        go("/rooms/" + room.id);
      }
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <dialog ref={modal} onCancel={close} aria-label={mode + " theatre"}>
      <form className="stack" onSubmit={submit}>
        <h2>{mode} theatre</h2>
        {mode === "Join" ? (
          <label>
            Invitation link
            <input name="link" required />
          </label>
        ) : (
          <>
            <label>
              Theatre name
              <input name="name" maxLength="80" required />
            </label>
            <label>
              Video URL (optional)
              <input
                name="current_video_url"
                type="url"
                placeholder="https://…"
              ></input>
            </label>
            <small>
              Direct HTTPS MP4, WebM or native HLS. Only share media you have
              permission to show.
            </small>
            <label>
              <input type="checkbox" name="private" /> Invite only
            </label>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="row">
          <button disabled={busy}>{mode}</button>
          <button className="alt" type="button" onClick={close}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}
