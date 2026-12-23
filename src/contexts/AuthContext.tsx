import React, { createContext, useContext, useEffect, useState } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase, supabaseAdmin } from '@/integrations/supabase/client';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { sendSignUpEmail, sendSignInEmail } from '@/utils/emailService';
import { getApiEndpoint } from '@/config/api';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signIn: (email: string, password: string, provider?: 'google' | 'azure') => Promise<{ error: any }>;
  signInWithGoogle: () => Promise<{ error: any }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: any }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    let subscription: any;

    // Check active session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      setLoading(false);
    });

    // Set up auth state listener
    const { data } = supabase.auth.onAuthStateChange(
      (event, session) => {
        setSession(session);
        setUser(session?.user ?? null);
      }
    );

    subscription = data.subscription;

    return () => subscription?.unsubscribe();
  }, []);

  const signInWithGoogle = async (): Promise<{ error: any }> => {
    try {
      const redirectUri = `${window.location.origin}/auth/google/callback`;
      const response = await fetch(
        `${getApiEndpoint('auth/google/url')}?redirect_uri=${encodeURIComponent(redirectUri)}`
      );

      let data: any = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }

      if (!response.ok || !data?.url) {
        return {
          error: {
            message: data?.detail || 'Failed to start Google sign-in.',
          },
        };
      }

      window.location.href = data.url;
      return { error: null };
    } catch (error: any) {
      return {
        error: {
          message: error?.message || 'Unable to connect to authentication server.',
        },
      };
    }
  };

  const signIn = async (email: string, password: string, provider?: 'google' | 'azure') => {
    // Handle Google OAuth via backend .env credentials
    if (provider === 'google') {
      return signInWithGoogle();
    }

    // Handle other OAuth providers
    if (provider) {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: provider,
        options: {
          redirectTo: `${window.location.origin}/applications`,
        },
      });

      if (error) {
        return { error };
      }

      // OAuth will redirect, so we don't need to navigate here
      return { error: null };
    }

    // Handle email/password sign-in
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (!error && data.user) {
      toast.success('Welcome back!');

      // Send login alert email (non-blocking; respects Account Settings -> Email alerts)
      if (data.user.user_metadata?.email_alerts_enabled !== false) {
        try {
          await sendSignInEmail(email, data.user.user_metadata?.full_name);
        } catch (emailError) {
          console.warn('⚠️ Email notification failed, but login succeeded:', emailError);
        }
      }

      navigate('/applications');
    }

    return { error };
  };

  const signUp = async (
    email: string,
    password: string,
    fullName: string
  ) => {
    // First, check if email already exists in the system (auth.users)
    try {
      const { data: emailExists, error: checkError } = await supabase
        .rpc('check_email_exists', { email_to_check: email });

      if (checkError) {
        console.warn('Email deduplication check failed:', checkError);
      } else if (emailExists) {
        return {
          error: {
            message: 'This email address is already registered. Please use a different email or try logging in.'
          }
        };
      }
    } catch (checkError) {
      console.warn('Email deduplication check failed:', checkError);
    }

    const redirectUrl = `${window.location.origin}/auth/email-confirmation`;

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: redirectUrl,
        data: {
          full_name: fullName,
        },
      },
    });

    // Check for duplicate email error from Supabase
    if (error) {
      // Supabase returns specific error messages for duplicate emails
      if (error.message.includes('already registered') ||
        error.message.includes('already exists') ||
        error.message.includes('User already registered')) {
        return { error: { message: 'This email address is already registered. Please use a different email or try logging in.' } };
      }
      return { error };
    }

    if (data.user) {
      // CRITICAL: Manually insert into user_emails table as a fallback
      // This ensures the record exists even if the database trigger fails
      try {
        const { error: insertError } = await supabaseAdmin
          .from('user_emails')
          .insert({
            user_id: data.user.id,
            email: email.toLowerCase()
          });

        if (insertError) {
          console.warn('⚠️ Manual user_emails insert failed:', insertError);
          // Show error to user for debugging
          toast.error(`Failed to save email: ${insertError.message || 'Unknown error'}`);
        } else {
          console.log('✅ Successfully inserted into user_emails table');
        }
      } catch (insertError: any) {
        console.warn('⚠️ Unexpected error during user_emails insert:', insertError);
        toast.error(`Unexpected error saving email: ${insertError.message || 'Unknown error'}`);
      }

      toast.success('Account created successfully! Check your email.');

      // Send welcome email (non-blocking)
      try {
        await sendSignUpEmail(email, fullName);
      } catch (emailError) {
        console.warn('⚠️ Email notification failed, but signup succeeded:', emailError);
      }

      navigate('/auth/login');
    }

    return { error: null };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setSession(null);
    toast.success('Signed out successfully');
    navigate('/');
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        loading,
        signIn,
        signInWithGoogle,
        signUp,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
