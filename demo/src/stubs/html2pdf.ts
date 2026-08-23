/**
 * Stands in for `html2pdf.js`.
 *
 * The PDF export is 600KB of jsPDF and html2canvas to ship for a button this
 * demo does not need to work. It says so instead of failing silently, and the
 * report's Markdown export — which is pure string building — is left real.
 */
import toast from "react-hot-toast";

type Instance = {
  set: (options: unknown) => Instance;
  from: (element: unknown) => Instance;
  save: () => Promise<void>;
};

const instance: Instance = {
  set: () => instance,
  from: () => instance,
  save: () => {
    toast("El PDF se genera en la aplicación real; esta demo exporta Markdown.", {
      icon: "📄",
    });
    return Promise.resolve();
  },
};

export default function html2pdf(): Instance {
  return instance;
}
