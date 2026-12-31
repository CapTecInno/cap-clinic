
import { supabase } from './client';
import { appUrl, assertAppUrlIsShareable } from '../../config/appUrl';

function confirmationRedirect(clinicId: string): string {
  const redirect = appUrl('/register/complete');
  redirect.searchParams.set('clinicId', clinicId);
  return redirect.toString();
}

export interface RegisterPayload {
  fullName: string;
  email: string;
  password: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export const authService = {
  async login(payload: LoginPayload) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: payload.email,
      password: payload.password,
    });

    if (error) throw error;

    return data;
  },

  async register(payload: RegisterPayload, clinicId: string) {
    assertAppUrlIsShareable();
    const emailRedirectTo = confirmationRedirect(clinicId);
    const { data, error } = await supabase.auth.signUp({
      email: payload.email,
      password: payload.password,
      options: {
        emailRedirectTo,
        data: {
          full_name: payload.fullName,
        },
      },
    });

    if (error) throw error;

    // Supabase may return a user with no identities for an existing address
    // rather than sending another signup email.
    if (!data.session && data.user?.identities?.length === 0) {
      const { error: resendError } = await supabase.auth.resend({
        type: 'signup',
        email: payload.email,
        options: { emailRedirectTo },
      });
      if (resendError) throw resendError;
    }

    return data;
  },

  async resendConfirmation(email: string, clinicId: string) {
    assertAppUrlIsShareable();
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: {
        emailRedirectTo: confirmationRedirect(clinicId),
      },
    });

    if (error) throw error;
  },

  async resetPassword(email: string) {
    assertAppUrlIsShareable();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: appUrl('/set-password').toString(),
    });
    if (error) throw error;
  },

  async logout() {
    const { error } = await supabase.auth.signOut();

    if (error) throw error;
  },

  async getSession() {
    const { data, error } = await supabase.auth.getSession();

    if (error) throw error;

    return data.session;
  },
};
