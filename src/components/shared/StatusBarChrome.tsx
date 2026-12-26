import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { watchStatusBarChrome } from "@/lib/statusBarChrome";

/** Keeps the iPhone status-bar zone on the header teal (staff) or the login canvas. */
export default function StatusBarChrome() {
  const { pathname } = useLocation();
  useEffect(() => watchStatusBarChrome(() => pathname), [pathname]);
  return null;
}
