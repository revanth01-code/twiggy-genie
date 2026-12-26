const indiaClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

// A presentation hint only. Availability always comes from commerce.
export function mealContext(at = new Date()) {
  const time = indiaClock.format(at);
  const hour = Number(time.slice(0, 2));
  const meal =
    hour < 5 || hour >= 23
      ? "late night"
      : hour < 11
        ? "breakfast"
        : hour < 16
          ? "lunch"
          : hour < 19
            ? "evening snacks"
            : "dinner";
  return { time, meal };
}
