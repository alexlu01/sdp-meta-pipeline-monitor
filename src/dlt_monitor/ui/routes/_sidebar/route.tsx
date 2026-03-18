import SidebarLayout from "@/components/apx/sidebar-layout";
import { createFileRoute, Link, useLocation } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard,
  Table2,
  TrendingUp,
  AlertTriangle,
  Activity,
} from "lucide-react";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

export const Route = createFileRoute("/_sidebar")({
  component: () => <Layout />,
});

function Layout() {
  const location = useLocation();

  const navItems = [
    {
      to: "/dashboard",
      label: "Dashboard",
      icon: <LayoutDashboard size={16} />,
      match: (path: string) => path === "/dashboard",
    },
    {
      to: "/tables",
      label: "Tables",
      icon: <Table2 size={16} />,
      match: (path: string) => path.startsWith("/tables"),
    },
    {
      to: "/trends",
      label: "Trends",
      icon: <TrendingUp size={16} />,
      match: (path: string) => path.startsWith("/trends"),
    },
    {
      to: "/schema-changes",
      label: "Schema Changes",
      icon: <AlertTriangle size={16} />,
      match: (path: string) => path === "/schema-changes",
    },
    {
      to: "/live",
      label: "Live Feed",
      icon: <Activity size={16} />,
      match: (path: string) => path === "/live",
    },
  ];

  return (
    <SidebarLayout>
      <SidebarGroup>
        <SidebarGroupLabel>DLT Pipeline Monitor</SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>
            {navItems.map((item) => (
              <SidebarMenuItem key={item.to}>
                <Link
                  to={item.to}
                  className={cn(
                    "flex items-center gap-2 p-2 rounded-lg",
                    item.match(location.pathname)
                      ? "bg-sidebar-accent text-sidebar-accent-foreground"
                      : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                  )}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </Link>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </SidebarLayout>
  );
}
