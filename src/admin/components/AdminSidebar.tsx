import { NavLink } from "react-router-dom";
import {
  LayoutDashboard,
  Users,
  CalendarDays,
  CreditCard,
  Wallet,
  Package,
  ScrollText,
  Settings,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import creovatorLogo from "@/assets/creovator-logo.png";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const NAV_ITEMS = [
  { label: "Overview", to: "/admin/dashboard", icon: LayoutDashboard },
  { label: "Organizers", to: "/admin/organizers", icon: Users },
  { label: "Events", to: "/admin/events", icon: CalendarDays },
  { label: "Subscriptions", to: "/admin/subscriptions", icon: CreditCard },
  { label: "Plans", to: "/admin/plans", icon: Package },
  { label: "Payments", to: "/admin/payments", icon: Wallet },
  { label: "Audit Logs", to: "/admin/audit", icon: ScrollText },
  { label: "Settings", to: "/admin/settings", icon: Settings },
];

type AdminSidebarProps = {
  collapsed: boolean;
  onToggle: () => void;
};

const AdminSidebar = ({ collapsed, onToggle }: AdminSidebarProps) => {
  return (
    <aside
      className={cn(
        "h-screen sticky top-0 flex flex-col bg-sidebar border-r border-sidebar-border transition-[width] duration-200",
        collapsed ? "w-[72px]" : "w-64"
      )}
    >
      <div className="flex items-center gap-2 px-3 h-16 border-b border-sidebar-border">
        <img
          src={creovatorLogo}
          alt="CreoVator"
          className={cn("object-contain", collapsed ? "h-8 w-8" : "h-10 w-auto max-w-[140px]")}
        />
        {!collapsed && (
          <div className="min-w-0">
            <p className="text-sm font-semibold text-sidebar-foreground truncate">CreoVator</p>
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Super Admin</p>
          </div>
        )}
      </div>

      <nav className="flex-1 px-2 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map(({ label, to, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            title={label}
            className={({ isActive }) =>
              cn(
                "flex items-center gap-3 rounded-md text-sm transition-colors",
                collapsed ? "justify-center px-2 py-2.5" : "px-3 py-2.5",
                isActive
                  ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                  : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
              )
            }
          >
            <Icon className="w-4 h-4 shrink-0" />
            {!collapsed && <span className="truncate">{label}</span>}
          </NavLink>
        ))}
      </nav>

      <div className="p-2 border-t border-sidebar-border">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full justify-center text-sidebar-foreground/70"
          onClick={onToggle}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </Button>
      </div>
    </aside>
  );
};

export default AdminSidebar;
