import { useEffect, useState } from "react";
import { loadAppArabic, siteLang } from "@/lib/site-lang";

/**
 * Pages with forms (sign in, create account, password, contact) show messages from the server.
 * Their Arabic lives with the app's words, so on Arabic pages it is loaded here and the page
 * shows again once it has arrived.
 */
export function useAppArabic(): void {
  const [, setLoaded] = useState(0);
  useEffect(() => {
    if (siteLang() !== "ar") return;
    let live = true;
    void loadAppArabic().then(() => { if (live) setLoaded((n) => n + 1); });
    return () => { live = false; };
  }, []);
}
