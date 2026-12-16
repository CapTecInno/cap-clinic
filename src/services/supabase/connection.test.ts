
import { supabase } from './client';

export const testSupabaseConnection = async () => {
  const { error } = await supabase.auth.getSession();

  if (error) {
    console.error('Supabase connection failed:', error.message);
    return false;
  }

  console.log('Supabase client initialized successfully.');
  return true;
};
