
import { supabase } from './client';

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
    const redirect = new URL('/register/complete', window.location.origin);
    redirect.searchParams.set('clinicId', clinicId);
    const { data, error } = await supabase.auth.signUp({
      email: payload.email,
      password: payload.password,
      options: {
        emailRedirectTo: redirect.toString(),
        data: {
          full_name: payload.fullName,
        },
      },
    });

    if (error) throw error;

    return data;
  },

  async resendConfirmation(email: string, clinicId: string) {
    const redirect = new URL('/register/complete', window.location.origin);
    redirect.searchParams.set('clinicId', clinicId);
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: {
        emailRedirectTo: redirect.toString(),
      },
    });

    if (error) throw error;
  },

  async resetPassword(email: string) {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/set-password`,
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
