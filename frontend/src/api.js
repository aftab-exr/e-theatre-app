export async function api(path, data, method = data ? "POST" : "GET", signal) {
  const csrf = document.cookie.match(/(?:^|; )csrftoken=([^;]+)/)?.[1];
  const res = await fetch(path, {
    method,
    signal,
    headers: { "Content-Type": "application/json", "X-CSRFToken": csrf || "" },
    body: data ? JSON.stringify(data) : undefined,
    cache: "no-store",
  });
  if (res.status === 204) {
    if (res.headers.get("X-Media-Cleanup") === "unconfirmed")
      return { mediaCleanupUnconfirmed: true };
    return;
  }
  const body = await res.json().catch(() => {
    throw Object.assign(new Error("Server unavailable. Please retry."), {
      status: res.status,
    });
  });
  signal?.throwIfAborted();
  if (!res.ok) {
    if (
      res.status === 403 &&
      path.startsWith("/api/") &&
      body.detail?.includes("credentials")
    )
      location.reload();
    throw Object.assign(new Error(Object.values(body).flat().join(" ")), {
      status: res.status,
    });
  }
  return body;
}
