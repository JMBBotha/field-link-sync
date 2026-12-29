import type { Config } from "tailwindcss";

export default {
  darkMode: ["class"],
  content: ["./pages/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    fontFamily: {
      sans: ["Inter", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
      mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Monaco", "Consolas", "monospace"],
    },
    fontSize: {
      // Four canonical text styles only (Title, Headline, Body, Caption)
      title: ["1.5rem", { lineHeight: "1.2", fontWeight: "600", letterSpacing: "-0.02em" }],
      headline: ["1.125rem", { lineHeight: "1.3", fontWeight: "600", letterSpacing: "-0.01em" }],
      body: ["1rem", { lineHeight: "1.5", fontWeight: "400", letterSpacing: "0" }],
      caption: ["0.8125rem", { lineHeight: "1.4", fontWeight: "400", letterSpacing: "0" }],
      // Map Tailwind scale tokens strictly onto the 4 styles
      xs: ["0.8125rem", { lineHeight: "1.4" }],
      sm: ["1rem", { lineHeight: "1.5" }],
      base: ["1rem", { lineHeight: "1.5" }],
      lg: ["1.125rem", { lineHeight: "1.3" }],
      xl: ["1.125rem", { lineHeight: "1.3" }],
      "2xl": ["1.5rem", { lineHeight: "1.2" }],
      "3xl": ["1.5rem", { lineHeight: "1.2" }],
      "4xl": ["1.5rem", { lineHeight: "1.2" }],
      "5xl": ["1.5rem", { lineHeight: "1.2" }],
      "6xl": ["1.5rem", { lineHeight: "1.2" }],
    },
    fontWeight: {
      // Strictly two weights: 400 (regular) and 600 (semibold)
      thin: "400",
      extralight: "400",
      light: "400",
      normal: "400",
      medium: "400",
      semibold: "600",
      bold: "600",
      extrabold: "600",
      black: "600",
    },
    lineHeight: {
      // Strictly within 1.2 - 1.5
      none: "1.2",
      tight: "1.2",
      snug: "1.3",
      normal: "1.4",
      relaxed: "1.5",
      loose: "1.5",
    },
    extend: {
      // R1 type system: one font, 5 sizes (13/16/20/25/32), 2 weights (400/600)
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Arial", "sans-serif"],
      },
      fontSize: {
        xs: ["13px", { lineHeight: "18px" }],
        sm: ["13px", { lineHeight: "18px" }],
        base: ["16px", { lineHeight: "24px" }],
        lg: ["20px", { lineHeight: "28px" }],
        xl: ["20px", { lineHeight: "28px" }],
        "2xl": ["25px", { lineHeight: "32px" }],
        "3xl": ["32px", { lineHeight: "40px" }],
        "4xl": ["32px", { lineHeight: "40px" }],
        "5xl": ["32px", { lineHeight: "40px" }],
      },
      fontWeight: {
        thin: "400", extralight: "400", light: "400", normal: "400", medium: "400",
        semibold: "600", bold: "600", extrabold: "600", black: "600",
      },
      colors: {
        ink: {
          DEFAULT: "hsl(var(--text-primary))",
          secondary: "hsl(var(--text-secondary))",
          muted: "hsl(var(--text-muted))",
        },
        orange: { 500: "hsl(var(--labour-outline))" },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        success: {
          DEFAULT: "hsl(var(--success))",
          foreground: "hsl(var(--success-foreground))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
        },
        info: {
          DEFAULT: "hsl(var(--info))",
          foreground: "hsl(var(--info-foreground))",
        },
        error: {
          DEFAULT: "hsl(var(--error))",
          foreground: "hsl(var(--error-foreground))",
        },
        nav: {
          DEFAULT: "hsl(var(--nav))",
          foreground: "hsl(var(--nav-foreground))",
          muted: "hsl(var(--nav-muted))",
          active: "hsl(var(--nav-active))",
          border: "hsl(var(--nav-border))",
        },
        "brand-green": {
          DEFAULT: "hsl(var(--brand-green))",
          hover: "hsl(var(--brand-green-hover))",
          foreground: "hsl(var(--brand-green-foreground))",
        },
        link: "hsl(var(--link))",
        "accent-yellow": {
          DEFAULT: "hsl(var(--accent-yellow))",
          foreground: "hsl(var(--accent-yellow-foreground))",
        },
        grey: {
          50:  "hsl(var(--grey-50))",
          100: "hsl(var(--grey-100))",
          200: "hsl(var(--grey-200))",
          300: "hsl(var(--grey-300))",
          400: "hsl(var(--grey-400))",
          500: "hsl(var(--grey-500))",
          600: "hsl(var(--grey-600))",
          700: "hsl(var(--grey-700))",
          800: "hsl(var(--grey-800))",
          900: "hsl(var(--grey-900))",
        },
        available: "hsl(var(--available))",
        enroute: "hsl(var(--enroute))",
        onsite: "hsl(var(--onsite))",
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        shake: {
          "0%, 100%": { transform: "translateX(0)" },
          "10%, 30%, 50%, 70%, 90%": { transform: "translateX(-3px)" },
          "20%, 40%, 60%, 80%": { transform: "translateX(3px)" },
        },
        "fade-in": {
          "0%": { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "page-in": {
          "0%": { opacity: "0", transform: "translateX(12px)" },
          "100%": { opacity: "1", transform: "translateX(0)" },
        },
        "scale-up": {
          "0%": { opacity: "0", transform: "scale(0)" },
          "100%": { opacity: "1", transform: "scale(1)" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        shake: "shake 0.5s ease-in-out",
        "fade-in": "fade-in 0.3s ease-out",
        "page-in": "page-in 0.25s ease-out",
        "scale-up": "scale-up 0.3s ease-out",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
} satisfies Config;
