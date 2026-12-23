import { useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent } from '@/components/ui/card';
import { supabase } from '@/integrations/supabase/client';
import { getApiEndpoint } from '@/config/api';
import { sendSignInEmail, sendSignUpEmail } from '@/utils/emailService';

const GoogleCallback = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const handledRef = useRef(false);

  useEffect(() => {
    if (handledRef.current) return;
    handledRef.current = true;

    const code = searchParams.get('code');
    const state = searchParams.get('state');
    const oauthError = searchParams.get('error');
    const oauthErrorDescription = searchParams.get('error_description');

    // Strip single-use OAuth parameters from the address bar immediately.
    window.history.replaceState({}, document.title, '/auth/google/callback');

    const completeGoogleSignIn = async () => {
      if (oauthError) {
        toast.error(
          oauthError === 'access_denied'
            ? 'Google sign-in was cancelled.'
            : oauthErrorDescription || 'Google sign-in failed.'
        );
        navigate('/auth/login', { replace: true });
        return;
      }

      if (!code || !state) {
        toast.error('Invalid Google sign-in response. Please try again.');
        navigate('/auth/login', { replace: true });
        return;
      }

      try {
        const redirectUri = `${window.location.origin}/auth/google/callback`;
        const response = await fetch(getApiEndpoint('auth/google/callback'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            code,
            state,
            redirect_uri: redirectUri,
          }),
        });

        let data: any = null;
        try {
          data = await response.json();
        } catch {
          data = null;
        }

        if (!response.ok || !data?.token_hash) {
          throw new Error(data?.detail || 'Failed to complete Google sign-in.');
        }

        const { data: verifyData, error: verifyError } = await supabase.auth.verifyOtp({
          token_hash: data.token_hash,
          type: 'magiclink',
        });

        if (verifyError) {
          throw new Error(verifyError.message || 'Failed to establish session.');
        }

        toast.success(data.is_new_user ? 'Welcome to Interview Vault!' : 'Welcome back!');

        // Send welcome / login alert email (non-blocking; respects Account Settings -> Email alerts)
        if (verifyData?.user?.user_metadata?.email_alerts_enabled !== false) {
          try {
            if (data.is_new_user) {
              void sendSignUpEmail(data.email, data.full_name || '');
            } else {
              void sendSignInEmail(data.email, data.full_name || '');
            }
          } catch {
            // Ignore non-fatal email notification failures
          }
        }

        navigate('/applications', { replace: true });
      } catch (err: any) {
        toast.error(err?.message || 'Unable to sign in with Google. Please try again.');
        navigate('/auth/login', { replace: true });
      }
    };

    void completeGoogleSignIn();
  }, [navigate, searchParams]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-primary/5 via-background to-secondary/5 p-4">
      <Card className="glass-card shadow-card w-full max-w-md">
        <CardContent className="flex flex-col items-center justify-center py-12 space-y-4 text-center">
          <img
            src="/logo.png"
            alt="Interview Vault Logo"
            className="h-20 w-20 object-contain"
          />
          <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-foreground">
              Signing you in with Google...
            </h2>
            <p className="text-sm text-muted-foreground">
              Please wait while we verify your account securely.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default GoogleCallback;
