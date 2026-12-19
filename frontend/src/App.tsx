import { useEffect, useState } from "react";
import { apiClient, getStoredTokens, setStoredTokens } from "./api/client";
import type { User } from "./types/api";
import { AuthScreen } from "./components/AuthScreen";
import { CandidateDashboard } from "./components/CandidateDashboard";
import { AdminDashboard } from "./components/AdminDashboard";

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    const tokens = getStoredTokens();
    if (!tokens?.accessToken) {
      setCheckingSession(false);
      return;
    }

    apiClient
      .get<{ user: User }>("/auth/me")
      .then((res) => setUser(res.data.user))
      .catch(() => setStoredTokens(null))
      .finally(() => setCheckingSession(false));
  }, []);

  const handleLogout = async () => {
    const tokens = getStoredTokens();
    try {
      if (tokens?.refreshToken) {
        await apiClient.post("/auth/logout", { refreshToken: tokens.refreshToken });
      }
    } finally {
      setStoredTokens(null);
      setUser(null);
    }
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Loading session...
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onAuthenticated={setUser} />;
  }

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between">
          <div>
            <h1 className="font-bold text-slate-900">Interview Scheduling System</h1>
            <p className="text-xs text-slate-500">
              Signed in as {user.name} ({user.email}) —{" "}
              <span className="font-semibold">{user.role}</span>
            </p>
          </div>
          <div className="flex items-center gap-3">
            <a
              href="http://localhost:5000/api-docs"
              target="_blank"
              rel="noreferrer"
              className="text-xs text-slate-600 hover:text-slate-900 underline"
            >
              Swagger API Docs
            </a>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="text-sm px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 cursor-pointer"
            >
              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6">
        {user.role === "ADMIN" ? <AdminDashboard /> : <CandidateDashboard />}
      </main>
    </div>
  );
}

export default App;
