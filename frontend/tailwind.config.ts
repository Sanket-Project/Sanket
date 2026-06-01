import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // PRISMA palette — matches marketing site
        ink: {
          900: "#05060A",
          800: "#0B0D14",
          700: "#11141C",
          600: "#1A1F2B",
          500: "#252B3B",
        },
        accent: {
          fashion: "#E91E63",
          electronics: "#00BCD4",
          pharma: "#4CAF50",
          primary: "#7C3AED",
        },
      },
      fontFamily: {
        sans: ['"Inter"', "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', "monospace"],
      },
      animation: {
        "fade-in": "fadeIn 0.4s ease-out",
        "slide-up": "slideUp 0.35s ease-out",
        shimmer: "shimmer 1.6s linear infinite",
      },
      keyframes: {
        fadeIn: { "0%": { opacity: "0" }, "100%": { opacity: "1" } },
        slideUp: {
          "0%": { opacity: "0", transform: "translateY(12px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        shimmer: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
      },
      backgroundImage: {
        "gradient-primary":
          "linear-gradient(135deg, #7C3AED 0%, #4F46E5 100%)",
        "gradient-accent":
          "linear-gradient(135deg, rgba(124,58,237,0.15), rgba(0,188,212,0.1))",
      },
    },
  },
  plugins: [],
} satisfies Config;
