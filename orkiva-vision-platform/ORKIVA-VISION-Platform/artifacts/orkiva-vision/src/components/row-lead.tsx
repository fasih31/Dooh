import { Tile } from '@/components/rows';
import type { Kind } from '@/lib/kinds';

/** A row's picture where the row ends in an amount: on the narrowest phones it gives its room to the name. */
export function Lead({ kind }: { kind: Kind }) {
  return <span className="contents max-[359px]:hidden"><Tile kind={kind} /></span>;
}
