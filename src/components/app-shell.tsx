"use client";

import { CalendarDays, ClipboardList, GraduationCap, Menu, ReceiptText, Settings, ShieldCheck, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { DemoBanner } from "./demo-banner";
import { SignOutButton } from "./sign-out-button";

const links = [
  { href: "/today", label: "Today", icon: ClipboardList },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/students", label: "Students", icon: Users },
  { href: "/invoices", label: "Invoices", icon: ReceiptText },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({ children, demoMode, isAdmin = false, pendingUserCount = 0 }: { children: React.ReactNode; demoMode: boolean; isAdmin?: boolean; pendingUserCount?: number }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeSidebar = useCallback(() => {
    setOpen(false);
    menuButtonRef.current?.focus();
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeSidebar();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, closeSidebar]);
  const navigationLinks = isAdmin ? [...links, { href: "/admin/users", label: "User approvals", icon: ShieldCheck }] : links;
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  return (
    <div className="app-frame">
      <aside id="primary-sidebar" className={`sidebar ${open ? "sidebar-open" : ""}`}>
        <div className="brand"><span className="brand-mark"><GraduationCap size={22} /></span><span>TeachNotes</span></div>
        <button className="sidebar-close" type="button" onClick={closeSidebar} aria-label="Close menu"><X /></button>
        <nav aria-label="Primary navigation">
          {navigationLinks.map(({ href, label, icon: Icon }) => {
            const active = isActive(href);
            return <Link key={href} href={href} aria-current={active ? "page" : undefined} className={active ? "active" : ""} onClick={() => setOpen(false)}><Icon size={19} /><span>{label}</span>{href === "/admin/users" && pendingUserCount > 0 && <strong className="nav-count">{pendingUserCount}</strong>}</Link>;
          })}
        </nav>
        <div className="sidebar-foot">
          {demoMode && <span className="demo-pill">Demo data</span>}
          {!demoMode && <SignOutButton />}
          <p>Calm admin for focused teaching.</p>
        </div>
      </aside>
      {open && <div className="scrim" aria-hidden="true" onClick={closeSidebar} />}
      <div className="content-frame">
        <header className="mobile-header"><button ref={menuButtonRef} type="button" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} aria-controls="primary-sidebar"><Menu /></button><span>TeachNotes</span></header>
        {demoMode && <DemoBanner />}
        <main className="page-shell">{children}</main>
      </div>
      <nav className="bottom-nav" aria-label="Mobile navigation">
        {links.slice(0, 4).map(({ href, label, icon: Icon }) => { const active = isActive(href); return <Link key={href} href={href} aria-current={active ? "page" : undefined} className={active ? "active" : ""}><Icon size={19} /><span>{label}</span></Link>; })}
      </nav>
    </div>
  );
}
