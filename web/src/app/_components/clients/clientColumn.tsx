"use client";

import { api, type RouterOutputs } from "@/trpc/react";
import Spinner from "../spinner";
import toast from "react-hot-toast";
import { defaultClient } from "@/app/utils/types/clientInput";
import type { ClientInput } from "@/app/utils/types/clientInput";
import DoubleButtons from "./forms/DoubleButtons";
import ClientForms from "./forms/clientForms";
import { useDraft } from "./useDraft";

interface ClientColumnProps {
  id: number;
  editing: boolean;
  setEditing: (editing: boolean) => void;
}

/** A saved client as the form's values; -1 is the picker's "no company". */
const asInput = (
  client: RouterOutputs["companyClient"]["getById"] | undefined,
): ClientInput =>
  client
    ? {
        firstname: client.firstname ?? "",
        lastname: client.lastname ?? "",
        email: client.email ?? "",
        company_id: client.company_id ?? -1,
      }
    : defaultClient;

const ClientColumn = ({ id, editing, setEditing }: ClientColumnProps) => {
  const utils = api.useUtils();
  const { data: client, isLoading: loading } =
    api.companyClient.getById.useQuery(id);
  const deleteClient = api.companyClient.deleteClient.useMutation({
    onSuccess: async () => {
      toast.success(
        `Cliente ${client?.firstname} ${client?.lastname} eliminado`,
      );
      await utils.companyClient.invalidate();
    },
    onError: (error) => {
      toast.error(`Error eliminando cliente: ${error.message}`);
    },
  });
  const updateClient = api.companyClient.editClient.useMutation({
    onSuccess: async () => {
      toast.success(
        `Cliente ${client?.firstname} ${client?.lastname} actualizado`,
      );
      await utils.companyClient.invalidate();
    },
    onError: (error) => {
      toast.error(`Error actualizando cliente: ${error.message}`);
    },
  });

  const { data: companies, isLoading: loadingCompanies } =
    api.company.getAll.useQuery();

  const [input, setInput] = useDraft(id, editing, asInput(client));
  const handleInputChange = (key: keyof ClientInput, value: string) => {
    setInput((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  const handleDelete = async () => {
    if (!client) return;
    if (
      confirm(
        `¿Estás seguro de que quieres eliminar a ${client.firstname} ${client.lastname}?`,
      )
    ) {
      deleteClient.mutate(client.id);
    }
  };
  if (loading || loadingCompanies) {
    return <Spinner />;
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (input.company_id === -1) {
      toast.error("Por favor selecciona una empresa");
      return;
    }
    try {
      const parsedInput = {
        ...input,
        id: id,
      };
      await updateClient.mutateAsync(parsedInput);
      setEditing(false);
    } catch (error) {
      console.error("Error creating client:", error);
    }
  };

  if (!client) {
    return (
      <div className="h-screen w-full bg-bg px-4 pt-24 md:px-20">
        <div className="flex h-full items-center justify-center">
          <p className="text-lg">Selecciona un cliente</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-2 px-10 pt-20">
      <div className="pb-5 text-xl font-semibold">
        {client.firstname} {client.lastname}
      </div>
      <form onSubmit={handleSubmit} className="pb-10">
        <ClientForms
          isEditing={editing}
          input={input}
          companies={companies}
          selectedCompany={input.company_id}
          handleInputChange={handleInputChange}
          setSelectedCompany={(company_id) =>
            setInput((prev) => ({ ...prev, company_id }))
          }
        />
        {editing && (
          <div className="pt-10">
            <DoubleButtons
              labels={["Cancelar", "Guardar"]}
              onClick1={() => setEditing(false)}
              types={["button", "submit"]}
            />
          </div>
        )}
      </form>

      {!editing && (
        <DoubleButtons
          labels={["Eliminar", "Editar"]}
          onClick1={handleDelete}
          onClick2={() => setEditing(true)}
          types={["button", "button"]}
        />
      )}
    </div>
  );
};

export default ClientColumn;
