import { useEffect, useState } from "react";
import { BrowserRouter, Link, Route, Routes } from "react-router";
import { Layout } from "./components/Layout";
import { TokenGate } from "./components/TokenGate";
import { PageHeader } from "./components/ui";
import { clearToken, getToken, UNAUTHORIZED_EVENT } from "./lib/api";
import { Docs } from "./pages/Docs";
import { History } from "./pages/History";
import { Overview } from "./pages/Overview";
import { RecordingDetail } from "./pages/RecordingDetail";
import { ReplayDetail } from "./pages/ReplayDetail";
import { Replays } from "./pages/Replays";
import { Settings } from "./pages/Settings";

function NotFound() {
  return (
    <PageHeader
      title="Page not found"
      description={
        <Link to="/" className="text-emerald-300 hover:underline">
          Back to the overview
        </Link>
      }
    />
  );
}

export function App() {
  const [authenticated, setAuthenticated] = useState(() => getToken() !== null);
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    const onUnauthorized = () => {
      clearToken();
      setExpired(true);
      setAuthenticated(false);
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  if (!authenticated) {
    return <TokenGate expired={expired} onAuthenticated={() => setAuthenticated(true)} />;
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route
          element={
            <Layout
              onSignOut={() => {
                clearToken();
                setExpired(false);
                setAuthenticated(false);
              }}
            />
          }
        >
          <Route index element={<Overview />} />
          <Route path="recordings" element={<History />} />
          <Route path="recordings/:id" element={<RecordingDetail />} />
          <Route path="replays" element={<Replays />} />
          <Route path="replays/:id" element={<ReplayDetail />} />
          <Route path="settings" element={<Settings />} />
          <Route path="docs" element={<Docs />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
