// A scope selects a browser copy. It never grants access to a server resource.
export function deviceKey(profile) {
  if (!profile || !Array.isArray(profile.roles) || !profile.csrf) return null;
  if (
    profile.username === undefined &&
    profile.roles.length === 0 &&
    profile.deviceScope === undefined
  )
    return { key: "soko.personal.v2.guest", area: "sessionStorage" };
  if (
    profile.username &&
    typeof profile.deviceScope === "string" &&
    /^[a-f0-9]{64}$/.test(profile.deviceScope)
  )
    return { key: "soko.personal.v2." + profile.deviceScope, area: "localStorage" };
  return null;
}

function validTask(task) {
  return (
    typeof task?.id === "string" &&
    /^[a-f0-9-]{36}$/.test(task.id) &&
    typeof task.title === "string" &&
    typeof task.done === "boolean" &&
    typeof task.when === "string" &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(task.when) &&
    Number.isFinite(Date.parse(task.when + "+03:00")) &&
    (task.eventId === undefined || typeof task.eventId === "string")
  );
}

export function openCopy(storage, key) {
  let snapshot = storage.getItem(key);
  const data = snapshot === null ? null : JSON.parse(snapshot);
  if (
    snapshot !== null &&
    !(
      Array.isArray(data?.tasks) &&
      data.tasks.every(validTask) &&
      Array.isArray(data.cards) &&
      data.cards.every(
        (card) => typeof card?.question === "string" && typeof card.answer === "string",
      )
    )
  )
    throw Error("Invalid saved copy");
  return {
    data,
    write(next) {
      // Catch stale saves and deletes, including a copy erased by another tab.
      if (storage.getItem(key) !== snapshot) return false;
      const value = next === null ? null : JSON.stringify(next);
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, value);
      snapshot = value;
      return true;
    },
  };
}
