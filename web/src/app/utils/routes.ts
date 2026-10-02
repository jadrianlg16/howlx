import { LayoutDashboard, Phone, FileText, Brain } from "lucide-react";

export const routes = [
  {
    id: 0,
    label: "Dashboard",
    href: "/dashboard",
    icon: LayoutDashboard,
  },
  {
    id: 1,
    label: "Llamadas",
    href: "/main",
    icon: Phone,
  },
  {
    id: 2,
    label: "Logs",
    href: "/logs",
    icon: FileText,
  },
  {
    id: 3,
    label: "AI Tools",
    href: "/SCD",
    icon: Brain,
  },
];
