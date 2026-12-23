import React from "react";

interface Props {
  title: string;
  icon: React.ReactNode;
  content?: string;
  listItems?: string[];
}

export const ReportSection: React.FC<Props> = ({
  title,
  icon,
  content,
  listItems,
}) => {
  const isStringContent = typeof content === "string";

  return (
    <div className="mb-6 rounded-md border border-gray-100 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-start">
        <div className="rounded-md bg-purple-100 p-2">{icon}</div>
        <div className="ml-3 flex flex-col justify-center">
          <h3 className="text-lg font-medium leading-tight">{title}</h3>
          <span className="mt-0.5 text-xs text-gray-400">Generado con IA</span>
        </div>
      </div>

      {isStringContent && (
        <p className="text-sm leading-relaxed text-gray-700">
          {content.startsWith("Neutral - Positivo:") ? (
            <>
              <span className="font-medium">Neutral - Positivo:</span>{" "}
              {content.replace("Neutral - Positivo:", "").trim()}
            </>
          ) : (
            content
          )}
        </p>
      )}

      {listItems && (
        <div className="mt-3 text-sm text-gray-700">
          {listItems.map((item, index) => (
            <p key={index} className="mb-2 leading-relaxed">
              {typeof listItems[0] === "string" && listItems[0].includes(".")
                ? item
                : `• ${item}`}
            </p>
          ))}
        </div>
      )}
    </div>
  );
};
