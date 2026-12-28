// /api/servers: the live NA Veterans list from robrunserverlist.com, at most a minute old.
import { relay } from "../../shared/relay.mjs";

export const onRequestGet = relay("https://robrunserverlist.com/api/servers", 60, (json) => {
  const na = (json.regions ?? []).find((r) => r.id === "na");
  if (!na?.types?.veterans?.servers?.length) throw new Error("no NA Veterans servers in the answer");
  return { ok: true, updatedAt: json.updatedAt, regions: [{ ...na, types: { veterans: na.types.veterans } }] };
});
