// src/app/(pages)/profile/components/PersonalInfo.tsx
"use client";

interface User {
  id: string;
  name: string;
  email: string;
}

interface PersonalInfoProps {
  user: User;
}

export function PersonalInfo({ user }: PersonalInfoProps) {
  return (
    <div>
      <h2 className="mb-4 flex items-center text-xl font-bold text-gray-800">
        Información Personal
      </h2>
      <div className="rounded-xl border border-gray-100 bg-gray-50 p-6">
        <dl className="grid grid-cols-1 gap-x-8 gap-y-6 md:grid-cols-2">
          <div>
            <dt className="mb-1 text-sm text-gray-500">Nombre</dt>
            <dd className="font-medium text-gray-800">{user.name}</dd>
          </div>
          <div>
            <dt className="mb-1 text-sm text-gray-500">Email</dt>
            <dd className="break-all font-medium text-gray-800">
              {user.email}
            </dd>
          </div>
          <div className="md:col-span-2">
            <dt className="mb-1 text-sm text-gray-500">ID de Usuario</dt>
            <dd className="break-all rounded bg-gray-100 p-2 font-mono text-sm text-gray-800">
              {user.id}
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
