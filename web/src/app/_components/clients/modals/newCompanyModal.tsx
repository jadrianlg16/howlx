"use client";

import { api } from "@/trpc/react";
import Field from "../forms/field";
import Modal from "./modal";
import { useState } from "react";
import { companySchema } from "@/app/utils/schemas/companySchemas";
import { todayAsDay } from "@/app/utils/dates";
import toast from "react-hot-toast";
import { defaultCompany } from "@/app/utils/types/companyInput";
import type { CompanyInput } from "@/app/utils/types/companyInput";
import CompanyForms from "../forms/companyForms";

interface NewCompanyModalProps {
  isOpen: boolean;
  onClose: () => void;
  setColumnId: (id: number | null) => void;
  setShow: (num: number) => void;
}

const NewCompanyModal = ({
  isOpen,
  onClose,
  setColumnId,
  setShow,
}: NewCompanyModalProps) => {
  const utils = api.useUtils();

  const createCompany = api.company.createCompany.useMutation({
    onSuccess: async (data) => {
      toast.success(`Empresa ${data.name} creada`);
      setShow(1);
      setColumnId(data.id);
      await utils.company.getAll.invalidate();
    },
    onError: (error) => {
      toast.error(`Error creando empresa: ${error.message}`);
    },
  });

  const [input, setInput] = useState<CompanyInput>(defaultCompany);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (createCompany.isPending) return;
    try {
      input.client_since = todayAsDay();
      const parsedInput = companySchema.parse(input);
      await createCompany.mutateAsync(parsedInput);

      onClose();
    } catch (error) {
      console.error("Error creating company:", error);
    }
  };

  const handleNameFieldChange = (value: string) => {
    setInput((prev) => ({
      ...prev,
      ["name"]: value,
    }));
  };

  const handleAddressFieldChange = (
    key: keyof CompanyInput["address"],
    value: string,
  ) => {
    setInput((prev) => ({
      ...prev,
      address: {
        ...prev.address,
        [key]: value,
      },
    }));
  };

  return (
    <Modal data-cy="company-modal" isOpen={isOpen} onClose={onClose}>
      <div className="mb-4 text-xl font-semibold">Nueva Empresa</div>
      <form onSubmit={handleSubmit} className="px-2 pb-5 pt-4">
        <div className="flex flex-col gap-3 pb-6">
          <Field
            data-cy="company-name"
            strong
            label="Nombre *"
            required
            value={input.name}
            isEditing={true}
            onChange={(val: string) => handleNameFieldChange(val)}
          />
        </div>
        <CompanyForms
          input={input}
          isEditing={true}
          handleAddressFieldChange={handleAddressFieldChange}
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
            id="save-company-btn"
            type="submit"
            // Disabled while in flight, so a double click creates one.
            disabled={createCompany.isPending}
            className="flex-1 rounded bg-purple-500 px-3 py-1 text-white transition-colors hover:bg-purple-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {createCompany.isPending ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export default NewCompanyModal;
