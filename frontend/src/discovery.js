// Same-origin tabs share only an invalidation signal. Each tab still fetches
// discovery through its own authenticated, permission-filtered API request.
export function discoveryChannel() {
  if (typeof BroadcastChannel !== "undefined")
    return new BroadcastChannel("e-theatre-discovery");
}

export function notifyDiscovery() {
  const channel = discoveryChannel();
  channel?.postMessage("changed");
  channel?.close();
}
