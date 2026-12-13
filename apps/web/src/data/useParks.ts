import { useEffect, useState } from "react";
import type { RealPark } from "@prime/parks";
import { loadParks } from "./load.js";

/** The real park catalog, loaded on its own (null while it loads; [] if it failed). */
export function useRealParks(): RealPark[] | null {
  const [parks, setParks] = useState<RealPark[] | null>(null);
  useEffect(() => {
    let live = true;
    loadParks().then((p) => { if (live) setParks(p); }, () => { if (live) setParks([]); });
    return () => { live = false; };
  }, []);
  return parks;
}
