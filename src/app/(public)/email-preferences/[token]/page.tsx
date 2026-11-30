import type { Metadata } from "next";
import { PreferencesPanel } from "@/components/email-preferences/preferences-panel";
import { DalError } from "@/lib/dal/context";
import { getPreferencesByToken, type TokenPreferencesView } from "@/lib/dal/email-preferences";
import { saveAreasAction, unsubscribeAllAction } from "./actions";

export const dynamic = "force-dynamic";

// The token is a credential: keep this page out of search indexes and out of Referer headers.
export const metadata: Metadata = {
  title: "Email preferences",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function EmailPreferencesPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // Loading this page never changes anything (mail scanners prefetch links).
  let view: TokenPreferencesView | null = null;
  try {
    view = await getPreferencesByToken(token);
  } catch (err) {
    if (!(err instanceof DalError)) throw err;
  }

  return (
    <main className="mx-auto w-full max-w-xl px-4 pb-10 pt-4 sm:px-8 sm:pt-8">
      <div className="rounded-[26px] border border-line/80 bg-white p-5 shadow-card sm:p-8">
        {view ? (
          <PreferencesPanel
            token={token}
            view={view}
            unsubscribeAction={unsubscribeAllAction}
            saveAreasAction={saveAreasAction}
          />
        ) : (
          <div role="status">
            <h1 className="text-2xl font-bold tracking-tight text-charcoal">This link isn&apos;t valid or has expired</h1>
            <p className="mt-2 text-sm leading-relaxed text-stone-600">
              If you want to stop receiving marketing email from Gold Beach Youth Sports, use the link in the footer of a
              recent message, or sign in and manage your email preferences from your profile.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
