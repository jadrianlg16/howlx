import { signOut } from "next-auth/react";

import { resetAnalyses } from "@/app/_components/main/analysisStore";

/**
 * Call data the app keeps in the browser. The recordings and answers of one
 * account must not greet whoever signs in next on the same computer.
 */
const SESSION_KEYS = ["howlx-files", "howlx-selected-index"];
const LOCAL_KEYS = ["ragChatCallIds", "ragChatResponse", "ragChatQuestion"];

export async function signOutAndClear(callbackUrl: string) {
  // First, while the page is still here: signOut navigates away. The page is
  // left at once, so nothing writes the keys back.
  resetAnalyses();
  const result = await signOut({ callbackUrl, redirect: false });
  SESSION_KEYS.forEach((key) => sessionStorage.removeItem(key));
  LOCAL_KEYS.forEach((key) => localStorage.removeItem(key));
  if (result?.url) window.location.href = result.url;
}
