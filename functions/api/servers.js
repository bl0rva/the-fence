// /api/servers: the live NA Veterans list, at most a minute old.
import { relay } from "../../shared/relay.mjs";
import { naVeterans } from "../../shared/servers.mjs";

export const onRequestGet = relay(60, naVeterans);
