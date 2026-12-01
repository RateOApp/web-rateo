"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { isObjectId } from "@/lib/format";

/** The query param the chat profile sheet adds when it opens a full profile. */
export const CHAT_RETURN_PARAM = "chat";

/** `?chat=<userId>` → `/dashboard/messages/<userId>`, or null when absent/invalid. */
export function useChatReturnHref(): string | null {
  const id = useSearchParams().get(CHAT_RETURN_PARAM);
  return id && isObjectId(id) ? `/dashboard/messages/${id}` : null;
}

/**
 * "Back to chat" pill shown on a full profile opened from a conversation.
 * Renders nothing unless the URL carries `?chat=<userId>`. A client component
 * so the (cached, public) company page stays static - wrap it in <Suspense>
 * on server pages, as `useSearchParams` requires.
 */
export function BackToChatLink() {
  const href = useChatReturnHref();
  if (!href) return null;
  return (
    <Link
      href={href}
      className="inline-flex w-fit items-center gap-1.5 rounded-full border border-border bg-white px-3 py-1.5 text-sm font-medium text-brand-900 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
      Back to chat
    </Link>
  );
}
