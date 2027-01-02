import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import express from "express";
import { freshStores, owner } from "../../marketplace/__tests__/support/people";
import { registerScreen } from "../service";
import playerRouter from "../../routes/player";

beforeEach(freshStores);
const server = express().use("/api/player", playerRouter).listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
after(() => { server.closeAllConnections(); server.close(); });
const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/player/events`;

async function open(key: string) {
  const stop = new AbortController();
  const response = await fetch(address, { headers: { authorization: `Device ${key}` }, signal: stop.signal });
  assert.equal(response.status, 200);
  const reader = response.body!.getReader();
  await reader.read(); // the hello
  let ended = false;
  const end = (async () => { try { while (!(await reader.read()).done); } catch { /* closed here */ } ended = true; })();
  return { ended: () => ended, end, close: () => stop.abort() };
}
const soon = () => new Promise((resolve) => setTimeout(resolve, 100));

test("one screen key keeps at most four live channels; a new one ends the oldest, and other screens aren't touched", async () => {
  const one = await registerScreen(owner, { name: "Lobby", area: "Dubai Marina", country: "AE" }, false);
  const two = await registerScreen(owner, { name: "Gate", area: "Dubai Marina", country: "AE" }, false);
  const other = await open(two.deviceKey);
  const channels = [];
  for (let i = 0; i < 7; i += 1) channels.push(await open(one.deviceKey));
  await soon();
  assert.deepEqual(channels.map((channel) => channel.ended()), [true, true, true, false, false, false, false]);
  assert.equal(other.ended(), false);
  // One that closes makes room, so the next ends nobody.
  channels[3]!.close();
  await soon();
  channels.push(await open(one.deviceKey));
  await soon();
  assert.deepEqual(channels.slice(4).map((channel) => channel.ended()), [false, false, false, false]);
  for (const channel of [other, ...channels]) channel.close();
});
