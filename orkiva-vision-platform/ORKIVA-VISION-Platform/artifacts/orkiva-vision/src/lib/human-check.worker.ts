import { solve } from './human-check-solver';

self.onmessage = (event: MessageEvent<{ salt: string; bits: number }>) => {
  const { salt, bits } = event.data;
  (self as unknown as Worker).postMessage({ nonce: solve(salt, bits) });
};
