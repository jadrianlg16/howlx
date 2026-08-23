import { type Config } from "tailwindcss";
import { fontFamily } from "tailwindcss/defaultTheme";

/**
 * The application's own Tailwind theme, extended with nothing.
 *
 * Kept byte-identical to ../web/tailwind.config.ts on purpose: the demo
 * renders the product's components, so it has to generate the product's
 * classes. The only difference is `content`, which has to reach into the web
 * app's source to see the class names being used there.
 */
export default {
  content: ["./src/**/*.{ts,tsx,html}", "./index.html", "../web/src/**/*.tsx"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-geist-sans)", ...fontFamily.sans],
        main: ["Alexandria", "sans-serif"],
      },
      colors: {
        primary: {
          DEFAULT: "#A836FF",
          light: "#C67CFF",
          extralight: "#D9A8FF",
        },
        gray: {
          DEFAULT: "#BBBDC0",
        },
        text: {
          DEFAULT: "#4C4C4C",
          light: "#7C7C7C",
        },
        bg: {
          DEFAULT: "#FFFFFF",
          dark: "#F3F5F9",
          extradark: "#E2E4E8",
        },
      },
      animation: {
        "gradient-slide": "gradient-slide 0.6s linear forwards",
      },
      keyframes: {
        "gradient-slide": {
          "0%": { backgroundPosition: "0% 50%" },
          "100%": { backgroundPosition: "100% 50%" },
        },
      },
    },
  },
  plugins: [],
} satisfies Config;
