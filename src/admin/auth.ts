import { create } from 'zustand';
import type { Session } from '@supabase/supabase-js';
import { friendlyError, supabase } from './supabase';
import { ADMIN } from './paths';

/**
 * admin   – signed in with an ACTIVE staff account
 * pending – signed in, but the account is still INACTIVE (waiting for approval)
 */
export type AuthStatus = 'loading' | 'signed-out' | 'not-admin' | 'pending' | 'admin' | 'recovery';

interface AuthState {
  status: AuthStatus;
  email: string | null;
  userId: string | null;
  init: () => void;
  /** check again whether the account has been approved */
  recheck: () => Promise<void>;
  /** resolves to true when the email address must be confirmed before signing in */
  signUp: (name: string, email: string, password: string) => Promise<{ needsConfirmation: boolean }>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  sendReset: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
}

let started = false;

async function accountStatus(session: Session): Promise<AuthStatus> {
  const { data, error } = await supabase.from('admins').select('status').eq('user_id', session.user.id).maybeSingle();
  if (error) throw new Error(friendlyError(error));
  if (!data) return 'not-admin';
  return (data as { status: string }).status === 'active' ? 'admin' : 'pending';
}

export const useAuth = create<AuthState>((set, get) => {
  const evaluate = async (session: Session | null) => {
    if (!session) return set({ status: 'signed-out', email: null, userId: null });
    set({ email: session.user.email ?? null, userId: session.user.id });
    try {
      set({ status: await accountStatus(session) });
    } catch {
      set({ status: 'not-admin' });
    }
  };

  return {
    status: 'loading',
    email: null,
    userId: null,

    recheck: async () => {
      const { data } = await supabase.auth.getSession();
      await evaluate(data.session);
    },

    signUp: async (name, email, password) => {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { full_name: name.trim() },
          emailRedirectTo: `${window.location.origin}${ADMIN}/login`,
        },
      });
      if (error) throw new Error(friendlyError(error));
      return { needsConfirmation: !data.session };
    },

    init: () => {
      if (started) return;
      started = true;
      supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'PASSWORD_RECOVERY') return set({ status: 'recovery', email: session?.user.email ?? null });
        if (get().status === 'recovery' && event !== 'SIGNED_OUT') return;
        // defer: Supabase recommends not awaiting other calls inside this callback
        setTimeout(() => evaluate(session), 0);
      });
    },

    signIn: async (email, password) => {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw new Error(friendlyError(error));
    },

    signOut: async () => {
      await supabase.auth.signOut();
      set({ status: 'signed-out', email: null, userId: null });
    },

    sendReset: async (email) => {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}${ADMIN}/login`,
      });
      if (error) throw new Error(friendlyError(error));
    },

    updatePassword: async (password) => {
      const { data, error } = await supabase.auth.updateUser({ password });
      if (error) throw new Error(friendlyError(error));
      set({ status: 'loading' });
      const { data: s } = await supabase.auth.getSession();
      await evaluate(s.session ?? (data.user ? (await supabase.auth.getSession()).data.session : null));
    },
  };
});
