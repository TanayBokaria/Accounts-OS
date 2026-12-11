export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <div className="login card">
      <h1>Accounts <span style={{ color: 'var(--gold)' }}>OS</span></h1>
      <p className="sub">Find The Gap · The Stubborn Baker</p>
      {error && <div className="err">{error}</div>}
      <a className="btn primary" href="/api/auth/login">Sign in with Google</a>
      <p className="muted small" style={{ marginTop: 16 }}>Use your intermode.in or findthegap.in account.</p>
    </div>
  );
}
