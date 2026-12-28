import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./lib/auth";
import { LoginPage } from "./pages/LoginPage";
import { SetPasswordPage } from "./pages/SetPasswordPage";
import { MerchantHomePage } from "./pages/MerchantHomePage";
import { AdminPage } from "./pages/AdminPage";
import { StartPage } from "./pages/StartPage";
import { CustomerPage } from "./pages/CustomerPage";
import type { ReactNode } from "react";

// Wie niet aangemeld is, komt altijd op het aanmeldscherm voor handelaars, ook via /admin.
// De beheerder gaat van daaruit verder via "Aanmelden beheerder" (/beheer).
function RequireLogin({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  if (loading) return <p className="center muted">Laden…</p>;
  if (!session) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <Routes>
      <Route path="/s/:slug" element={<CustomerPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/wachtwoord" element={<SetPasswordPage />} />
      <Route path="/" element={<RequireLogin><StartPage /></RequireLogin>} />
      <Route path="/app" element={<RequireLogin><MerchantHomePage /></RequireLogin>} />
      <Route path="/beheer" element={<LoginPage variant="beheer" />} />
      <Route path="/admin" element={<RequireLogin><AdminPage /></RequireLogin>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
