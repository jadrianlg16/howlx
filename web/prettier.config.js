/** @type {import('prettier').Config & import('prettier-plugin-tailwindcss').PluginOptions} */
const config = {
  plugins: ["prettier-plugin-tailwindcss"],
  // Keep whatever line endings the checkout has, so `format:check` passes on a
  // Windows clone with core.autocrlf as well as on Linux.
  endOfLine: "auto",
};

export default config;
