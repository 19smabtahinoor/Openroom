import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { proUntil } from './pro';
import { AuthenticateWithRedirectCallback, ClerkFailed, ClerkProvider, useClerk, useUser } from '@clerk/react';

/*
 * Optional sign-in with Clerk (Google and anything else you enable in the
 * Clerk dashboard). Set VITE_CLERK_PUBLISHABLE_KEY to turn it on. Without a key
 * the app still works: everyone joins as a guest with a typed-in name.
 */
const KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

const noop = () => {};
const GUEST = {
  enabled: false,
  loaded: true,
  isSignedIn: false,
  user: null,
  signIn: noop,
  signInWithGoogle: noop,
  signOut: noop,
  openProfile: noop,
  getToken: async () => null,
};
const AuthContext = createContext(GUEST);

export const useAuthUser = () => useContext(AuthContext);

function FailFlag({ onFail }) {
  useEffect(() => onFail(), [onFail]);
  return null;
}

function ClerkBridge({ children }) {
  const { isLoaded, isSignedIn, user } = useUser();
  const clerk = useClerk();
  const [failed, setFailed] = useState(false);

  // If Clerk can't load (wrong key for this domain, blocked network...), don't
  // leave people stuck on "Loading…": fall back to guest mode after a while.
  useEffect(() => {
    if (isLoaded) return;
    const t = setTimeout(() => setFailed(true), 15000);
    return () => clearTimeout(t);
  }, [isLoaded]);

  const value = useMemo(
    () => failed && !isLoaded ? { ...GUEST, failed: true } : ({
      enabled: true,
      loaded: isLoaded,
      isSignedIn: !!isSignedIn,
      user: isSignedIn
        ? {
            id: user.id,
            name: user.fullName || user.firstName || user.username || user.primaryEmailAddress?.emailAddress?.split('@')[0] || 'User',
            email: user.primaryEmailAddress?.emailAddress || '',
            imageUrl: user.hasImage ? user.imageUrl : '',
            proUntil: proUntil(user.publicMetadata),
          }
        : null,
      signIn: () => clerk.openSignIn({ forceRedirectUrl: window.location.href }),
      // One click straight to Google; falls back to Clerk's sign-in modal.
      signInWithGoogle: async () => {
        const back = window.location.href;
        try {
          await clerk.client.signIn.authenticateWithRedirect({
            strategy: 'oauth_google',
            redirectUrl: `${window.location.origin}/sso-callback`,
            redirectUrlComplete: back,
          });
        } catch (e) {
          console.warn('[auth] Google redirect failed, opening sign-in', e);
          clerk.openSignIn({ forceRedirectUrl: back });
        }
      },
      getToken: async () => (clerk.session ? clerk.session.getToken() : null),
      signOut: () => clerk.signOut(),
      openProfile: () => clerk.openUserProfile(),
    }),
    [failed, isLoaded, isSignedIn, user, clerk],
  );
  return (
    <AuthContext.Provider value={value}>
      <ClerkFailed>
        <FailFlag onFail={() => setFailed(true)} />
      </ClerkFailed>
      {children}
    </AuthContext.Provider>
  );
}

const appearance = {
  variables: {
    colorPrimary: '#111827',
    borderRadius: '14px',
    fontFamily: "'Google Sans', Roboto, 'Segoe UI', system-ui, sans-serif",
  },
};

export function AuthProvider({ children }) {
  if (!KEY) return <AuthContext.Provider value={GUEST}>{children}</AuthContext.Provider>;
  return (
    <ClerkProvider publishableKey={KEY} afterSignOutUrl="/" appearance={appearance}>
      <ClerkBridge>{children}</ClerkBridge>
    </ClerkProvider>
  );
}

/** Finishes the Google redirect and sends the user back to where they were. */
export function SsoCallback() {
  if (!KEY) return null;
  return (
    <div className="sso-wait">
      <div className="spinner" />
      <p>Signing you in…</p>
      <AuthenticateWithRedirectCallback />
    </div>
  );
}
