import { useEffect, useState } from "react";
import { moveLink, newSiteReady, onOldSite } from "./move";

/** Shown on the old GitHub address once thefence.vip is up. */
export default function MoveBanner({ leaveOldCrewEntry }: { leaveOldCrewEntry: () => Promise<void> }) {
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<"idle" | "moving" | "failed">("idle");
  useEffect(() => {
    if (onOldSite) newSiteReady().then(setReady);
  }, []);
  if (!ready) return null;

  const move = async () => {
    setState("moving");
    try {
      const link = await moveLink();
      // The new address joins the crew as a new member, so take the old entry out first.
      await Promise.race([leaveOldCrewEntry(), new Promise((r) => setTimeout(r, 3000))]);
      location.href = link;
    } catch {
      setState("failed");
    }
  };
  return (
    <section className="panel move-banner">
      <div>
        <strong>The Fence has moved to thefence.vip</strong>
        <p className="sub">
          {state === "failed"
            ? "That didn't work in this browser. Use Export below, open thefence.vip and Import the file there."
            : "Take your collections, keys, pins and crew with you, then bookmark the new address."}
        </p>
      </div>
      <button className="primary" disabled={state === "moving"} onClick={move}>
        {state === "moving" ? "Moving…" : "Move my progress"}
      </button>
    </section>
  );
}
