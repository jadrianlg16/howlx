"use client";
import { useSession } from "next-auth/react";
import { redirect } from "next/navigation";

import { ProfileHeader } from "./profileHeader";
import { PersonalInfo } from "./personalInfo";
import { ProfileActions } from "./profileActions";
import ApiTokens from "@/app/_components/settings/ApiTokens";

export default function ProfilePage() {
  const { data: session, status } = useSession();

  if (status === "loading") {
    return <div className="min-h-screen flex items-center justify-center">Cargando…</div>;
  }
  if (status === "unauthenticated") {
    redirect("/auth?mode=login");
    return null;
  }
  if (!session) {
    return <div>Ocurrió un error, recarga la página.</div>;
  }

  
  const user = {
    id:      session.user.id,                      
    name:    session.user.name  ?? "Sin Nombre",   
    email:   session.user.email ?? "Sin Email",
    image:   session.user.image ?? undefined,
  };

  return (
    <div className="min-h-screen bg-gray-50 pt-24">
      <div className="max-w-5xl mx-auto py-6 px-4 sm:px-6">
        <div className="bg-white rounded-xl shadow-sm overflow-hidden">
          <ProfileHeader user={user} />

          <div className="p-8 grid lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-8">
              <PersonalInfo user={user} />
            </div>
            <ProfileActions />
          </div>
        </div>

        {/* Connecting an assistant is a personal setting, not an
            administrative one: a token acts as this user and can see only what
            they can. */}
        <ApiTokens />
      </div>
    </div>
  );
}