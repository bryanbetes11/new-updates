import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import './team-login.css';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { isPasswordRecoveryUrl, passwordResetRedirectUrl, recoveryRedirectPath } from '../lib/authRedirect';

type LoginView = 'login' | 'account';
type AccountUpdateMode = 'password' | 'email';

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<LoginView>('login');
  const [accountUpdateMode, setAccountUpdateMode] = useState<AccountUpdateMode>('password');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSent, setForgotSent] = useState(false);
  const [forgotLoading, setForgotLoading] = useState(false);
  const { signIn, user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const isRecoveryLink = isPasswordRecoveryUrl(location.search, location.hash);
  const params = new URLSearchParams(location.search);
  const redirectTo = params.get('redirect') || '/dashboard';
  const prefillEmail = params.get('email') || '';
  const inviteCreateAccountLink = `/register${location.search}`;

  const getLoginErrorMessage = (error: Error & { code?: string }) => {
    const message = error.message || 'Unable to sign in. Please try again.';
    const isInvalidCredentials =
      error.code === 'invalid_credentials' ||
      message.toLowerCase().includes('invalid login credentials');

    if (!isInvalidCredentials) return message;

    if (params.get('email')) {
      return 'Invalid email or password. If this is your first time using ServeSync, use Create Account from the invite link first.';
    }

    return 'Invalid email or password. Try again or use Forgot password to reset it.';
  };

  useEffect(() => {
    if (isRecoveryLink) {
      navigate(recoveryRedirectPath(location.search, location.hash), { replace: true });
      return;
    }

    if (prefillEmail) {
      setEmail(prefillEmail);
      setForgotEmail(prefillEmail);
    }

    if (user) navigate(redirectTo, { replace: true });
  }, [isRecoveryLink, location.hash, location.search, navigate, user, redirectTo, prefillEmail]);

  if (user || isRecoveryLink) return null;

  const openAccountUpdate = (mode: AccountUpdateMode) => {
    setView('account');
    setAccountUpdateMode(mode);
    setForgotEmail(email);
    setForgotSent(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const { error } = await signIn(email, password);
    setLoading(false);

    if (error) {
      toast('error', getLoginErrorMessage(error));
    } else {
      navigate(redirectTo);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotEmail) return;

    setForgotLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(forgotEmail.trim().toLowerCase(), {
      redirectTo: passwordResetRedirectUrl,
    });
    setForgotLoading(false);

    if (error) {
      toast('error', 'Failed to send reset email. Please try again.');
    } else {
      setForgotSent(true);
    }
  };

  const backToLogin = () => {
    setForgotSent(false);
    setView('login');
  };

  return (
    <div className="team-login">
      <aside className="tl-photo">
        <img src="/worship/praying.webp" alt="" width="884" height="1326" />
        <Link to="/landing" className="tl-ministry">
          <img src="/worship/icon.png" alt="" width="36" height="36" /> MCJC Worship
        </Link>
        <a className="tl-credit" href="https://unsplash.com/photos/young-adults-gathered-looking-upwards-with-hands-raised-GFjzuJGTDvA">
          Photo by Amonwat Dumkrut
        </a>
      </aside>
      <section aria-label="ServeSync account" className="tl-main">
        <div className="tl-panel">
          <div className="tl-brand"><img src="/servesync-mark-transparent.png" alt="" width="35" height="35" />ServeSync</div>
          {view === 'login' ? (
            <>
              <h1>Welcome back</h1>
              <p>Sign in to see your schedule and setlists.</p>
              {params.get('account-deletion') === 'requested' && (
                <p role="status" className="tl-notice">Your account access has ended and your deletion request is being processed. Contact ServeSync support if you need help with the request.</p>
              )}
              <form onSubmit={handleSubmit}>
                <div>
                  <label htmlFor="login-email">Email address</label>
                  <input id="login-email" type="email" value={email} onChange={e => setEmail(e.target.value)}
                    placeholder="you@example.com" autoComplete="email" required />
                </div>
                <div>
                  <div className="tl-row">
                    <label htmlFor="login-password">Password</label>
                    <button data-preserve-label-case type="button" onClick={() => openAccountUpdate('password')}>Forgot password?</button>
                  </div>
                  <div className="tl-password">
                    <input id="login-password" type={showPw ? 'text' : 'password'} value={password}
                      onChange={e => setPassword(e.target.value)} autoComplete="current-password" required />
                    <button type="button" aria-label={showPw ? 'Hide password' : 'Show password'} onClick={() => setShowPw(!showPw)}>
                      {showPw ? <EyeOff size={19} /> : <Eye size={19} />}
                    </button>
                  </div>
                </div>
                <button type="submit" disabled={loading || !email || !password}>{loading ? 'Signing in…' : 'Sign in'}</button>
              </form>
              <p className="tl-invite">
                {params.get('email')
                  ? <>New to ServeSync? <Link to={inviteCreateAccountLink}>Create an account</Link></>
                  : <>New to the team? Ask your church admin for an invite.</>}
              </p>
              <button data-preserve-label-case type="button" className="tl-email" onClick={() => openAccountUpdate('email')}>Change my email address</button>
            </>
          ) : (
            <>
              <button data-preserve-label-case type="button" className="tl-back" onClick={backToLogin}><ArrowLeft size={15} /> Back to sign in</button>
              {forgotSent ? (
                <div role="status">
                  <CheckCircle2 className="tl-success" size={34} />
                  <h1>Check your email</h1>
                  <p>Follow the link sent to <strong>{forgotEmail}</strong> to set a new password. Check your spam folder if you don’t see it.</p>
                </div>
              ) : accountUpdateMode === 'password' ? (
                <>
                  <h1>Reset password</h1>
                  <p>Enter the email you use for ServeSync and we’ll send you a reset link.</p>
                  <form onSubmit={handleForgot}>
                    <div>
                      <label htmlFor="account-update-email">Email address</label>
                      <input id="account-update-email" type="email" value={forgotEmail} onChange={e => setForgotEmail(e.target.value)}
                        placeholder="you@example.com" autoComplete="email" required />
                    </div>
                    <button data-preserve-label-case type="submit" disabled={forgotLoading || !forgotEmail}>{forgotLoading ? 'Sending…' : 'Send reset link'}</button>
                  </form>
                </>
              ) : (
                <>
                  <h1>Change your email</h1>
                  <p>Sign in with your current address, open <strong>Profile</strong> and choose <strong>Email</strong>. We’ll send a confirmation link to your new address.</p>
                  <button data-preserve-label-case type="button" className="tl-primary" onClick={backToLogin}>Sign in to continue</button>
                </>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
