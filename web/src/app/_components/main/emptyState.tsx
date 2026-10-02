import React from "react";
import { Upload } from "lucide-react";
import LoadAction from "./loadAction";
import { FaMicrophone } from "react-icons/fa";
interface Props {
  onUpload: () => void;
  onRecord: () => void;
  close?: () => void;
}

export const EmptyState: React.FC<Props> = ({ onUpload, onRecord, close }) => {
  const handleUpload = () => {
    onUpload();
    if (close) close();
  };

  const handleRecord = () => {
    onRecord();
    if (close) close();
  };

  return (
    <div className="flex h-full w-full flex-col items-center justify-center p-6">
      <div className="w-full text-center">
        {/* <Recording /> */}
        <h2 className="mb-4 text-2xl font-semibold text-purple-600">
          ¡Bienvenido a HowlX!
        </h2>

        <div className="flex flex-row items-center justify-center gap-10">
          <div className="flex-1">
            <LoadAction
              onClick={handleRecord}
              title="Graba y analiza tu llamada"
              label="Empieza una nueva grabación"
              buttonLabel="Graba"
              icon={FaMicrophone}
            />
          </div>
          <div className="flex-1">
            <LoadAction
              onClick={handleUpload}
              title="Analiza y transcribe tu archivo"
              label="Arrastra o haz click para cargar"
              buttonLabel="Cargar archivo"
              icon={Upload}
            />
          </div>
        </div>
        <p className="text-sm text-gray-500">
          Aún no tienes ninguna llamada cargada
        </p>
      </div>
    </div>
  );
};
