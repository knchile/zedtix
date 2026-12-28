"use client";

import { useEffect, useState } from "react";

type Props = {
  url: string;
  title: string;
  /** Short pitch used as the message text, e.g. "29 Dec · Castle Lite Arena. Tickets from K25". */
  text: string;
};

/**
 * Share an event page. On phones the main button opens the native share sheet
 * (WhatsApp, Instagram, TikTok, Messenger, SMS...). Direct links cover desktop.
 */
export function ShareButtons({ url, title, text }: Props) {
  const [canShare, setCanShare] = useState(false);
  const [copied, setCopied] = useState(false);
  const message = `🎟️ ${title}\n${text}\nGet your tickets on ZedTix: ${url}`;

  useEffect(() => {
    setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
  }, []);

  async function nativeShare() {
    try {
      await navigator.share({ title, text: `🎟️ ${title}\n${text}`, url });
    } catch {
      // User closed the share sheet; nothing to do.
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt("Copy this link:", url);
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const btn = "inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition-colors";
  return (
    <div className="mt-5">
      <p className="text-sm font-semibold text-zinc-600">Going with friends? Share this event</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {canShare && (
          <button type="button" onClick={nativeShare} className={`${btn} bg-zinc-900 text-white hover:bg-zinc-700`}>
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v14" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Share
          </button>
        )}
        <a
          className={`${btn} bg-[#25D366] text-white hover:bg-[#1ebe5a]`}
          href={`https://wa.me/?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
            <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.6-.3Z" />
          </svg>
          WhatsApp
        </a>
        <a
          className={`${btn} bg-[#1877F2] text-white hover:bg-[#0f65d6]`}
          href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
            <path d="M14 8V6.5c0-.7.5-1 1-1h2V2h-3a4 4 0 0 0-4 4v2H8v3.5h2V22h4V11.5h2.7L17 8h-3Z" />
          </svg>
          Facebook
        </a>
        <a
          className={`${btn} bg-black text-white hover:bg-zinc-800`}
          href={`https://x.com/intent/post?text=${encodeURIComponent(`🎟️ ${title}\n${text}`)}&url=${encodeURIComponent(url)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
            <path d="M17.8 3h3.1l-6.8 7.7L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.2-8.3L1.8 3h6.4l4.4 5.8L17.8 3Zm-1.1 16.2h1.7L7.4 4.7H5.6l11.1 14.5Z" />
          </svg>
          Post on X
        </a>
        <button type="button" onClick={copy} className={`${btn} border border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50`} aria-live="polite">
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" strokeLinecap="round" />
          </svg>
          {copied ? "Link copied!" : "Copy link"}
        </button>
      </div>
    </div>
  );
}
