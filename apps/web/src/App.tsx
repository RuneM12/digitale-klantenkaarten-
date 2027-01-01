import { useEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./lib/auth";
import { LoginPage } from "./pages/LoginPage";
import { SetPasswordPage } from "./pages/SetPasswordPage";
import { MerchantHomePage } from "./pages/MerchantHomePage";
import { AdminPage } from "./pages/AdminPage";
import { StartPage } from "./pages/StartPage";
import { CustomerPage } from "./pages/CustomerPage";
import { ScannedCardPage } from "./pages/ScannedCardPage";
import type { ReactNode } from "react";

function RequireLogin({ children, loginPath = "/login" }: { children: ReactNode; loginPath?: string }) {
  const { session, loading } = useAuth();
  if (loading) return <p className="center muted">Laden…</p>;
  if (!session) return <Navigate to={loginPath} replace />;
  return <>{children}</>;
}

// De app van de zaak en het beheer heten "Klantenbeheer". De klantenpagina houdt de naam uit
// index.html ("Klantenkaart"): die ziet de klant op zijn beginscherm en in een gedeelde link.
function useAppName() {
  const { pathname } = useLocation();
  const customerPage = pathname.startsWith("/s/");
  useEffect(() => {
    const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const homeTitle = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
    if (customerPage || !manifest || !homeTitle) return;
    const old = [document.title, manifest.href, homeTitle.content];
    document.title = "Klantenbeheer";
    manifest.href = "/manifest-kassa.webmanifest";
    homeTitle.content = "Klantenbeheer";
    return () => { [document.title, manifest.href, homeTitle.content] = old; };
  }, [customerPage]);
}

export function App() {
  useAppName();
  return (
    <Routes>
      <Route path="/s/:slug" element={<CustomerPage />} />
      <Route path="/k/:id" element={<ScannedCardPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/wachtwoord" element={<SetPasswordPage />} />
      <Route path="/" element={<RequireLogin><StartPage /></RequireLogin>} />
      <Route path="/app" element={<RequireLogin><MerchantHomePage /></RequireLogin>} />
      <Route path="/beheer" element={<LoginPage variant="beheer" />} />
      <Route path="/admin" element={<RequireLogin loginPath="/beheer"><AdminPage /></RequireLogin>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
