// src/app/(pages)/profile/components/ProfileHeader.tsx
"use client";
import Image from "next/image";

interface User {
  name: string;
  email: string;
  image?: string;
}

interface ProfileHeaderProps {
  user: User;
}

export function ProfileHeader({ user }: ProfileHeaderProps) {
  return (
    <div className="relative h-56 bg-gradient-to-r from-indigo-600 to-purple-600">
      <div className="flex h-full items-center px-8">
        <div className="flex items-center space-x-6">
          <div className="relative rounded-full shadow-lg ring-4 ring-white/30">
            {user.image ? (
              <Image
                src={user.image}
                alt={`Foto de ${user.name}`}
                width={110}
                height={110}
                className="rounded-full"
              />
            ) : (
              <div className="flex h-28 w-28 items-center justify-center rounded-full border-4 border-white/20 bg-gray-200">
                <span className="text-3xl font-bold text-indigo-700">
                  {user.name.charAt(0)}
                </span>
              </div>
            )}
            <div className="absolute bottom-0 right-0 h-6 w-6 rounded-full border-2 border-white bg-green-500" />
          </div>
          <div className="text-white">
            <h1 className="text-3xl font-bold">{user.name}</h1>
            <p className="mt-1 flex items-center text-indigo-100">
              {/* icono de email */}
              {user.email}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
