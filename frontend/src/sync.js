export function target(state, now, duration) {
  const elapsed = state.playing
    ? state.now - state.updated + (now - state.received) / 1000
    : 0;
  return Math.min(duration, Math.max(0, state.position + elapsed));
}

export function mergeChat(rows, message) {
  if (rows.some((row) => row.id === message.id)) return rows;
  return [...rows, message].sort((a, b) => a.id - b.id).slice(-100);
}
