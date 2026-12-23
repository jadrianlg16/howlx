"use client";

import { api, type RouterOutputs } from "@/trpc/react";
import Spinner from "../spinner";
import Field from "./forms/field";
import toast from "react-hot-toast";
import { defaultCompany } from "@/app/utils/types/companyInput";
import type { CompanyInput } from "@/app/utils/types/companyInput";
import CompanyForms from "./forms/companyForms";
import DoubleButtons from "./forms/DoubleButtons";
import { dayOf, formatCallDate } from "@/app/utils/dates";
import { useDraft } from "./useDraft";

interface CompanyColumnProps {
  id: number;
  editing: boolean;
  setEditing: (editing: boolean) => void;
}

/** A saved company as the form's values. */
const asInput = (
  company: RouterOutputs["company"]["getById"] | undefined,
): CompanyInput =>
  company
    ? {
        name: company.name ?? "",
        client_since: company.client_since,
        address: {
          country: company.address?.country ?? "",
          state: company.address?.state ?? "",
          city: company.address?.city ?? "",
          street: company.address?.street ?? "",
        },
      }
    : defaultCompany;

const CompanyColumn = ({ id, editing, setEditing }: CompanyColumnProps) => {
  const { data: company, isLoading: loadingCompany } =
    api.company.getById.useQuery(id);
  const utils = api.useUtils();
  const [input, setInput] = useDraft(id, editing, asInput(company));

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
  const updateCompany = api.company.editCompany.useMutation({
    onSuccess: async () => {
      toast.success(`Empresa ${company?.name} actualizada`);
      await utils.company.invalidate();
    },
    onError: (error) => {
      toast.error(`Error actualizando empresa: ${error.message}`);
    },
  });
  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    try {
      const parsedInput = {
        ...input,
        id: id,
      };
      await updateCompany.mutateAsync(parsedInput);
      setEditing(false);
    } catch (error) {
      console.error("Error creating company:", error);
    }
  };

  const deleteCompany = api.company.deleteCompany.useMutation({
    onSuccess: async () => {
      toast.success(`Empresa ${company?.name} eliminada`);
      await utils.company.invalidate();
    },
    onError: (error) => {
      toast.error(`Error eliminando empresa: ${error.message}`);
    },
  });

  const handleDelete = async () => {
    if (!company) return;
    if (confirm(`¿Estás seguro de que quieres eliminar a ${company.name}?`)) {
      deleteCompany.mutate(company.id);
    }
  };

  if (loadingCompany) {
    return <Spinner />;
  }

  if (!company) {
    return (
      <div className="h-screen w-full bg-bg px-4 pt-24 md:px-20">
        <div className="flex h-full items-center justify-center">
          <p className="text-lg">Selecciona una empresa</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col justify-center gap-2 px-10 pt-10">
      <div className="text-xl font-semibold">{company.name}</div>
      <div className="pb-6 text-text-light">
        Cliente desde {formatCallDate(dayOf(company.client_since))}
      </div>

      <form
        data-cy="company-column"
        onSubmit={handleSubmit}
        className="flex flex-col gap-3 pb-10"
      >
        {editing && (
          <div className="flex flex-col gap-3">
            <Field
              data-cy="company-name"
              strong
              label="Nombre"
              required
              value={input.name}
              isEditing={editing}
              onChange={(val: string) => handleNameFieldChange(val)}
            />
          </div>
        )}

        <CompanyForms
          input={input}
          isEditing={editing}
          handleAddressFieldChange={handleAddressFieldChange}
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

export default CompanyColumn;
