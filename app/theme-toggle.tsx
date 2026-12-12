"use client";

import { Button } from "@ui-sdk/react/button";
import { useTheme } from "next-themes";
import { MoonIcon, SunIcon } from "./icons";

export function ThemeToggle() {
  const { setTheme } = useTheme();
  return (
    <Button
      aria-label="Switch between light and dark theme"
      onClick={() => setTheme(document.documentElement.classList.contains("dark") ? "light" : "dark")}
      className="h-11 w-full justify-start gap-3 rounded-xl border-transparent bg-transparent px-4 font-medium text-sub hover:bg-sub/8 hover:text-brand dark:hover:text-accent"
    >
      <span className="t-icon-swap text-[22px]">
        <span className="t-icon" data-icon="a">
          <SunIcon />
        </span>
        <span className="t-icon" data-icon="b">
          <MoonIcon />
        </span>
      </span>
      <span>
        <span className="dark:hidden">Light Mode</span>
        <span className="hidden dark:inline">Dark Mode</span>
      </span>
    </Button>
  );
}
