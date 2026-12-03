"use client";

import { ClipboardList, LayoutDashboard, LogOut } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { signOut } from "@/lib/auth-client";
import { clearSensitiveCaches } from "@/lib/pwa";
import { initials } from "@/lib/utils";

/**
 * Header control for signed-in visitors on public pages (landing, registration, contact).
 * Shows who they are signed in as, links into the portal and signs out in place, so a
 * parent mid-registration is never shown a "Sign in" button they do not need.
 */
export function PublicAccountMenu({ name, email, image }: { name: string; email: string; image: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const firstName = name.trim().split(/\s+/)[0] || email;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function handleSignOut() {
    setBusy(true);
    try {
      // Purge offline emergency sheets (medical data) before the session ends.
      await clearSensitiveCaches();
      await signOut();
    } finally {
      setOpen(false);
      setBusy(false);
      // Stay on the public page the visitor was on; it re-renders signed out.
      router.refresh();
    }
  }

  const itemClass = "flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium text-stone-700 hover:bg-alabaster";

  return (
    <div ref={rootRef} className="relative" data-testid="public-account-menu">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu, signed in as ${name}`}
        className="flex items-center gap-2.5 rounded-full border border-line bg-white py-1 pl-1 pr-3 shadow-sm hover:bg-alabaster focus:outline-none focus-visible:ring-2 focus-visible:ring-periwinkle/60 sm:pr-4"
      >
        <span className="relative flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-charcoal text-[11px] font-bold text-white">
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={image} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
          ) : (
            initials(name)
          )}
        </span>
        <span className="flex min-w-0 flex-col items-start leading-tight">
          <span className="hidden text-[10px] font-medium uppercase tracking-wide text-emerald-700 sm:flex sm:items-center sm:gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden /> Signed in
          </span>
          <span className="max-w-[9rem] truncate text-sm font-semibold text-charcoal">{firstName}</span>
        </span>
      </button>

      {open ? (
        <div role="menu" className="absolute right-0 top-12 z-40 w-64 rounded-2xl border border-line bg-white p-2 shadow-xl">
          <div className="px-3 py-2.5">
            <p className="truncate text-sm font-semibold text-charcoal">{name}</p>
            <p className="truncate text-xs text-stone-500">{email}</p>
          </div>
          <div className="my-1 border-t border-line-soft" />
          <Link href="/dashboard" role="menuitem" className={itemClass} onClick={() => setOpen(false)}>
            <LayoutDashboard className="h-4 w-4" aria-hidden /> Go to my dashboard
          </Link>
          <Link href="/registrations" role="menuitem" className={itemClass} onClick={() => setOpen(false)}>
            <ClipboardList className="h-4 w-4" aria-hidden /> My registrations
          </Link>
          <div className="my-1 border-t border-line-soft" />
          <button type="button" role="menuitem" onClick={handleSignOut} disabled={busy} className={`${itemClass} disabled:opacity-60`}>
            <LogOut className="h-4 w-4" aria-hidden />
            {busy ? "Signing out…" : "Sign out"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
