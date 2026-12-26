import { useContext, useState } from "react";
import { Link } from "react-router-dom";
import { AuthContext } from "../context/session";
import CreateRoomForm from "../components/CreateRoomForm";
import RoomList from "../components/RoomList";

export default function HomePage() {
  const { user } = useContext(AuthContext);
  const [dialog, setDialog] = useState("");
  if (!user)
    return (
      <section className="hero">
        <div>
          <b className="tag">ONLINE CINEMA CLUB</b>
          <h1>
            Movie night.
            <br />
            <em>In sync.</em>
          </h1>
          <p>
            Start a theatre, send an invite and watch together. One host runs
            the show. Everyone gets a front row seat.
          </p>
          <Link className="btn" to="/register">
            Get your ticket ↗
          </Link>
        </div>
        <div className="poster" aria-hidden="true">
          <span>★</span>
          <div className="reel">▶</div>
          <strong>ADMIT TWO</strong>
          <i>✳</i>
        </div>
      </section>
    );
  return (
    <>
      <div className="row">
        <h1>Theatres</h1>
        <button onClick={() => setDialog("Create")}>+ Create theatre</button>
        <button className="alt" onClick={() => setDialog("Join")}>
          Join by link
        </button>
      </div>
      {dialog && <CreateRoomForm mode={dialog} close={() => setDialog("")} />}
      <RoomList />
    </>
  );
}
