import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { Shell } from './components/Shell';
import { supabase } from './lib/db';
import { EnrichProvider } from './lib/enrich';
import { useOps } from './lib/ops';
import { StoreProvider, useStore } from './lib/store';
import { LibraryPage } from './pages/LibraryPage';
import { Authors } from './pages/Authors';
import { BookPage } from './pages/Pages';
import { Notes } from './pages/Notes';
import { Review } from './pages/Review';

const OakTable = lazy(() => import('./pages/OakTable').then((m) => ({ default: m.OakTable })));
const Reader = lazy(() => import('./pages/Reader').then((m) => ({ default: m.Reader })));
import { Settings } from './pages/Settings';

/** First run: makes the default "Reading List". */
function FirstRun() {
  const { data, loading, setting, saveSetting } = useStore();
  const ops = useOps();
  const ran = useRef(false);
  useEffect(() => {
    if (loading || ran.current || setting('setup.readingList', false)) return;
    ran.current = true;
    if (!data.bk_lists.some((l) => l.name === 'Reading List')) void ops.createList('Reading List', true).then(() => saveSetting('setup.readingList', true));
    else saveSetting('setup.readingList', true);
  }, [loading, data.bk_lists, ops, setting, saveSetting]);
  return null;
}

function Routed() {
  const { loading, error } = useStore();
  if (loading) return <div className="empty">Opening the archives…</div>;
  if (error === 'SETUP') return (
    <div className="page" style={{ maxWidth: 560 }}>
      <h1>One-time setup</h1>
      <p>The database tables aren’t there yet. In Supabase (project SavStanfield), open the SQL Editor, paste in <code>supabase/001-books.sql</code> from the repo, click Run, then reload this page.</p>
    </div>
  );
  if (error) return <div className="empty">Couldn’t load your library: {error}</div>;
  return (
    <>
      <FirstRun />
      <Routes>
        <Route path="/" element={<Suspense fallback={<div className="oak" />}><OakTable /></Suspense>} />
        <Route path="/library" element={<LibraryPage scope="all" />} />
        <Route path="/library/status/:status" element={<LibraryPage scope="status" />} />
        <Route path="/list/:id" element={<LibraryPage scope="list" />} />
        <Route path="/tag/:id" element={<LibraryPage scope="tag" />} />
        <Route path="/view/:id" element={<LibraryPage scope="view" />} />
        <Route path="/book/:id" element={<BookPage />} />
        <Route path="/read/:id" element={<Suspense fallback={<div className="reader-msg">Opening…</div>}><Reader /></Suspense>} />
        <Route path="/authors" element={<Authors />} />
        <Route path="/author/:id" element={<LibraryPage scope="author" />} />
        <Route path="/series/:id" element={<LibraryPage scope="series" />} />
        <Route path="/notes" element={<Notes />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/review" element={<Review />} />
        <Route path="*" element={<div className="empty">That page doesn’t exist. <Link to="/" className="alink">Go home</Link></div>} />
      </Routes>
    </>
  );
}

function SignIn() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [linkMode, setLinkMode] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  return (
    <div className="signin">
      <form className="panel" onSubmit={async (e) => {
        e.preventDefault(); setErr(''); setBusy(true);
        if (!linkMode) {
          const { error } = await supabase!.auth.signInWithPassword({ email, password });
          if (error) setErr(/invalid login/i.test(error.message) ? 'Wrong email or password. It’s the same as Sav Stanfield.' : error.message);
        } else {
          const { error } = await supabase!.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin } });
          if (error) setErr(error.message); else setSent(true);
        }
        setBusy(false);
      }}>
        <div className="brand" style={{ fontSize: 22, marginBottom: 6 }}><img src="/mark.svg" alt="" style={{ width: 34, height: 34 }} />Archives</div>
        {sent ? <p>Check <b>{email}</b> for a sign-in link.</p> : <>
          <label className="field"><span className="label">Email</span><input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          {!linkMode && <label className="field"><span className="label">Password</span><input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>}
          <div className="row">
            <button className="btn primary" disabled={busy}>{busy ? 'One moment…' : linkMode ? 'Email me a link' : 'Sign in'}</button>
            <button type="button" className="btn ghost" onClick={() => { setLinkMode(!linkMode); setErr(''); }}>{linkMode ? 'Use a password' : 'Email me a link instead'}</button>
          </div>
        </>}
        {err && <p style={{ color: 'var(--danger)', margin: 0 }}>{err}</p>}
      </form>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState<'unknown' | 'in' | 'out'>(supabase ? 'unknown' : 'in');
  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session ? 'in' : 'out'));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s ? 'in' : 'out'));
    return () => sub.subscription.unsubscribe();
  }, []);
  if (session === 'unknown') return null;
  if (session === 'out') return <SignIn />;
  return <BrowserRouter><StoreProvider><EnrichProvider><Shell><Routed /></Shell></EnrichProvider></StoreProvider></BrowserRouter>;
}
