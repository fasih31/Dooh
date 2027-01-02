import { useEffect, useState } from 'react';

/** What is typed in a search, once the person stops typing for a moment, for a search that asks the server. */
export function useSettled(value: string) {
  const [settled, setSettled] = useState(() => value.trim());
  useEffect(() => { const timer = window.setTimeout(() => setSettled(value.trim()), 350); return () => window.clearTimeout(timer); }, [value]);
  return settled;
}
