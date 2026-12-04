import { createContext, useContext, useMemo } from 'react';
import { ClerkProvider, useClerk, useUser } from '@clerk/react';

/*
 * Optional sign-in with Clerk (Google and anything else you enable in the
 * Clerk dashboard). Set VITE_CLERK_PUBLISHABLE_KEY to turn it on. Without a key
 * the app still works: everyone joins as a guest with a typed-in name.
 */
const KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

const GUEST = { enabled: false, loaded: true, isSignedIn: false, user: null, signIn: () => {}, signOut: () => {}, openProfile: () => {} };
const AuthContext = createContext(GUEST);

export const useAuthUser = () => useContext(AuthContext);

function ClerkBridge({ children }) {
  const { isLoaded, isSignedIn, user } = useUser();
  const clerk = useClerk();
  const value = useMemo(
    () => ({
      enabled: true,
      loaded: isLoaded,
      isSignedIn: !!isSignedIn,
      user: isSignedIn
        ? {
            id: user.id,
            name: user.fullName || user.firstName || user.username || user.primaryEmailAddress?.emailAddress?.split('@')[0] || 'User',
            email: user.primaryEmailAddress?.emailAddress || '',
            imageUrl: user.hasImage ? user.imageUrl : '',
          }
        : null,
      signIn: () => clerk.openSignIn({ forceRedirectUrl: window.location.href }),
      signOut: () => clerk.signOut(),
      openProfile: () => clerk.openUserProfile(),
    }),
    [isLoaded, isSignedIn, user, clerk],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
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
