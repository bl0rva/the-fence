import { useSyncExternalStore } from "react";

// Phones held upright, and phones on their side (wide but very short, with a touch screen).
const query = window.matchMedia("(max-width: 760px), (pointer: coarse) and (max-height: 500px)");
const subscribe = (cb: () => void) => {
  query.addEventListener("change", cb);
  return () => query.removeEventListener("change", cb);
};
const isPhone = () => query.matches;

/** True while the site should use its phone layout (src/phone.css). */
export const usePhone = () => useSyncExternalStore(subscribe, isPhone);
