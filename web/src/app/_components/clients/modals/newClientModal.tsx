"use client";
import { api } from "@/trpc/react";
import Modal from "./modal";
import Spinner from "../../spinner";
import { useState } from "react";
import toast from "react-hot-toast";
import { defaultClient } from "@/app/utils/types/clientInput";
import type { ClientInput } from "@/app/utils/types/clientInput";
import ClientForms from "../forms/clientForms";

interface NewClientModalProps {
  isOpen: boolean;
  onClose: () => void;
  setColumnId: (id: number | null) => void;
  setShow: (num: number) => void;
}

const NewClientModal = ({
  isOpen,
  onClose,
  setColumnId,
  setShow,
}: NewClientModalProps) => {
  const { data: companies, isLoading } = api.company.getAll.useQuery();
  const utils = api.useUtils();

  const createClient = api.companyClient.createClient.useMutation({
    onSuccess: async (data) => {
      toast.success(`Cliente ${data.firstname} ${data.lastname} creado`);
      setShow(2);
      setColumnId(data.id);
      await utils.companyClient.invalidate();
    },
    onError: (error) => {
      toast.error(`Error creando cliente: ${error.message}`);
    },
  });
  const [selectedCompany, setSelectedCompany] = useState<number>(-1);
  const [input, setInput] = useState<ClientInput>(defaultClient);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (createClient.isPending) return;
    setError(null);

    if (selectedCompany === -1) {
      setError("Por favor selecciona una empresa");
      return;
    }

    try {
      const parsedInput = {
        ...input,
        company_id: selectedCompany,
      };

      await createClient.mutateAsync(parsedInput);
      onClose();
    } catch (error) {
      console.error("Error creating client:", error);
      setError(
        error instanceof Error ? error.message : "Error creando cliente",
      );
    }
  };

  const handleInputChange = (key: keyof ClientInput, value: string) => {
    setInput((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  return (
    <Modal data-cy="client-modal" isOpen={isOpen} onClose={onClose}>
      {isLoading ? (
        <Spinner />
      ) : (
        <>
          <div className="mb-4 text-xl font-semibold">Nuevo Cliente</div>
          {error && <div className="mb-2 text-sm text-red-500">{error}</div>}
          <form onSubmit={handleSubmit} className="px-2 pb-5 pt-4">
            <ClientForms
              input={input}
              isEditing={true}
              companies={companies}
              selectedCompany={selectedCompany}
              handleInputChange={handleInputChange}
              setSelectedCompany={setSelectedCompany}
            />
            <div className="flex flex-row gap-4 pt-8">
              <button
                // A button in a form submits it unless told otherwise.
                type="button"
                onClick={onClose}
                className="w-full flex-1 rounded bg-bg-dark px-3 py-1 text-text transition-colors hover:bg-bg-extradark"
              >
                Cancelar
              </button>
              <button
                id="save-client-btn"
                type="submit"
                // Disabled while in flight, so a double click creates one.
                disabled={createClient.isPending}
                className="flex-1 rounded bg-purple-500 px-3 py-1 text-white transition-colors hover:bg-purple-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {createClient.isPending ? "Guardando…" : "Guardar"}
              </button>
            </div>
          </form>
        </>
      )}
    </Modal>
  );
};

export default NewClientModal;
