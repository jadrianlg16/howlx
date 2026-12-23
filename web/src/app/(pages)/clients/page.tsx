"use client";

import RestrictedAccess from "@/app/_components/auth/restrictedAccess";
import ClientColumn from "@/app/_components/clients/clientColumn";
import ClientTable from "@/app/_components/clients/clientTable";
import CompanyColumn from "@/app/_components/clients/companyColumn";
import CompanyTable from "@/app/_components/clients/companyTable";
import NewClientModal from "@/app/_components/clients/modals/newClientModal";
import NewCompanyModal from "@/app/_components/clients/modals/newCompanyModal";
import { ResizablePanel } from "@/app/_components/main/panels/resizablePanel";
import ToggleButton from "@/app/_components/toggleButton";
import { X } from "lucide-react";
import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import {
  getUserRole,
  type UserRoleData,
} from "@/app/utils/services/userService";

const ClientsPage = () => {
  const [panelWidth, setpanelWidth] = useState(0);
  const [selected, setSelected] = useState<number>(1);
  const [columnId, setColumnId] = useState<number | null>(null);
  const [show, setShow] = useState(0);
  const [companyId, setCompanyId] = useState<number | null>(null);
  const [showNewCompanyModal, setShowNewCompanyModal] = useState(false);
  const [showNewClientModal, setShowNewClientModal] = useState(false);
  const [editingCompany, setEditingCompany] = useState(false);
  const [editingClient, setEditingClient] = useState(false);

  const handleSelectCompany = (companyId: number) => {
    setShow(1);
    setColumnId(companyId);
    setpanelWidth(500);
  };

  const handleSelectClient = (clientId: number) => {
    setShow(2);
    setColumnId(clientId);
    setpanelWidth(500);
  };

  const handleSeeClients = (companyId: number) => {
    setSelected(2);
    setCompanyId(companyId);
  };

  const handleCloseColumn = () => {
    setShow(0);
    setpanelWidth(0);
  };

  const { data: session, status } = useSession();

  // The role check used to exist here only as commented-out code — it called
  // a server-side helper from a client component, so it could not run — and
  // the nav entry for this page is administrator-only while the page itself
  // was reachable by anyone signed in. /api/roles is the same endpoint the
  // dashboard already uses; the tRPC mutations behind the buttons are
  // separately gated by adminProcedure, so this is presentation, not the
  // security boundary.
  const [userRole, setUserRole] = useState<UserRoleData | null>(null);
  const [roleResolved, setRoleResolved] = useState(false);

  useEffect(() => {
    if (status !== "authenticated") return;
    let cancelled = false;
    getUserRole()
      .then((role) => {
        if (!cancelled) setUserRole(role);
      })
      .catch((err) => {
        console.error("No se pudo resolver el rol:", err);
      })
      .finally(() => {
        if (!cancelled) setRoleResolved(true);
      });
    return () => {
      cancelled = true;
    };
  }, [status]);

  // `status` was discarded, so a hard load flashed "Acceso Denegado" before
  // the session arrived.
  if (status === "loading" || (status === "authenticated" && !roleResolved)) {
    return (
      <div className="flex min-h-screen items-center justify-center text-gray-500">
        Cargando…
      </div>
    );
  }

  if (!session?.user) {
    return <RestrictedAccess />;
  }

  if (userRole?.role !== "administrator") {
    return (
      <RestrictedAccess
        message="La gestión de empresas y clientes está reservada a administradores. Pide a un administrador que te asigne ese rol."
        showLogin={false}
      />
    );
  }

  return (
    <>
      <div className="flex h-screen w-full flex-row pt-24">
        {/* One or the other on a phone: side by side, the table and the panel
            get half the screen each, and an empty panel keeps its half. */}
        <div
          className={`w-full flex-col items-center justify-start md:flex ${panelWidth > 0 ? "hidden" : "flex"}`}
        >
          <div className="mb-4 flex w-full max-w-xs flex-row items-center rounded-md bg-bg-dark p-1 md:w-1/3 md:max-w-none">
            <ToggleButton
              id={1}
              selected={selected === 1}
              setSelected={setSelected}
              large
              label="Empresas"
            />
            <ToggleButton
              id={2}
              selected={selected === 2}
              setSelected={setSelected}
              large
              label="Clientes"
            />
          </div>
          {selected === 1 ? (
            <CompanyTable
              onSeeClients={handleSeeClients}
              onClick={handleSelectCompany}
              openModal={() => setShowNewCompanyModal(true)}
              editCompany={setEditingCompany}
            />
          ) : (
            <ClientTable
              companyId={companyId}
              setCompanyId={setCompanyId}
              onSeeCompany={(id) => {
                // Opens to read, even if another company was left in edit
                // mode.
                setEditingCompany(false);
                handleSelectCompany(id);
              }}
              onClick={handleSelectClient}
              openModal={() => setShowNewClientModal(true)}
              editClient={setEditingClient}
            />
          )}
        </div>

        <ResizablePanel
          width={panelWidth}
          minWidth={0}
          maxWidth={1000}
          side="right"
          onResize={setpanelWidth}
          className={panelWidth > 0 ? "" : "hidden md:block"}
        >
          {panelWidth > 0 && (
            <div className="flex flex-row justify-end pr-6">
              <button
                id="close-column"
                onClick={handleCloseColumn}
                className="text-gray-400 hover:text-gray-500"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          )}
          {columnId &&
            (show === 1 ? (
              <CompanyColumn
                id={columnId}
                editing={editingCompany}
                setEditing={setEditingCompany}
              />
            ) : (
              <ClientColumn
                id={columnId}
                editing={editingClient}
                setEditing={setEditingClient}
              />
            ))}
        </ResizablePanel>
        {/* )} */}
      </div>
      {showNewCompanyModal && (
        <NewCompanyModal
          isOpen={showNewCompanyModal}
          onClose={() => setShowNewCompanyModal(false)}
          setColumnId={setColumnId}
          setShow={setShow}
        />
      )}
      {showNewClientModal && (
        <NewClientModal
          isOpen={showNewClientModal}
          onClose={() => setShowNewClientModal(false)}
          setColumnId={setColumnId}
          setShow={setShow}
        />
      )}
    </>
  );
};

export default ClientsPage;
