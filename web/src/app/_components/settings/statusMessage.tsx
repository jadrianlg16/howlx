import { AlertCircle, AlertTriangle, CheckCircle, Info } from "lucide-react";

import type { Status } from "./aiProviderTypes";

const STYLES: Record<Status["type"], string> = {
  success: "bg-green-100 text-green-800",
  error: "bg-red-100 text-red-800",
  warning: "bg-amber-100 text-amber-900",
  info: "bg-blue-100 text-blue-800",
};

const ICONS = {
  success: CheckCircle,
  error: AlertCircle,
  warning: AlertTriangle,
  info: Info,
} as const;

/** The outcome of the last load, discovery, test or save. */
export function StatusMessage({ status }: { status: Status }) {
  const Icon = ICONS[status.type];
  return (
    <div
      className={`mb-6 flex items-start rounded-lg p-4 ${STYLES[status.type]}`}
    >
      <Icon className="mr-2 h-5 w-5 flex-shrink-0" />
      <span>{status.message}</span>
    </div>
  );
}
